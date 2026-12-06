import { ApiError } from "./api";
import { pullReportChanges, pushReportMutations } from "./reportSyncApi";
import {
  acknowledgeMutations,
  applyPullPage,
  bootstrapOwnedLocalData,
  getLastSyncedAt,
  getPendingMutations,
  hasPendingPremiumOnlyMutation,
  getPullCursor,
  getQueueCounts,
  markMutationBatchConflict,
  markMutationBatchQuarantined,
  recordMutationAttemptFailure,
} from "./reportSyncStorage";
import type { ReportSyncSnapshot } from "./reportSyncTypes";
import {
  classifyReportSyncFailure,
  isCurrentReportSyncSession,
  shouldPullFullReportFeed,
  shouldRetryReportSyncFailure,
} from "./reportSyncPolicy";

type SyncSession = { accountId: string; accessToken: string; premiumAccess: boolean; generation: number };
type Listener = (snapshot: ReportSyncSnapshot) => void;

let generation = 0;
let session: SyncSession | null = null;
let inFlight: Promise<void> | null = null;
let rerunRequested = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelayMs = 5_000;
const listeners = new Set<Listener>();
let snapshot: ReportSyncSnapshot = {
  accountId: null,
  status: "idle",
  pendingCount: 0,
  conflictCount: 0,
  lastSyncedAt: null,
  message: null,
};

const publish = (next: Partial<ReportSyncSnapshot>) => {
  snapshot = { ...snapshot, ...next };
  for (const listener of listeners) listener(snapshot);
};

const isCurrent = (candidate: SyncSession): boolean =>
  isCurrentReportSyncSession(session, candidate);

const refreshCounts = async (accountId: string) => {
  const counts = await getQueueCounts(accountId);
  if (session?.accountId !== accountId) return counts;
  publish({ pendingCount: counts.pending, conflictCount: counts.conflicts });
  return counts;
};

const pullAll = async (candidate: SyncSession): Promise<void> => {
  let cursor = await getPullCursor(candidate.accountId);
  for (let pageNumber = 0; pageNumber < 10_000; pageNumber += 1) {
    if (!isCurrent(candidate)) return;
    const page = await pullReportChanges(candidate.accessToken, cursor, 100);
    if (!isCurrent(candidate)) return;
    await applyPullPage(candidate.accountId, page);
    cursor = page.nextCursor;
    if (!page.hasMore) return;
  }
  throw new Error("Report synchronization returned too many pages.");
};

const scheduleRetry = (candidate: SyncSession) => {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (isCurrent(candidate)) void syncReportsNow("retry");
  }, retryDelayMs);
  retryDelayMs = Math.min(retryDelayMs * 2, 5 * 60_000);
};

