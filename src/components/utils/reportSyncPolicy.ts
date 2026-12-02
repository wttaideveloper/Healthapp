import type { ReportSyncMutation } from "./reportSyncTypes";

/** The full change feed contains historical reports and is a Pro-only operation. */
export const shouldPullFullReportFeed = (premiumAccess: boolean): boolean => premiumAccess;

/** Free accounts may create/delete reports and manage groups, but cannot edit reports. */
export const canUploadReportMutation = (premiumAccess: boolean, mutation: ReportSyncMutation): boolean =>
  premiumAccess || mutation.type !== "report.update";

export const hasPremiumAccessForAccount = (
  entitlementAccountId: string | null,
  accountId: string | null | undefined,
  isSubscribed: boolean
): boolean => Boolean(accountId && entitlementAccountId === accountId && isSubscribed);

export const isSubscriptionCacheForAccount = (
  cachedAccountId: string | null | undefined,
  accountId: string | null
): boolean => cachedAccountId === accountId;

export const isCurrentReportSyncSession = (
  current: { accountId: string; accessToken: string; generation: number } | null,
  candidate: { accountId: string; accessToken: string; generation: number }
): boolean => current?.accountId === candidate.accountId &&
  current.accessToken === candidate.accessToken &&
  current.generation === candidate.generation;

export type SyncFailureKind = "premium_required" | "forbidden" | "offline" | "retry" | "non_retryable";

export const classifyReportSyncFailure = (error: {
  status?: number;
  message?: string;
  isNetworkError?: boolean;
}): SyncFailureKind => {
  if (error.status === 403) {
    return error.message?.toLowerCase().includes("premium access is required") ? "premium_required" : "forbidden";
  }
  if (error.isNetworkError) return "offline";
  if (error.status === undefined || error.status >= 500 || error.status === 408 || error.status === 429) {
    return "retry";
  }
  return "non_retryable";
};

export const shouldRetryReportSyncFailure = (failure: SyncFailureKind): boolean =>
  failure === "offline" || failure === "retry";
