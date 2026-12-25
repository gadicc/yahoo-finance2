import {
  createTestYahooFinance,
  describe,
  expect,
  it,
  setupCache,
  spyLogger,
  testSymbols,
} from "../../tests/common.ts";

import quoteSummary, { type QuoteSummaryModules } from "./quoteSummary.ts";
import {
  FailedYahooValidationError,
  InvalidOptionsError,
} from "../lib/errors.ts";

const YahooFinance = createTestYahooFinance({ modules: { quoteSummary } });
const logger = console; // spyLogger();
const yf = new YahooFinance({ logger });

interface itValidatesOpts {
  skip?: Array<string>;
}

function itValidates(
  name: QuoteSummaryModules | "all",
  opts: itValidatesOpts = {},
) {
  let symbols = testSymbols({
    add: [
      // incomeStatementHistory/sellingGeneralAdministrative is null (#258)
      // "Got {}->null for 'number', did you want 'number | null' ?"
      "CMCOM.AS",
      "CRM",
      "ADA-USD", // has summaryProfile.twitter (#418),
      "EREGL.IS", // null in incomeStatementHistory/operatingIncome, in some .IS (#517)
      "THYAO.IS", // (#517)
      "HISU-U.TO", // topHoldings: missing StockPosition, bondPosition (#639)
      // "EURN", // secFilings: missing some filing types (#664) // delisted
      "ARMK", // secFilings: missing some filing types (#664)
    ],
    skip: [
      // Removed, since it now has a value like { "trailingAnnualDividendYield": "NaN" }
      // (yes, as a string :)) which we really do want to fail validation on!
      "AFRAF",
    ],
  });

  if (opts.skip) {
    symbols = symbols.filter((s) => !opts.skip!.includes(s));
  }

  const modules = name === "all" ? "all" : [name];
  it.each(symbols)("validates %s", async (symbol, t, onFinish) => {
    const devel = { id: `quoteSummary-${name}-${symbol}`, t, onFinish };
    try {
      await yf.quoteSummary(symbol, { modules }, { devel });
    } catch (error) {
      if (
        // TypeScript 4.4.4 assumes errors are `unknown`, need to type guard.
        error instanceof Error &&
        error.message.match(/^No fundamentals data found/)
      ) {
        return;
      }
      throw error;
    }
  });
}

