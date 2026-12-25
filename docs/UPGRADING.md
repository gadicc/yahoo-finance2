# MIGRATION GUIDE

This guide lists breaking changes and shows how to update your code.

- [Missing symbols and return types in v5](#missing-symbols-and-return-types-in-v5) (unreleased)
- [Financial statements in v5](#financial-statements-in-v5) (unreleased)
- [Dates and share counts in v5](#dates-and-share-counts-in-v5) (unreleased)
- [Custom clients in v5](#custom-clients-in-v5) (unreleased)
- [Quote summary changes in v5](#quote-summary-changes-in-v5) (unreleased)
- [Next major: Bun development and consumer floor](#next-major-bun-development-and-consumer-floor) (unreleased)
- [From v3 to v4](#from-v3-to-v4) (2026)
- [From v2 to v3](#from-v2-to-v3) (2025)
- [From v1 to v2](#from-v1-to-v2) (2021)

## Missing symbols and return types in v5

`quote("AAPL")` resolves to a single quote or `undefined`. An explicit
`return` option selects an array, map or object even for a single symbol.
Missing symbols are omitted from collections, so check object lookups too.
The runtime behavior is unchanged. TypeScript now checks these cases.

```ts
const quote = await yf.quote("AAPL");
if (quote) console.log(quote.symbol);

const bySymbol = await yf.quote("AAPL", { return: "object" });
console.log(bySymbol.AAPL?.regularMarketPrice);

const options = { return: "map" } as const;
const prices = await yf.quote(["AAPL", "MSFT"], options);
console.log(prices.get("MSFT")?.regularMarketPrice);
```

Keep the return mode literal for precise inference. A variable typed as
`QuoteOptions` can select any mode, so narrow the result before using it.

For a single symbol, `recommendationsBySymbol()` can resolve to `undefined`
when Yahoo returns no matching result. TypeScript now reflects this. Pass an
array of symbols to receive an array, which may be empty.

```ts
const result = await yf.recommendationsBySymbol("BZ=F");
const recommendations = result?.recommendedSymbols ?? [];
```

`quoteCombine()` returns one quote or `undefined` per request. Omit `return`
or use `"array"` for its internal batch. TypeScript now rejects the object
and map modes that already failed at runtime. If you previously passed a
variable typed as `QuoteOptions`, narrow it to `QuoteOptionsWithReturnArray`
or infer the options from a literal.

## Financial statements in v5

For cash flow and combined statements, use `amortizationAmortizationCashFlow`.
The v4 declaration incorrectly capitalized its first letter. The runtime key
is unchanged.

`fundamentalsTimeSeries()` now includes reported zeros, even when every
reported value for a period is zero. This can add rows. Use `value != null`
to check whether a metric was reported and match periods by date.

## Dates and share counts in v5

The [fields listed in the v5 checklist](./next-major.md) on screener results,
option and alternate symbol quotes, and default key statistics now return
JavaScript `Date` objects for dates. This includes `DateInMs` fields such as
`firstTradeDateMilliseconds`. The name describes Yahoo's input units.

```ts
const screen = await yf.screener("day_gainers");
const row = screen.quotes[0];
const createdMs = screen.creationDate.getTime();
const marketSeconds = Math.floor(row.regularMarketTime.getTime() / 1000);
const transferDay = row.exchangeTransferDate?.toISOString().slice(0, 10);
const ipoYear = row.ipoExpectedDate?.getUTCFullYear();
```

Use UTC methods for calendar dates. In v4, `ipoExpectedDate` and
`nameChangeDate` could lose the month and day during numeric conversion.

`sharesShortPriorMonth` now gives the **number of shares** directly.
Use `sharesShortPreviousMonthDate` for the associated reporting date.

```ts
const { defaultKeyStatistics: stats } = await yf.quoteSummary("AAPL", {
  modules: ["defaultKeyStatistics"],
});
const shares = stats?.sharesShortPriorMonth;
const reported = stats?.sharesShortPreviousMonthDate?.toISOString();
const split = stats?.lastSplitDate?.toISOString();
```

## Custom clients in v5

Each call to `createYahooFinance()` returns a distinct class. Previously, a
later call could replace methods on existing clients, including the default
client, and change the defaults for future instances. Register all the modules
you use together and reuse the returned class wherever you need the same
constructor identity.

```ts
import createYahooFinance, {
  YahooFinance as Base,
} from "yahoo-finance2/createYahooFinance";
import quote from "yahoo-finance2/modules/quote";
import search from "yahoo-finance2/modules/search";

const Client = createYahooFinance({ modules: { quote, search } });
const yf = new Client();
console.log(yf instanceof Client, yf instanceof Base); // true true
```

An instance no longer passes `instanceof` against a different factory's class.
Use `Base` to recognize clients across factories. The default import from
`yahoo-finance2` still includes all built-in modules.

If you register `historical` by itself, it uses the built-in chart
implementation internally. Register `chart` too if you want to call it directly
or override it.

## Quote summary changes in v5

### Cryptocurrency hash rates

`assetProfile.netHashesPerSecond` now returns the same decimal string as
`summaryProfile.netHashesPerSecond`. Parsing this value as a JavaScript
number can lose digits. Keep the string for display or convert integer
strings to `bigint` for exact arithmetic.

```ts
const { assetProfile } = await yf.quoteSummary("BTC-USD", {
  modules: ["assetProfile"],
});
const rate = assetProfile?.netHashesPerSecond;
if (rate !== undefined) console.log(BigInt(rate));
```

### Sector weightings

`topHoldings.sectorWeightings` now returns one object keyed by sector.
Replace an array search with a property lookup. A weight of zero remains
`0`, a missing sector returns `undefined`, and an empty list becomes `{}`.
`bondRatings` remains an array.

```ts
const { topHoldings } = await yf.quoteSummary("QQQ", {
  modules: ["topHoldings"],
});
// v4: topHoldings?.sectorWeightings.find(row => "technology" in row)?.technology
const technology = topHoldings?.sectorWeightings.technology;
const sectors = Object.entries(topHoldings?.sectorWeightings ?? {});
```

### Formatting numbers

Remove `formatted: true` from `quoteSummary()` calls. It now raises
`InvalidOptionsError` before the request, even with `validateOptions: false`.
Explicit `formatted: false` still works but is deprecated. Format numbers for
display after retrieving them so you keep the original values for calculations.

```ts
const { price } = await yf.quoteSummary("AMZN");
if (price?.marketCap != null) {
  const compact = new Intl.NumberFormat("en-US", { notation: "compact" });
  console.log(compact.format(price.marketCap));
}
```

### Financial statements

Yahoo still returns some data for six deprecated `quoteSummary()` modules, but
fields can be missing or contain placeholder zeros. Use
`fundamentalsTimeSeries()` for detailed statements. It returns an array of
periods. Choose `type: "annual"` for the first column or `type: "quarterly"` for
the second.

| Annual module              | Quarterly module                    | `fundamentalsTimeSeries` module |
| -------------------------- | ----------------------------------- | ------------------------------- |
| `balanceSheetHistory`      | `balanceSheetHistoryQuarterly`      | `"balance-sheet"`               |
| `cashflowStatementHistory` | `cashflowStatementHistoryQuarterly` | `"cash-flow"`                   |
| `incomeStatementHistory`   | `incomeStatementHistoryQuarterly`   | `"financials"`                  |

```ts
const rows = await yf.fundamentalsTimeSeries("AAPL", {
  period1: "2022-01-01",
  module: "balance-sheet",
  type: "annual",
});
```

Explicitly requesting any of the six modules warns once per client. To silence
this warning, use
`new YahooFinance({ suppressNotices: ["quoteSummaryFinancialStatements"] })`.
Requesting `modules: "all"` remains quiet.

## Next major: Bun development and consumer floor

The next major requires **Bun >=1.4.3** for Bun consumers. Upgrade older Bun
installations before using it. Node >=22.0.0 and Deno >=2.0.0 remain supported;
JSR publication and the library's 28 public export keys are retained. Minimums
apply to operating systems supported by the corresponding upstream runtime.

The constructor retains its warning-only version check; this does not make an
older runtime supported. Node and explicit Bun CLI/MCP execution remain available.
Runtime support and actual platform evidence are recorded in the
[runtime policy](./platforms.md).

Contributors use pinned Bun 1.5.0 and Node 24.21.0 with the root private
`package.json` and frozen `bun.lock`. Deno is confined to the isolated publisher;
do not run the historical Deno development commands in the current checkout.
See [contributor setup](../CONTRIBUTING.md) and
[release guidance](./RELEASING.md) for the new build and publisher order.

JSR's isolated publish manifest uses exact runtime dependency pins derived from
the authoritative root Bun graph. The generated npm package retains its existing
caret dependency constraints. These are intentional packaging policies; exact
pins in a private consumer verification graph do not narrow npm's published
ranges. See the [publisher contract](../scripts/publisher/README.md) for source
and installed-consumer verification and its limits.

### MCP HTTP authority and routing

HTTP Host checks require one valid authority, with bracketed IPv6 where needed
and an optional numeric port from 0 to 65535. Comma lists, malformed bracket
suffixes, userinfo/path/query text and duplicate Node Host fields return the fixed
403 JSON-RPC error. Reverse proxies must send one valid Host authority. Case is
ignored; alternate numeric spellings do not gain localhost access through URL
normalization. Node routing uses a fixed base independent of Host; malformed
request targets return a fixed 400 error.

`allowedHosts: []` still disables Host checks. Empty/missing `allowedOrigins`
leaves Origin unchecked; absent Origin is allowed even with a list. Non-local
executable binding still requires a token or the explicit unsafe opt-out.

### Scoped executable diagnostics

On Node 22.0 through 22.11, importing the npm ESM package or starting the CLI
can print an `ExperimentalWarning` about JSON modules to stderr. The command
can still succeed. Use Node 22.12 or later if you need quiet stderr.

Cookie preparation/load/close failures and synchronous cookie-parser warnings
use fixed diagnostics. MCP unknown-option errors omit the supplied assignment,
configured startup tokens are redacted and HTTP listen failures use a fixed
message. Scripts parsing the former text should use documented exit statuses and
fixed diagnostics. General CLI parse/module errors and HTTP protocol errors may
still carry ordinary details; this is not blanket error redaction.

### Cookie hardlinks and trusted HOME

CLI/MCP refuse known multiply linked cookie files, symlinks and nonregular files
before chmod or path-based store construction. Use a regular private cookie file
in user-controlled HOME. Existing content is preserved; new files are created
exclusively with mode 0600 on POSIX. Only known unsupported Windows chmod errors
are best effort; mode bits do not establish private Windows ACLs. The third-party
store later reopens the pathname, so these checks are not race-free protection
for attacker-controlled HOME or descriptor-only persistence.

### Runtime detection and version checks

Version checks require complete major.minor.patch and honor SemVer prerelease
ordering, optional `v` and build metadata; missing/malformed versions fail.
Workers host evidence takes precedence over Node compatibility globals.
Incidental Bun/Deno objects cannot override a mismatching Node host, and throwing
optional getters act as unavailable APIs. Terminal behavior uses the selected
host's API. Detection remains a heuristic over mutable globals. The constructor
continues to warn on unsupported runtimes. The new Bun minimum is 1.4.3.
See [runtime security](runtime-security.md) and
[platform qualifications](platforms.md).

<a name="from-v3-to-v4"></a>

## Upgrading from v3 to v4 (2026)

Version 4 requires Node.js 22 or newer. Node.js 20 reached end-of-life on
2026-04-30 and is no longer supported. Upgrade your Node.js runtime before
installing yahoo-finance2 v4.

There are no other breaking API changes in this release.

<a name="from-v2-to-v3"></a>

## Upgrading from v2 to v3 (2025)

**v3 is now official and published with the @latest tag**, to upgrade:

```bash
$ npm install yahoo-finance2@latest
```

Despite the major version change, and significant changes under-the-hood, most
of the library retains a familiar API.

The most impactful change is how to initialize the library, as explained by this
diff:

```diff
- import yahooFinance from "yahoo-finance2";
- yahooFinance.setGlobalConfig(options); // optional
- yahooFinance.suppressNotices["yahooSurvey"]; // optional

+ import YahooFinance from "yahoo-finance2";
+ const yahooFinance = new YahooFinance({
+   ...options, // optional
+   suppressNotices: ["yahooSurvey"], // optional
+ });
```

i.e., the default import is now a `YahooFinance` class which needs to be
instantiated before use with `new YahooFinance()`.

Other notable changes:

- `dailyGainers` and `dailyLosers` were removed. Please use the `screener()` API
  instead, with e.g.
  `yahooFinance.screener({ scrIds: "day_gainers", count: 5 })`, or
  `"day_losers"`, etc. More info in the docs.

- **Running directly in the browser** is no longer supported. You should perform
  the request to Yahoo Finance from a server / serverless / edge environment and
  send that data on to the client. Works great with React Server Components,
  `trpc`, etc.

- Not specific to v3, but sometime back, Yahoo moved a lot of financial data
  from `quoteSummary` to
  [`fundamentalsTimeSeries`](https://jsr.io/@gadicc/yahoo-finance2/doc/modules/fundamentalsTimeSeries).
  The old `quoteSummary` modules `balanceSheetHistory`,
  `cashflowStatementHistory` and `incomeStatementHistory` return very little
  data now.

- **If we missed anything out, please let us know!** Just open an issue.

<a name="dev"></a>

**Development**:

There were significant changes to the development environment, please see the
[CONTRIBUTING.md](../CONTRIBUTING.md) file for more details.

Additionally, the repository was renamed `node-yahoo-finance2` to
`yahoo-finance2`, and the branches `master` and `devel` were renamed to `main`
and `dev`, respectively. To update your local git:

```bash
# or for HTTPS: git remote set-url origin https://github.com/gadicc/yahoo-finance2.git
git remote set-url origin git@github.com:gadicc/yahoo-finance2.git
# or for forks: git remote set-url upstream git@github.com:gadicc/yahoo-finance2.git

git branch -m devel dev
git branch -m master main
git fetch origin
git branch -u origin/dev dev
git branch -u origin/main main
git remote set-head origin -a
```

<a name="from-v1-to-v2"></a>

## Upgrading from yahoo-finance v1 to v2 (2021)

Table of Contents

1. [General](#general)
2. [historical()](#historical)
3. [quote()](#quote)

<a name="general"></a>

## General

1. **symbol**: The most common change is that in v1, we accepted a `symbol` key
   in the `options` dictionary. In v2, the `symbol` is usually the first
   _parameter_ to the function call. This is a lot more comfortable, as most
   APIs take a single, required symbol or query parameter, and `options` are
   usually optional. See the examples below.

1. **validation** and **typescript**: we go to much greater lengths to ensure
   that the data you get is consistent, even though Yahoo often change their
   API. If you use the optional typescript, you get a lot of help and hints as
   to what the query result will look like. See the
   [validation docs](./validation.md) for further info.

<a name="quote"></a>

## quote()

**NB: v1's `quote()` relates to v2's `quoteSummary()`**. This was an unfortunate
lack of foresight on our part in v1 without releasing Yahoo's API had an
entirely different `quote` API too. In v2, we align exactly with Yahoo's API
naming.

The function signature has changed slightly, to remain consistent with the rest
of the library.

```js
// V1 took a single OPTIONS object as the only paramater
// The API was called "quote" (in v2, it's "quoteSummary")
yahooFinanceV1.quote({ symbol, modules });
{
  // Depends on modules argument:
  price: { /* ... */ },
  summaryDetail: { /* ... */ },
}

// V2 takes SYMBOL as 1st parameter, OPTIONS as 2nd.
// The API is called "quoteSummary" (in v1, it's "quote")
yahooFinanceV2.quoteSummary(symbol, { modules });
{
  // The output should otherwise be identical.
  // Please open an issue if you find any edge-cases.
}
```

**Query**

| Attribute | v1                       | v2+                              |
| --------- | ------------------------ | -------------------------------- |
| `symbol`  | As a `{ symbol }` option | First argument to quoteSummary() |
| `modules` | Remains the same         | Remains the same                 |

Note: v1 could also accept a `symbols` key (note the "s" at the end for plural).
In v2 we accept a single symbol only, which more closely aligns to a single
network request being made.

**Results**

| Attribute | v1                          | v2+                         |
| --------- | --------------------------- | --------------------------- |
| `symbol`  | Was included in each result | Not included in each result |

<a name="historical"></a>

## historical()

The function signature has changed slightly, to remain consistent with the rest
of the library.

```js
// V1 took a single OPTIONS object as the only paramater
yahooFinanceV1.historical({ symbol, from, to });
[
  {
    date,
    open,
    high,
    low,
    close,
    adjClose,
    volume,
    symbol, // was included
  },
  // ...
];

// V2 takes SYMBOL as 1st parameter, OPTIONS as 2nd.
yahooFinanceV2.historical(symbol, { period1 });
[
  {
    date,
    open,
    high,
    low,
    close,
    adjClose,
    volume,
    // symbol NOT included
  },
  // ...
];
```

**Query**

| Attribute | v1                       | v2+                                                                                            |
| --------- | ------------------------ | ---------------------------------------------------------------------------------------------- |
| `symbol`  | As a `{ symbol }` option | First argument to historical()                                                                 |
| `fields`  | `{ from, to }`           | `{ period1, period2 }`. Period2 defaults to now().                                             |
| dates     | "YYYY-MM-dd"             | JS Date object, or any format `new Date()` understands , so "YYYY-MM-dd" still works fine too. |

**Results**

| Attribute | v1                          | v2+                         |
| --------- | --------------------------- | --------------------------- |
| `symbol`  | Was included in each result | Not included in each result |
