// Connects sessionRestore.ts to the browser: web (and Electron) only. Native apps have no refresh, and nothing here runs.
import { AUTH_STORAGE_KEY } from "../components/utils/authStorageKey";
import { restoreDrafts, snapshotDrafts, watchDrafts } from "../components/utils/screenDraft";
import { watchHistoryTraversal } from "./historyTraversal";
import { createSessionRestore, restorableState, type RestorableState, type SessionRestore } from "./sessionRestore";

/** Longer than the time navigation takes to bring the browser history into line after a change (100 ms at most). */
const CAPTURE_DELAY_MS = 150;

export type WebSession = {
  /** The state saved for the browser history entry being opened (page load, Back, Forward). */
  recall: (path: string) => RestorableState | undefined;
  /** Remember the current navigation state for the current history entry, once the browser has caught up. */
  capture: (readState: () => unknown) => void;
  restoredFor: SessionRestore["restoredFor"];
  adopt: SessionRestore["adopt"];
  forget: () => void;
};

const accountIn = (raw: string | null): string | null => {
  try {
    const id = raw ? JSON.parse(raw)?.user?.id : null;
    return typeof id === "string" && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
};

let current: WebSession | null = null;

/** The running session, or null on native and where session storage cannot be used. */
export const webSession = (): WebSession | null => current;

export function startWebSession(win: Window): WebSession | null {
  if (current) return current;
  let session: SessionRestore;
  try {
    session = createSessionRestore({
      store: win.sessionStorage,
      accountId: () => accountIn(win.localStorage.getItem(AUTH_STORAGE_KEY)),
    });
  } catch {
    return null;
  }

  const saved = session.loadDrafts();
  if (saved) restoreDrafts(saved);
  watchDrafts(() => session.saveDrafts(snapshotDrafts()));
  watchHistoryTraversal(win);

  const entryId = (): string | null => {
    const id = (win.history.state as { id?: unknown } | null)?.id;
    return typeof id === "string" && id ? id : null;
  };
  const address = () => win.location.pathname + win.location.search;

  let latest: (() => unknown) | null = null;
  const captureNow = () => {
    const id = entryId();
    const state = latest ? restorableState(latest()) : undefined;
    if (id && state) session.remember(id, address(), state);
  };
  // A refresh straight after a change must not lose it.
  win.addEventListener("pagehide", captureNow);

  current = {
    recall: (path) => {
      const id = entryId();
      return id ? session.recall(id, path) : undefined;
    },
    capture: (readState) => {
      latest = readState;
      win.setTimeout(captureNow, CAPTURE_DELAY_MS);
    },
    restoredFor: session.restoredFor,
    adopt: session.adopt,
    forget: () => {
      session.clear();
    },
  };
  return current;
}
