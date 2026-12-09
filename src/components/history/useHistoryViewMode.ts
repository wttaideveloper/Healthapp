import React from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouteDraft } from "../utils/screenDraft";

export type HistoryViewMode = "cards" | "table";

const STORAGE_KEY = "history_view_mode";

/**
 * Whether History (and a group's reports) show cards or a table. It is a display preference, not
 * report data: it is kept per route like the other History drafts (so resizing the window keeps
 * it) and remembered on this device for the next visit. Nothing about any report is stored.
 */
export const useHistoryViewMode = (draftKey: string) => {
  const [viewMode, setViewModeDraft] = useRouteDraft<HistoryViewMode>(draftKey, "viewMode", "cards");

  React.useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!cancelled && (stored === "cards" || stored === "table")) setViewModeDraft(stored);
      })
      .catch(() => {
        // No stored preference is not an error: the default (cards) stays.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const setViewMode = React.useCallback(
    (mode: HistoryViewMode) => {
      setViewModeDraft(mode);
      AsyncStorage.setItem(STORAGE_KEY, mode).catch(() => {
        // The choice still applies for this visit; it just is not remembered.
      });
    },
    [setViewModeDraft]
  );

  return [viewMode, setViewMode] as const;
};
