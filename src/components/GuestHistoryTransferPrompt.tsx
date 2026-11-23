import React from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../context/authContext";
import { notifyGuestTransferOutcome, offerGuestTransfer } from "./utils/guestTransfer";

/**
 * Renders nothing. When someone SIGNS IN (nobody -> an account) on a device that holds reports they
 * created as a guest, asks whether to move those reports into the account (see
 * utils/guestTransfer.ts). Nothing moves unless they confirm.
 *
 * It does not ask at app launch: a session restored at start is not a sign-in. Someone who says "Not
 * now" can still move the reports later from the notice in History.
 */
const GuestHistoryTransferPrompt: React.FC = () => {
  const { t } = useTranslation();
  const { user, isHydrated } = useAuth();
  const tRef = React.useRef(t);
  tRef.current = t;

  // undefined until auth has hydrated; then the account id (or null) we last saw.
  const previousAccountRef = React.useRef<string | null | undefined>(undefined);
  const busyRef = React.useRef(false);

  const accountId = user?.id ?? null;

  React.useEffect(() => {
    if (!isHydrated) return;

    const previous = previousAccountRef.current;
    previousAccountRef.current = accountId;

    // The first value after launch is the restored session, not a sign-in.
    if (previous === undefined) return;
    // Only "nobody -> an account" is a sign-in.
    if (previous !== null || accountId === null) return;
    if (busyRef.current) return;

    busyRef.current = true;
    (async () => {
      try {
        notifyGuestTransferOutcome(tRef.current, await offerGuestTransfer(tRef.current));
      } catch (error) {
        console.warn("Guest history prompt failed:", error);
      } finally {
        busyRef.current = false;
      }
    })();
  }, [isHydrated, accountId]);

  return null;
};

export default GuestHistoryTransferPrompt;
