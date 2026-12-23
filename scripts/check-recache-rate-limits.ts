/** Detect rate limits even when no fixture was written. */
export function hasRateLimitLog(log: string): boolean {
  // ANSI color codes can appear between "status" and its numeric value.
  // deno-lint-ignore no-control-regex
  const plain = log.replace(/\x1b\[[0-9;]*m/g, "");
  return /\b(?:status(?:Code)?[\s":=]*429|HTTP(?:\/\S+)?\s+429|Too Many Requests)\b/i
    .test(plain);
}

/** Never stage a rate limit or an upstream server error as response drift. */
export function blockedFixtureStatus(fixture: unknown): number | undefined {
  if (
    typeof fixture !== "object" || fixture === null || !("response" in fixture)
  ) return;
  const { response } = fixture;
  if (
    typeof response !== "object" || response === null || !("status" in response)
  ) return;
  const { status } = response;
  if (
    status === 429 ||
    (typeof status === "number" && status >= 500 && status < 600)
  ) return status;
}

if (import.meta.main) {
  const [logPath, ...fixturePaths] = Deno.args;
  if (!logPath) {
    throw new Error("Expected the recache log path and changed fixtures");
  }

  let blocked = hasRateLimitLog(await Deno.readTextFile(logPath));
  if (blocked) console.error("Yahoo rate-limited the recache run.");
  for (const path of fixturePaths) {
    const fixture: unknown = JSON.parse(await Deno.readTextFile(path));
    const status = blockedFixtureStatus(fixture);
    if (status !== undefined) {
      console.error(`HTTP ${status} recorded in ${path}`);
      blocked = true;
    }
  }

  if (blocked) Deno.exit(1);
}
