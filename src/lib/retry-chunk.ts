/**
 * Runs one auto-sync section request with a time limit and retries, so a
 * request killed by a locked phone or flaky network never freezes syncing.
 * `interrupt` lets the caller abort the current attempt early (e.g. when the
 * page returns from the background) so it is retried immediately.
 */
export interface RetryOptions {
  attempts: number;
  timeoutMs: number;
  /** Called with a function that aborts the current attempt; returns an unsubscribe. */
  onAttemptStart?: (abort: (reason: string) => void) => void;
  onRetry?: (attempt: number, error: Error) => void;
  /** Errors that should not be retried (e.g. out of credits). */
  isFatal?: (error: Error) => boolean;
}

export async function runWithRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  let lastError: Error = new Error("Section failed");
  for (let attempt = 1; attempt <= opts.attempts; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await new Promise<T>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Section timed out")), opts.timeoutMs);
        opts.onAttemptStart?.((reason) => reject(new Error(reason)));
        fn().then(resolve, reject);
      });
      return result;
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
      if (opts.isFatal?.(lastError)) throw lastError;
      if (attempt < opts.attempts) opts.onRetry?.(attempt, lastError);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastError;
}

/** Credit, workspace-limit errors can't be fixed by retrying. */
export function isFatalSyncError(error: Error): boolean {
  return /out of credits|workspace limit/i.test(error.message);
}
