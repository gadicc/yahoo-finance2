import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { projectIt as test } from "../tests/helpers/runner.ts";
import { expect } from "../tests/helpers/assertions.ts";
import {
  createSchemaScheduler,
  findSchemaSources,
  generateSchema,
  parseSchemaArgs,
  runSchemas,
  schemaMain,
} from "./schema-gen.ts";

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), "yf-schema-test-"));
  mkdirSync(path.join(root, "src"));
  mkdirSync(path.join(root, "scripts"));
  writeFileSync(
    path.join(root, "scripts/schema-tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "es2020",
        module: "esnext",
        moduleResolution: "bundler",
        resolveJsonModule: true,
        allowImportingTsExtensions: true,
        types: [],
        lib: ["es2020"],
      },
    }),
  );
  const write = (name: string, source: string) =>
    writeFileSync(path.join(root, "src", name), source);
  write("shared.ts", "export interface Shared { value: string; }");
  write(
    "example.ts",
    '// @yf-schema\nimport type { Shared } from "./shared.ts";\nexport interface Example { shared: Shared; callback?: () => void; }',
  );
  const schema = path.join(root, "src/example.schema.json");
  return {
    root,
    write,
    schema,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
const quiet = () => {};
const flags = (args: string[] = []) => parseSchemaArgs(args);

test("schema CLI flags and errors have predictable exit codes", () => {
  expect(flags(["-f", "--no-force", "-v", "--", "-file.ts"])).toMatchObject({
    force: false,
    verbose: true,
    files: ["-file.ts"],
  });
  expect(() => flags(["--unknown"])).toThrow("Unknown option");
  expect(() => flags(["--constructor"])).toThrow("Unknown option");
  expect(() => flags(["--check", "--watch"])).toThrow("cannot be combined");
  expect(() => flags(["--no-dependents"])).toThrow("requires explicit paths");
  expect(() => flags(["--no-dependents", "-f", "src/example.ts"])).toThrow(
    "cannot be combined",
  );
  expect(schemaMain(["--help"], { root: "/missing", log: quiet })).toBe(0);
  expect(schemaMain(["--unknown"], { log: quiet })).toBe(2);
  expect(schemaMain([], { root: "/missing", log: quiet })).toBe(1);
});

test("schema generation rejects raw dates before writing output", () => {
  const f = fixture();
  try {
    f.write(
      "example.ts",
      "// @yf-schema\nexport interface Example { listingDate: string; }",
    );
    const messages: string[] = [];
    const options = {
      root: f.root,
      log: (line: string) => messages.push(line),
    };
    expect(runSchemas(flags(["src/example.ts"]), options)).toBe(1);
    expect(messages.join("\n")).toContain("Date contract");
    expect(existsSync(f.schema)).toBe(false);
  } finally {
    f.cleanup();
  }
});

// Multiple schema generations need a bounded integration budget on constrained CI.
test("schema check is read-only and detects imported changes regardless of timestamps", () => {
  const f = fixture();
  try {
    const options = { root: f.root, log: quiet };
    expect(runSchemas(flags(["--check"]), options)).toBe(1);
    expect(existsSync(f.schema)).toBe(false);
    expect(runSchemas(flags(), options)).toBe(0);
    const first = readFileSync(f.schema, "utf8");
    const initialTime = statSync(f.schema).mtimeMs;
    expect(JSON.parse(first).definitions.Example.properties.callback).toEqual(
      {},
    );
    expect(runSchemas(flags(["--check"]), options)).toBe(0);
    expect(statSync(f.schema).mtimeMs).toBe(initialTime);
    f.write("shared.ts", "export interface Shared { value: number; }");
    utimesSync(path.join(f.root, "src/shared.ts"), 1, 1);
    expect(runSchemas(flags(["--check"]), options)).toBe(1);
    expect(readFileSync(f.schema, "utf8")).toBe(first);
    expect(statSync(f.schema).mtimeMs).toBe(initialTime);
    const messages: string[] = [];
    expect(
      runSchemas(flags(["--no-dependents", "src/shared.ts"]), {
        root: f.root,
        log: (line) => messages.push(line),
      }),
    ).toBe(0);
    expect(messages.join("\n")).toContain("no @yf-schema marker");
    expect(readFileSync(f.schema, "utf8")).toBe(first);
    expect(runSchemas(flags(["src/shared.ts"]), options)).toBe(0);
    expect(existsSync(path.join(f.root, "src/shared.schema.json"))).toBe(false);
    expect(
      JSON.parse(readFileSync(f.schema, "utf8")).definitions.Shared.properties
        .value,
    ).toEqual({ type: "number" });
    expect(runSchemas(flags(["--check", "--force"]), options)).toBe(0);
    const newTime = statSync(f.schema).mtimeMs;
    expect(runSchemas(flags(["--force"]), options)).toBe(0);
    expect(statSync(f.schema).mtimeMs).toBe(newTime);
    writeFileSync(f.schema, "invalid json");
    expect(runSchemas(flags(["--check"]), options)).toBe(1);
    expect(readFileSync(f.schema, "utf8")).toBe("invalid json");
    expect(runSchemas(flags(), options)).toBe(0);
  } finally {
    f.cleanup();
  }
}, 30_000);

test("explicit schemas include stale upstreams and their consumers, leaving unrelated work alone", () => {
  const f = fixture();
  const options = { root: f.root, log: quiet };
  const run = (...args: string[]) => runSchemas(flags(args), options);
  const shared = path.join(f.root, "src/shared.schema.json");
  const sibling = path.join(f.root, "src/sibling.schema.json");
  const other = path.join(f.root, "src/other.schema.json");
  const change = (type: string) =>
    f.write(
      "shared.ts",
      `// @yf-schema\nexport interface Shared { value: ${type}; }`,
    );
  try {
    change("string");
    f.write(
      "sibling.ts",
      '// @yf-schema\nexport interface Sibling { data: import("./shared.ts").Shared; }',
    );
    f.write(
      "other.ts",
      '// @yf-schema\nimport type { Shared } from "./shared.ts";\nexport function run(input: Shared): void {}\nexport interface Other { a: string; }',
    );
    expect(run()).toBe(0);
    const first = readFileSync(shared, "utf8");
    const initialSibling = readFileSync(sibling, "utf8");
    const initialOther = readFileSync(other, "utf8");
    f.write(
      "other.ts",
      readFileSync(path.join(f.root, "src/other.ts"), "utf8").replace(
        "a: string",
        "a: number",
      ),
    );
    change("number");
    expect(run("--check", "src/example.ts")).toBe(1);
    expect(readFileSync(shared, "utf8")).toBe(first);
    expect(run("--no-dependents", "src/example.ts")).toBe(0);
    expect(readFileSync(shared, "utf8")).toBe(first);
    expect(readFileSync(sibling, "utf8")).toBe(initialSibling);
    // The consumer is current, but its upstream is stale.
    expect(run("--check", "src/example.ts")).toBe(1);
    expect(run("src/example.ts")).toBe(0);
    expect(readFileSync(shared, "utf8")).not.toBe(first);
    expect(readFileSync(sibling, "utf8")).not.toBe(initialSibling);
    expect(readFileSync(other, "utf8")).toBe(initialOther);
    change("boolean");
    expect(run("src/shared.ts")).toBe(0);
    expect(
      JSON.parse(readFileSync(f.schema, "utf8")).definitions.Shared.properties
        .value.type,
    ).toBe("boolean");
    expect(readFileSync(other, "utf8")).toBe(initialOther);
    rmSync(sibling);
    expect(run("src/example.ts")).toBe(0);
    expect(existsSync(sibling)).toBe(false);
    rmSync(shared);
    expect(run("src/example.ts")).toBe(0);
    expect(existsSync(shared)).toBe(true);
    expect(existsSync(sibling)).toBe(true);
    expect(run("--check", "src/example.ts")).toBe(0);
    expect(run("--check")).toBe(1);
    expect(run("-f", "src/example.ts")).toBe(0);
    expect(readFileSync(other, "utf8")).not.toBe(initialOther);
  } finally {
    f.cleanup();
  }
}, 30_000);

test("type dependencies cross barrels, typeof, namespace imports and cycles", () => {
  const f = fixture();
  const run = (file: string) =>
    runSchemas(flags([file]), { root: f.root, log: quiet });
  try {
    f.write("value.ts", "export const value = 1 as const;");
    f.write("inner.ts", 'export { value } from "./value.ts";');
    f.write(
      "unrelated.ts",
      "// @yf-schema\nexport interface Unrelated { x: string; }",
    );
    f.write(
      "barrel.ts",
      'export * from "./inner.ts"; export * from "./unrelated.ts";',
    );
    f.write(
      "shared.ts",
      `// @yf-schema
      import * as values from "./barrel.ts";
      import type { Example } from "./example.ts";
      export interface Shared { value: typeof values.value; owner?: Example; }`,
    );
    f.write(
      "leaf.ts",
      `// @yf-schema
      import type { Example } from "./example.ts";
      export interface Leaf extends Example { extra: string; }`,
    );
    const leaf = path.join(f.root, "src/leaf.schema.json");
    expect(run("src/inner.ts")).toBe(0);
    expect(existsSync(path.join(f.root, "src/unrelated.schema.json"))).toBe(
      false,
    );
    const first = readFileSync(leaf, "utf8");
    f.write("value.ts", "export const value = 2 as const;");
    expect(run("src/value.ts")).toBe(0);
    expect(readFileSync(leaf, "utf8")).not.toBe(first);
    expect(
      JSON.parse(readFileSync(f.schema, "utf8")).definitions.Shared.properties
        .value.const,
    ).toBe(2);
  } finally {
    f.cleanup();
  }
});

test("generation failures preserve every output and create no JSON placeholders", () => {
  const f = fixture();
  try {
    const options = { root: f.root, log: quiet };
    expect(runSchemas(flags(), options)).toBe(0);
    const first = readFileSync(f.schema, "utf8");
    f.write(
      "example.ts",
      "// @yf-schema\nexport interface Example { changed: boolean; }",
    );
    f.write(
      "broken.ts",
      "// @yf-schema\nexport interface Broken { value: DoesNotExist; }",
    );
    expect(runSchemas(flags(), options)).toBe(1);
    expect(readFileSync(f.schema, "utf8")).toBe(first);
    expect(existsSync(path.join(f.root, "src/broken.schema.json"))).toBe(false);
    expect(runSchemas(flags(["src/example.ts"]), options)).toBe(1);
    expect(readFileSync(f.schema, "utf8")).toBe(first);
    expect(
      runSchemas(flags(["--no-dependents", "src/example.ts"]), options),
    ).toBe(0);
    expect(readFileSync(f.schema, "utf8")).not.toBe(first);
    expect(runSchemas(flags(["missing.ts"]), options)).toBe(1);
    expect(runSchemas(flags(["example.json"]), options)).toBe(1);
  } finally {
    f.cleanup();
  }
});

test("missing generated JSON imports are virtual, while real JSON is checked", () => {
  const f = fixture();
  try {
    f.write(
      "example.ts",
      '// @yf-schema\nimport schema from "./example.schema.json" with { type: "json" };\nexport interface Example { value: string; }\nexport const object: object = schema;',
    );
    expect(runSchemas(flags(["--check"]), { root: f.root, log: quiet })).toBe(
      1,
    );
    expect(existsSync(f.schema)).toBe(false);
    expect(runSchemas(flags(), { root: f.root, log: quiet })).toBe(0);
    expect(existsSync(f.schema)).toBe(true);
    writeFileSync(f.schema, "invalid json");
    expect(runSchemas(flags(["--check"]), { root: f.root, log: quiet })).toBe(
      1,
    );
    expect(readFileSync(f.schema, "utf8")).toBe("invalid json");
    expect(runSchemas(flags(), { root: f.root, log: quiet })).toBe(0);
    f.write("real.json", "invalid json");
    f.write(
      "example.ts",
      '// @yf-schema\nimport data from "./real.json" with { type: "json" };\nexport interface Example { value: string; }\nexport const object: object = data;',
    );
    const previous = readFileSync(f.schema, "utf8");
    expect(runSchemas(flags(), { root: f.root, log: quiet })).toBe(1);
    expect(readFileSync(f.schema, "utf8")).toBe(previous);
  } finally {
    f.cleanup();
  }
});

// Repeated compiler subprocess startup needs a bounded integration budget on CI.
test("CLI subprocess reports stale input and repair without network", () => {
  const f = fixture();
  try {
    const cli = path.resolve("scripts/schema-gen.ts");
    const run = (...args: string[]) =>
      spawnSync("bun", [cli, ...args], { cwd: f.root, encoding: "utf8" });
    expect(run("--check").status).toBe(1);
    expect(existsSync(f.schema)).toBe(false);
    expect(run("src/example.ts").status).toBe(0);
    expect(run("--check").status).toBe(0);
    expect(run("--bad").status).toBe(2);
  } finally {
    f.cleanup();
  }
}, 30_000);

test("watch scheduling coalesces bursts, preserves in-flight edits and recovers from failures", async () => {
  let calls = 0;
  let release: (() => void) | undefined;
  const errors: unknown[] = [];
  const scheduler = createSchemaScheduler(
    async () => {
      calls++;
      if (calls === 1) {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      if (calls === 2) throw new Error("temporary invalid source");
    },
    5,
    (error) => errors.push(error),
  );
  const waitFor = async (condition: () => boolean) => {
    const deadline = Date.now() + 2000;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error("scheduler timed out");
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  };
  try {
    scheduler.schedule();
    scheduler.schedule();
    scheduler.schedule();
    await waitFor(() => calls === 1);
    scheduler.schedule();
    scheduler.schedule();
    release!();
    await waitFor(() => calls === 2 && errors.length === 1);
    scheduler.schedule();
    await waitFor(() => calls === 3);
    scheduler.close();
    scheduler.schedule();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls).toBe(3);
  } finally {
    scheduler.close();
    release?.();
  }
});

test("shared compilation keeps same-named definitions local to their own schema", () => {
  const f = fixture();
  try {
    f.write(
      "second.ts",
      "// @yf-schema\nexport interface Example { other: boolean; }",
    );
    expect(runSchemas(flags(), { root: f.root, log: quiet })).toBe(0);
    const second = path.join(f.root, "src/second.schema.json");
    expect(
      JSON.parse(readFileSync(second, "utf8")).definitions.Example.properties,
    ).toEqual({
      other: { type: "boolean" },
    });
    expect(
      JSON.parse(readFileSync(f.schema, "utf8")).definitions.Example.properties
        .shared,
    ).toBeDefined();
  } finally {
    f.cleanup();
  }
});

test("shared and isolated compilation both match all committed schemas byte for byte", () => {
  expect(runSchemas(flags(["--check"]), { log: quiet })).toBe(0);
  const messages: string[] = [];
  expect(
    runSchemas(flags(["--check", "-v", "src/modules/quote.ts"]), {
      log: (line) => messages.push(line.replaceAll("\\", "/")),
    }),
  ).toBe(0);
  expect(messages).toEqual([
    "Also checking src/modules/options.ts because its schema uses types from the requested file.\n" +
      "To limit schema outputs to the requested files, run\n" +
      "  bun run schema --check --verbose --no-dependents src/modules/quote.ts",
    "* src/modules/options.schema.json: unchanged.",
    "* src/modules/quote.schema.json: unchanged.",
  ]);
  const config = path.resolve("scripts/schema-tsconfig.json");
  const sources = findSchemaSources(path.resolve("src"));
  expect(sources).toHaveLength(13);
  for (const source of sources) {
    expect(generateSchema(source, config)).toBe(
      readFileSync(source.replace(/\.ts$/, ".schema.json"), "utf8"),
    );
  }
}, 120000);

test("explicit schema hints summarize extra files and preserve the command arguments", () => {
  const f = fixture();
  try {
    const run = (...args: string[]) => {
      const messages: string[] = [];
      expect(
        runSchemas(flags(args), {
          root: f.root,
          log: (message) => messages.push(message),
        }),
      ).toBe(0);
      return messages.join("\n");
    };
    const file = "src/shared types.ts";
    f.write(
      "shared types.ts",
      "// @yf-schema\nexport interface Data { n: number; }",
    );
    for (const name of ["A", "B", "C", "D"]) {
      f.write(
        `${name}.ts`,
        `// @yf-schema
        import type { Data } from "./shared types.ts";
        export interface ${name} { data: Data; }`,
      );
    }
    expect(run()).not.toContain("--no-dependents");
    const hint = run(file);
    expect(hint).toContain("Also including");
    expect(hint).toContain("and 1 more because the schemas share types.");
    expect(hint).toContain(
      "bun run schema --no-dependents 'src/shared types.ts'",
    );
    expect(run("-v", file)).toContain(path.join("src", "D.ts"));
    expect(run("--no-dependents", file)).toBe("");
    expect(run("--force", file)).toBe("");
    expect(run("src/shared.ts")).toContain("Only files marked @yf-schema");
  } finally {
    f.cleanup();
  }
}, 30000);

async function checkWatch(selection: string[]) {
  const f = fixture();
  // Like quote.ts and options.ts, both the imported type and its consumer
  // own schemas. An edit should reach both in default watch mode.
  f.write(
    "shared.ts",
    "// @yf-schema\nexport interface Shared { value: string; }",
  );
  f.write(
    "other.ts",
    "// @yf-schema\nexport interface Other { keep: boolean; }",
  );
  const shared = path.join(f.root, "src/shared.schema.json");
  const other = path.join(f.root, "src/other.schema.json");
  const child = spawn(
    "bun",
    [path.resolve("scripts/schema-gen.ts"), "--watch", ...selection],
    {
      cwd: f.root,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const exited = once(child, "exit");
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    output += chunk.toString();
  });
  const waitFor = async (condition: () => boolean) => {
    const deadline = Date.now() + 15000;
    while (!condition()) {
      if (child.exitCode !== null || Date.now() > deadline) {
        throw new Error(`watch did not progress: ${output}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };
  try {
    const scanEvents = () =>
      output.split(/\r?\n/).flatMap((line) => {
        if (line === "Schema scan started.") return ["start"];
        if (line === "Schema scan complete; watching.") return ["success"];
        if (line === "Schema generation failed; still watching.") {
          return ["failure"];
        }
        return [];
      });
    await waitFor(() => scanEvents().includes("success"));
    expect(scanEvents()).toEqual(["start", "success"]);
    const hint = "bun run schema --watch --no-dependents";
    if (selection.length) {
      const consumer = selection[0] === "src/example.ts";
      expect(output).toContain(
        `Also watching ${path.join("src", consumer ? "shared.ts" : "example.ts")}`,
      );
      expect(output).toContain(
        consumer
          ? "the requested schema uses its types"
          : "its schema uses types from the requested file",
      );
      expect(output).toContain(`${hint} ${selection[0]}`);
    } else {
      expect(output).not.toContain(hint);
    }
    expect(existsSync(other)).toBe(selection.length === 0);
    const initialSchema = readFileSync(f.schema, "utf8");
    const initialShared = readFileSync(shared, "utf8");
    const otherTime = existsSync(other) ? statSync(other).mtimeMs : undefined;
    expect(
      JSON.parse(initialSchema).definitions.Shared.properties.value.type,
    ).toBe("string");
    f.write("shared.ts", "// @yf-schema\nexport interface Shared {");
    await waitFor(() => scanEvents().includes("failure"));
    expect(scanEvents()).toEqual(["start", "success", "start", "failure"]);
    expect(readFileSync(f.schema, "utf8")).toBe(initialSchema);
    expect(readFileSync(shared, "utf8")).toBe(initialShared);
    expect(output).toContain("src/shared.ts");
    expect(output).toContain("TS1005");
    f.write(
      "shared.ts",
      "// @yf-schema\nexport interface Shared { value: number; final: boolean; }",
    );
    await waitFor(() => scanEvents().length >= 6);
    expect(scanEvents()).toEqual([
      "start",
      "success",
      "start",
      "failure",
      "start",
      "success",
    ]);
    expect(
      JSON.parse(readFileSync(f.schema, "utf8")).definitions.Shared.properties
        .value.type,
    ).toBe("number");
    expect(
      JSON.parse(readFileSync(f.schema, "utf8")).definitions.Shared.properties
        .final.type,
    ).toBe("boolean");
    expect(JSON.parse(readFileSync(shared, "utf8")).definitions.Shared).toEqual(
      JSON.parse(readFileSync(f.schema, "utf8")).definitions.Shared,
    );
    if (otherTime === undefined) expect(existsSync(other)).toBe(false);
    else expect(statSync(other).mtimeMs).toBe(otherTime);
    expect(output.split(hint).length - 1).toBe(selection.length);
    if (selection[0] === "src/shared.ts") {
      const original = readFileSync(
        path.join(f.root, "src/example.ts"),
        "utf8",
      );
      f.write(
        "example.ts",
        "// @yf-schema\nexport interface Example { solo: string; }",
      );
      await waitFor(() => scanEvents().length >= 8);
      expect(output).toContain(
        "once more because it no longer uses the requested types",
      );
      const standalone = readFileSync(f.schema, "utf8");
      expect(JSON.parse(standalone).definitions.Shared).toBeUndefined();
      f.write(
        "example.ts",
        "// @yf-schema\nexport interface Example { solo: number; }",
      );
      await waitFor(() => scanEvents().length >= 10);
      expect(readFileSync(f.schema, "utf8")).toBe(standalone);
      f.write("example.ts", original);
      await waitFor(() => scanEvents().length >= 12);
      expect(output.split(hint)).toHaveLength(3);
      expect(
        JSON.parse(readFileSync(f.schema, "utf8")).definitions.Shared,
      ).toBeDefined();
    }
    child.kill("SIGTERM");
    const [code, signal] = await exited;
    expect(code).toBe(0);
    expect(signal).toBe(null);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL");
    await exited;
    f.cleanup();
  }
}

for (const selection of [[], ["src/shared.ts"], ["src/example.ts"]]) {
  test(
    `real watch (${selection[0] ?? "all"}) recovers after failure and closes on SIGTERM`,
    () => checkWatch(selection),
    30000,
  );
}

test("default scans reject empty inventories and orphan schemas without deleting them", () => {
  const f = fixture();
  try {
    const options = { root: f.root, log: quiet };
    expect(runSchemas(flags(), options)).toBe(0);
    const first = readFileSync(f.schema, "utf8");
    f.write("example.ts", "export interface Example { value: string; }");
    expect(runSchemas(flags(["--check"]), options)).toBe(1);
    expect(runSchemas(flags(), options)).toBe(1);
    expect(readFileSync(f.schema, "utf8")).toBe(first);
    rmSync(path.join(f.root, "src/example.ts"));
    expect(runSchemas(flags(["--check"]), options)).toBe(1);
    rmSync(f.schema);
    expect(runSchemas(flags(["--check"]), options)).toBe(1);
  } finally {
    f.cleanup();
  }
});
