import React from "react";
import { AppState, Platform } from "react-native";

import { useAuth } from "./authContext";
import { useSubscription } from "./subScriptionContext";
import {
  getReportSyncSnapshot,
  setReportSyncSession,
  subscribeReportSync,
  syncReportsNow,
} from "../components/utils/reportSyncCoordinator";
import type { ReportSyncSnapshot } from "../components/utils/reportSyncTypes";
import { hasPremiumAccessForAccount } from "../components/utils/reportSyncPolicy";

type ReportSyncContextValue = ReportSyncSnapshot & {
  syncNow: () => Promise<void>;
  canSyncHistory: boolean;
  entitlementChecked: boolean;
};
const ReportSyncContext = React.createContext<ReportSyncContextValue | undefined>(undefined);

export const ReportSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, accessToken, isHydrated, useMockAuth } = useAuth();
  const { isSubscribed, entitlementAccountId } = useSubscription();
  const entitlementChecked = Boolean(user?.id && entitlementAccountId === user.id);
  const canSyncHistory = hasPremiumAccessForAccount(entitlementAccountId, user?.id, isSubscribed);
  const [state, setState] = React.useState<ReportSyncSnapshot>(getReportSyncSnapshot());

  React.useEffect(() => subscribeReportSync(setState), []);

  React.useEffect(() => {
    if (!isHydrated || !user?.id || !accessToken || useMockAuth) {
      setReportSyncSession(null);
      return;
    }
    setReportSyncSession({ accountId: user.id, accessToken, premiumAccess: canSyncHistory });
    void syncReportsNow("session");
    return () => setReportSyncSession(null);
  }, [accessToken, canSyncHistory, isHydrated, useMockAuth, user?.id]);

  React.useEffect(() => {
    if (!user?.id || !accessToken || useMockAuth) return;
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") void syncReportsNow("foreground");
    });
    const onOnline = () => void syncReportsNow("online");
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.addEventListener("online", onOnline);
    }
    return () => {
      appState.remove();
      if (Platform.OS === "web" && typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
      }
    };
  }, [accessToken, useMockAuth, user?.id]);

  const syncNow = React.useCallback(() => syncReportsNow("manual"), []);
  const value = React.useMemo<ReportSyncContextValue>(() => ({ ...state, syncNow, canSyncHistory, entitlementChecked }), [state, syncNow, canSyncHistory, entitlementChecked]);
  return <ReportSyncContext.Provider value={value}>{children}</ReportSyncContext.Provider>;
};

export const useReportSync = (): ReportSyncContextValue => {
  const context = React.useContext(ReportSyncContext);
  if (!context) throw new Error("useReportSync must be used within ReportSyncProvider");
  return context;
};
