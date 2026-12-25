interface Job {
  func: () => Promise<unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Stored callbacks preserve the existing heterogeneous job contract.
  resolve: (arg: any) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Stored callbacks preserve the existing heterogeneous job contract.
  reject: (arg: any) => void;
}

export interface QueueOptions {
  /** Max number of simultaneous network requests */
  concurrency?: number;
  /** Minimum delay between starting queued requests, in milliseconds */
  interval?: number;
  // timeout?: number; // TODO: request timeout, not queue/rate limiting
}

export default class Queue {
  concurrency = 1;
  interval = 0;

  _running = 0;
  _queue: Array<Job> = [];
  _lastRun = 0;
  _timer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: QueueOptions = {}) {
    if (typeof opts.concurrency === "number") {
      this.concurrency = opts.concurrency;
    }
    if (typeof opts.interval === "number") {
      this.interval = opts.interval;
    }
  }

  runNext() {
    const job = this._queue.shift();
    if (!job) return;

    this._running++;
    this._lastRun = Date.now();
    // Start immediately, but route synchronous throws through the same cleanup.
    let promise: Promise<unknown>;
    try {
      promise = job.func();
    } catch (error) {
      promise = Promise.reject(error);
    }
    promise
      .then((result) => job.resolve(result))
      .catch((error) => job.reject(error))
      .finally(() => {
        this._running--;
        this.checkQueue();
      });
  }

  checkQueue() {
    if (this._running >= this.concurrency) return;
    if (!this._queue.length) return;

    const delay =
      this.interval > 0 && this._lastRun > 0
        ? Math.max(0, this._lastRun + this.interval - Date.now())
        : 0;

    if (delay > 0) {
      if (!this._timer) {
        this._timer = setTimeout(() => {
          this._timer = null;
          this.checkQueue();
        }, delay);
      }
      return;
    }

    this.runNext();
    if (this.interval > 0) this.checkQueue();
  }

  add(func: () => Promise<unknown>): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this._queue.push({ func, resolve, reject });
      this.checkQueue();
    });
  }
}
