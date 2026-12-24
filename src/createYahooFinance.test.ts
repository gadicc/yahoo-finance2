import createYahooFinance, {
  YahooFinance as Base,
} from "./createYahooFinance.ts";
import DefaultClient from "./index.ts";
import { createTestYahooFinance } from "../tests/common.ts";
import { describe, it } from "../tests/helpers/runner.ts";
import { expect } from "../tests/helpers/assertions.ts";
import { spy } from "../tests/helpers/mock.ts";
import trendingSymbols from "./modules/trendingSymbols.ts";
import defaultOptions from "./lib/options/defaults.ts";

describe("createYahooFinance", () => {
  it("inits", () => {
    const YahooFinance = createYahooFinance({ modules: {} });
    new YahooFinance();
  });

  it("keeps methods and defaults on the class that registered them", () => {
    const A = createYahooFinance({
      modules: { identify: () => "A", onlyA: () => 1 },
      _opts: { YF_QUERY_HOST: "a.example" },
    });
    const first = new A();
    const B = createYahooFinance({
      modules: { identify: () => "B", onlyB: () => 2 },
      _opts: { YF_QUERY_HOST: "b.example" },
    });
    const second = new B();

    expect(first.identify()).toBe("A");
    expect(new A().identify()).toBe("A");
    expect(second.identify()).toBe("B");
    expect("onlyB" in first).toBe(false);
    expect("onlyA" in second).toBe(false);
    expect(new A()._opts.YF_QUERY_HOST).toBe("a.example");
    expect(second._opts.YF_QUERY_HOST).toBe("b.example");
    expect(
      new A({ YF_QUERY_HOST: "override.example" })._opts.YF_QUERY_HOST,
    ).toBe("override.example");
    expect(first instanceof A).toBe(true);
    expect(first instanceof B).toBe(false);
    expect(first instanceof Base).toBe(true);
    expect(A.name).toBe("YahooFinance");
  });

  it("isolates the default client, base class and static upgrade helpers", () => {
    const original = new DefaultClient();
    const quote = original.quote;
    const Custom = createYahooFinance({ modules: { quote: () => "custom" } });
    const Empty = createYahooFinance({ modules: {} });

    expect(original.quote).toBe(quote);
    expect(new DefaultClient().quote).toBe(quote);
    expect(new Custom().quote()).toBe("custom");
    expect("search" in new Custom()).toBe(false);
    expect("quote" in new Empty()).toBe(false);
    expect("quote" in Base.prototype).toBe(false);
    expect("_createOpts" in Base.prototype).toBe(false);
    expect("quote" in Base).toBe(false);
    expect("quote" in Empty).toBe(false);
    expect(() => Custom.quote()).toThrow(/new YahooFinance/);
    expect(() => DefaultClient.quote()).toThrow(/new YahooFinance/);
  });

  it("keeps test fetch and strict validation local to the test factory", () => {
    const Plain = createYahooFinance({ modules: {} });
    const before = new Plain();
    const Strict = createTestYahooFinance({ modules: {} });
    const strict = new Strict();
    const Later = createYahooFinance({ modules: {} });

    expect(strict._opts.validation?.allowAdditionalProps).toBe(false);
    expect(strict._env.fetchDevel).toBeDefined();
    expect(new Strict()._env.fetchDevel).toBe(strict._env.fetchDevel);
    for (const client of [
      before,
      new Plain(),
      new Later(),
      new DefaultClient(),
    ]) {
      expect(client._opts.validation?.allowAdditionalProps).toBe(true);
      expect(client._env.fetchDevel).toBeUndefined();
    }
    expect(defaultOptions.validation?.allowAdditionalProps).toBe(true);
  });

  it("does not write nested option updates back to shared defaults", () => {
    const A = createYahooFinance({ modules: {} });
    const first = new A();
    const B = createYahooFinance({ modules: {} });
    const initial = defaultOptions.queue?.concurrency;
    first._setOpts({ queue: { concurrency: 17 } });
    expect(first._opts.queue?.concurrency).toBe(17);
    expect(new A()._opts.queue?.concurrency).toBe(initial);
    expect(new B()._opts.queue?.concurrency).toBe(initial);
    expect(defaultOptions.queue?.concurrency).toBe(initial);
  });

  // See also `lib/options/options.test.ts`.  This tests mostly overrides
  // from createOpts and instantiation.
  describe("options", () => {
    it("uses defaults", () => {
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance();
      expect(yf._opts.YF_QUERY_HOST).toBe(defaultOptions.YF_QUERY_HOST);
    });

    it("can be overriden from createOpts", () => {
      const YahooFinance = createYahooFinance({
        modules: {},
        _opts: { YF_QUERY_HOST: "moo" },
      });
      const yf = new YahooFinance();
      expect(yf._opts.YF_QUERY_HOST).toBe("moo");
    });

    it("can override on instance", () => {
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance({ YF_QUERY_HOST: "moo" });
      expect(yf._opts.YF_QUERY_HOST).toBe("moo");
    });

    it("can be overridden with _setOpts", () => {
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance();
      yf._setOpts({ YF_QUERY_HOST: "moo" });
      expect(yf._opts.YF_QUERY_HOST).toBe("moo");
    });
  });

  describe("fetch environment", () => {
    it("is null by default", () => {
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance();
      expect(yf._env.fetch).toBeNull();
    });

    it("can be overrided with _env", () => {
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance();
      // @ts-expect-error: yes this isn't final
      yf._env.fetch = () => new Response("test");
      expect(yf._env.fetch).toBeDefined();
    });

    it("can be set at instance time", () => {
      const fetch = (() =>
        new Response("test")) as unknown as typeof globalThis.fetch;
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance({ fetch });
      // @ts-expect-error: yes this isn't final
      yf._env.fetch = () => new Response("test");
      expect(yf._env.fetch).toBeDefined();
    });

    it("if not overriden it will use globalThis.fetch", async () => {
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance();
      expect(yf._env.fetch).toBeNull();
      expect(yf._opts.fetch).toBeUndefined();

      const globalFetch = globalThis.fetch;
      const mockFetch = spy(() => Promise.resolve(new Response("{}")));
      globalThis.fetch = mockFetch;

      await yf._fetch("http://this.wont.be.used");

      // assertSpyCall(mockFetch, 1);  doesn't work???
      expect(mockFetch.calls.length).toBe(1);

      globalThis.fetch = globalFetch;
    });

    it("accepts override at instance time", async () => {
      const mockFetch = spy(() => Promise.resolve(new Response("{}")));

      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance({ fetch: mockFetch });
      expect(yf._env.fetch).toBeNull();
      expect(yf._opts.fetch).toBe(mockFetch);

      await yf._fetch("http://this.wont.be.used");
      expect(mockFetch.calls.length).toBe(1);
    });

    it("will use _env override if set", async () => {
      const YahooFinance = createYahooFinance({ modules: {} });
      const yf = new YahooFinance({});
      expect(yf._env.fetch).toBeNull();

      const mockFetch = spy(() => Promise.resolve(new Response("{}")));
      yf._opts.fetch = mockFetch;

      await yf._fetch("http://this.wont.be.used");
      expect(mockFetch.calls.length).toBe(1);
    });

    it("will accept a per module fetch override", async () => {
      const validResult = {
        finance: {
          result: [
            {
              count: 1,
              quotes: [
                {
                  symbol: "^AORD",
                },
              ],
              jobTimestamp: 0,
              startInterval: 0,
            },
          ],
          error: null,
        },
      };

      const mockFetch = spy(() =>
        Promise.resolve(new Response(JSON.stringify(validResult))),
      );

      const YahooFinance = createYahooFinance({ modules: { trendingSymbols } });
      const yf = new YahooFinance({});

      await yf.trendingSymbols("US", {}, { fetch: mockFetch });
      expect(mockFetch.calls.length).toBe(1);
    });
  });
});
