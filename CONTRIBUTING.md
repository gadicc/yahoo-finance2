# Contributing

Target pull requests at `dev`. Use exact Bun 1.5.0 and Node 24.21.0 as the
auxiliary tool host, selected locally on PATH:

```sh
bun run check:toolchain
bun install --frozen-lockfile
```

Keep normal lifecycle hooks. The private root `package.json` and `bun.lock` own
root dependencies; the public npm manifest is generated. Workers retain their
separate npm 10.9.11 graph and lock. Deno >=2 remains a consumer target and may
execute only inside the dedicated isolated publisher. See
[development](docs/development.md) for dependency, compiler, editor and API-doc
policies, and [platforms](docs/platforms.md) for runtime qualifications.

## Local verification

```sh
bun run test:serial -- src/modules/quote.test.ts
bun run test:replay
bun run test:full
bun run test:coverage -- --full --run-timeout 300000
bun run typecheck
bun run typecheck:negative
bun run schema:check
bun run format:check
bun run lint
bun run docs:lint
```

Default replay is the maintained library tier, `src/**/*.test.ts` plus top-level
`tests/*.test.ts`. `--full` adds maintained tooling/integration tests; explicit
focused tooling paths remain supported. `--list` prints either selected tier.
Use `bun run test:watch -- PATH` for iteration. Strict replay needs Linux,
Bubblewrap, Python 3, libseccomp and namespaces and fails closed. Direct
`bun test` stops with advice to use the project launcher. Import test helpers
from `tests/common.ts` or `tests/helpers/runner.ts` so the check also runs in
subdirectories. Read [testing](docs/testing.md) for guards,
filter/timeout/coverage semantics and the explicit trusted native option for
Linux/macOS/Windows. [CI](docs/ci.md) owns complete validation and upload policy.

## Fixtures, schemas and documentation

New Yahoo-response tests call `setupCache()` from `tests/common.ts`. Missing
fixtures fail without live fallback. Preserve fixture bytes/modes unless live
capture is explicitly authorized. Do not delete fixtures or set nocache to refresh
ordinary tests. Follow [fixture capture](docs/fixture-capture.md) for separately
authorized brokered capture, HTTP/payload review and required replay baseline.

Keep concrete types and observed literal unions. Model new fields as required
first; optionality needs successful fixture evidence of omission in the same
shape. Distinguish missing values from null, empty objects and arrays. Add factual
JSDoc without guessing semantics. [Schema repair](docs/schema-repair.md) describes
the restricted automatic repair policy and independent docs/types/replay gates.

After interface changes, generate affected schemas from current imported types:

```sh
bun run schema src/modules/quote.ts
bun run test:serial -- src/modules/quote.test.ts src/modules/options.test.ts
```

This includes options because it uses the quote type. Explicit paths also
refresh stale upstream schemas. Use `--no-deps` to limit outputs to listed files.
Plain `bun run schema` regenerates all schemas in memory. Only changed or
missing files are written, even with `--force`. The same rules apply in watch mode.
Regenerate before retesting, inspect generated diffs, then run the complete gate.
Never recache as verification. API docs use `bun run docs:gen`, `docs:lint` and
`docs:watch`; `docs:open` explicitly invokes a platform opener. New diagnostics
fail; do not rewrite warning baselines automatically. See
[development](docs/development.md#api-documentation).

### Dates in result interfaces

Result interfaces describe **normalized values returned to consumers**, which
can differ from Yahoo's JSON representation. Model calendar dates and timestamps
as `Date`, even when a successful fixture contains a `YYYY-MM-DD`/ISO string, a
Unix timestamp in seconds, or a numeric `{ raw, fmt }` wrapper. For numeric
timestamps in milliseconds, use the existing `DateInMs` alias imported from
`src/lib/commonTypes.ts`; ordinary `Date` coercion treats numbers as seconds.
Compare equivalent fields in other modules before adding a new declaration.

Schema generation emits the date-time marker that activates runtime conversion.
Regenerate every affected schema after changing a declaration. Do not introduce
a separate converter when the existing coercion handles the observed format.
Preserve evidence-backed optionality and nullability. Ordinary date-field
declarations rely on the date checker, schema synchronization, and shared
coercion tests; they do not each need a dedicated module test. Add targeted
tests for new formats, ambiguous units, or module-specific transformations that
existing coverage does not exercise. When testing conversion behavior, assert
the returned Date instance **and its exact value**: successful validation alone
can miss a date string incorrectly coerced to a number.

The shared [date contract checker](./scripts/date-contracts.ts) runs before
schema generation and in trusted
automatic repair verification. Properties ending in `Date` must be date-valued,
including arrays, local date aliases, and nullable/optional dates. Exceptions
are exact file/interface/property/type entries in trusted tooling, with reasons:
`semantic` exceptions cover values such as `currentQuarterEstimateDate: "2Q"`,
which is a quarter label; `next-major` entries freeze known published mistakes
until their migration. New raw date declarations must not copy those mistakes.
Changing an exception's recorded type or removing its field fails the check
until its entry is explicitly reviewed and updated/removed. Candidate comments
cannot grant exceptions. Lowercase chart labels/years and user-input date unions
are outside the suffix rule.

Changing a published primitive/Date contract normally requires a major release,
even when correcting an original mistake. Review the
[next-major checklist](./docs/next-major.md) when preparing a major release.

## Builds and changes

`bun run build:npm` creates generated `npm/`. Custom output must be a new/empty
external directory with an existing canonical parent. Read
[packaging](docs/packaging.md) for ownership, staging, declaration and real
installed-consumer checks. [Runtime security](docs/runtime-security.md) records
CLI/MCP, cookies, native replay and trusted-tool limits. CLI data commands contact
Yahoo and are not offline verification.

Preserve explicit `.ts` local imports. Use Bun for maintained JS/TS/JSON/JSONC.
Markdown and YAML need manual review. Avoid unsafe fixes, generated output and
unrelated local work. A new module needs concrete interfaces/schema, cached or
synthetic tests, public exports and factual API/README documentation.

Use scoped [Conventional Commits](https://www.conventionalcommits.org/) with
motivation; agents retain the [required footer](AGENTS.md#commit-messages).
Release-tooling changes need `node scripts/check-release-notes.mjs`. Follow
[release guidance](docs/RELEASING.md), [workflow policy](docs/workflow-policy.md)
and the [publisher contract](scripts/publisher/README.md); authentication,
publication, tags and release writes require separate authorization.
A semantic-release dry-run skips prepare and may still check authentication.
The [migration follow-up](docs/bun-migration.md) records current readiness;
archived benchmark timings do not describe the current complete suite.
