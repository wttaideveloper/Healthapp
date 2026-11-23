import React from "react";
import { AppState, Platform } from "react-native";

import { useAuth } from "./authContext";
import {
  getReportSyncSnapshot,
  setReportSyncSession,
  subscribeReportSync,
  syncReportsNow,
} from "../components/utils/reportSyncCoordinator";
import type { ReportSyncSnapshot } from "../components/utils/reportSyncTypes";

type ReportSyncContextValue = ReportSyncSnapshot & { syncNow: () => Promise<void> };
const ReportSyncContext = React.createContext<ReportSyncContextValue | undefined>(undefined);

export const ReportSyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, accessToken, isHydrated, useMockAuth } = useAuth();
  const [state, setState] = React.useState<ReportSyncSnapshot>(getReportSyncSnapshot());

  React.useEffect(() => subscribeReportSync(setState), []);

  React.useEffect(() => {
    if (!isHydrated || !user?.id || !accessToken || useMockAuth) {
      setReportSyncSession(null);
      return;
    }
    setReportSyncSession({ accountId: user.id, accessToken });
    void syncReportsNow("session");
    return () => setReportSyncSession(null);
  }, [accessToken, isHydrated, useMockAuth, user?.id]);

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
  const value = React.useMemo<ReportSyncContextValue>(() => ({ ...state, syncNow }), [state, syncNow]);
  return <ReportSyncContext.Provider value={value}>{children}</ReportSyncContext.Provider>;
};

export const useReportSync = (): ReportSyncContextValue => {
  const context = React.useContext(ReportSyncContext);
  if (!context) throw new Error("useReportSync must be used within ReportSyncProvider");
  return context;
};
