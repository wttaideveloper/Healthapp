// When the app update check runs, and the latest result for the rest of the app. Mirrors
// reportSyncCoordinator.ts: module state, a snapshot, and subscribers (updateCheckContext.tsx).
//
//  - One check at startup and, after that, at most one per `intervalMs` when the app returns to
//    the foreground (no timers, no per-screen checks).
//  - Never two requests at once: a request while one is running joins it.
//  - A failed attempt waits `retryIntervalMs` before the next automatic one, and keeps the last
//    answer the server gave (the installed version cannot change while the app is running).
//  - Nothing here throws, and nothing waits for it.
import { checkForAppUpdate } from "./updateCheck";
import {
  DEFAULT_UPDATE_CHECK_INTERVAL_MS,
  DEFAULT_UPDATE_CHECK_RETRY_INTERVAL_MS,
  isAnsweredUpdateCheck,
  shouldStartUpdateCheck,
  unavailableUpdateCheckResult,
} from "./updateCheckCore";
import type { UpdateCheckResult, UpdateCheckSnapshot, UpdateCheckTrigger } from "./updateCheckTypes";

export type UpdateCheckSettings = {
  intervalMs?: number;
  retryIntervalMs?: number;
};

type Listener = (snapshot: UpdateCheckSnapshot) => void;

const listeners = new Set<Listener>();
let snapshot: UpdateCheckSnapshot = { result: null, isChecking: false, lastAttemptFailed: false };
let inFlight: Promise<UpdateCheckSnapshot> | null = null;
let lastAttemptAt: number | null = null;
let lastAnsweredAt: number | null = null;

const publish = (next: UpdateCheckSnapshot): void => {
  snapshot = next;
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch (error) {
      console.warn("[UpdateCheck] listener failed:", error instanceof Error ? error.message : String(error));
    }
  }
};

const settle = (result: UpdateCheckResult): void => {
  if (isAnsweredUpdateCheck(result)) {
    lastAnsweredAt = result.checkedAt;
    publish({ result, isChecking: false, lastAttemptFailed: false });
    return;
  }
  // No answer this time. Keep the server's earlier answer if there is one; otherwise this result
  // ("unavailable", which reports no update) is the best there is.
  publish({
    result: isAnsweredUpdateCheck(snapshot.result) ? snapshot.result : result,
    isChecking: false,
    lastAttemptFailed: true,
  });
};

/**
 * Runs a check if the timing rules allow it (a "manual" trigger always runs) and resolves with the
 * snapshot afterwards. Never rejects.
 */
export const requestUpdateCheck = (
  trigger: UpdateCheckTrigger,
  settings: UpdateCheckSettings = {}
): Promise<UpdateCheckSnapshot> => {
  if (inFlight) return inFlight;

  const now = Date.now();
  const allowed =
    trigger === "manual" ||
    shouldStartUpdateCheck({
      now,
      lastAttemptAt,
      lastAnsweredAt,
      lastResult: snapshot.result,
      intervalMs: settings.intervalMs ?? DEFAULT_UPDATE_CHECK_INTERVAL_MS,
      retryIntervalMs: settings.retryIntervalMs ?? DEFAULT_UPDATE_CHECK_RETRY_INTERVAL_MS,
    });
  if (!allowed) return Promise.resolve(snapshot);

  lastAttemptAt = now;
  publish({ ...snapshot, isChecking: true });

  const run = (async (): Promise<UpdateCheckSnapshot> => {
    let result: UpdateCheckResult;
    try {
      result = await checkForAppUpdate();
    } catch {
      // checkForAppUpdate never throws; this only keeps a future bug from escaping.
      result = unavailableUpdateCheckResult("unexpected-error", {}, Date.now());
    }
    settle(result);
    return snapshot;
  })();

  inFlight = run;
  void run.finally(() => {
    if (inFlight === run) inFlight = null;
  });
  return run;
};

/** Calls `listener` with the current snapshot now and after every change. Returns an unsubscribe. */
export const subscribeUpdateCheck = (listener: Listener): (() => void) => {
  listeners.add(listener);
  listener(snapshot);
  return () => {
    listeners.delete(listener);
  };
};

export const getUpdateCheckSnapshot = (): UpdateCheckSnapshot => snapshot;
