import AsyncStorage from "@react-native-async-storage/async-storage";

export const ONBOARDING_COMPLETED_KEY = "onboarding_completed";

/** Persist the one-time setup marker. Sign-out deliberately never removes this key. */
export const markOnboardingCompleted = (): Promise<void> =>
  AsyncStorage.setItem(ONBOARDING_COMPLETED_KEY, "true");