describe("quoteSummary", () => {
  setupCache();

  it("preserves every digit of the BTC network hash rate in both profiles", async () => {
    const client = new YahooFinance();
    const netHashesPerSecond = "244051282584378770000";
    const profile = { maxAge: 1, companyOfficers: [], netHashesPerSecond };
    client._fetch = () =>
      Promise.resolve({
        quoteSummary: {
          result: [
            { assetProfile: { ...profile }, summaryProfile: { ...profile } },
          ],
        },
      });
    const { assetProfile, summaryProfile } = await client.quoteSummary(
      "BTC-USD",
      {
        modules: ["assetProfile", "summaryProfile"],
      },
    );
    const rate: string | undefined = assetProfile?.netHashesPerSecond;
    expect(rate).toBe(netHashesPerSecond);
    expect(summaryProfile?.netHashesPerSecond).toBe(netHashesPerSecond);
  });

  describe("topHoldings sector weightings", () => {
    function withSectors(sectorWeightings: unknown) {
      const client = new YahooFinance({
        logger: spyLogger(),
        versionCheck: false,
      });
      client._fetch = () =>
        Promise.resolve({
          quoteSummary: {
            result: [
              {
                topHoldings: {
                  maxAge: 1,
                  holdings: [],
                  equityHoldings: {
                    priceToBook: 0,
                    priceToCashflow: 0,
                    priceToEarnings: 0,
                    priceToSales: 0,
                  },
                  bondHoldings: {},
                  bondRatings: [{ aaa: 0.25 }, { aa: 0 }],
                  sectorWeightings,
                },
              },
            ],
          },
        });
      return client;
    }

    it("keys weights by sector before coercion and preserves bond ratings", async () => {
      const client = withSectors([
        { realestate: 0 },
        { technology: { raw: 0.59150004 } },
      ]);
      const { topHoldings } = await client.quoteSummary("QQQ", {
        modules: ["topHoldings"],
      });
      expect(topHoldings?.sectorWeightings.technology).toBe(0.59150004);
      expect(topHoldings?.sectorWeightings.realestate).toBe(0);
      expect(topHoldings?.sectorWeightings.energy).toBeUndefined();
      expect(topHoldings?.bondRatings).toEqual([{ aaa: 0.25 }, { aa: 0 }]);
    });

    it("returns an empty object for funds without sectors", async () => {
      const result = await withSectors([]).quoteSummary("HISU-U.TO", {
        modules: "all",
      });
      expect(result.topHoldings?.sectorWeightings).toEqual({});
    });

    it("also normalizes sectors when result validation is disabled", async () => {
      const result = await withSectors([{ energy: 0 }]).quoteSummary(
        "QQQ",
        { modules: ["topHoldings"] },
        { validateResult: false },
      );
      expect(result).toMatchObject({
        topHoldings: { sectorWeightings: { energy: 0 } },
      });
    });

    it("validates individual weights after merging", async () => {
      const client = withSectors([{ energy: "bad" }]);
      await expect(
        client.quoteSummary("QQQ", { modules: ["topHoldings"] }),
      ).rejects.toThrow(FailedYahooValidationError);
    });

    it("preserves conflicting or malformed rows for validation and unvalidated callers", async () => {
      for (const rows of [[{ energy: 0 }, { energy: 1 }], [null], [[]]]) {
        const client = withSectors(rows);
        const options = { modules: ["topHoldings" as const] };
        await expect(client.quoteSummary("QQQ", options)).rejects.toThrow(
          FailedYahooValidationError,
        );
        const unchecked = await client.quoteSummary("QQQ", options, {
          validateResult: false,
        });
        expect(unchecked).toMatchObject({
          topHoldings: { sectorWeightings: rows },
        });
      }
    });
  });

  describe("formatting", () => {
    it("requests unformatted values by default and with explicit false", async () => {
      const client = new YahooFinance();
      const sent: unknown[] = [];
      client._fetch = (_url, params) => {
        sent.push(params?.formatted);
        return Promise.resolve({ quoteSummary: { result: [{}] } });
      };
      await client.quoteSummary("AMZN");
      await client.quoteSummary("AMZN", { formatted: false });
      expect(sent).toEqual([false, false]);
    });

    it("rejects formatted responses before fetching even without option validation", async () => {
      const client = new YahooFinance();
      client._fetch = () => {
        throw new Error("Unexpected fetch");
      };
      for (const validateOptions of [true, false]) {
        const result = client.quoteSummary(
          "AMZN",
          // @ts-expect-error: JavaScript callers can still pass the old option.
          { formatted: true },
          {
            validateOptions,
          },
        );
        await expect(result).rejects.toThrow(InvalidOptionsError);
      }
    });
  });

  describe("modules", () => {
    it("warns once per client for explicit legacy statements", async (t, onFinish) => {
      const logger = spyLogger();
      const yahooFinance = new YahooFinance({ logger });
      const result = await yahooFinance.quoteSummary(
        "AAPL",
        {
          modules: ["balanceSheetHistory"],
        },
        {
          devel: { id: "quoteSummary-balanceSheetHistory-AAPL", t, onFinish },
        },
      );
      expect(
        result.balanceSheetHistory?.balanceSheetStatements.length,
      ).toBeGreaterThan(0);
      await yahooFinance.quoteSummary(
        "AAPL",
        {
          modules: ["incomeStatementHistoryQuarterly"],
        },
        {
          devel: {
            id: "quoteSummary-incomeStatementHistoryQuarterly-AAPL",
            t,
            onFinish,
          },
        },
      );
      expect(logger.warn.calls.length).toBe(1);
      expect(
        logger.warn.calls[0].args[0].match(/fundamentalsTimeSeries/),
      ).not.toBeNull();
    });

    it("keeps all modules quiet and respects notice suppression", async () => {
      const logger = spyLogger();
      const client = new YahooFinance({ logger });
      const quiet = new YahooFinance({
        logger,
        suppressNotices: ["quoteSummaryFinancialStatements"],
      });
      client._fetch = quiet._fetch = () =>
        Promise.resolve({ quoteSummary: { result: [{}] } });
      await client.quoteSummary("AAPL", { modules: "all" });
      await quiet.quoteSummary("AAPL", {
        modules: ["cashflowStatementHistory"],
      });
      expect(logger.warn.calls.length).toBe(0);
      await client.quoteSummary("AAPL", {
        modules: ["cashflowStatementHistory"],
      });
      expect(logger.warn.calls.length).toBe(1);
    });

    describe("assetProfile", () => {
      itValidates("assetProfile");
    });

    describe("balanceSheetHistory", () => {
      itValidates("balanceSheetHistory");
    });

    describe("balanceSheetHistoryQuarterly", () => {
      itValidates("balanceSheetHistoryQuarterly");
    });

    describe("calendarEvents", () => {
      itValidates("calendarEvents");
    });

    describe("cashflowStatementHistory", () => {
      itValidates("cashflowStatementHistory");
    });

    describe("cashflowStatementHistoryQuarterly", () => {
      itValidates("cashflowStatementHistoryQuarterly");
    });

    describe("defaultKeyStatistics", () => {
      itValidates("defaultKeyStatistics");
    });

    describe("earnings", () => {
      itValidates("earnings");
    });

    describe("earningsHistory", () => {
      itValidates("earningsHistory");
    });

    describe("earningsTrend", () => {
      itValidates("earningsTrend");
    });

    describe("financialData", () => {
      itValidates("financialData");
    });

    describe("fundOwnership", () => {
      itValidates("fundOwnership");
    });

    describe("incomeStatementHistory", () => {
      itValidates("incomeStatementHistory");
    });

    describe("incomeStatementHistoryQuarterly", () => {
      itValidates("incomeStatementHistoryQuarterly");
    });

    describe("indexTrend", () => {
      itValidates("indexTrend");
    });

    describe("industryTrend", () => {
      itValidates("industryTrend");
    });

    describe("insiderHolders", () => {
      itValidates("insiderHolders");
    });

    describe("insiderTransactions", () => {
      itValidates("insiderTransactions");
    });

    describe("institutionOwnership", () => {
      itValidates("institutionOwnership");
    });

    describe("majorDirectHolders", () => {
      itValidates("majorDirectHolders");
    });

    describe("majorHoldersBreakdown", () => {
      itValidates("majorHoldersBreakdown");
    });

    describe("netSharePurchaseActivity", () => {
      itValidates("netSharePurchaseActivity");
    });

    describe("price", () => {
      itValidates("price");
    });

    describe("quoteType", () => {
      itValidates("quoteType");
    });

    describe("recommendationTrend", () => {
      itValidates("recommendationTrend");
    });

    describe("secFilings", () => {
      itValidates("secFilings");

      const secFilingsExtraSymbols = [
        "AAPL",
        "MSFT", // #971 S-4
        "ADBE", // #971 S-4/A, RW
        "AMD", // #971 S-4MEF
        "APD", // #971 PRER14A, 8-A12B
        "ARE", // #971 SC 13D, D
      ];

      // Use the real logger to help debug issues.
      const yf = new YahooFinance();

      it.each(secFilingsExtraSymbols)(
        "handles %s secFilings",
        async (symbol, t, onFinish) => {
          await yf.quoteSummary(
            symbol,
            {
              modules: ["secFilings"],
            },
            {
              devel: {
                id: `quoteSummary-secFilings-${symbol}-extra`,
                t,
                onFinish,
              },
            },
          );
        },
      );
    });

    describe("summaryDetail", () => {
      itValidates("summaryDetail");
    });

    describe("summaryProfile", () => {
      itValidates("summaryProfile");
    });

    describe("upgradeDowngradeHistory", () => {
      itValidates("upgradeDowngradeHistory");
    });
  }); /* modules */

  describe("all modules at once", () => {
    // Some modules change the output format of other modules!
    itValidates("all");
  });

  // Output can differ depending on the combination of modules.
  describe("other combinations", () => {
    it("handles BMW.DE module combinations", async (t, onFinish) => {
      await yf.quoteSummary(
        "BMW.DE",
        {
          modules: [
            "price",
            "assetProfile",
            "incomeStatementHistory",
            "incomeStatementHistoryQuarterly",
            "balanceSheetHistory",
            "balanceSheetHistoryQuarterly",
            "cashflowStatementHistory",
            "cashflowStatementHistoryQuarterly",
            "quoteType",
            "financialData",
            "defaultKeyStatistics",
            "earnings",
            "earningsHistory",
            "earningsTrend",
            "calendarEvents",
            "summaryDetail",
            "summaryProfile",
          ],
        },
        { devel: { id: "quoteSummary-other-BMW.DE", t, onFinish } },
      );
    });
  });

  describe("time-dependent output", () => {
    it("after hours", async (t, onFinish) => {
      await yf.quoteSummary(
        "AAPL",
        {
          modules: ["price"],
        },
        {
          devel: {
            id: "quoteSummary-timeDependent-AAPL-afterhours.static",
            t,
            onFinish,
          },
        },
      );
    });
    it("overnight", async (t, onFinish) => {
      await yf.quoteSummary(
        "AAPL",
        {
          modules: ["price"],
        },
        {
          devel: {
            id: "quoteSummary-timeDependent-AAPL-overnight.static",
            t,
            onFinish,
          },
        },
      );
    });
  });
});
