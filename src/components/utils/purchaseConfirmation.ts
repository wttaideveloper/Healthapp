/**
 * Confirming a store purchase with the backend.
 *
 * Pro is granted by the backend, never by the app: after the store (Apple / Google) has taken the payment, the app asks
 * the backend to verify the purchase with RevenueCat and returns what the backend says. Right after a purchase the
 * backend may not know yet (RevenueCat's servers lag the store by seconds), so "not yet" is NOT a failure and must never
 * be shown as one: the person has been charged and must not be told to pay again.
 *
 * This file has no React Native imports so the rules can be tested on their own. Purchase, Restore Purchases and
 * Refresh status all run through confirmWithBackend; they differ only in the action they report.
 */

export type ConfirmAction = "purchase" | "restore" | "status_check";

export type ConfirmationOutcome =
  /** The backend verified the purchase and grants Pro. `payload` is the sync response (for the access state). */
  | { kind: "confirmed"; payload: unknown }
  /** RevenueCat has a purchase for this device that no account has claimed. Restore Purchases from this account attaches it. */
  | { kind: "claim_required"; payload: unknown }
  /** The purchase is already linked to a different HealthAge account. Nothing was moved. */
  | { kind: "owned_by_another" }
  /** Charged, but the backend has not confirmed within the time we waited. NOT a failure; the person must not pay again. */
  | { kind: "pending" }
  /** The backend asked RevenueCat and there is no active purchase for this account. */
  | { kind: "no_purchase" };

/** Waits between attempts, in ms. A purchase is retried for ~20 seconds; a restore once; a background check never. */
export const CONFIRM_SCHEDULES: Record<ConfirmAction, number[]> = {
  purchase: [1500, 2500, 4000, 6000, 8000],
  restore: [2000],
  status_check: [],
};

type ErrorLike = { status?: unknown; isNetworkError?: unknown; isTimeout?: unknown };

const statusOf = (error: unknown): number | null => {
  const status = (error as ErrorLike | null)?.status;
  return typeof status === "number" ? status : null;
};

const isNetworkFailure = (error: unknown): boolean =>
  Boolean((error as ErrorLike | null)?.isNetworkError) || Boolean((error as ErrorLike | null)?.isTimeout);

const readVerification = (payload: unknown): { result: string | null; hasAccess: boolean } => {
  const body = payload && typeof payload === "object" ? (payload as Record<string, any>) : {};
  const verification = body.verification && typeof body.verification === "object" ? body.verification : null;
  const data = body.data && typeof body.data === "object" ? body.data : body;
  return {
    result: typeof verification?.result === "string" ? verification.result : null,
    hasAccess: Boolean(data?.hasAccess),
  };
};

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export type ConfirmOptions = {
  action: ConfirmAction;
  /** Calls the backend sync endpoint. Throws an ApiError-like error (status / isNetworkError) on a failed request. */
  sync: () => Promise<unknown>;
  sleep?: (ms: number) => Promise<void>;
  schedule?: number[];
  /** Called once the first answer was "not yet", so the screen can show "confirming your subscription". */
  onWaiting?: () => void;
};

export async function confirmWithBackend(options: ConfirmOptions): Promise<ConfirmationOutcome> {
  const delays = options.schedule ?? CONFIRM_SCHEDULES[options.action];
  const sleep = options.sleep ?? defaultSleep;
  const attempts = delays.length + 1;
  let announcedWaiting = false;
  let lastAnswer: "none" | "not_yet" | "unreachable" = "none";

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const payload = await options.sync();
      const { result, hasAccess } = readVerification(payload);

      // Pro only when the backend says so. Not when the store says so, and not when a screen hopes so.
      if (hasAccess || result === "entitled") return { kind: "confirmed", payload };
      if (result === "claim_required") return { kind: "claim_required", payload };
      lastAnswer = "not_yet";
    } catch (error) {
      const status = statusOf(error);
      if (status === 409) return { kind: "owned_by_another" };
      // Anything that is not "try again later" is a real problem for the caller (signed out, rejected request).
      if (!(status === 429 || (status !== null && status >= 500) || isNetworkFailure(error))) throw error;
      lastAnswer = "unreachable";
    }

    if (attempt < attempts - 1) {
      if (!announcedWaiting) {
        announcedWaiting = true;
        options.onWaiting?.();
      }
      await sleep(delays[attempt]!);
    }
  }

  // Out of attempts.
  if (options.action === "purchase") return { kind: "pending" };
  // Restore / refresh: the backend answered and there is nothing active -> nothing to restore. If it could not be
  // reached, say it is pending rather than "nothing found": a purchase may well exist.
  return lastAnswer === "unreachable" ? { kind: "pending" } : { kind: "no_purchase" };
}

/* ------------------------------------------------------------------------------------------------------------- */
/* What to tell the person                                                                                        */
/* ------------------------------------------------------------------------------------------------------------- */

/** Translation keys (components/i18n.ts) for the alert that follows a confirmation. */
export type MessageKeys = { title: string; body: string };

/**
 * One message per outcome. Two rules are built in: a purchase the store has charged is never described as failed, and
 * "pending" always says the person does not need to pay again.
 */
export function messageKeysFor(kind: ConfirmationOutcome["kind"], action: ConfirmAction): MessageKeys {
  switch (kind) {
    case "confirmed":
      if (action === "purchase") return { title: "UpgradeComplete", body: "subscriptionActiveUnlocked" };
      if (action === "restore") return { title: "restoreComplete", body: "restoreCompleteDesc" };
      return { title: "subscriptionActive", body: "subscriptionActiveDesc" };
    case "pending":
      if (action === "purchase") return { title: "purchaseCompletedTitle", body: "purchaseConfirmPendingDesc" };
      if (action === "restore") return { title: "restorePending", body: "restorePendingDesc" };
      return { title: "refreshFailed", body: "subscriptionStatusUnreadable" };
    case "no_purchase":
      if (action === "status_check") return { title: "refreshStatus", body: "noAccessYet" };
      return { title: "noPurchasesFound", body: "noPurchasesFoundDesc" };
    case "claim_required":
      return { title: "restorePurchases", body: "subscriptionClaimRequiredDesc" };
    case "owned_by_another":
      return { title: "subscriptionLinkedElsewhereTitle", body: "subscriptionOwnedByAnotherDesc" };
  }
}

/** Every translation key this file can ask for. Kept next to the mapping so a test can check they all exist. */
export const CONFIRMATION_MESSAGE_KEYS: string[] = [
  "UpgradeComplete",
  "subscriptionActiveUnlocked",
  "restoreComplete",
  "restoreCompleteDesc",
  "subscriptionActive",
  "subscriptionActiveDesc",
  "purchaseCompletedTitle",
  "purchaseConfirmPendingDesc",
  "restorePending",
  "restorePendingDesc",
  "refreshFailed",
  "subscriptionStatusUnreadable",
  "refreshStatus",
  "noAccessYet",
  "noPurchasesFound",
  "noPurchasesFoundDesc",
  "restorePurchases",
  "subscriptionClaimRequiredDesc",
  "subscriptionLinkedElsewhereTitle",
  "subscriptionOwnedByAnotherDesc",
  // Shown by the purchase screen itself rather than through messageKeysFor.
  "purchaseConfirmingDesc",
  "purchaseStorePendingDesc",
  "checkAgain",
];

