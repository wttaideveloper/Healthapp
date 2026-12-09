// Installed version and update channel for the web build and the Electron desktop app (macOS and
// Windows), which runs this same web bundle. iOS/Android use appVersion.ts.
//
// Electron: the installed version and the channel (Microsoft Store, direct Windows installer, macOS
// DMG) come from the main process through the narrow `window.healthAgeDesktop.app` bridge
// (electron/preload.cjs -> electron/appInfo.cjs). The bundle's own app.json version is NOT used there:
// the desktop app is versioned separately (package.json).
//
// Plain browser: the version is app.json's `expo.version`, fixed into the bundle when it is built, so
// it is the version of the code actually running in the tab.
import appConfig from "../../../app.json";

import type { AppVersionPlatform, InstalledAppInfo } from "./updateCheckTypes";

type DesktopAppInfo = {
  version?: unknown;
  os?: unknown;
  arch?: unknown;
  channel?: unknown;
};

type DesktopAppInfoAnswer = { ok: true; info: DesktopAppInfo } | { ok: false; code?: string };

type DesktopAppBridge = {
  getInfo?: () => Promise<DesktopAppInfoAnswer | null>;
};

// The global `window.healthAgeDesktop` type is declared in reportPdf.web.ts for the report bridge
// only; read this bridge through a local cast so the two declarations cannot conflict.
const getDesktopAppBridge = (): DesktopAppBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { app?: DesktopAppBridge } }).healthAgeDesktop?.app;

const isElectronShell = (): boolean =>
  typeof navigator !== "undefined" && /\bElectron\//i.test(navigator.userAgent);

/** The main process answers at once; this only guards against a bridge that never answers. */
const DESKTOP_INFO_TIMEOUT_MS = 5_000;

const DESKTOP_CHANNELS: readonly AppVersionPlatform[] = ["windows-store", "windows-direct", "macos"];

const cleanValue = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const unknownChannel = (): InstalledAppInfo => ({
  platform: null,
  version: null,
  build: null,
  unavailableReason: "unknown-distribution-channel",
});

const readDesktopAppInfo = async (bridge: DesktopAppBridge): Promise<InstalledAppInfo> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      bridge.getInfo ? bridge.getInfo() : Promise.resolve(null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), DESKTOP_INFO_TIMEOUT_MS);
      }),
    ]);
    if (!answer || answer.ok !== true || !answer.info) return unknownChannel();

    const channel = answer.info.channel;
    const platform = DESKTOP_CHANNELS.find((candidate) => candidate === channel);
    // The main process returns no channel when it cannot tell (unpackaged run, Mac App Store build,
    // another OS): never fall back to a guess.
    if (!platform) return unknownChannel();

    const version = cleanValue(answer.info.version);
    // The shell exposes process.arch for diagnostics, but update selection remains channel-wide:
    // production download hosting has not confirmed distinct ARM64/x64 destinations.
    return {
      platform,
      version,
      build: null,
      unavailableReason: version ? null : "unknown-installed-version",
    };
  } catch {
    return unknownChannel();
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

export const getInstalledAppInfo = async (): Promise<InstalledAppInfo> => {
  const bridge = getDesktopAppBridge();
  if (bridge?.getInfo) {
    return readDesktopAppInfo(bridge);
  }

  // Electron without the bridge means a desktop app shell older than this bundle. It is not the web
  // app, and its channel is unknown: report nothing rather than send it to the wrong place.
  if (isElectronShell()) {
    return unknownChannel();
  }

  const version = cleanValue(appConfig?.expo?.version);
  return {
    platform: "web",
    version,
    build: null,
    unavailableReason: version ? null : "unknown-installed-version",
  };
};
