import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import * as ts from "typescript";
import { projectIt as test } from "../tests/helpers/runner.ts";
import { expect } from "../tests/helpers/assertions.ts";
import {
  buildNpm,
  compilerHost,
  parseBuildArgs,
  repository,
  rewriteModules,
  validateOutput,
} from "./build_npm.ts";

function temporary() {
  return realpathSync(mkdtempSync(path.join(tmpdir(), "yf-package-test-")));
}

function files(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) =>
      entry.isDirectory()
        ? files(path.join(root, entry.name))
        : [path.join(root, entry.name)],
    );
}

function digest(root: string) {
  return files(root).map((file) => [
    path.relative(root, file),
    statSync(file).mode & 0o777,
    createHash("sha256").update(readFileSync(file)).digest("hex"),
  ]);
}

test("npm build rejects unsafe destinations before touching their contents", () => {
  const scratch = temporary();
  const root = path.join(scratch, "repository");
  mkdirSync(path.join(root, "tests/fixtures/http"), { recursive: true });
  const sentinel = path.join(root, "tests/fixtures/http/keep.json");
  writeFileSync(sentinel, "keep");
  try {
    for (const destination of [
      root,
      path.join(root, "tests"),
      path.join(root, "tests/fixtures/http"),
      scratch,
    ]) {
      expect(() => validateOutput(destination, root)).toThrow();
    }
    const output = path.join(root, "npm");
    mkdirSync(output);
    writeFileSync(path.join(output, "user-owned.txt"), "preserve");
    expect(() => validateOutput(output, root)).toThrow("unrecognized");
    expect(readFileSync(path.join(output, "user-owned.txt"), "utf8")).toBe(
      "preserve",
    );
    symlinkSync(
      path.join(root, "tests/fixtures/http"),
      path.join(scratch, "alias"),
    );
    expect(() => validateOutput(path.join(scratch, "alias"), root)).toThrow(
      "symlink",
    );
    expect(() => validateOutput(path.join(scratch, "alias/new"), root)).toThrow(
      "symlink",
    );
    symlinkSync(path.join(scratch, "missing"), path.join(scratch, "dangling"));
    expect(() => validateOutput(path.join(scratch, "dangling"), root)).toThrow(
      "symlink",
    );
    const custom = path.join(scratch, "custom");
    mkdirSync(custom);
    writeFileSync(path.join(custom, "important"), "preserve");
    expect(() => validateOutput(custom, root)).toThrow("new or empty");
    expect(readFileSync(sentinel, "utf8")).toBe("keep");
    expect(parseBuildArgs(["--out-dir", custom, "--version", "1.2.3"])).toEqual(
      { outDir: custom, version: "1.2.3" },
    );
    expect(() => parseBuildArgs(["--out-dir"])).toThrow("Missing");
    expect(() =>
      parseBuildArgs(["--version", "1.2.3", "--version", "2.0.0"]),
    ).toThrow("Duplicate");
    expect(() => parseBuildArgs(["--unknown"])).toThrow("Unknown");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("npm import rewriting covers JS and declaration references while preserving plain strings", () => {
  const input = `import data from "./data.json" with { type: "json" };
import schema from "../modules/quote.schema.json" with { type: "json" };
export const schemaPath = "./leave.schema.json";
import type { A } from "./a.ts";
export { A } from "./a.ts";
export type B = import("../b.ts").B;
export type C = typeof import("../c.ts");
export const lazy = () => import("./lazy.ts");
export const text = "./leave.ts";`;
  const source = ts.createSourceFile(
    path.join(repository, "src/other/example.ts"),
    input,
    ts.ScriptTarget.Latest,
    true,
  );
  for (const commonJS of [false, true]) {
    const result = ts.transform(source, [rewriteModules(commonJS)]);
    try {
      const text = ts.createPrinter().printFile(result.transformed[0]);
      for (const specifier of ["./a.js", "../b.js", "../c.js", "./lazy.js"])
        expect(text).toContain(specifier);
      expect(text).toContain('"./leave.ts"');
      expect(text).toContain('"./leave.schema.json"');
      expect(text).toContain('from "./data.json"');
      expect(text).toContain(
        commonJS
          ? 'from "../../../esm/src/modules/quote.schema.json"'
          : 'from "../modules/quote.schema.json"',
      );
      expect(text.includes('with { type: "json" }')).toBe(!commonJS);
    } finally {
      result.dispose();
    }
  }
});

test("SDK declaration adaptation leaves runtime, unrelated imports and arbitrary strings unchanged", () => {
  const input = `import type { McpServer as Type } from "@modelcontextprotocol/sdk/server/mcp";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types";
import { McpServer as Runtime } from "@modelcontextprotocol/sdk/server/mcp";
import type { Client } from "@modelcontextprotocol/sdk/client/index";
export const text = "@modelcontextprotocol/sdk/server/mcp";`;
  for (const commonJS of [false, true])
    for (const declarations of [false, true]) {
      const source = ts.createSourceFile(
        "contract.ts",
        input,
        ts.ScriptTarget.Latest,
        true,
      );
      const result = ts.transform(source, [
        rewriteModules(commonJS, declarations),
      ]);
      try {
        const output = ts.createPrinter().printFile(result.transformed[0]);
        const imports = ts
          .preProcessFile(output, true, true)
          .importedFiles.map((item) => item.fileName);
        expect(imports).toEqual([
          `@modelcontextprotocol/sdk/server/mcp${commonJS && declarations ? ".js" : ""}`,
          `@modelcontextprotocol/sdk/types${commonJS && declarations ? ".js" : ""}`,
          "@modelcontextprotocol/sdk/server/mcp",
          "@modelcontextprotocol/sdk/client/index",
        ]);
        expect(output).toContain(
          'text = "@modelcontextprotocol/sdk/server/mcp"',
        );
      } finally {
        result.dispose();
      }
    }
});

test("npm build emits deterministic public artifacts, declarations, schemas and portable bins", () => {
  const scratch = temporary();
  try {
    let first: string;
    let second: string;
    const previousMask = process.umask(0o077);
    try {
      first = buildNpm({
        outDir: path.join(scratch, "first"),
        version: "9.8.7-build.1",
      });
      process.umask(0o002);
      second = buildNpm({
        outDir: path.join(scratch, "second"),
        version: "9.8.7-build.1",
      });
    } finally {
      process.umask(previousMask);
    }
    expect(digest(first)).toEqual(digest(second));
    // A real consumer must share the selected SDK class identity in both module modes.
    symlinkSync(
      path.join(repository, "node_modules"),
      path.join(scratch, "node_modules"),
      "junction",
    );
    for (const [extension, format] of [
      ["mts", "esm"],
      ["cts", "script"],
    ]) {
      const consumer = path.join(scratch, `identity.${extension}`);
      const positive = `import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createYahooFinanceMcpServer } from "./first/${format}/src/mcp/server.js";
const returned = createYahooFinanceMcpServer({ client: {} });
const expected: McpServer = returned;
const reverse: ReturnType<typeof createYahooFinanceMcpServer> = new McpServer({name:"identity",version:"1"});
expected.registerTool("valid", {}, () => ({ content: [] }));
void reverse;`;
      const negativeConsumer = path.join(
        scratch,
        `identity-negative.${extension}`,
      );
      const invalidCall =
        "expected.registerTool(123, {}, () => ({ content: [] }));";
      const negative = `${positive}\n${invalidCall}`;
      writeFileSync(consumer, positive);
      writeFileSync(negativeConsumer, negative);
      for (const skipLibCheck of [false, true]) {
        // One program shares the SDK/declaration closure for independent positive
        // and negative roots. The sole exact diagnostic proves the positive root
        // (both identity assignments and valid string registerTool) stays clean.
        const program = ts.createProgram([consumer, negativeConsumer], {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.NodeNext,
          moduleResolution: ts.ModuleResolutionKind.NodeNext,
          strict: true,
          noEmit: true,
          skipLibCheck,
          types: ["node"],
          typeRoots: [path.join(scratch, "node_modules/@types")],
        });
        const diagnostics = ts.getPreEmitDiagnostics(program);
        expect(diagnostics).toHaveLength(1);
        const diagnostic = diagnostics[0];
        expect(diagnostic.code).toBe(2345);
        expect(diagnostic.file?.fileName).toBe(negativeConsumer);
        expect(diagnostic.start).toBe(negative.indexOf("123", positive.length));
        expect(diagnostic.length).toBe(3);
        expect(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
        ).toContain("number");
      }
    }

    const ownedRoot = path.join(scratch, "owned-repository");
    const ownedOutput = path.join(ownedRoot, "npm");
    mkdirSync(ownedOutput, { recursive: true });
    writeFileSync(
      path.join(ownedOutput, ".yahoo-finance2-build.json"),
      readFileSync(path.join(first, ".yahoo-finance2-build.json")),
    );
    expect(() => validateOutput(ownedOutput, ownedRoot)).not.toThrow();
    writeFileSync(path.join(ownedOutput, "user-file"), "preserve");
    expect(() => validateOutput(ownedOutput, ownedRoot)).toThrow(
      "unrecognized",
    );
    expect(readFileSync(path.join(ownedOutput, "user-file"), "utf8")).toBe(
      "preserve",
    );
    const source = JSON.parse(
      readFileSync(path.join(repository, "deno.json"), "utf8"),
    );
    const pkg = JSON.parse(
      readFileSync(path.join(first, "package.json"), "utf8"),
    );
    expect(Object.keys(pkg.exports)).toEqual(Object.keys(source.exports));
    expect(pkg.engines).toEqual({ node: ">=22.0.0", bun: ">=1.4.3" });
    expect(pkg.dependencies["@types/json-schema"]).toBe("^7.0.15");
    expect(pkg.dependencies["fetch-mock-cache"]).toBeUndefined();
    expect(pkg.devDependencies).toBeUndefined();
    expect(Object.keys(pkg.bin)).toEqual([
      "yahoo-finance2",
      "yahoo-finance",
      "yahoo-finance-mcp",
    ]);
    for (const entry of Object.values(pkg.exports) as Record<
      string,
      { types: string; default: string }
    >[]) {
      for (const condition of ["import", "require"]) {
        expect(Object.keys(entry[condition])).toEqual(["types", "default"]);
        for (const target of Object.values(entry[condition]))
          expect(existsSync(path.join(first, target))).toBe(true);
      }
    }
    const schemas = files(first).filter((file) =>
      file.endsWith(".schema.json"),
    );
    expect(schemas).toHaveLength(13);
    for (const file of schemas) {
      const source = path.relative(path.join(first, "esm"), file);
      expect(source.startsWith("src" + path.sep)).toBe(true);
      expect(
        readFileSync(file).equals(readFileSync(path.join(repository, source))),
      ).toBe(true);
    }
    for (const format of ["esm", "script"]) {
      const referenced = new Set<string>();
      expect(
        JSON.parse(readFileSync(path.join(first, format, "deno.json"), "utf8")),
      ).toEqual({ name: source.name, version: pkg.version });
      for (const file of files(path.join(first, format))) {
        expect(lstatSync(file).isSymbolicLink()).toBe(false);
        if (!file.endsWith(".js") && !file.endsWith(".d.ts")) continue;
        const text = readFileSync(file, "utf8");
        for (const reference of ts.preProcessFile(text, true, true)
          .importedFiles) {
          expect(reference.fileName).not.toMatch(/\.ts$/);
          expect(reference.fileName).not.toMatch(/^(?:jsr:|npm:|@deno\/)/);
          if (reference.fileName.endsWith(".schema.json")) {
            expect(reference.fileName).not.toContain("\\");
            referenced.add(
              path.resolve(path.dirname(file), reference.fileName),
            );
          }
        }
      }
      expect(referenced).toEqual(new Set(schemas));
    }
    for (const file of [...new Set(Object.values(pkg.bin))] as string[]) {
      expect(
        readFileSync(path.join(first, file), "utf8").startsWith(
          "#!/usr/bin/env node\n",
        ),
      ).toBe(true);
      expect(statSync(path.join(first, file)).mode & 0o777).toBe(0o755);
    }
    expect(
      files(first).some(
        (file) =>
          file.includes(".test.") ||
          file.includes("node_modules") ||
          file.includes("fixtures"),
      ),
    ).toBe(false);
    expect(existsSync(path.join(first, "script/bin"))).toBe(false);
    expect(() => buildNpm({ outDir: first })).toThrow("new or empty");
    expect(() =>
      buildNpm({ outDir: path.join(scratch, "invalid"), version: "1.2.3-01" }),
    ).toThrow("semantic version");
    expect(existsSync(path.join(scratch, "invalid"))).toBe(false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 90000);

test("compiler probes treat foreign paths as unavailable and audit actual source closure", () => {
  const scratch = temporary();
  try {
    const foreign = path.join(scratch, "foreign.ts");
    const alias = path.join(scratch, "alias.ts");
    writeFileSync(foreign, "export const FOREIGN_SENTINEL = 1;\n");
    symlinkSync(foreign, alias);
    const options: ts.CompilerOptions = { noLib: true, types: [] };
    const boundary = compilerHost(options);
    for (const file of [foreign, alias]) {
      expect(boundary.host.fileExists(file)).toBe(false);
      expect(boundary.host.readFile(file)).toBeUndefined();
      expect(
        boundary.host.getSourceFile(file, ts.ScriptTarget.Latest),
      ).toBeUndefined();
      expect(boundary.host.realpath?.(file)).toBe(file);
    }
    expect(boundary.host.directoryExists?.(scratch)).toBe(false);
    expect(boundary.host.getDirectories?.(scratch)).toEqual([]);
    expect(
      boundary.host.readDirectory?.(scratch, [".ts"], undefined, ["**/*"]),
    ).toEqual([]);
    const own = path.join(repository, "src/lib/runtime-detect.ts");
    expect(boundary.host.fileExists(own)).toBe(true);
    expect(boundary.host.readFile(own)).toContain("MIN_SUPPORTED_RUNTIMES");
    const ownProgram = ts.createProgram([own], options, boundary.host);
    expect(
      ownProgram.getSourceFiles().some((source) => source.fileName === own),
    ).toBe(true);
    expect(() => boundary.audit(ownProgram)).not.toThrow();
    // Use an actual separately constructed program, rather than a fake file list,
    // to prove a foreign source cannot become an accepted emit input.
    const foreignProgram = ts.createProgram([foreign], options);
    expect(
      foreignProgram
        .getSourceFiles()
        .some((source) => source.fileName === foreign),
    ).toBe(true);
    expect(() => boundary.audit(foreignProgram)).toThrow(
      "outside the repository and dependencies",
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("nested npm checkout uses its independent graph without incorporating competing ancestor inputs", () => {
  const scratch = temporary();
  const clone = path.join(scratch, ".claude/worktrees/review-bun-migration");
  const ancestorSdk = path.join(
    scratch,
    "node_modules/@modelcontextprotocol/sdk",
  );
  const report = path.join(scratch, "compiler-inputs.jsonl");
  try {
    mkdirSync(clone, { recursive: true });
    for (const name of [
      "node_modules",
      "src",
      "bin",
      "skills",
      "deno.json",
      "package.json",
      "README.md",
      "LICENSE",
    ]) {
      cpSync(path.join(repository, name), path.join(clone, name), {
        recursive: true,
        dereference: true,
      });
    }
    expect(lstatSync(path.join(clone, "node_modules")).isSymbolicLink()).toBe(
      false,
    );
    expect(realpathSync(path.join(clone, "node_modules/typescript"))).toBe(
      path.join(clone, "node_modules/typescript"),
    );
    mkdirSync(ancestorSdk, { recursive: true });
    writeFileSync(
      path.join(ancestorSdk, "package.json"),
      JSON.stringify({
        name: "@modelcontextprotocol/sdk",
        version: "0.0.0-ANCESTOR_SENTINEL",
        types: "wrong.d.ts",
        exports: { "./*": { types: "./wrong.d.ts", default: "./wrong.js" } },
      }),
    );
    writeFileSync(
      path.join(ancestorSdk, "wrong.d.ts"),
      "export declare const ANCESTOR_SENTINEL: unique symbol;\n",
    );
    writeFileSync(
      path.join(ancestorSdk, "wrong.js"),
      'throw Error("ANCESTOR_SENTINEL");\n',
    );
    mkdirSync(path.join(clone, "scripts"));
    // Observe both actual compiler programs while retaining the full real graph.
    writeFileSync(
      path.join(clone, "scripts/typescript-probe.ts"),
      `
      import * as actual from "../node_modules/typescript/lib/typescript.js";
      import { appendFileSync, realpathSync } from "node:fs";
      export * from "../node_modules/typescript/lib/typescript.js";
      export function createProgram(...args) {
        const program = actual.createProgram(...args);
        appendFileSync(${JSON.stringify(report)}, JSON.stringify({
          module: args[1].module,
          files: program.getSourceFiles().map(file => realpathSync(file.fileName)),
        }) + "\\n");
        return program;
      }
    `,
    );
    writeFileSync(
      path.join(clone, "scripts/build_npm.ts"),
      readFileSync(
        path.join(repository, "scripts/build_npm.ts"),
        "utf8",
      ).replace('from "typescript";', 'from "./typescript-probe.ts";'),
    );
    const result = spawnSync(
      process.execPath,
      [path.join(clone, "scripts/build_npm.ts")],
      {
        cwd: clone,
        encoding: "utf8",
        timeout: 60000,
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    const programs = readFileSync(report, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { module: number; files: string[] });
    expect(programs.map((program) => program.module)).toEqual([
      ts.ModuleKind.ESNext,
      ts.ModuleKind.CommonJS,
    ]);
    for (const program of programs) {
      expect(program.files.length).toBeGreaterThan(0);
      expect(
        program.files.some((file) =>
          file.startsWith(
            path.join(clone, "node_modules/@modelcontextprotocol/sdk") +
              path.sep,
          ),
        ),
      ).toBe(true);
      for (const file of program.files)
        expect(file.startsWith(clone + path.sep), file).toBe(true);
    }
    const output = path.join(clone, "npm");
    const pkg = JSON.parse(
      readFileSync(path.join(output, "package.json"), "utf8"),
    );
    expect(Object.keys(pkg.exports)).toHaveLength(28);
    for (const format of ["esm", "script"]) {
      expect(
        readFileSync(path.join(output, format, "src/mcp/server.d.ts"), "utf8"),
      ).toContain("McpServer");
    }
    for (const file of files(output)) {
      expect(readFileSync(file, "utf8")).not.toContain("ANCESTOR_SENTINEL");
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 90000);

test("compiler inputs reject imported JSON/source/schema links and escapes while preserving prior output", () => {
  const scratch = temporary();
  const clone = path.join(scratch, "project");
  const put = (name: string, text: string) => {
    const file = path.join(clone, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  };
  const metadata = JSON.parse(
    readFileSync(path.join(repository, "deno.json"), "utf8"),
  );
  metadata.exports = { ".": "./src/index.ts" };
  const index =
    'import data from "./payload.json" with { type: "json" }; export default data;';
  const payload = '{"value":"from-project"}';
  const run = () =>
    spawnSync(process.execPath, [path.join(clone, "scripts/build_npm.ts")], {
      cwd: scratch,
      encoding: "utf8",
      timeout: 30000,
    });
  try {
    // This is a tiny compiler fixture, not an installed public-package consumer.
    // Linking the tool graph also verifies the legitimate dependency-link exemption.
    mkdirSync(clone);
    symlinkSync(
      path.join(repository, "node_modules"),
      path.join(clone, "node_modules"),
    );
    put(
      "scripts/build_npm.ts",
      readFileSync(path.join(repository, "scripts/build_npm.ts"), "utf8"),
    );
    for (const name of ["runtime-detect.ts", "runtimeGlobal.ts"])
      put(
        `src/lib/${name}`,
        readFileSync(path.join(repository, "src/lib", name), "utf8"),
      );
    const manifest = JSON.parse(
      readFileSync(path.join(repository, "package.json"), "utf8"),
    );
    // A compatible pin can be newer than the published lower bound.
    manifest.dependencies.zod = "0.4.7";
    metadata.imports.zod = "npm:zod@^0.4.0";
    put("package.json", JSON.stringify(manifest));
    put("deno.json", JSON.stringify(metadata));
    put("src/index.ts", index);
    put("src/payload.json", payload);
    put("src/unused.schema.json", '{"type":"object"}');
    for (const name of ["yahoo-finance", "yahoo-finance-mcp"]) {
      put(
        `bin/${name}.ts`,
        '#!/usr/bin/env node\nimport metadata from "../deno.json" with { type: "json" }; console.log(metadata.version);',
      );
    }
    put("LICENSE", "test license");
    put("README.md", "test readme");
    put("skills/example/SKILL.md", "test skill");
    const built = run();
    expect(built.status).toBe(0);
    expect(built.stderr).toBe("");
    const output = path.join(clone, "npm");
    expect(existsSync(path.join(output, "esm/src/unused.schema.json"))).toBe(
      true,
    );
    expect(existsSync(path.join(output, "script/src/unused.schema.json"))).toBe(
      false,
    );
    for (const format of ["esm", "script"]) {
      expect(existsSync(path.join(output, format, "src/payload.json"))).toBe(
        true,
      );
    }
    const baseline = digest(output);
    const refuses = (message: string) => {
      const result = run();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(message);
      expect(digest(output)).toEqual(baseline);
      expect(
        readdirSync(clone).filter((name) => name.startsWith(".yf-npm-build-")),
      ).toEqual([]);
    };
    manifest.dependencies.zod = "0.5.0";
    put("package.json", JSON.stringify(manifest));
    refuses(
      "Incompatible dependency zod: npm range ^0.4.0 must include root pin 0.5.0",
    );
    manifest.dependencies.zod = "0.4.7";
    manifest.dependencies.unmapped = "1.0.0";
    put("package.json", JSON.stringify(manifest));
    refuses("Incompatible dependency unmapped");
    delete manifest.dependencies.unmapped;
    put("package.json", JSON.stringify(manifest));
    metadata.imports.zod = "npm:zod@*";
    put("deno.json", JSON.stringify(metadata));
    refuses("Incompatible dependency zod");
    metadata.imports.zod = "npm:zod@^0.4.0";
    put("deno.json", JSON.stringify(metadata));
    const types = manifest.devDependencies["@types/json-schema"];
    delete manifest.devDependencies["@types/json-schema"];
    put("package.json", JSON.stringify(manifest));
    refuses("Incompatible dependency @types/json-schema");
    manifest.devDependencies["@types/json-schema"] = types;
    put("package.json", JSON.stringify(manifest));
    const external = path.join(scratch, "external.json");
    writeFileSync(
      external,
      '{"value":"from-project","externalSentinel":"must-not-be-packaged"}',
    );
    unlinkSync(path.join(clone, "src/payload.json"));
    symlinkSync(external, path.join(clone, "src/payload.json"));
    refuses("symlink build input");
    unlinkSync(path.join(clone, "src/payload.json"));
    put("src/payload.json", payload);

    const externalDirectory = path.join(scratch, "external-directory");
    mkdirSync(externalDirectory);
    writeFileSync(path.join(externalDirectory, "payload.json"), payload);
    symlinkSync(externalDirectory, path.join(clone, "src/linked"));
    put(
      "src/index.ts",
      index.replace("./payload.json", "./linked/payload.json"),
    );
    refuses("symlink build input");
    unlinkSync(path.join(clone, "src/linked"));
    put("src/index.ts", index.replace("./payload.json", "../../external.json"));
    refuses("Cannot find module '../../external.json'");
    put("src/index.ts", index);

    // An unimported schema is still a packaged asset; links cannot be silently skipped.
    unlinkSync(path.join(clone, "src/unused.schema.json"));
    symlinkSync(external, path.join(clone, "src/unused.schema.json"));
    refuses("symlink schema input");
    unlinkSync(path.join(clone, "src/unused.schema.json"));
    put("src/unused.schema.json", '{"type":"object"}');

    const externalSource = path.join(scratch, "external.ts");
    writeFileSync(externalSource, "export default 123;");
    unlinkSync(path.join(clone, "src/index.ts"));
    symlinkSync(externalSource, path.join(clone, "src/index.ts"));
    refuses("symlink build input");
    unlinkSync(path.join(clone, "src/index.ts"));
    put("src/index.ts", index);
    metadata.exports = { ".": "../external.ts" };
    put("deno.json", JSON.stringify(metadata));
    refuses("outside the repository");
    metadata.exports = { ".": "./src/index.ts" };
    put("deno.json", JSON.stringify(metadata));
    const externalMetadata = path.join(scratch, "external-deno.json");
    writeFileSync(externalMetadata, JSON.stringify(metadata));
    unlinkSync(path.join(clone, "deno.json"));
    symlinkSync(externalMetadata, path.join(clone, "deno.json"));
    refuses("symlink build input");
    unlinkSync(path.join(clone, "deno.json"));
    const fifo = spawnSync("python3", [
      "-c",
      "import os,sys; os.mkfifo(sys.argv[1])",
      path.join(clone, "deno.json"),
    ]);
    expect(fifo.status).toBe(0);
    refuses("nonregular build input");
    expect(
      JSON.parse(
        readFileSync(path.join(output, "esm/src/payload.json"), "utf8"),
      ),
    ).toEqual({ value: "from-project" });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 60000);
