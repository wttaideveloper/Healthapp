// Which "announce to everyone" popups have been dismissed, kept on this device so they do not return on every launch.
// What a record means and when it hides a popup is in updateCheckCore.ts. Storage problems are never errors for the app:
// the worst case is seeing a popup again.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { addDismissal, parseDismissals } from "./updateCheckCore";

const STORAGE_KEY = "app_update_dismissed_v1";

export const loadDismissals = async (): Promise<string[]> => {
  try {
    return parseDismissals(await AsyncStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
};

export const saveDismissal = async (record: string): Promise<void> => {
  try {
    const current = parseDismissals(await AsyncStorage.getItem(STORAGE_KEY));
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(addDismissal(current, record)));
  } catch {
    // Not remembered: the popup may be shown once more. Nothing else depends on it.
  }
};
