import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

// Load the configured plugins so the same parser, preset and writer run as in CI.
// Only generate notes. No verification, credentials, Git writes or publication.
const require = createRequire(import.meta.url);
const semanticRoot = dirname(require.resolve("semantic-release"));
const { default: getConfig } = await import(
  pathToFileURL(join(semanticRoot, "lib/get-config.js")).href
);
const logger = {
  scope: () => logger,
  log() {},
  success() {},
  error() {},
  warn() {},
};
const context = { cwd: process.cwd(), env: {}, logger };
const { options, plugins } = await getConfig(context, {});
const notes = await plugins.generateNotes({
  ...context,
  options,
  commits: [
    { hash: "1111111", message: "feat(api): add a feature" },
    { hash: "2222222", message: "fix(quote): repair a bug" },
    {
      hash: "3333333",
      message:
        "feat(tooling)!: change runtime\n\nBREAKING CHANGE: Update the runtime.\nSee the migration guide.\n\nCo-authored-by: Example",
    },
  ],
  lastRelease: { gitTag: "v1.0.0" },
  nextRelease: { version: "2.0.0", gitTag: "v2.0.0" },
});

assert.match(notes, /Update the runtime\.\s+See the migration guide\./);
assert.doesNotMatch(notes, /Co-authored-by:/);
assert.match(notes, /^### Features$/m);
assert.match(notes, /^### Bug Fixes$/m);
assert.match(notes, /add a feature/);
assert.match(notes, /repair a bug/);

console.log("semantic-release generated feature and bug-fix notes");
