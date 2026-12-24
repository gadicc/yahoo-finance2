/**
 * @module createYahooFinance
 */
import {
  setOptions,
  validateOptions,
  type YahooFinanceOptions,
} from "./lib/options/options.ts";
import yahooFinanceFetch from "./lib/yahooFinanceFetch.ts";
import moduleExec from "./lib/moduleExec.ts";
import Notices from "./lib/notices.ts";
import { assertSupported } from "./lib/runtime-detect.ts";
import defaultOptions from "./lib/options/defaults.ts";
import { deepMerge } from "./lib/deepmerge.ts";
import { getGlobalValue } from "./lib/runtimeGlobal.ts";

const MIN_SUPPORTED_RUNTIMES: Parameters<typeof assertSupported>[0] = {
  node: "22.0.0",
  deno: "2.0.0",
  bun: "1.0.0",
  cloudflare: {
    requireFeatures: [],
  },
};

function stdoutIsTerminal() {
  const deno = getGlobalValue("Deno") as
    | { stdout?: { isTerminal?: () => boolean } }
    | undefined;
  if (typeof deno?.stdout?.isTerminal === "function") {
    return deno.stdout.isTerminal();
  }

  const process = getGlobalValue("process") as
    | { stdout?: { isTTY?: boolean } }
    | undefined;
  return !!process?.stdout?.isTTY;
}

/**
 * Instantiate a new YahooFinance client.
 *
 * See {@linkcode YahooFinanceOptions} for available options.
 *
 * @example
 * ```ts
 * const yahooFinance = new YahooFinance(); // or YahooFinance({ ...options });
 * console.log(await yahooFinance.quote("AAPL"));
 * ```
 *
 * Internal / private properties (prefixed `_`) and shown below are not part of the public API and should not be depended on.
 * You're welcome to inspect or make use of them but they might change or disappear without notice.
 *
 * @see The full list of {@link [modules] main modules} and {@link [other] other modules}.
 * @see {@linkcode [createYahooFinance].createYahooFinance createYahooFinance} for creating an API client with custom modules (advanced use-cases only).
 * @see The {@link ../../~/default.html | default} entry point that includes all modules.
 */
export class YahooFinance {
  _opts: YahooFinanceOptions;
  _fetch: typeof yahooFinanceFetch;
  _moduleExec: typeof moduleExec;
  _notices: Notices;
  // XXX TODO remove
  _env: {
    fetch: typeof fetch | null;
    fetchDevel?: () => typeof fetch;
  };
  _logObj: (obj: unknown, opts?: { depth?: number }) => void;

  _setOpts(options: YahooFinanceOptions) {
    setOptions.call(this, options);
  }

  constructor(options?: YahooFinanceOptions) {
    this._fetch = yahooFinanceFetch;
    this._moduleExec = moduleExec;
    // XXX TODO remove
    this._env = {
      fetch: null,
    };

    if ("_createOpts" in this) {
      const createOpts = this._createOpts as Partial<CreateYahooFinanceOptions>;
      this._opts = deepMerge(
        defaultOptions,
        createOpts["_opts"] ?? {},
        options ?? {},
      );
      if ("_allowAdditionalProps" in createOpts) {
        // An unmodified options branch can still belong to the shared defaults.
        this._opts.validation = {
          ...this._opts.validation,
          allowAdditionalProps: false,
        };
      }
      if ("fetchDevel" in createOpts) {
        // @ts-expect-error: later
        this._env.fetchDevel = createOpts.fetchDevel;
      }
    } else {
      this._opts = deepMerge(defaultOptions, options ?? {});
    }

    // The following rely on this._opts being set
    this._notices = new Notices(this);

    // deno-coverage-ignore-start
    // @ts-ignore: relevant for ts-json-schema-generator
    this._logObj = stdoutIsTerminal()
      // deno-lint-ignore no-explicit-any
      ? (obj: any, opts?: { depth?: number }) =>
        this._opts.logger!.dir(obj, { depth: opts?.depth ?? 4, colors: true })
      // deno-lint-ignore no-explicit-any
      : (obj: any) => this._opts.logger!.info(JSON.stringify(obj, null, 2));
    // deno-coverage-ignore-stop

    // Validate options after setting up logger, etc.
    validateOptions.call(this, options ?? {}, "#constructor");

    try {
      assertSupported(MIN_SUPPORTED_RUNTIMES);
    } catch (error) {
      const warning = ". Things might break or work unexpectedly!";
      if (error instanceof Error) {
        this._opts.logger!.warn("[yahoo-finance2] " + error.message + warning);
      } else {
        this._opts.logger!.warn(
          "[yahoo-finance2] " + JSON.stringify(error) + warning,
        );
      }
    }
  }
}

