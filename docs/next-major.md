# Next major release checklist

The v5 date migration is tracked in
[issue #1040](https://github.com/gadicc/yahoo-finance2/issues/1040) on the
[v5.0 milestone](https://github.com/gadicc/yahoo-finance2/milestone/3).
Review [the date contract checker](../scripts/date-contracts.ts) before each
major release for any remaining temporary exceptions.

## Normalize published date contracts

| Interface              | Fields                                                                | v4 type      | v5 type    |
| ---------------------- | --------------------------------------------------------------------- | ------------ | ---------- |
| `ScreenerResultBase`   | `creationDate`, `lastUpdated`                                         | `number`     | `DateInMs` |
| `ScreenerQuote`        | `firstTradeDateMilliseconds`                                          | `number`     | `DateInMs` |
| `ScreenerQuote`        | `postMarketTime`, `regularMarketTime`                                 | `number`     | `Date`     |
| `ScreenerQuote`        | `earningsTimestamp`, `earningsTimestampStart`, `earningsTimestampEnd` | `number`     | `Date`     |
| `ScreenerQuote`        | `dividendDate`, `nameChangeDate`, `ipoExpectedDate`                   | `number`     | `Date`     |
| `ScreenerQuote`        | `exchangeTransferDate`                                                | `string`     | `Date`     |
| `QuoteOption`          | `expireDate`                                                          | `number`     | `Date`     |
| `QuoteAltSymbol`       | `expireIsoDate`                                                       | `string`     | `Date`     |
| `DefaultKeyStatistics` | `lastSplitDate`                                                       | `number`     | `Date`     |
| `DefaultKeyStatistics` | `sharesShortPriorMonth`                                               | `Date`       | `number`   |

The first three fields in the table use milliseconds. Other numeric date
inputs use seconds. In v4, validation turned AAPL's share count `157008120`
into `1974-12-23T05:22:00.000Z` and truncated ISO strings in `nameChangeDate`
and `ipoExpectedDate` to their years.

- [x] Correct the declarations, preserving evidence-backed optionality.
- [x] Remove each corresponding temporary checker exception as it is fixed.
- [x] Regenerate every affected schema, including shared consumers such as
      options after quote changes.
- [x] Assert both returned types and exact values using successful fixtures.
      Include milliseconds, seconds, date-only/ISO strings, and the share count.
- [x] Add migration examples to [UPGRADING.md](./UPGRADING.md), including Date
      methods replacing numeric/string operations and the restored share count.
- [x] Mark the correction as breaking in the commit.
- [ ] Publish through the major-release process.

Keep the permanent `EarningsChart.currentQuarterEstimateDate: string` exception:
it contains quarter labels such as `"2Q"`. Lowercase chart `date` labels/years
and user-input date unions are also distinct from normalized output instants.

The older anomalies span v1–v3; `exchangeTransferDate` shipped in v4.0.3.
[PR #264](https://github.com/gadicc/yahoo-finance2/pull/264) established that an
accidental primitive-to-Date correction still changes a published contract and
is breaking. Correcting the unmerged `newListingDate` addition in
[#1039](https://github.com/gadicc/yahoo-finance2/pull/1039) is separate from
this migration.
