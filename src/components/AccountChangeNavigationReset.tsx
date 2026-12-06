import React from "react";
import type { NavigationContainerRef } from "@react-navigation/native";
import { useAuth } from "../context/authContext";
import { webSession } from "../navigation/webSession";
import { discardAllRouteDrafts } from "./utils/screenDraft";

/**
 * Renders nothing. When the signed-in account ENDS or CHANGES (sign-out, an invalid session being
 * cleared, a different account), the whole navigation state is reset to the app's home route.
 *
 * Why: some screens (ReportScreen, GroupDetails...) receive their data through route parameters, and
 * those parameters stay in the navigation state after the screen is left. Without a reset, the next
 * person to use the device could press Back and see the previous account's report. Resetting drops
 * every such screen at once. Besides navigation it only discards the in-memory, not-yet-submitted
 * assessment drafts (utils/screenDraft.ts): they outlive their screens by design, so the reset
 * alone no longer clears them. No report, group or other stored data is touched.
 *
 * Signing in (nobody -> an account) is NOT reset: the sign-in screens navigate on their own.
 *
 * The same applies to what a browser tab restored after a refresh (navigation/sessionRestore.ts): if
 * the session turns out not to belong to the account that was restored, it is reset too.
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

    // The first value after launch is the restored session, not a change - unless what the tab restored belongs to an
    // account that is no longer signed in (its session ended while the page was reloading).
    const ended =
      previous === undefined
        ? webSession()?.restoredFor(accountId) === false
        : previous !== null && previous !== accountId;

    if (!ended) {
      webSession()?.adopt(accountId);
      return;
    }

    discardAllRouteDrafts();
    webSession()?.forget();
    webSession()?.adopt(accountId);
    // Right after launch the navigator may still be mounting; a restored screen must not stay open.
    let retry: ReturnType<typeof setTimeout> | undefined;
    const goHome = () => {
      if (navigationRef.isReady()) {
        navigationRef.resetRoot({ index: 0, routes: [{ name: "InitialScreen" }] });
      } else {
        retry = setTimeout(goHome, 50);
      }
    };
    goHome();
    return () => clearTimeout(retry);
  }, [isHydrated, accountId, navigationRef]);

  return null;
};

export default AccountChangeNavigationReset;
