// What a native build tells the update check about itself: which platform entry describes it, and which version is installed.
// Pure (no React Native, no native module), so iOS and Android can each be tested under `node --test`.
// appVersion.ts reads the real values and passes them here.
import type { InstalledAppInfo } from "./updateCheckTypes";

const cleanValue = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export const nativeInstalledInfo = (input: {
  /** Platform.OS */
  os: string;
  isMacCatalyst: boolean;
  /** The installed binary's version: CFBundleShortVersionString on iOS, versionName on Android. */
  version: unknown;
  /** CFBundleVersion on iOS, versionCode on Android. */
  build: unknown;
}): InstalledAppInfo => {
  if (input.os !== "android" && input.os !== "ios") {
    return { platform: null, version: null, build: null, unavailableReason: "unsupported-platform" };
  }

  // A Mac Catalyst build reports "ios" but is not the iPhone/iPad App Store build the "ios" entry describes, and the backend has
  // no Mac App Store entry: do not guess a destination.
  if (input.isMacCatalyst) {
    return { platform: null, version: null, build: null, unavailableReason: "unknown-distribution-channel" };
  }

  const version = cleanValue(input.version);
  return {
    platform: input.os === "android" ? "android" : "ios",
    version,
    build: cleanValue(input.build),
    unavailableReason: version ? null : "unknown-installed-version",
  };
};
