// Installed version and update channel on iOS and Android. Web and the Electron desktop app use
// appVersion.web.ts (Metro picks it automatically on web).
//
// The version is read from the installed binary (expo-application: CFBundleShortVersionString on
// iOS, versionName on Android), not from Constants.expoConfig.version, which reflects the JavaScript
// app config (app.json) and can differ from the native project that was actually built.
import { Platform } from "react-native";

import { nativeInstalledInfo } from "./installedAppInfo";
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

// Read from the installed binary on every call, never cached: after an update this is the NEW version. The rules for what
// the values mean on iOS and on Android live in installedAppInfo.ts, where each platform is tested.
export const getInstalledAppInfo = async (): Promise<InstalledAppInfo> => {
  const application = Platform.OS === "android" || Platform.OS === "ios" ? loadExpoApplication() : null;
  return nativeInstalledInfo({
    os: Platform.OS,
    isMacCatalyst: isMacCatalyst(),
    version: application?.nativeApplicationVersion,
    build: application?.nativeBuildVersion,
  });
};
