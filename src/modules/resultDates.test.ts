import { readFileSync } from "node:fs";
import {
  createTestYahooFinance,
  describe,
  expect,
  it,
  setupCache,
} from "../../tests/common.ts";
import quote from "./quote.ts";
import quoteSummary from "./quoteSummary.ts";
import screener from "./screener.ts";

const Client = createTestYahooFinance({
  modules: { quote, quoteSummary, screener },
});

function expectDate(value: Date | undefined, milliseconds: number) {
  expect(value).toBeInstanceOf(Date);
  expect(value?.getTime()).toBe(milliseconds);
}

describe("normalized result dates (#1040)", () => {
  setupCache();

  it("distinguishes milliseconds, seconds and ISO calendar dates on screener results", async () => {
    const client = new Client();
    // Combine fields from different captures on one row. Optional dates
    // can disappear when the list of day gainers changes.
    const file = new URL(
      "../../tests/fixtures/http/screener-day_gainers.json",
      import.meta.url,
    );
    const body = JSON.parse(readFileSync(file, "utf8")).response.bodyJson;
    const screen = body.finance.result[0];
    screen.creationDate = 1473796102800;
    screen.lastUpdated = 1747134042853;
    screen.quotes = [
      {
        ...screen.quotes[0],
        firstTradeDateMilliseconds: 1612881000000,
        regularMarketTime: 1795532816,
        postMarketTime: 1790980709,
        earningsTimestamp: 1793799000,
        earningsTimestampStart: 1802871000,
        earningsTimestampEnd: 1802871000,
        dividendDate: 1793318400,
        nameChangeDate: "2026-11-24",
        ipoExpectedDate: "2022-11-23",
        exchangeTransferDate: "2026-09-30",
      },
    ];
    client._fetch = () => Promise.resolve(body);

    const result = await client.screener("day_gainers");
    expectDate(result.creationDate, 1473796102800);
    expectDate(result.lastUpdated, 1747134042853);
    const row = result.quotes[0];
    expectDate(row.firstTradeDateMilliseconds, 1612881000000);
    expectDate(row.regularMarketTime, 1795532816000);
    expectDate(row.postMarketTime, 1790980709000);
    expectDate(row.earningsTimestamp, 1793799000000);
    expectDate(row.earningsTimestampStart, 1802871000000);
    expectDate(row.earningsTimestampEnd, 1802871000000);
    expectDate(row.dividendDate, 1793318400000);
    expectDate(row.nameChangeDate, Date.UTC(2026, 10, 24));
    expectDate(row.ipoExpectedDate, Date.UTC(2022, 10, 23));
    expectDate(row.exchangeTransferDate, Date.UTC(2026, 8, 30));
  });

  it("returns matching option and alternate symbol expirations", async () => {
    const client = new Client();
    const base = {
      esgPopulated: false,
      exchange: "NMS",
      exchangeDataDelayedBy: 0,
      exchangeTimezoneName: "America/New_York",
      exchangeTimezoneShortName: "EDT",
      expireDate: 1790553600,
      expireIsoDate: "2026-09-28T00:00:00Z",
      fullExchangeName: "NasdaqGS",
      gmtOffSetMilliseconds: -14400000,
      language: "en-US",
      market: "us_market",
      marketState: "REGULAR",
      region: "US",
      sourceInterval: 15,
      tradeable: false,
      triggerable: true,
    };
    client._fetch = () =>
      Promise.resolve({
        quoteResponse: {
          result: [
            {
              ...base,
              quoteType: "OPTION",
              symbol: "AAPL260928C00025000",
              strike: 25,
              openInterest: 2,
              underlyingSymbol: "AAPL",
            },
            {
              ...base,
              quoteType: "ALTSYMBOL",
              symbol: "ZNC=F",
              typeDisp: "ALTSYMBOL",
              underlyingExchangeSymbol: "ZNCN19.CMX",
            },
          ],
        },
      });
    const [option, alt] = await client.quote(["AAPL260928C00025000", "ZNC=F"]);
    if (option.quoteType !== "OPTION" || alt.quoteType !== "ALTSYMBOL") {
      throw new Error("Unexpected quote types");
    }
    for (const row of [option, alt]) {
      expectDate(row.expireDate, Date.UTC(2026, 8, 28));
      expectDate(row.expireIsoDate, Date.UTC(2026, 8, 28));
    }
  });

  it("keeps the share count numeric alongside the split and reporting dates", async () => {
    const client = new Client();
    client._fetch = () =>
      Promise.resolve({
        quoteSummary: {
          result: [
            {
              defaultKeyStatistics: {
                maxAge: 1,
                priceHint: 2,
                category: null,
                fundFamily: null,
                legalType: null,
                lastSplitFactor: "4:1",
                lastSplitDate: 1598832000,
                sharesShortPriorMonth: 157008120,
                sharesShortPreviousMonthDate: 1735603200,
              },
            },
          ],
        },
      });
    const { defaultKeyStatistics: stats } = await client.quoteSummary("AAPL", {
      modules: ["defaultKeyStatistics"],
    });
    expect(stats?.sharesShortPriorMonth).toBe(157008120);
    expectDate(stats?.lastSplitDate, 1598832000000);
    expectDate(stats?.sharesShortPreviousMonthDate, 1735603200000);
  });
});
