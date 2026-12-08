import React from "react";
import { AppState } from "react-native";

import {
  getUpdateCheckSnapshot,
  requestUpdateCheck,
  subscribeUpdateCheck,
  type UpdateCheckSettings,
} from "../components/utils/updateCheckCoordinator";
import {
  DEFAULT_UPDATE_CHECK_INTERVAL_MS,
  DEFAULT_UPDATE_CHECK_RETRY_INTERVAL_MS,
  addDismissal,
  dismissalRecord,
  dismissalToRemember,
  getNoticeKey,
  type UpdateViewer,
} from "../components/utils/updateCheckCore";
import { loadDismissals, saveDismissal } from "../components/utils/updateDismissalStorage";
import type { UpdateCheckResult, UpdateCheckSnapshot } from "../components/utils/updateCheckTypes";

type UpdateCheckContextValue = UpdateCheckSnapshot & {
  /** Checks now, ignoring the interval ("Check for Updates" in About). Never rejects. */
  checkNow: () => Promise<UpdateCheckSnapshot>;
  /** Update notices dismissed in this app session (see getNoticeKey). Memory only: a new session starts empty. */
  dismissedNoticeKeys: ReadonlySet<string>;
  /** Hides the update notice for `result` for the rest of this app session (the store was opened, or it is shown elsewhere). */
  dismissUpdateNotice: (result: UpdateCheckResult | null) => void;
  /** Dismissed "announce to everyone" popups, kept on the device across launches. null while they are being read. */
  rememberedDismissals: readonly string[] | null;
  /**
   * The person closed the popup ("Later", "Got it"). Hides it for this session and, for an announcement to everyone, on
   * later launches for this viewer too (see dismissalToRemember).
   */
  closeUpdateNotice: (result: UpdateCheckResult | null, userId: UpdateViewer) => void;
};

const UpdateCheckContext = React.createContext<UpdateCheckContextValue | undefined>(undefined);

type UpdateCheckProviderProps = {
  children: React.ReactNode;
  /** Minimum time between successful automatic checks. Default: 6 hours. */
  intervalMs?: number;
  /** Minimum time between automatic attempts after a failure. Default: 5 minutes. */
  retryIntervalMs?: number;
};

/**
 * Checks for an app update at startup and when the app returns to the foreground, and makes the
 * result available through useUpdateCheck(). It renders its children straight away: nothing waits for
 * the check, and it shows nothing itself (UpdateNotice and About's AppUpdateSection do). It does not
 * depend on the signed-in account.
 */
export const UpdateCheckProvider: React.FC<UpdateCheckProviderProps> = ({
  children,
  intervalMs = DEFAULT_UPDATE_CHECK_INTERVAL_MS,
  retryIntervalMs = DEFAULT_UPDATE_CHECK_RETRY_INTERVAL_MS,
}) => {
  const [state, setState] = React.useState<UpdateCheckSnapshot>(getUpdateCheckSnapshot());

  const settingsRef = React.useRef<UpdateCheckSettings>({ intervalMs, retryIntervalMs });
  settingsRef.current = { intervalMs, retryIntervalMs };

  React.useEffect(() => subscribeUpdateCheck(setState), []);

  React.useEffect(() => {
    void requestUpdateCheck("startup", settingsRef.current);
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void requestUpdateCheck("foreground", settingsRef.current);
    });
    return () => subscription.remove();
  }, []);

  const checkNow = React.useCallback(() => requestUpdateCheck("manual", settingsRef.current), []);

  const [dismissedNoticeKeys, setDismissedNoticeKeys] = React.useState<ReadonlySet<string>>(() => new Set());
  const dismissUpdateNotice = React.useCallback((result: UpdateCheckResult | null) => {
    const key = getNoticeKey(result);
    if (!key) return;
    setDismissedNoticeKeys((previous) => (previous.has(key) ? previous : new Set(previous).add(key)));
  }, []);

  const [rememberedDismissals, setRememberedDismissals] = React.useState<string[] | null>(null);
  React.useEffect(() => {
    let mounted = true;
    void loadDismissals().then((records) => {
      if (mounted) setRememberedDismissals(records);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const closeUpdateNotice = React.useCallback(
    (result: UpdateCheckResult | null, userId: UpdateViewer) => {
      dismissUpdateNotice(result);
      const remembered = dismissalToRemember(result);
      if (!remembered || userId === undefined) return;
      const record = dismissalRecord(remembered.announcementId, remembered.kind, userId);
      setRememberedDismissals((previous) => addDismissal(previous ?? [], record));
      void saveDismissal(record);
    },
    [dismissUpdateNotice]
  );

  const value = React.useMemo<UpdateCheckContextValue>(
    () => ({ ...state, checkNow, dismissedNoticeKeys, dismissUpdateNotice, rememberedDismissals, closeUpdateNotice }),
    [state, checkNow, dismissedNoticeKeys, dismissUpdateNotice, rememberedDismissals, closeUpdateNotice]
  );

  return <UpdateCheckContext.Provider value={value}>{children}</UpdateCheckContext.Provider>;
};

export const useUpdateCheck = (): UpdateCheckContextValue => {
  const context = React.useContext(UpdateCheckContext);
  if (!context) throw new Error("useUpdateCheck must be used within UpdateCheckProvider");
  return context;
};
