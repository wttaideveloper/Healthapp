// Guest -> account transfer flow: someone who created reports before signing in is asked, once they
// are signed in, whether to move those reports into their account.
//
// Nothing moves without an explicit "Move" from the person, and only the reports and groups owned
// by the GUEST on this device are ever offered. Unassigned legacy records are never part of this.
// The storage layer (reportService*.ts, transferGuestHistoryToAccount) enforces the rest: it moves
// all-or-nothing, never duplicates or overwrites, and refuses if the signed-in account is not the
// one asking.

import { Alert, Platform } from "react-native";
import { getCurrentOwnerId, GUEST_OWNER_ID, isReportStorageError } from "./historyStorage";
import { notify } from "./notify";
import { getGuestHistorySummary, transferGuestHistoryToAccount } from "./reportService";

// The `t` function of react-i18next. `any` options keep i18next's own (very wide) option type
// assignable here without importing its types into a plain utility module.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Translate = (key: string, options?: any) => string;

export type GuestTransferOutcome =
  /** Nobody is signed in, or there is no guest history on this device. Nothing was asked. */
  | { status: "none" }
  /** The person chose not to move it now. Nothing changed. */
  | { status: "declined" }
  | { status: "moved"; reports: number; groups: number }
  /** The move failed. Nothing changed: the guest history is still on this device, unmoved. */
  | { status: "failed"; reason: "not-allowed" | "other" };

/** Two-button confirmation that works on native (Alert) and web/Electron (window.confirm). */
const confirmMove = (
  title: string,
  message: string,
  confirmLabel: string,
  cancelLabel: string
): Promise<boolean> => {
  if (Platform.OS === "web") {
    return Promise.resolve(
      typeof window !== "undefined" && typeof window.confirm === "function"
        ? window.confirm(`${title}\n\n${message}`)
        : false
    );
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: cancelLabel, style: "cancel", onPress: () => resolve(false) },
        { text: confirmLabel, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
};

/** Tells the person what happened. Says nothing when nothing was asked or they said "not now". */
export const notifyGuestTransferOutcome = (t: Translate, outcome: GuestTransferOutcome): void => {
  if (outcome.status === "moved") {
    notify(
      t("success"),
      t("guestTransferSuccess", {
        number: outcome.reports,
        defaultValue: "Moved {{number}} report(s) to your account.",
      })
    );
  } else if (outcome.status === "failed") {
    notify(
      t("errorTitle"),
      t("guestTransferFailed", {
        defaultValue:
          "Your reports could not be moved. Nothing was changed: they are still on this device.",
      })
    );
  }
};

/**
 * How much guest history is waiting to be moved for the CURRENT session. Null when nobody is signed
 * in (a guest has nothing to move into) or when there is nothing. Never throws.
 */
export const getMovableGuestHistory = async (): Promise<{
  accountId: string;
  reports: number;
  groups: number;
} | null> => {
  try {
    const accountId = await getCurrentOwnerId();
    if (accountId === GUEST_OWNER_ID) return null;
    const summary = await getGuestHistorySummary();
    return summary.reports > 0 || summary.groups > 0 ? { accountId, ...summary } : null;
  } catch (error) {
    console.warn("Could not check for guest history:", error);
    return null;
  }
};

/**
 * Asks the signed-in person whether to move the guest history into their account and, if they
 * agree, does it. Safe to call repeatedly; it only ever asks when there is something to move.
 */
export const offerGuestTransfer = async (t: Translate): Promise<GuestTransferOutcome> => {
  const movable = await getMovableGuestHistory();
  if (!movable) return { status: "none" };

  const confirmed = await confirmMove(
    t("guestTransferTitle", { defaultValue: "Move your reports to your account?" }),
    t("guestTransferMessage", {
      number: movable.reports,
      defaultValue:
        "You created {{number}} report(s) on this device before signing in. Move them to the account you are signed in with? Their groups move too. Afterwards they appear only when you are signed in to this account.",
    }),
    t("guestTransferConfirm", { defaultValue: "Move to my account" }),
    t("historyOfferNotNow", { defaultValue: "Not now" })
  );
  if (!confirmed) return { status: "declined" };

  try {
    // The storage layer re-checks that this account is still the signed-in one.
    const moved = await transferGuestHistoryToAccount(movable.accountId);
    return { status: "moved", reports: moved.reports, groups: moved.groups };
  } catch (error) {
    console.error("Could not move the guest history:", error);
    return {
      status: "failed",
      reason: isReportStorageError(error) && error.code === "not-allowed" ? "not-allowed" : "other",
    };
  }
};
