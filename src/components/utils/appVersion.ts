// Installed version and update channel on iOS and Android. Web and the Electron desktop app use
// appVersion.web.ts (Metro picks it automatically on web).
//
// The version is read from the installed binary (expo-application: CFBundleShortVersionString on
// iOS, versionName on Android), not from Constants.expoConfig.version, which reflects the JavaScript
// app config (app.json) and can differ from the native project that was actually built.
import { Platform } from "react-native";

import { isMacCatalyst } from "./platform";
import type { InstalledAppInfo } from "./updateCheckTypes";

type ExpoApplicationModule = {
  nativeApplicationVersion?: string | null;
  nativeBuildVersion?: string | null;
};

/**
 * Loaded on demand: a binary built before expo-application was added has no native module, and
 * loading it would throw. The version is then simply unknown and the check reports "unavailable".
 */
const loadExpoApplication = (): ExpoApplicationModule | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require("expo-application") as ExpoApplicationModule;
  } catch {
    return null;
  }
};

const cleanValue = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export const getInstalledAppInfo = async (): Promise<InstalledAppInfo> => {
  if (Platform.OS !== "android" && Platform.OS !== "ios") {
    return { platform: null, version: null, build: null, unavailableReason: "unsupported-platform" };
  }

  // A Mac Catalyst build reports Platform.OS === "ios" but is not the iPhone/iPad App Store build the
  // "ios" entry describes, and the backend has no Mac App Store entry: do not guess a destination.
  if (isMacCatalyst()) {
    return { platform: null, version: null, build: null, unavailableReason: "unknown-distribution-channel" };
  }

  const platform = Platform.OS === "android" ? "android" : "ios";
  const application = loadExpoApplication();
  const version = cleanValue(application?.nativeApplicationVersion);
  const build = cleanValue(application?.nativeBuildVersion);

  return {
    platform,
    version,
    build,
    unavailableReason: version ? null : "unknown-installed-version",
  };
};
