# Agent Notes

This file applies to the whole repository. For fuller contributor guidance, read
[CONTRIBUTING.md](./CONTRIBUTING.md); this file repeats the essentials agents
are most likely to need during edits.

## Project Context

- Preserve JSR distribution and Deno >=2 consumer compatibility. This migration
  branch uses Bun/Node development tooling; npm output remains generated.
- Source code lives under `src/`. Tests usually sit beside the module they cover
  and use fixtures from `tests/fixtures/http`.
- The `npm/` directory is generated package output. Prefer editing source files
  under `src/` and regenerate npm output only when the task explicitly calls for
  it.
- The default development branch is `dev`.

## Bun migration branch

On `codex/bun-migration`, use
[tests/migration/REPORT.md](./tests/migration/REPORT.md) as the staged migration
tracker and source of acceptance counts, evidence, dependencies and next steps.
The Bun experiment is complete; its adapters and existing Deno contributor
commands below are transitional, not production readiness. Keep the tracker
current as work lands. Use GPT-6.1 Sol High for orchestration, planning and
substantive implementation; Medium (or appropriate Terra/Luna) for bounded
mechanical work; xhigh implementation only for unusually difficult debugging,
tangled architecture or when High is demonstrably struggling. As an explicit
review exception, obtain independent GPT-6.1 Sol xhigh review for each
meaningful step and GPT-6 Astra xhigh adversarial review for important
milestones/final readiness, seeking hidden defects, missed requirements, edge
cases, regressions, security issues and test gaps. Resolve findings and commit
meaningful isolated steps using the commit policy below. Do not change global
model settings or schedule future work as part of this branch policy.

The branch retains JSR publication and Deno >=2 consumers. Do not invoke a Deno
binary for development, tests, builds, formatting or linting. A Deno binary may
be used only by the isolated publishing step. Unported development tools must
be migrated before use; historical Deno commands below are reference only.

## Commands

