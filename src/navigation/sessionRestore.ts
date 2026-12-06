// What a browser tab remembers so that a refresh, and Back / Forward after one, do not lose an open assessment or report:
// the in-progress drafts and the navigation state behind each browser history entry. It is kept in the tab's session
// storage - private to this site and this tab, gone when the tab closes - never in the address.
//
// Everything is stamped with the account the page was running as and is thrown away, not shown, if a different account
// (or nobody) is signed in when it is read back. What a guest entered stays theirs after they sign in.
//
// Pure (no React / React Native), so it is unit tested.
import type { DraftSnapshot } from "../components/utils/screenDraft";

export type TextStore = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

/** The parts of a navigation state needed to rebuild it. Navigators fill in the rest, keeping these route keys. */
export type RestorableState = {
  index?: number;
  routes: { name: string; key?: string; params?: object; state?: RestorableState }[];
};

export const DRAFTS_STORAGE_KEY = "healthage.session.drafts.v1";
export const NAVIGATION_STORAGE_KEY = "healthage.session.navigation.v1";
/** History entries remembered per tab, newest kept. */
export const MAX_HISTORY_ENTRIES = 40;

type HistoryEntry = { path: string; state: RestorableState };
type Stamped<T> = { owner: string | null; data: T };

export function restorableState(state: unknown): RestorableState | undefined {
  const source = state as { index?: number; routes?: any[] } | null | undefined;
  if (!source?.routes?.length) return undefined;
  return {
    ...(typeof source.index === "number" ? { index: source.index } : {}),
    routes: source.routes.map((route) => {
      const nested = restorableState(route.state);
      return {
        name: route.name,
        ...(route.key ? { key: route.key } : {}),
        ...(route.params !== undefined ? { params: route.params } : {}),
        ...(nested ? { state: nested } : {}),
      };
    }),
  };
}

export function createSessionRestore({ store, accountId }: { store: TextStore; accountId: () => string | null }) {
  const clear = (): void => {
    try {
      store.removeItem(DRAFTS_STORAGE_KEY);
      store.removeItem(NAVIGATION_STORAGE_KEY);
    } catch {
      // Storage that cannot be reached holds nothing we could read back either.
    }
  };

  const readRaw = <T>(key: string): Stamped<T> | null => {
    try {
      const raw = store.getItem(key);
      const record = raw ? (JSON.parse(raw) as Stamped<T>) : null;
      return record && typeof record === "object" && "owner" in record && record.data ? record : null;
    } catch {
      return null;
    }
  };

  /** A record written for another account is destroyed, never returned. */
  const read = <T>(key: string): T | null => {
    const record = readRaw<T>(key);
    if (!record) return null;
    if (record.owner !== null && record.owner !== accountId()) {
      clear();
      return null;
    }
    return record.data;
  };

  // Who this page's data belongs to. Deliberately not re-read from the saved session when writing: another tab may
  // have signed in as someone else, and what this page still holds must not be handed to them as it closes.
  let owner = accountId();

  const write = <T>(key: string, data: T): void => {
    try {
      store.setItem(key, JSON.stringify({ owner, data }));
    } catch {
      // Full or blocked storage: the app works as before, it just cannot survive a refresh.
      clear();
    }
  };

  /** Who the data found at startup was written for. */
  const startingOwner =
    readRaw<unknown>(DRAFTS_STORAGE_KEY)?.owner ?? readRaw<unknown>(NAVIGATION_STORAGE_KEY)?.owner ?? null;

  const entries = (): [string, HistoryEntry][] => {
    const saved = read<[string, HistoryEntry][]>(NAVIGATION_STORAGE_KEY);
    return Array.isArray(saved) ? saved : [];
  };

  return {
    clear,
    /** The account this page is now running as, as the app itself sees it. */
    adopt(account: string | null): void {
      owner = account;
    },
    /** False when what was restored at startup belongs to someone other than `current`. */
    restoredFor: (current: string | null): boolean => startingOwner === null || startingOwner === current,
    loadDrafts(): DraftSnapshot | null {
      const saved = read<DraftSnapshot>(DRAFTS_STORAGE_KEY);
      return saved && Array.isArray(saved.drafts) && Array.isArray(saved.groups) ? saved : null;
    },
    saveDrafts(snapshot: DraftSnapshot): void {
      write(DRAFTS_STORAGE_KEY, snapshot);
    },
    remember(entryId: string, path: string, state: RestorableState): void {
      const others = entries().filter(([id]) => id !== entryId);
      write(NAVIGATION_STORAGE_KEY, [...others, [entryId, { path, state }]].slice(-MAX_HISTORY_ENTRIES));
    },
    /** The state behind a history entry, only if the address still is the one it was saved under. */
    recall(entryId: string, path: string): RestorableState | undefined {
      const found = entries().find(([id]) => id === entryId)?.[1];
      return found && found.path === path ? found.state : undefined;
    },
  };
}

export type SessionRestore = ReturnType<typeof createSessionRestore>;