// deno-lint-ignore no-explicit-any
type ModuleMethod = (...args: any[]) => any;

interface CreateYahooFinanceOptions {
  /** The modules (`quote`, `search`, etc) to include in this YahooFinance class */
  modules: Record<string, ModuleMethod>;
  /** The default options to use for new instances */
  _opts?: YahooFinanceOptions;
}

export type YahooFinanceWithModules<T extends CreateYahooFinanceOptions> =
  & {
    new (options?: YahooFinanceOptions):
      & YahooFinance
      & {
        [K in keyof T["modules"]]: T["modules"][K];
      };
  }
  & {
    // [K in keyof T["modules"]]: T["modules"][K];
    /** @deprecated Use `const yf = new YahooFinance(); yf.chart(...)` instead. */
    chart(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.dailyGainers(...)` instead. */
    dailyGainers(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.dailyLosers(...)` instead. */
    dailyLosers(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.fundamentalsTimeSeries(...)` instead. */
    fundamentalsTimeSeries(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.historical(...)` instead. */
    historical(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.insights(...)` instead. */
    insights(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.options(...)` instead. */
    options(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.quote(...)` instead. */
    quote(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.quoteSummary(...)` instead. */
    quoteSummary(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.recommendationsBySymbol(...)` instead. */
    recommendationsBySymbol(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.screener(...)` instead. */
    screener(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.search(...)` instead. */
    search(..._args: unknown[]): never;
    /** @deprecated Use `const yf = new YahooFinance(); yf.trendingSymbols(...)` instead. */
    trendingSymbols(..._args: unknown[]): never;
  };

/**
 * Create a distinct YahooFinance class with its own modules and defaults.
 * Each call returns a subclass of {@link YahooFinance}, including when the
 * options are identical.
 *
 * @example Basic Example
 * ```ts
 * import createYahooFinance from "yahoo-finance2/createYahooFinance";
 * import quote from "yahoo-finance2/modules/quote";
 * import search from "yahoo-finance2/modules/search";
 *
 * const Client = createYahooFinance({ modules: { quote, search } });
 * const yf = new Client();
 * const result = await yf.quote("AAPL");
 * ```
 *
 * @param createOpts The {@link CreateYahooFinanceOptions} that influence the class creation.
 * @returns A {@link YahooFinance} class that you can call with `new YahooFinance()`.
 */
export default function createYahooFinance<T extends CreateYahooFinanceOptions>(
  createOpts: T,
): YahooFinanceWithModules<T> {
  const { modules, ...rest } = createOpts;
  const Base = YahooFinance;
  const Client = class YahooFinance extends Base {};
  // The base constructor reads _createOpts before subclass fields initialize.
  Object.assign(Client.prototype, modules, { _createOpts: rest });
  Object.assign(
    Client,
    Object.fromEntries(
      Object.keys(modules).map((key) => [key, function () {
        throw new Error(
          "Call `const yahooFinance = new YahooFinance()` first.  Upgrading from v2?  See " +
            "https://github.com/gadicc/yahoo-finance2/blob/dev/docs/UPGRADING.md.",
        );
      }]),
    ),
  );
  return Client as YahooFinanceWithModules<T>;
}
