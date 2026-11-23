import AsyncStorage from "@react-native-async-storage/async-storage";

let storageQueue: Promise<unknown> = Promise.resolve();
const WEB_STORAGE_JOURNAL_KEY = "web_report_storage_journal_v1";

type StorageJournal = { version: 1; updates: Array<[string, string]> };

/** Replays an interrupted multi-key commit before any later report-storage mutation. */
export const recoverWebReportStorageJournalUnlocked = async (): Promise<void> => {
  const raw = await AsyncStorage.getItem(WEB_STORAGE_JOURNAL_KEY);
  if (!raw) return;
  const journal = JSON.parse(raw) as StorageJournal;
  if (journal?.version !== 1 || !Array.isArray(journal.updates)) {
    throw new Error("The web report storage recovery journal is unreadable.");
  }
  for (const entry of journal.updates) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" || typeof entry[1] !== "string") {
      throw new Error("The web report storage recovery journal is invalid.");
    }
    await AsyncStorage.setItem(entry[0], entry[1]);
  }
  await AsyncStorage.removeItem(WEB_STORAGE_JOURNAL_KEY);
};

/**
 * Recoverable multi-key commit. The journal is one atomic localStorage value and
 * remains present until every target value is durable, so a restart can replay
 * an interrupted write before using a possibly advanced cursor.
 */
export const commitWebReportStorageValuesUnlocked = async (
  updates: Array<[string, string]>
): Promise<void> => {
  const journal: StorageJournal = { version: 1, updates };
  await AsyncStorage.setItem(WEB_STORAGE_JOURNAL_KEY, JSON.stringify(journal));
  for (const [key, value] of updates) await AsyncStorage.setItem(key, value);
  await AsyncStorage.removeItem(WEB_STORAGE_JOURNAL_KEY);
};

/** Serializes every web report, group, relationship, and sync-metadata mutation. */
export const withWebReportStorageLock = <T,>(task: () => Promise<T>): Promise<T> => {
  const guarded = async () => {
    await recoverWebReportStorageJournalUnlocked();
    return task();
  };
  const run = storageQueue.then(guarded, guarded);
  storageQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};
