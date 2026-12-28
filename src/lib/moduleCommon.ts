import type { YahooFinanceFetchModuleOptions } from "./yahooFinanceFetch.ts";
export type { YahooFinanceFetchModuleOptions };

/**
 * Common options for all "modules" ({@linkcode [modules/quote] quote()}, etc).
 * Usually the 3rd parameter in most option calls, i.e.
 *
 * @example
 * ```ts
 * const moduleOptions = { validateResult: false };
 * await yf.quote("AAPL", quoteOptions, moduleOptions);
 * ```
 *
 * @see {@linkcode YahooFinanceFetchModuleOptions} for options related to HTTP requests (e.g. custom fetch or fetch options like headers, etc).
 */
export interface ModuleOptions extends YahooFinanceFetchModuleOptions {
  /** If false, lib won't validate and will leave that to Yahoo */
  validateOptions?: boolean;
  /** If false, will pass back unvalidated / untyped result from Yahoo  */
  validateResult?: boolean;
}

export interface ModuleOptionsWithValidateFalse extends ModuleOptions {
  validateResult: false;
}

export interface ModuleOptionsWithValidateTrue extends ModuleOptions {
  validateResult?: true;
}

/** Public receiver for custom modules and existing overloads.
 * Built-in implementations check executor calls against the client instead.
 */
export interface ModuleThis {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Modules attach their own methods and options to this existing shared instance contract.
  [key: string]: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Legacy custom executors may return an arbitrary module-specific result.
  _moduleExec: any;
}

/** Base error type for module failures. */
export type ModuleError = Error;
