import {
  createTestYahooFinance,
  describe,
  expect,
  it,
  setupCache,
  spyLogger,
  testSymbols,
} from "../../tests/common.ts";

import fundamentalsTimeSeries from "./fundamentalsTimeSeries.ts";

const YahooFinance = createTestYahooFinance({
  modules: { fundamentalsTimeSeries },
});
const yf = new YahooFinance();

describe("fundamentalsTimeSeries", () => {
  setupCache();

  const allSymbols = testSymbols();
  const period1 = "2020-01-01";
  const period2 = "2025-12-31";

  it("keeps an all-zero period and skips missing and null observations", async () => {
    const client = new YahooFinance();
    client._fetch = () =>
      Promise.resolve({
        timeseries: {
          result: [
            {
              meta: {},
              timestamp: [1664496000, 1696032000, 1727654400, 1759190400],
              annualTaxEffectOfUnusualItems: [
                { periodType: "12M", reportedValue: { raw: 0 } },
                null,
                { periodType: "12M" },
                { periodType: "12M", reportedValue: { raw: null } },
              ],
            },
          ],
        },
      });
    const result = await client.fundamentalsTimeSeries("AAPL", {
      type: "annual",
      period1,
      period2,
      module: "all",
    });
    expect(result).toEqual([
      {
        TYPE: "ALL",
        periodType: "12M",
        date: new Date("2022-09-30"),
        taxEffectOfUnusualItems: 0,
      },
    ]);
  });

  it("types the normalized cash flow amortization key", async () => {
    const client = new YahooFinance();
    client._fetch = (_url, params) => {
      expect(String(params?.type).split(",")).toContain(
        "annualAmortizationAmortizationCashFlow",
      );
      return Promise.resolve({
        timeseries: {
          result: [
            {
              meta: {},
              timestamp: [1664496000],
              annualAmortizationAmortizationCashFlow: [
                { periodType: "12M", reportedValue: { raw: 42 } },
              ],
            },
          ],
        },
      });
    };
    const [row] = await client.fundamentalsTimeSeries("AAPL", {
      type: "annual",
      period1,
      period2,
      module: "cash-flow",
    });
    if (row.TYPE !== "CASH_FLOW") throw new Error("Expected cash flow");
    expect(row.amortizationAmortizationCashFlow).toBe(42);
    expect(row).not.toHaveProperty("AmortizationAmortizationCashFlow");
  });

  it.each(allSymbols)(
    "passes validation for symbol '%s'",
    async (symbol, t, onFinish) => {
      await yf.fundamentalsTimeSeries(
        symbol,
        {
          period1,
          period2,
          module: "financials",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-financials-quarterly`,
            t,
            onFinish,
          },
        },
      );
      // console.log(`${symbol} fetched ${res.length} reports.`);
    },
  );

  const symbols = [
    "AAPL",
    "SOF-B.ST", // #969
  ];

  it.each(symbols)(
    "passes validation with module all & quarterly for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "quarterly",
          period1,
          period2,
          module: "all",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-all-quarterly`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("ALL");
    },
  );

  it.each(symbols)(
    "passes validation with module financials & quarterly for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "quarterly",
          period1,
          period2,
          module: "financials",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-financials-quarterly`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("FINANCIALS");
    },
  );

  it.each(symbols)(
    "passes validation with module balance-sheet & quarterly for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "quarterly",
          period1,
          period2,
          module: "balance-sheet",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-balance-sheet-quarterly`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("BALANCE_SHEET");
    },
  );

  it.each(symbols)(
    "passes validation with module cash-flow & quarterly for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "quarterly",
          period1,
          period2,
          module: "cash-flow",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-cash-flow-quarterly`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("CASH_FLOW");
    },
  );

  it.each(symbols)(
    "passes validation with module all & annual for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "annual",
          period1,
          period2,
          module: "all",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-all-annual`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("ALL");
    },
  );

  it.each(symbols)(
    "passes validation with module financials & annual for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "annual",
          period1,
          period2,
          module: "financials",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-financials-annual`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("FINANCIALS");
    },
  );

  it.each(symbols)(
    "passes validation with module balance-sheet & annual for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "annual",
          period1,
          period2,
          module: "balance-sheet",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-balance-sheet-annual`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("BALANCE_SHEET");
    },
  );

  it.each(symbols)(
    "passes validation with module cash-flow & annual for '%s'",
    async (symbol, t, onFinish) => {
      const res = await yf.fundamentalsTimeSeries(
        symbol,
        {
          type: "annual",
          period1,
          period2,
          module: "cash-flow",
        },
        {
          devel: {
            id: `fundamentalsTimeSeries-${symbol}-${period1}-${period2}-cash-flow-annual`,
            t,
            onFinish,
          },
        },
      );
      expect(res[0].TYPE).toBe("CASH_FLOW");
    },
  );

  it("throws if period1,period2 are the same", async () => {
    await expect(
      yf.fundamentalsTimeSeries("TSLA", {
        period1: "2020-01-01",
        period2: "2020-01-01",
        module: "financials",
      }),
    ).rejects.toThrow(/cannot share the same value/);
  });

  it("throws if period{1,2} gets an invalid string for new Date()", async () => {
    await expect(
      yf.fundamentalsTimeSeries("TSLA", {
        period1: "invalid",
        period2: "2021-01-01",
        module: "financials",
      }),
    ).rejects.toThrow(/invalid date provided/);

    await expect(
      yf.fundamentalsTimeSeries("TSLA", {
        period1: "2020-01-011",
        period2: "invalid",
        module: "financials",
      }),
    ).rejects.toThrow(/invalid date provided/);
  });

  it("throws if invalid type", async () => {
    await expect(
      yf.fundamentalsTimeSeries("TSLA", {
        period1: "2020-01-01",
        period2: "2021-01-01",
        type: "invalid",
        module: "financials",
      }),
    ).rejects.toThrow(/option type invalid/);
  });

  it("throws if invalid module", async () => {
    await expect(
      yf.fundamentalsTimeSeries("TSLA", {
        period1: "2020-01-01",
        period2: "2021-01-01",
        module: "invalid",
      }),
    ).rejects.toThrow(/option module invalid/);
  });

  it("throws if module not set", async () => {
    const logger = spyLogger();
    const yf = new YahooFinance({ logger });

    await expect(
      // @ts-expect-error: intentional invalid options check
      yf.fundamentalsTimeSeries("TSLA", {
        period1: "2020-01-01",
        period2: "2021-01-01",
      }),
    ).rejects.toThrow(/called with invalid options/);
  });

  /*
  it("throws error with unexpected results", (t, onFinish) => {
    return expect(
      yf.fundamentalsTimeSeries(
        "EURGBP=X",
        { period1: 1567728000, period2: 1570665600, module: "financials" },
        {
          devel: {
            id: "fundamentalsTimeSeries-EURGBP-unexpected-results.fake",
            t,
            onFinish,
          },
        },
      ),
    ).rejects.toThrow(/Unexpected result/);
  });
  */
});
