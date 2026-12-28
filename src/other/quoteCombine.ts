/**
 * Utility function will debounce multiple calls and combine them into a
 * single {@linkcode [modules/quote] quote} call, i.e. you'll call `quoteCombine()` many times, and
 * after 50ms of quiet by default, `quote()` will be called once so that only a single
 * HTTP request is sent per compatible batch. Set `quoteCombine.maxWait` to cap
 * the delay under sustained traffic. Full batches stop resetting their timer.
 *
 * @example
 * ```ts
 * import YahooFinance from 'yahoo-finance2';
 * const yahooFinance = new YahooFinance();
 *
 * // Only a single HTTP request will be made for all of these.
 * databaseResults.forEach(async (row) => {
 *   const result = await yahooFinance.quoteCombine(row.symbol);
 *   // do something
 * });
 *
 * // Consider asking only for what you need to save on bandwidth and latency
 * const fields = [ "regularMarketPrice", "regularMarketTime" ];
 * const result = await yahooFinance.quoteCombine("TSLA", { fields });
 * ```
 *
 * ### Notes:
 * - Each `quoteCombine()` call receives the result for only the symbol it asked for.
 *
 * - Batching is scoped to each `YahooFinance` instance. Calls made through different instances are not combined, even when they request the same symbols and quote options.
 *
 * - Reuse one instance for calls you want batched. When passing module options,
 *   reuse the same `fetch`, `fetchOptions`, and `queue` references and matching validation flags.
 *   Treat options as immutable while requests are pending.
 *
 * - A missing symbol resolves to `undefined`. The batch uses array mode internally.
 *   Omit `return` or specify `"array"` to receive the individual quote.
 *
 * - If you call `quoteCombine()` multiple times with different {@linkcode QuoteOptions}, `quote()` will be called separately for each unique set of queryOptions and its associated set of symbols.
 *
 * - It's fine if your code calls `quoteCombine()` many times for the same symbol. The symbol will be queried only once, and returned many times.
 *
 * - You can override the defaults with `const yahooFinance = new YahooFinance({
 *     quoteCombine: QuoteCombineOptions
 *   })`, see {@linkcode QuoteCombineOptions} for more details. These batching options apply to the instance and are not passed as per-call quote options.
 *
 * @module quoteCombine
 */

import type { ModuleContext, ModuleClient } from "../lib/moduleExec.ts";
import type {
  ModuleOptions,
  ModuleOptionsWithValidateFalse,
  ModuleOptionsWithValidateTrue,
  ModuleThis,
} from "../lib/moduleCommon.ts";

import { getTypedDefinitions } from "../lib/validate/index.ts";

import type {
  Quote,
  QuoteOptions,
  QuoteOptionsWithReturnArray,
  QuoteResponseArray,
} from "../modules/quote.ts";
import quote from "../modules/quote.ts";

import validateAndCoerceTypes from "../lib/validateAndCoerceTypes.ts";

import schema from "../modules/quote.schema.json" with { type: "json" };
const definitions = getTypedDefinitions(schema);

interface Batch {
  timeout?: ReturnType<typeof setTimeout>;
  deadline?: ReturnType<typeof setTimeout>;
  symbols: Map<
    string,
    Array<{
      resolve: (result: unknown) => void;
      reject: (error: unknown) => void;
      resolved?: boolean;
    }>
  >;
}

interface BatchGroup {
  pending: Map<string, Batch>;
  open?: Batch;
}

const batches = new WeakMap<object, Map<string, BatchGroup>>();

// Compare opaque request settings by reference without serializing headers,
// functions or signals, or retaining the objects after callers release them.
const identities = new WeakMap<object, number>();
let nextId = 1;
function identity(value?: object) {
  if (value == null) return 0;
  let id = identities.get(value);
  if (!id) {
    id = nextId++;
    identities.set(value, id);
  }
  return id;
}

/**
 * Pass as `new YahooFinance({ quoteCombine: options })` to override the defaults.
 *
 * @example
 * ```ts
 * const yahooFinance = new YahooFinance({
 *   quoteCombine: {
 *     maxSymbolsPerRequest: 50,
 *     debounceTime: 100,
 *   },
 * });
 * ```
 */
export interface QuoteCombineOptions {
  /** The maximum number of symbols to include in a single request, default: 100 */
  maxSymbolsPerRequest?: number;
  /** The amount of time (in milliseconds) to debounce requests, default: 50 */
  debounceTime?: number;
  /** Maximum milliseconds (0 to 2147483647) from the first call until dispatch, excluding queue and network time. By default, wait for a quiet period with no time limit. */
  maxWait?: number;
}

/** quoteCombine defaults.  Override with `new Yahoo Finance({ quoteCombine: options })`. */
export const defaultOptions: QuoteCombineOptions = {
  maxSymbolsPerRequest: 100,
  debounceTime: 50,
};

/**
 * Debounce multiple calls into a single {@linkcode [modules/quote] quote()} network request.
 *
 * **See the {@link [other/quoteCombine] quoteCombine module} docs for examples and more.**
 * @see {@link [other/quoteCombine] quoteCombine module} docs for examples and more.
 */
export default function quoteCombine(
  this: ModuleThis,
  query: string,
  queryOptionsOverrides?: QuoteOptionsWithReturnArray,
  moduleOptions?: ModuleOptionsWithValidateTrue,
): Promise<Quote | undefined>;