On `codex/bun-migration`, first follow the
[branch bootstrap](./CONTRIBUTING.md#bun-migration-branch-bootstrap): select Bun
1.4.3 on `PATH`, run `bun run check:toolchain`, then
`bun install --frozen-lockfile`. `bun.lock` owns the root JavaScript graph;
`deno.lock` retains unported tooling/publisher metadata, and the Workers harness
keeps its independent npm lockfile. Do not reintroduce a competing root lockfile
or execute unported tooling through a Deno development process.

Use the maintained Linux replay commands: `bun run test:replay`,
`bun run test:focused`, `bun run test:serial -- path/to/file.test.ts`,
`bun run test:watch`, and `bun run test:coverage`. The launcher requires
Bubblewrap (`bwrap`), Python 3, `libseccomp.so.2` and namespace support; missing
prerequisites fail closed. It clears inherited capture settings, denies network
and fixture writes for every child, and needs no chmod preparation. Ordinary
tests are replay-only, replacing automatic live capture; explicit recaching is
still a separate command. Direct `bun test` bypasses launcher enforcement.
For trusted library development, explicitly use `bun run test:native`, with
optional focused paths, `--serial`, `--watch` or `--coverage`. This portable
scope forces cache replay with a read-only FMC store and checks fixture bytes;
it provides no OS network/filesystem sandbox. It never replaces a failed strict
run automatically. See [native replay](./tests/migration/NATIVE-REPLAY.md) for
its disclosed omissions and platform limits, and the
[maintained command policy](./tests/migration/TESTING.md) for strict discovery,
filters, timeouts/signals and watch behavior. Native macOS/Windows execution
still requires the OS matrix proof.

Use `bun run typecheck`, `bun run typecheck:incremental`, and
`bun run typecheck:negative` for the maintained checker and overload control;
see [the typechecking policy](./tests/migration/TYPECHECKING.md). No Deno or
Node selection is required. Historical Python drivers and experiment configs
require the corresponding experiment checkout and dependency graph; they are
not maintained branch commands.
Installation is separate from offline testing. Upgrade Bun only through a
reviewed exact-pin change using the bootstrap policy.

Generate `@yf-schema` outputs with `bun run schema`; use `bun run schema:check`
for the no-write stale gate. Explicit roots and `--watch` are documented in
[the schema policy](./tests/migration/SCHEMAS.md). Biome adoption remains open;
use existing Bun/Node checks and manual style review until then.

Build generated npm artifacts with `bun run build:npm`; optionally pass
`--out-dir /absolute/new-or-empty-directory` outside the checkout and
`--version VERSION`. The parent directory must exist. The default `npm/`
output requires this builder's ownership marker before replacing nonempty
output; move unmarked old dnt output aside explicitly. See the
[package build contract](./tests/migration/PACKAGING.md) for guarded proofs and
release handoff. Shipped executables require Node >=22.0.0 via their Node
shebang; explicit Bun execution is also verified. Release preparation remains
unported (J02/J04); do not run the old preparation against this output.

The following Deno commands are legacy `dev`-branch reference only. Do not run
them on `codex/bun-migration`, including the formatter/linter and old build,
recache or capture commands. Port the relevant command first:

- Run the full test suite with `deno task test`.
- Run `deno task test:replay` for a cache-only baseline that fails on missing
  fixtures and denies live network requests and fixture writes.
- Run `FETCH_DEVEL=recache deno task test:recache` for a paced live batch after
  an automatic replay-only baseline. It aborts on 429 without rolling back
  earlier captures; generic getCrumb behavior tests remain replay-only.
- Run a targeted test with `deno task test path/to/file.test.ts`.
- Run serial tests with `deno task test:serial path/to/file.test.ts` when
  debugging or limiting live Yahoo request concurrency.
- Run schema generation with `deno task schema` after changing exported
  interfaces marked with `@yf-schema`.
- Use `deno fmt` and `deno lint` for formatting and linting.
- Build npm output with `deno task build:npm` when generated npm artifacts are
  required.

## Testing And Fixtures

On the migration branch, ordinary Bun tests always replay and clear inherited
capture controls. The `FETCH_DEVEL` behavior below describes legacy explicit
capture tooling; it does not enable live requests in the maintained launcher.

- Tests use `fetch-mock-cache` and cached HTTP fixtures for repeatability.
- New module tests should call `setupCache()` from `tests/common.ts` when they
  touch Yahoo HTTP responses.
- `FETCH_DEVEL=nocache` forces live network tests without cache.
- `FETCH_DEVEL=recache` updates cache for failing tests. Be careful with fixture
  churn, and do not recache files ending in `.static.json` or `.fake.json`.
- Before committing recached fixtures, inspect their HTTP status and payload. Do
  not commit transient failures such as rate limits, consent interstitials,
  timeouts, or upstream 5xx responses as replacements for successful fixtures.

## Schema And Validation

- Result interfaces describe normalized consumer values. Calendar dates and
  second timestamps use `Date`; numeric millisecond timestamps use `DateInMs`. A
  raw ISO string in a fixture is not a reason to declare an output `string`.
  Follow
  [Dates in result interfaces](./CONTRIBUTING.md#dates-in-result-interfaces).
  Reuse shared coercion coverage for ordinary date fields. Add dedicated tests
  for uncovered formats, units, or module-specific transformations; conversion
  assertions should check both returned types and exact values.
- The shared date checker enforces `*Date` declarations and exact documented
  exceptions during schema generation and trusted repair verification. Do not
  copy temporary legacy exceptions into new fields. Before preparing any major
  release, review [the next-major checklist](./docs/next-major.md) and its
  milestone issue; published contract corrections are intentionally deferred.
- TypeScript interfaces in module files are the source of truth for runtime
  validation schemas.
- If a module file has `@yf-schema`, keep the generated `.schema.json` file in
  sync with `bun run schema` on the migration branch.
- Prefer updating typed interfaces and validation schemas together with focused
  tests that cover the Yahoo response shape involved.
- When Yahoo adds a response field, model it as required first. Make it optional
  only when other cached valid responses demonstrate that the field is absent,
  and add descriptive JSDoc when its meaning is clear. Do not guess semantics.

### Repairing failures after recaching

- Inspect failures and fixture HTTP status/payload before editing interfaces.
  Separate response-shape drift from HTTP/API errors, changed assertions, and
  runtime behavior issues. Do not loosen types to accommodate an error response.
- Keep types tight: use concrete types and observed literal unions. Add `?` only
  with successful fixture evidence of omission in the same response shape;
  distinguish omission from `null`, empty objects, and empty arrays. Check
  older, static, and fake fixtures as well as the newly recached fixtures, and
  record representative filenames in the change description.
- Edit TypeScript interfaces, then regenerate every affected schema **before**
  retrying tests. The generator's timestamp check does not track imported type
  dependencies. Explicit file arguments force regeneration, e.g.
  `bun run schema src/modules/quote.ts src/modules/options.ts`; alternatively
  run `bun run schema --force` to regenerate all schemas. Also test consumers
  of shared schemas, such as historical after chart changes.
- Automated fixture repair is limited to interfaces, additions of observed
  strings to existing nongeneric string-literal-union aliases, and generated
  schemas. Alias edits must preserve names, modifiers, all existing literals in
  order (including duplicates), and add only distinct new plain string literals.
  Other alias edits require manual review. If a failure needs runtime code, test
  expectations, or fixture changes, stop that particular repair, report the
  evidence and proposed action to the operator, and await feedback. Continue
  independent type/schema fixes while waiting and check for feedback before
  finishing. Do not disable validation or broaden a type simply to make a test
  pass.
- Replay focused cached tests first, then the full suite. Inspect generated
  schema diffs and final Git status; do not recache again as part of
  verification.

## Editing Guidelines

- Preserve `.ts` extensions for local imports and the retained consumer runtime
  contracts.
- Avoid editing generated directories, dependency directories, coverage output,
  or docs output unless the task explicitly requires it.
- Check `git status` before and after changes, and do not overwrite unrelated
  local work.

## Commit Messages

- Use Conventional Commits with scope, e.g. "fix(quote):". This is important for
  `semantic-release` to publish correct versions.
- The commit body should include a concise summary of motivation and changes.
- Always end with: Co-authored-by: <Assistant> (<model>, reasoning: <high>)
  <<email>> `email` part may be ommitted. The rest is best effort, ask the user
  if not sure. For Codex, ~/.codex/config.toml has top level `model` and
  `model_reasoning_effort`.
