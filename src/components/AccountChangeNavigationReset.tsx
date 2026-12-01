import React from "react";
import type { NavigationContainerRef } from "@react-navigation/native";
import { useAuth } from "../context/authContext";
import { discardAllAssessmentDrafts } from "./utils/assessmentDraft";

/**
 * Renders nothing. When the signed-in account ENDS or CHANGES (sign-out, an invalid session being
 * cleared, a different account), the whole navigation state is reset to the app's home route.
 *
 * Why: some screens (ReportScreen, GroupDetails...) receive their data through route parameters, and
 * those parameters stay in the navigation state after the screen is left. Without a reset, the next
 * person to use the device could press Back and see the previous account's report. Resetting drops
 * every such screen at once. Besides navigation it only discards the in-memory, not-yet-submitted
 * assessment form drafts (utils/assessmentDraft.ts): they outlive the form screen by design, so the
 * reset alone no longer clears them. No report, group or other stored data is touched.
 *
 * Signing in (nobody -> an account) is NOT reset: the sign-in screens navigate on their own.
 */
const AccountChangeNavigationReset: React.FC<{
  navigationRef: NavigationContainerRef<any>;
}> = ({ navigationRef }) => {
  const { user, isHydrated } = useAuth();
  const accountId = user?.id ?? null;

  // undefined until auth has hydrated; then the account id (or null) we last saw.
  const previousAccountRef = React.useRef<string | null | undefined>(undefined);

  React.useEffect(() => {
    if (!isHydrated) return;

    const previous = previousAccountRef.current;
    previousAccountRef.current = accountId;

    // The first value after launch is the restored session, not a change.
    if (previous === undefined) return;

    if (previous !== null && previous !== accountId) {
      discardAllAssessmentDrafts();
      if (navigationRef.isReady()) {
        navigationRef.resetRoot({ index: 0, routes: [{ name: "InitialScreen" }] });
      }
    }
  }, [isHydrated, accountId, navigationRef]);

  return null;
};

export default AccountChangeNavigationReset;
