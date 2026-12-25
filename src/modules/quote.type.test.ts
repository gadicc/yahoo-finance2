import { describe, expect, it, setupCache } from "../../tests/common.ts";
import YahooFinance from "../index.ts";
import type {
  Quote,
  QuoteOptions,
  QuoteResponseArray,
  QuoteResponseMap,
  QuoteResponseObject,
} from "./quote.ts";
import type { RecommendationsBySymbolResponse as Recommendations } from "./recommendationsBySymbol.ts";

// An ordinary assignment also accepts `any`, which would hide overload regressions.
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Assert<T extends true> = T;
type Collections = QuoteResponseArray | QuoteResponseMap | QuoteResponseObject;

// Compile against the public client without executing requests.
function checkSignatures(query: string | string[], options: QuoteOptions) {
  const yf = new YahooFinance();
  const single = yf.quote("AAPL");
  const many = yf.quote(["AAPL"]);
  const either = yf.quote(query);
  const array = yf.quote("AAPL", { return: "array" });
  const map = yf.quote(query, { return: "map" }, { validateResult: true });
  const object = yf.quote("AAPL", { return: "object" });
  const dynamic = yf.quote("AAPL", options);
  const batch = yf.quote(["AAPL"], options);
  const combined = yf.quoteCombine("AAPL", { return: "array" });
  const recommendations = yf.recommendationsBySymbol("AAPL");
  const list = yf.recommendationsBySymbol(["AAPL"]);
  const unchecked = yf.quote("AAPL", undefined, { validateResult: false });
  const unvalidatedBatch = yf.quoteCombine(
    "AAPL",
    {},
    { validateResult: false },
  );
  const unvalidatedRecs = yf.recommendationsBySymbol(
    "AAPL",
    {},
    { validateResult: false },
  );

  // @ts-expect-error: invalid modes cannot fall through to the unvalidated overload.
  yf.quote("AAPL", { return: "invalid" });

  return {
    single,
    many,
    either,
    array,
    map,
    object,
    dynamic,
    batch,
    combined,
    recommendations,
    list,
    unchecked,
    unvalidatedBatch,
    unvalidatedRecs,
  };
}

void checkSignatures;
type Results = ReturnType<typeof checkSignatures>;
export type QuoteSignatureChecks = [
  Assert<Equal<Awaited<Results["single"]>, Quote | undefined>>,
  Assert<Equal<Awaited<Results["many"]>, QuoteResponseArray>>,
  Assert<
    Equal<Awaited<Results["either"]>, Quote | undefined | QuoteResponseArray>
  >,
  Assert<Equal<Awaited<Results["array"]>, QuoteResponseArray>>,
  Assert<Equal<Awaited<Results["map"]>, QuoteResponseMap>>,
  Assert<Equal<Awaited<Results["object"]>, QuoteResponseObject>>,
  Assert<Equal<QuoteResponseObject[string], Quote | undefined>>,
  Assert<Equal<Awaited<Results["dynamic"]>, Quote | undefined | Collections>>,
  Assert<Equal<Awaited<Results["batch"]>, Collections>>,
  Assert<Equal<Awaited<Results["combined"]>, Quote | undefined>>,
  Assert<
    Equal<Awaited<Results["recommendations"]>, Recommendations | undefined>
  >,
  Assert<Equal<Awaited<Results["list"]>, Recommendations[]>>,
  Assert<
    Equal<0 extends 1 & Awaited<Results["unchecked"]> ? true : false, true>
  >,
  Assert<Equal<Awaited<Results["unvalidatedBatch"]>, unknown>>,
  Assert<Equal<Awaited<Results["unvalidatedRecs"]>, unknown>>,
];

describe("missing quotes with explicit return modes", () => {
  setupCache();
  it("returns empty collections for an absent single symbol", async () => {
    const client = new YahooFinance();
    client._fetch = () => Promise.resolve({ quoteResponse: { result: [] } });
    expect(await client.quote("ABSENT", { return: "array" })).toEqual([]);
    expect(await client.quote("ABSENT", { return: "map" })).toEqual(new Map());
    expect(await client.quote("ABSENT", { return: "object" })).toEqual({});
  });
});
