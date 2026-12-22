import { abortError } from './throttle';

/** A request that got no complete answer in time. Deliberately not an AbortError: it is a failure. */
export class TimeoutError extends Error {
  constructor(ms: number) {
    super(`No answer within ${ms} ms`);
    this.name = 'TimeoutError';
  }
}

/**
 * Runs a request with a deadline. React Native on Android has none of its own, so a server that
 * accepts a connection and then stays silent would otherwise be waited for forever, and the
 * fallback service would never be asked. The task gets a signal that fires on the caller's
 * abort and on the deadline; it should cover reading the body as well.
 */
export async function withTimeout<T>(ms: number, signal: AbortSignal | undefined, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (signal?.aborted) throw abortError();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const stopped = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new TimeoutError(ms));
      controller.abort();
    }, ms);
    onAbort = () => {
      reject(abortError());
      controller.abort();
    };
    signal?.addEventListener('abort', onAbort);
  });
  try {
    return await Promise.race([task(controller.signal), stopped]);
  } finally {
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener('abort', onAbort);
  }
}
