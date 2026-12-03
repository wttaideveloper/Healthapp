// Which mandatory updates a person has already been thanked for, kept on this device so the confirmation is shown once.
// Storage problems are never errors for the app: the worst case is seeing the friendly message again.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { addAcknowledged, parseAcknowledged } from "./updateCheckCore";

const STORAGE_KEY = "app_update_acknowledged_v1";

export const loadAcknowledgedAnnouncements = async (): Promise<string[]> => {
  try {
    return parseAcknowledged(await AsyncStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
};

export const acknowledgeAnnouncement = async (announcementId: string): Promise<void> => {
  try {
    const current = parseAcknowledged(await AsyncStorage.getItem(STORAGE_KEY));
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(addAcknowledged(current, announcementId)));
  } catch {
    // Not remembered: the message may be shown once more. Nothing else depends on it.
  }
};
