// The root bunfig preloads this before discovery can evaluate a test file.
// Subdirectory invocations miss that config, so runner.ts imports it too.
declare const __YF_TEST_LAUNCHER__: boolean;

if (typeof __YF_TEST_LAUNCHER__ === "undefined" || !__YF_TEST_LAUNCHER__) {
  console.error(`Direct \`bun test\` bypasses this project's test sandbox.
From the repository root, run one of these commands instead.

  bun run test                         Offline library tests
  bun run test:full                    Include tooling and integration tests
  bun run test -- <file>               Run a specific test file
  bun run test:native                  Trusted replay without an OS sandbox

See docs/testing.md for details.`);
  process.exit(1);
}

export {};
