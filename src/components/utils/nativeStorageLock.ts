let storageQueue: Promise<unknown> = Promise.resolve();

/** Serializes native report writes and pull-page transactions on the one SQLite connection. */
export const withNativeReportStorageLock = <T,>(task: () => Promise<T>): Promise<T> => {
  const run = storageQueue.then(task, task);
  storageQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};
