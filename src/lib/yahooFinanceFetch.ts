import Queue from "./queue.ts";

import type { YahooFinanceOptions } from "./options/options.ts";
import type { QueueOptions } from "./queue.ts";
import type Notices from "./notices.ts";

import errors from "./errors.ts";
import getCrumb from "./getCrumb.ts";
import { getSetCookieHeaders } from "./headers.ts";
type Fetch = typeof fetch;

interface YahooFinanceFetchThisEnv {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Module instances may carry additional runtime-specific environment fields.
  [key: string]: any;
  fetch: Fetch | null;
  fetchDevel?: () => (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ) => ReturnType<typeof fetch>;
}

interface YahooFinanceFetchThis {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Fetch contexts retain the existing module-specific instance extension contract.
  [key: string]: any;
  _env: YahooFinanceFetchThisEnv;
  _opts: YahooFinanceOptions;
  _notices: Notices;
}

export interface YahooFinanceFetchModuleOptions {
  /** Controls for http cache
   *  {
   *    id: string;           // cache key
   *    t: Deno.TestContext;  // test context
   *    onFinish: (cb: (error?: unknown) => void) => void;
   *  }
   *  See `tests/common.ts` for how these are used for conditional caching.
   */
  devel?: {
    id: string;
    // t: Deno.TestContext; // not used yet and causes issues with ts-json-schema
    t: unknown;
    onFinish: (cb: (error?: unknown) => void) => void;
  };
  /** An alternative fetch function to use just for this call */
  fetch?: Fetch;
  /** Any options to pass to fetch() just for this request. */
  fetchOptions?: RequestInit; // Parameters<Fetch>[1];
  /**
   * Permanently update the instance's queue options.  Affects this and all
   * future requests.
   */
  queue?: QueueOptions;
}

const queues = new WeakMap<object, Queue>();
function instanceQueue(instance: object): Queue {
  let queue = queues.get(instance);
  if (!queue) {
    queue = new Queue();
    queues.set(instance, queue);
  }
  return queue;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- Queue overrides preserve the existing dynamically validated option contract.
function assertQueueOptions(queue: any, opts: any) {
  if (
    typeof opts.concurrency === "number" &&
    queue.concurrency !== opts.concurrency
  ) {
    queue.concurrency = opts.concurrency;
  }

  if (typeof opts.timeout === "number" && queue.timeout !== opts.timeout) {
    queue.timeout = opts.timeout;
  }

  if (typeof opts.interval === "number" && queue.interval !== opts.interval) {
    queue.interval = opts.interval;
  }
}

function substituteVariables(this: YahooFinanceFetchThis, urlBase: string) {
  return urlBase.replace(/\$\{([^}]+)\}/g, (match, varName) => {
    if (varName === "YF_QUERY_HOST") {
      // const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
      // return hosts[Math.floor(Math.random() * hosts.length)];
      return this._opts.YF_QUERY_HOST || "query2.finance.yahoo.com";
    } else {
      // i.e. return unsubstituted original variable expression ${VAR}
      return match;
    }
  });
}

async function yahooFinanceFetch(
  this: YahooFinanceFetchThis,
  urlBase: string,
  params: Record<string, string> = {},
  moduleOpts: YahooFinanceFetchModuleOptions = {},
  // The schema generator reads parameter annotations without inferring defaults.
  func: string = "json",
  needsCrumb: boolean = false,
): Promise<unknown> {
  if (!(this && this._env)) {
    throw new errors.NoEnvironmentError(
      "yahooFinanceFetch called without this._env set",
    );
  }

  // TODO: adds func type to json schema which is not supported
  const queueOverride = (moduleOpts.queue as { _queue?: unknown } | undefined)
    ?._queue;
  const queue =
    queueOverride instanceof Queue ? queueOverride : instanceQueue(this);
  assertQueueOptions(queue, { ...this._opts.queue, ...moduleOpts.queue });

  const { fetch: envFetch, fetchDevel } = this._env;

  /* istanbul ignore next */
  // no need to force coverage on real network request.
  const fetchFunc = moduleOpts.devel
    ? await fetchDevel!()
    : moduleOpts.fetch || envFetch || this._opts.fetch || globalThis.fetch;
  const queuedFetch: Fetch = (input, init) =>
    queue.add(() => fetchFunc(input, init)) as ReturnType<Fetch>;

  const fetchOptionsBase = {
    ...this._opts.fetchOptions,
    ...moduleOpts.fetchOptions,
    devel: moduleOpts.devel,
    headers: {
      ...this._opts.fetchOptions?.headers,
      ...moduleOpts.fetchOptions?.headers,
    },
  };

  if (needsCrumb) {
    if (!this._opts.cookieJar) throw new Error("No cookieJar set");

    if (!this._opts.logger) throw new Error("Logger was unset.");

    const crumb = await getCrumb(
      this._opts.cookieJar,
      queuedFetch,
      fetchOptionsBase,
      this._opts.logger,
      this._notices,
    );
    if (crumb) params.crumb = crumb;
  }

  const urlSearchParams = new URLSearchParams(params);
  const url =
    substituteVariables.call(this, urlBase) + "?" + urlSearchParams.toString();
  // console.log(url);

  // console.log(cookieJar.serializeSync());

  if (!this._opts.cookieJar) throw new Error("No cookieJar set");

  const fetchOptions = {
    ...fetchOptionsBase,
    headers: {
      ...fetchOptionsBase.headers,
      cookie: await this._opts.cookieJar.getCookieString(url, {
        allPaths: true,
      }),
    },
  };

  // console.log("fetch", url, fetchOptions);

  const response = await queuedFetch(url, fetchOptions);

  const setCookieHeaders = getSetCookieHeaders(response.headers);
  if (setCookieHeaders) {
    if (!this._opts.cookieJar) throw new Error("No cookieJar set");
    this._opts.cookieJar.setFromSetCookieHeaders(setCookieHeaders, url);
  }

  const responseText = await response.text();

  let result = null;
  try {
    result = JSON.parse(responseText);
  } catch (error) {
    if (response.ok) {
      if (error instanceof Error) {
        throw new Error(
          `Response.ok where we expect JSON, but the response was not parsable.  ` +
            `Response: "${responseText}".  Error: "${error.message}"`,
          { cause: error },
        );
      }
    }
  }

  /*
    {
      finance: {  // or quoteSummary, or any other single key
        result: null,
        error: {
          code: 'Bad Request',
          description: 'Missing required query parameter=q'
        }
      }
    }
   */
  if (result && func === "json") {
    const keys = Object.keys(result);
    if (keys.length === 1) {
      const errorObj = result[keys[0]].error;
      if (errorObj) {
        const errorName = errorObj.code.replace(/ /g, "") + "Error";
        const ErrorClass = errors[errorName] || Error;
        throw new ErrorClass(errorObj.description);
      }
    }
  }

  // We do this last as it generally contains less information (e.g. no desc).
  if (!response.ok) {
    console.error(url);
    const error = new errors.HTTPError(responseText || response.statusText);
    error.code = response.status;
    throw error;
  }

  return result;
}

export { substituteVariables };
export default yahooFinanceFetch;
