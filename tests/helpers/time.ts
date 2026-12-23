import { jest } from "bun:test";

/** Scope the Bun test clock to the lifetime of a test or suite. */
export class FakeTime {
  private restored = false;

  constructor(now: string | number | Date = Date.now()) {
    jest.useFakeTimers({ now: typeof now === "string" ? new Date(now) : now });
  }
  tick(ms: number) {
    jest.advanceTimersByTime(ms);
  }
  tickAsync(ms: number) {
    return jest.advanceTimersByTimeAsync(ms);
  }
  runAll() {
    jest.runAllTimers();
  }
  restore() {
    if (this.restored) return;
    jest.useRealTimers();
    this.restored = true;
  }
  [Symbol.dispose]() {
    this.restore();
  }
}
