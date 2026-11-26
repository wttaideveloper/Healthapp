"use strict";

// Installed version and distribution channel of the desktop app, for the app update check
// (src/components/utils/appVersion.web.ts). Read-only: one fixed answer, no arguments, no paths, and
// only for the app's own page (same sender rule as every other desktop IPC channel; see trust.cjs).

const { app, ipcMain } = require("electron");
const { createSenderTrustCheck } = require("./trust.cjs");

const APP_INFO_CHANNEL = "healthage:app-info:get";

/**
 * Which update channel this copy of the app was installed from, or null when that cannot be told
 * safely. The update check then reports "unavailable" instead of sending anyone to the wrong place.
 *
 *  - Windows: Electron sets `process.windowsStore` only when the app runs as a Microsoft Store
 *    (AppX) package ("windows-store"). The other configured Windows targets (electron-builder `nsis`
 *    and the unpacked `dir` build) are both installed directly ("windows-direct").
 *  - macOS: the DMG build ("macos"). A Mac App Store build (`process.mas`) is not one of the
 *    configured targets and has no update entry, so it is null.
 *  - Not packaged (`npm run electron`, a development server): null; its version is not a release.
 *  - Any other operating system: null.
 *
 * Pure, so it can be reasoned about (and tested) without Electron.
 */
function getDistributionChannel({ platform, isPackaged, windowsStore, mas }) {
  if (!isPackaged) return null;
  if (platform === "win32") return windowsStore === true ? "windows-store" : "windows-direct";
  if (platform === "darwin") return mas === true ? null : "macos";
  return null;
}

function toOsName(platform) {
  if (platform === "darwin") return "macos";
  if (platform === "win32") return "windows";
  return "other";
}

/** The minimum the renderer needs: version, OS, CPU architecture and channel. Nothing else. */
function getAppInfo() {
  return Object.freeze({
    version: app.getVersion(),
    os: toOsName(process.platform),
    arch: process.arch,
    channel: getDistributionChannel({
      platform: process.platform,
      isPackaged: app.isPackaged,
      windowsStore: process.windowsStore,
      mas: process.mas,
    }),
  });
}

function registerAppInfoIpc({ getMainWindow, getAppOrigin }) {
  const isTrustedSender = createSenderTrustCheck({ getMainWindow, getAppOrigin });
  // Fixed for the life of the process (call after app "ready").
  const info = getAppInfo();

  ipcMain.handle(APP_INFO_CHANNEL, (event) => {
    if (!isTrustedSender(event)) {
      return { ok: false, code: "unsupported" };
    }
    return { ok: true, info };
  });
}

module.exports = { APP_INFO_CHANNEL, getDistributionChannel, registerAppInfoIpc };