const runSync = async (candidate: SyncSession): Promise<void> => {
  publish({ accountId: candidate.accountId, status: "syncing", message: null });
  let activeBatch = await getPendingMutations(candidate.accountId, 100, candidate.premiumAccess);
  try {
    // Mark eligible pre-sync local rows as pending before the first pull so an
    // equal server ID becomes a controlled conflict instead of overwriting the
    // local-only report. Nothing is uploaded until after the pull completes.
    await bootstrapOwnedLocalData(candidate.accountId);
    if (shouldPullFullReportFeed(candidate.premiumAccess)) await pullAll(candidate);
    if (!isCurrent(candidate)) return;
    // A second pass is harmless and catches explicit guest transfers or local
    // commits that completed while the pull was in flight.
    await bootstrapOwnedLocalData(candidate.accountId);

    while (isCurrent(candidate)) {
      activeBatch = await getPendingMutations(candidate.accountId, 100, candidate.premiumAccess);
      if (!activeBatch.length) break;
      try {
        const response = await pushReportMutations(
          candidate.accessToken,
          activeBatch.map((entry) => entry.mutation)
        );
        if (!isCurrent(candidate)) return; // acknowledgement stays durable on server; retry is idempotent
        await acknowledgeMutations(candidate.accountId, activeBatch, response.results);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 400) throw error;
        // The backend rejects mutation batches atomically. Isolate a permanent
        // validation failure so one legacy row cannot indefinitely block valid rows.
        for (const entry of activeBatch) {
          if (!isCurrent(candidate)) return;
          try {
            const response = await pushReportMutations(candidate.accessToken, [entry.mutation]);
            if (!isCurrent(candidate)) return;
            await acknowledgeMutations(candidate.accountId, [entry], response.results);
          } catch (singleError) {
            if (singleError instanceof ApiError && singleError.status === 400) {
              await markMutationBatchQuarantined(candidate.accountId, [entry]);
              continue;
            }
            throw singleError;
          }
        }
      }
    }

    if (!isCurrent(candidate)) return;
    if (shouldPullFullReportFeed(candidate.premiumAccess)) await pullAll(candidate);
    if (!isCurrent(candidate)) return;
    const counts = await refreshCounts(candidate.accountId);
    const premiumMutationPending = !candidate.premiumAccess && await hasPendingPremiumOnlyMutation(candidate.accountId);
    const lastSyncedAt = await getLastSyncedAt(candidate.accountId);
    retryDelayMs = 5_000;
    publish({
      status: counts.conflicts ? "conflict" : premiumMutationPending ? "premium_required" : counts.pending ? "pending" : "synced",
      lastSyncedAt,
      message: counts.conflicts
        ? "A report change needs your attention."
        : premiumMutationPending
          ? "Upgrade to Pro to sync report edits and full report history. Your saved reports remain on this device."
          : null,
    });
  } catch (error) {
    if (!isCurrent(candidate)) return;
    // The session this pass belonged to ended while it ran (sign-out): nothing failed, and there is nothing to retry.
    if (error instanceof ApiError && error.isCancelled) return;
    const failureKind = error instanceof ApiError
      ? classifyReportSyncFailure(error)
      : "retry";
    if (failureKind === "premium_required" || failureKind === "forbidden") {
      // A stale or revoked entitlement must not create a retry loop. Keep queued work and
      // local reports intact; the next explicit entitlement refresh can start a new session.
      if (failureKind === "premium_required" && session?.generation === candidate.generation) {
        session = { ...candidate, premiumAccess: false };
      }
      const counts = await refreshCounts(candidate.accountId).catch(() => ({ pending: activeBatch.length, conflicts: 0 }));
      publish({
        status: failureKind === "premium_required" ? "premium_required" : "restricted",
        pendingCount: counts.pending,
        conflictCount: counts.conflicts,
        message: failureKind === "premium_required"
          ? "Upgrade to Pro to sync full report history or report edits. Your saved reports remain on this device."
          : (error instanceof Error && error.message) || "This change is not available for this account. Your saved reports remain on this device.",
      });
      return;
    }
    if (error instanceof ApiError && error.status === 409 && activeBatch.length) {
      await markMutationBatchConflict(candidate.accountId, activeBatch);
      // Fetch the winning server version, while the local conflicting value remains queued.
      if (shouldPullFullReportFeed(candidate.premiumAccess)) {
        try { await pullAll(candidate); } catch { /* the conflict itself remains durable */ }
      }
      await refreshCounts(candidate.accountId);
      publish({ status: "conflict", message: "A newer report change exists on another device." });
      return;
    }

    if (activeBatch.length) {
      const safeMessage = error instanceof ApiError && error.isNetworkError
        ? "Waiting for a connection."
        : "Report synchronization will retry.";
      await recordMutationAttemptFailure(candidate.accountId, activeBatch, safeMessage).catch(() => undefined);
    }
    const counts = await refreshCounts(candidate.accountId).catch(() => ({ pending: activeBatch.length, conflicts: 0 }));
    const offline = failureKind === "offline";
    publish({
      status: counts.conflicts ? "conflict" : offline ? "offline" : counts.pending ? "pending" : "error",
      message: counts.conflicts
        ? "A report change needs your attention."
        : offline
          ? "Offline. Saved changes will sync automatically."
          : "Reports could not sync. Your local data is unchanged.",
    });
    if (shouldRetryReportSyncFailure(failureKind)) scheduleRetry(candidate);
  }
};

export const setReportSyncSession = (
  next: { accountId: string; accessToken: string; premiumAccess: boolean } | null
): void => {
  generation += 1;
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (!next) {
    rerunRequested = false;
    session = null;
    publish({ accountId: null, status: "idle", pendingCount: 0, conflictCount: 0, lastSyncedAt: null, message: null });
    return;
  }
  session = { ...next, generation };
  if (inFlight) rerunRequested = true;
  publish({ accountId: next.accountId, status: "pending", pendingCount: 0, conflictCount: 0, lastSyncedAt: null, message: null });
};

export const syncReportsNow = (reason = "manual"): Promise<void> => {
  const candidate = session;
  if (!candidate) return Promise.resolve();
  if (inFlight) {
    rerunRequested = true;
    return inFlight;
  }
  void reason; // retained for diagnostics without logging private data
  // runSync reports every expected failure through the snapshot. What can still reject is a storage or
  // programming error; callers fire this and forget it, so it must not surface as an unhandled rejection.
  inFlight = runSync(candidate).catch((error) => {
    console.error("Report synchronization stopped unexpectedly:", error);
  }).finally(() => {
    inFlight = null;
    if (rerunRequested && session) {
      rerunRequested = false;
      void syncReportsNow("queued");
    }
  });
  return inFlight;
};

export const notifyLocalReportMutation = (accountId: string): void => {
  if (session?.accountId !== accountId) return;
  publish({ status: "pending", pendingCount: snapshot.pendingCount + 1, message: null });
  void syncReportsNow("local-change");
};

export const subscribeReportSync = (listener: Listener): (() => void) => {
  listeners.add(listener);
  listener(snapshot);
  return () => listeners.delete(listener);
};

export const getReportSyncSnapshot = (): ReportSyncSnapshot => snapshot;
