import { test } from "../tests/migration/runner.ts";
import { expect } from "../tests/migration/assertions.ts";
import {
  blockedFixtureStatus,
  hasRateLimitLog,
} from "./check-recache-rate-limits.ts";

test("recache guard catches rate limits in logs even without a written fixture", () => {
  for (
    const log of [
      "Failed to get crumb, status 429, statusText: Too Many Requests",
      "HTTPError: HTTP 429",
      '{"status":429}',
      "status \x1b[31m429\x1b[0m",
      "Too Many Requests",
    ]
  ) {
    expect(hasRateLimitLog(log)).toBe(true);
  }
});

test("recache guard permits schema drift and unrelated numbers", () => {
  for (
    const log of [
      "Failed Yahoo Schema validation",
      "regularMarketPrice: 429.5",
      "429 tests failed",
      "No data found, status 404",
      "status 4290",
    ]
  ) {
    expect(hasRateLimitLog(log)).toBe(false);
  }
});

test("recache guard catches cached rate limits and server errors even if the log omits them", () => {
  for (const status of [429, 500, 502, 503, 599]) {
    expect(blockedFixtureStatus({ response: { status } })).toBe(status);
  }
});

test("recache guard permits other fixture statuses including expected 404s", () => {
  for (const status of [200, 404, 499, 600]) {
    expect(blockedFixtureStatus({ response: { status } })).toBeUndefined();
  }
  expect(blockedFixtureStatus(null)).toBeUndefined();
});
