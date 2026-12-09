/**
 * Rejects when `promise` has not settled within `ms`, so a read that never resolves becomes an error
 * the screen can show (with a Retry) instead of an endless spinner. The original promise is left
 * running; its late result is ignored.
 */
export const withTimeout = <T>(promise: Promise<T>, ms: number, message = "Timed out."): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
