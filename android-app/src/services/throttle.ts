/**
 * Runs tasks one at a time with a minimum pause between their starts: the way public
 * OpenStreetMap services ask to be called.
 */
export class Throttle {
  private queue: Promise<unknown> = Promise.resolve();
  private lastStartAt = -Infinity;

  constructor(
    private minIntervalMs: number,
    private now: () => number = Date.now,
    private sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const step = async () => {
      // Never longer than the interval itself, even when the phone's clock was set back.
      const wait = Math.min(this.minIntervalMs, this.lastStartAt + this.minIntervalMs - this.now());
      if (wait > 0) await this.sleep(wait);
      if (signal?.aborted) throw abortError();
      this.lastStartAt = this.now();
      return task();
    };
    const result = this.queue.then(step, step);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

export function abortError(): Error {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

export function isAbort(e: unknown): boolean {
  return (e as { name?: string } | null)?.name === 'AbortError';
}
