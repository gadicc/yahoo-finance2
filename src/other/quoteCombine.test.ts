import { afterAll } from "../../tests/helpers/runner.ts";
import { FakeTime } from "../../tests/helpers/time.ts";
import {
  createTestYahooFinance,
  describe,
  expect,
  it,
  setupCache,
} from "../../tests/common.ts";
import quoteCombine from "./quoteCombine.ts";

const YahooFinance = createTestYahooFinance({ modules: { quoteCombine } });
const yf = new YahooFinance();

describe("quoteCombine", () => {
  setupCache();

  const fakeTime = new FakeTime();
  afterAll(() => fakeTime.restore());

  it("isolates request overrides and batches reused options", async () => {
    const client = new YahooFinance();
    const calls: unknown[] = [];
    client._moduleExec = ({ query, moduleOptions }) => {
      const symbols = String(query.runtime?.symbols);
      calls.push([symbols, moduleOptions?.fetchOptions?.headers]);
      return Promise.resolve(symbols.split(",").map((symbol) => ({ symbol })));
    };
    const first = { fetchOptions: { headers: { "X-Caller": "first" } } };
    const second = { fetchOptions: { headers: { "X-Caller": "second" } } };
    const results = [
      client.quoteCombine("AAPL", {}, first),
      client.quoteCombine("TSLA", {}, second),
      client.quoteCombine("MSFT", {}, { ...first }),
      client.quoteCombine("GOOG"),
      client.quoteCombine("IBM", {}, {}),
    ];
    fakeTime.runAll();
    expect((await Promise.all(results)).map((r) => r?.symbol)).toEqual([
      "AAPL",
      "TSLA",
      "MSFT",
      "GOOG",
      "IBM",
    ]);
    expect(calls).toHaveLength(3);
    expect(calls).toContainEqual(["AAPL,MSFT", first.fetchOptions.headers]);
    expect(calls).toContainEqual(["TSLA", second.fetchOptions.headers]);
    expect(calls).toContainEqual(["GOOG,IBM", undefined]);
  });

  it("bounds sustained traffic and starts a fresh deadline after dispatch", async () => {
    const timing = { debounceTime: 50, maxWait: 100 };
    const client = new YahooFinance({ quoteCombine: timing });
    const calls: unknown[] = [];
    client._moduleExec = ({ query }) => {
      calls.push(query.runtime?.symbols);
      return Promise.resolve([{ symbol: "AAPL" }]);
    };
    const results = [];
    for (let i = 0; i < 2; i++) {
      results.push(client.quoteCombine("AAPL"));
      fakeTime.tick(40);
      results.push(client.quoteCombine("AAPL"));
      fakeTime.tick(40);
      results.push(client.quoteCombine("AAPL"));
      fakeTime.tick(19);
      expect(calls).toHaveLength(i);
      fakeTime.tick(1);
      expect(calls).toHaveLength(i + 1);
    }
    results.push(client.quoteCombine("AAPL"));
    fakeTime.tick(60);
    expect(calls).toHaveLength(3);
    results.push(client.quoteCombine("AAPL"));
    fakeTime.tick(40);
    expect(calls).toHaveLength(3);
    fakeTime.runAll();
    expect(calls).toHaveLength(4);
    expect(await Promise.all(results)).toHaveLength(8);
  });

  it("isolates failures by fetch function and honors a shorter deadline", async () => {
    const client = new YahooFinance({ quoteCombine: { maxWait: 10 } });
    const failing = () => Promise.reject(new Error("unexpected fetch"));
    const calls: string[] = [];
    client._moduleExec = ({ query, moduleOptions }) => {
      calls.push(String(query.runtime?.symbols));
      return moduleOptions?.fetch === failing
        ? Promise.reject(new Error("failed batch"))
        : Promise.resolve([{ symbol: "AAPL" }]);
    };
    const results = Promise.allSettled([
      client.quoteCombine("AAPL", {}, { fetch: failing }),
      client.quoteCombine("TSLA", {}, { fetch: failing }),
      client.quoteCombine("AAPL", {}, { fetch }),
    ]);
    fakeTime.tick(10);
    expect(calls).toEqual(["AAPL,TSLA", "AAPL"]);
    fakeTime.runAll();
    expect((await results).map((r) => r.status)).toEqual([
      "rejected",
      "rejected",
      "fulfilled",
    ]);
    expect(calls).toHaveLength(2);
  });

  it("rejects out-of-range timers and invalid symbol limits", () => {
    for (const maxWait of [-1, Infinity, 2147483648]) {
      expect(() => new YahooFinance({ quoteCombine: { maxWait } })).toThrow();
    }
    expect(
      () =>
        new YahooFinance({ quoteCombine: { maxSymbolsPerRequest: Infinity } }),
    ).not.toThrow();
    for (const maxSymbolsPerRequest of [0, 1.5]) {
      expect(
        () => new YahooFinance({ quoteCombine: { maxSymbolsPerRequest } }),
      ).toThrow();
    }
  });

  it("reuses full batches without delaying them or losing later batches", async () => {
    const client = new YahooFinance({
      quoteCombine: { maxSymbolsPerRequest: 1 },
    });
    const calls: string[] = [];
    client._moduleExec = ({ query }) => {
      const symbol = String(query.runtime?.symbols);
      calls.push(symbol);
      return Promise.resolve([{ symbol }]);
    };
    const results = [client.quoteCombine("AAPL")];
    fakeTime.tick(30);
    results.push(client.quoteCombine("TSLA"), client.quoteCombine("AAPL"));
    fakeTime.tick(20);
    expect(calls).toEqual(["AAPL"]);
    results.push(client.quoteCombine("TSLA"));
    fakeTime.runAll();
    expect(calls).toEqual(["AAPL", "TSLA"]);
    expect((await Promise.all(results)).map((r) => r?.symbol)).toEqual([
      "AAPL",
      "TSLA",
      "AAPL",
      "TSLA",
    ]);
  });

  it("works with a single result", (t, onFinish) => {
    const devel = { id: "quoteCombine-AAPL", t, onFinish };

    const promise = yf
      .quoteCombine("AAPL", undefined, { devel })
      .then((result) => {
        expect(result?.symbol).toBe("AAPL");
      });

    fakeTime.runAll();
    return promise;
  });

  it("works with two results", (t, onFinish) => {
    const opts = { devel: { id: "quoteCombine-AAPL-TSLA", t, onFinish } };

    const promise = Promise.all([
      yf.quoteCombine("AAPL", undefined, opts).then((result) => {
        expect(result?.symbol).toBe("AAPL");
      }),

      yf.quoteCombine("TSLA", undefined, opts).then((result) => {
        expect(result?.symbol).toBe("TSLA");
      }),
    ]).then(() => {});

    fakeTime.runAll();
    return promise;
  });

  it("splits results by maxSymbolsPerRequest", async (t, onFinish) => {
    const yf = new YahooFinance({
      quoteCombine: { maxSymbolsPerRequest: 1 },
    });

    const promise = Promise.all([
      yf
        .quoteCombine("AAPL", undefined, {
          devel: { id: "quoteCombine-AAPL", t, onFinish },
        })
        .then((result) => {
          expect(result?.symbol).toBe("AAPL");
        }),

      yf
        .quoteCombine("TSLA", undefined, {
          devel: { id: "quoteCombine-TSLA", t, onFinish },
        })
        .then((result) => {
          expect(result?.symbol).toBe("TSLA");
        }),
    ]).then(() => {});

    fakeTime.runAll();
    await promise;
  });

  it("resolves undefined for single missing symbol", (t, onFinish) => {
    const devel = { id: "quoteCombine-NONEXIST", t, onFinish };
    const promise = yf
      .quoteCombine("NONEXIST", undefined, { devel })
      .then((result) => {
        expect(result).toBe(undefined);
      });
    fakeTime.runAll();
    return promise;
  });

  it("resolves undefined for missing symbols + resolves found", (t, onFinish) => {
    const opts = { devel: { id: "quoteCombine-AAPL-NONEXIST", t, onFinish } };
    const promise = Promise.all([
      yf.quoteCombine("AAPL", undefined, opts).then((result) => {
        expect(result?.symbol).toBe("AAPL");
      }),

      yf.quoteCombine("NONEXIST", undefined, opts).then((result) => {
        expect(result).toBe(undefined);
      }),
    ]).then(() => {});

    fakeTime.runAll();
    return promise;
  });

  it("rejects unsupported return modes with and without result validation", () => {
    // @ts-expect-error: batches only support array mode.
    expect(() => yf.quoteCombine("AAPL", { return: "map" })).toThrow(
      /return types/,
    );
    expect(() =>
      // @ts-expect-error: skipping validation does not enable object mode.
      yf.quoteCombine("AAPL", { return: "object" }, { validateResult: false }),
    ).toThrow(/return types/);
  });

  it("throws if symbol arg is not a single string", () => {
    // @ts-expect-error: testing invalid runtime value
    expect(() => yf.quoteCombine([])).toThrow(/string/);
  });

  it("handles unmatched/normalized symbol from Yahoo without throwing and resolves undefined", (t, onFinish) => {
    const opts = {
      devel: { id: "quoteCombine-normalized-symbol.fake", t, onFinish },
    };
    const promise = yf.quoteCombine("aapl", undefined, opts).then((result) => {
      expect(result).toBe(undefined);
    });

    fakeTime.runAll();
    return promise;
  });

  it("scopes quoteCombine debounce map to the instance", async (t, onFinish) => {
    const yf1 = new YahooFinance();
    const yf2 = new YahooFinance();

    const opts1 = { devel: { id: "quoteCombine-AAPL", t, onFinish } };
    const opts2 = { devel: { id: "quoteCombine-TSLA", t, onFinish } };

    const p1 = yf1.quoteCombine("AAPL", undefined, opts1).then((res) => {
      expect(res?.symbol).toBe("AAPL");
    });
    const p2 = yf2.quoteCombine("TSLA", undefined, opts2).then((res) => {
      expect(res?.symbol).toBe("TSLA");
    });

    fakeTime.runAll();
    await Promise.all([p1, p2]);
  });

  it("throws on quote() error", (t, onFinish) => {
    const opts = { devel: { id: "weirdJsonResult.fake", t, onFinish } };
    const promise = yf.quoteCombine("fake", undefined, opts);
    fakeTime.runAll();
    return expect(promise).rejects.toThrow(/Unexpected/);
  });
});