/**
 * Debounce multiple calls into a single {@linkcode [modules/quote] quote()} network request.
 *
 * **See the {@link [other/quoteCombine] quoteCombine module} docs for examples and more.**
 * @see {@link [other/quoteCombine] quoteCombine module} docs for examples and more.
 */
export default function quoteCombine(
  this: ModuleThis,
  query: string,
  queryOptionsOverrides?: QuoteOptionsWithReturnArray,
  moduleOptions?: ModuleOptionsWithValidateFalse,
): Promise<unknown>;

export default function quoteCombine(
  this: ModuleContext,
  query: string,
  _queryOptionsOverrides: QuoteOptions = {},
  moduleOptions?: ModuleOptions,
): Promise<unknown> {
  const client = this as ModuleClient;
  const symbol = query;

  if (typeof symbol !== "string") {
    throw new Error(
      "quoteCombine expects a string query parameter, received: " +
        JSON.stringify(symbol, null, 2),
    );
  }

  if (
    _queryOptionsOverrides.return &&
    _queryOptionsOverrides.return !== "array"
  ) {
    throw new Error("Can't specify other return types using quoteCombine()");
  }
  const queryOptionsOverrides =
    _queryOptionsOverrides as QuoteOptionsWithReturnArray;

  const validateOptions =
    !moduleOptions ||
    moduleOptions.validateOptions === undefined ||
    moduleOptions.validateOptions === true;

  try {
    validateAndCoerceTypes({
      source: "quoteCombine",
      type: "options",
      object: queryOptionsOverrides,
      definitions,
      schemaOrSchemaKey: "#/definitions/QuoteOptions",
      options: client._opts.validation,
      logger: client._opts.logger,
      logObj: client._logObj,
      versionCheck: client._opts.versionCheck,
    });
  } catch (error) {
    if (validateOptions) throw error;
  }

  let slugMap = batches.get(this);
  if (!slugMap) {
    slugMap = new Map();
    batches.set(this, slugMap);
  }
  const { maxSymbolsPerRequest, debounceTime, maxWait } =
    client._opts.quoteCombine;
  const key = JSON.stringify([
    queryOptionsOverrides,
    validateOptions,
    moduleOptions?.validateResult ?? true,
    identity(moduleOptions?.fetch),
    identity(moduleOptions?.fetchOptions),
    identity(moduleOptions?.queue),
    identity(moduleOptions?.devel),
  ]);
  let group = slugMap.get(key);
  if (!group) {
    group = { pending: new Map() };
    slugMap.set(key, group);
  }
  const entry: Batch = group.pending.get(symbol) ??
    group.open ?? { symbols: new Map() };

  return new Promise((resolve, reject) => {
    let symbolPromiseCallbacks = entry.symbols.get(symbol);
    /* istanbul ignore else */
    if (!symbolPromiseCallbacks) {
      symbolPromiseCallbacks = [];
      entry.symbols.set(symbol, symbolPromiseCallbacks);
    }

    symbolPromiseCallbacks.push({ resolve, reject });

    // A full batch still accepts subscribers for its existing symbols, but
    // they must not postpone its dispatch or reopen it to new symbols.
    if (group.pending.has(symbol) && entry !== group.open) return;
    group.pending.set(symbol, entry);
    group.open =
      maxSymbolsPerRequest !== undefined &&
      entry.symbols.size >= maxSymbolsPerRequest
        ? undefined
        : entry;
    clearTimeout(entry.timeout);

    const dispatch = () => {
      clearTimeout(entry.timeout);
      clearTimeout(entry.deadline);
      if (group.open === entry) group.open = undefined;
      for (const symbol of entry.symbols.keys()) group.pending.delete(symbol);
      if (!group.pending.size) slugMap.delete(key);

      const symbols: string[] = Array.from(entry.symbols.keys());

      const batchQuote: (
        this: ModuleThis,
        symbols: string[],
        options?: QuoteOptionsWithReturnArray,
        moduleOptions?: ModuleOptionsWithValidateTrue,
      ) => Promise<QuoteResponseArray> = quote;

      batchQuote
        .call(this, symbols, queryOptionsOverrides, {
          ...moduleOptions,
          validateResult: true,
        })
        .then((results) => {
          for (const result of results) {
            const promises = entry.symbols.get(result.symbol);
            if (!promises) continue; // symbol normalized/renamed by Yahoo; requester resolves undefined below (#150 loop)
            for (const promise of promises) {
              promise.resolve(result);
              promise.resolved = true;
            }
          }

          // Check for symbols we asked for and didn't get back,
          // e.g. non-existant symbols (#150)
          for (const [_symbol, promises] of entry.symbols) {
            for (const promise of promises) {
              if (!promise.resolved) {
                promise.resolve(undefined);
              }
            }
          }
        })
        .catch((error) => {
          for (const symbolPromiseCallbacks of entry.symbols.values()) {
            for (const promise of symbolPromiseCallbacks) promise.reject(error);
          }
        });
    };
    entry.timeout = setTimeout(dispatch, debounceTime);
    if (maxWait !== undefined && entry.deadline === undefined) {
      entry.deadline = setTimeout(dispatch, maxWait);
    }
  });
}
