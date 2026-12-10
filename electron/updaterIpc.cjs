"use strict";

// Wires the macOS updater into the desktop app: creates electron-updater, limits it to the official
// update folder, runs the automatic checks and answers the page's requests.
//
// The page can only ask for five fixed things (get state, check, download, cancel, install). It
// passes no arguments, so it cannot choose what is downloaded, from where, or what is run.
//
// Only the macOS DMG/ZIP build updates itself. Windows (Microsoft Store and installer), unpackaged
// runs and a Mac App Store build get { ok: false, code: "unsupported" } and electron-updater is
// never even loaded there.

const fs = require("fs");
const path = require("path");
const { createSenderTrustCheck } = require("./trust.cjs");
const { createUpdaterService } = require("./updaterService.cjs");
const { isUrlInFeed, resolveUpdateFeedUrl } = require("./updateFeed.cjs");

const UPDATER_CHANNELS = Object.freeze({
  getState: "healthage:updater:get-state",
  check: "healthage:updater:check",
  download: "healthage:updater:download",
  cancel: "healthage:updater:cancel",
  install: "healthage:updater:install",
  state: "healthage:updater:state",
});

const STARTUP_CHECK_DELAY_MS = 10 * 1000;
const AUTOMATIC_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_LOG_BYTES = 512 * 1024;
const MAX_LOG_LINE_LENGTH = 2000;

function isUpdaterSupported({ platform, isPackaged, mas }) {
  return platform === "darwin" && isPackaged === true && mas !== true;
}

/**
 * macOS cannot replace an app that runs from a read-only place: straight from the disk image, or
 * "translocated" because it was opened from Downloads without being moved. Said before downloading,
 * not after.
 */
function findInstallBlocker({ execPath, accessSync = fs.accessSync }) {
  if (execPath.includes("/AppTranslocation/")) return "location";
  const bundleEnd = execPath.indexOf(".app/");
  if (bundleEnd === -1) return null;
  try {
    accessSync(path.posix.dirname(execPath.slice(0, bundleEnd + 4)), fs.constants.W_OK);
  } catch (error) {
    // Only a read-only volume is hopeless. For missing permissions macOS asks for a password.
    if (error && error.code === "EROFS") return "location";
  }
  return null;
}

/** Keeps the account name (in home folder paths) and any credentials out of the log. */
function redactLogMessage(message, homeDir) {
  let text = String((message && message.stack) || message);
  if (homeDir) text = text.split(homeDir).join("~");
  return text.replace(/\b(Basic|Bearer)\s+[A-Za-z0-9+/_=-]+/g, "$1 [removed]").slice(0, MAX_LOG_LINE_LENGTH);
}

// Written to the console and to ~/Library/Logs/<app>/updater.log, so a failed update can be
// diagnosed after the app has restarted. Logging never throws.
function createUpdaterLogger({ logFile, homeDir }) {
  const write = (level, message) => {
    const text = redactLogMessage(message, homeDir);
    console[level](`[updater] ${text}`);
    if (!logFile) return;
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > MAX_LOG_BYTES) fs.rmSync(logFile);
      fs.appendFileSync(logFile, `${new Date().toISOString()} ${level} ${text}\n`);
    } catch {
      // The log is a convenience; an unwritable folder must not affect updating.
    }
  };
  return {
    info: (message) => write("info", message),
    warn: (message) => write("warn", message),
    error: (message) => write("error", message),
    debug: () => undefined,
  };
}

function createMacUpdaterService(app) {
  const { autoUpdater, CancellationToken } = require("electron-updater");
  const metadata = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), "package.json"), "utf8"));
  const feedUrl = resolveUpdateFeedUrl(metadata);
  const logger = createUpdaterLogger({
    logFile: path.join(app.getPath("logs"), "updater.log"),
    homeDir: app.getPath("home"),
  });

  autoUpdater.logger = logger;
  autoUpdater.setFeedURL({ provider: "generic", url: feedUrl });
  // The updater has its own network session. Nothing outside the official update folder is ever
  // requested through it, redirects included.
  autoUpdater.netSession.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isUrlInFeed(details.url, feedUrl);
    if (!allowed) logger.warn("blocked a request outside the official update folder");
    callback({ cancel: !allowed });
  });

  return createUpdaterService({
    updater: autoUpdater,
    feedUrl,
    currentVersion: app.getVersion(),
    createCancellationToken: () => new CancellationToken(),
    getInstallBlocker: () => findInstallBlocker({ execPath: process.execPath }),
    logger,
  });
}

/** Answers the page's requests. `service` is null when this copy of the app cannot update itself. */
function registerUpdaterHandlers({ ipcMain, service, getMainWindow, getAppOrigin }) {
  const isTrustedSender = createSenderTrustCheck({ getMainWindow, getAppOrigin });
  const handle = (channel, action) =>
    ipcMain.handle(channel, async (event) => {
      if (!service || !isTrustedSender(event)) return { ok: false, code: "unsupported" };
      return { ok: true, state: await action(service) };
    });

  handle(UPDATER_CHANNELS.getState, (updates) => updates.getState());
  handle(UPDATER_CHANNELS.check, (updates) => updates.check({ manual: true }));
  handle(UPDATER_CHANNELS.download, (updates) => updates.download());
  handle(UPDATER_CHANNELS.cancel, (updates) => updates.cancel());
  handle(UPDATER_CHANNELS.install, (updates) => updates.install());

  if (!service) return;
  service.subscribe((state) => {
    const mainWindow = getMainWindow();
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // Only ever to the app's own page.
    try {
      if (new URL(mainWindow.webContents.getURL()).origin !== getAppOrigin()) return;
    } catch {
      return;
    }
    mainWindow.webContents.send(UPDATER_CHANNELS.state, state);
  });
}

/** Call once, after app "ready". */
function registerUpdaterIpc({ getMainWindow, getAppOrigin }) {
  const { app, ipcMain } = require("electron");
  let service = null;

  if (isUpdaterSupported({ platform: process.platform, isPackaged: app.isPackaged, mas: process.mas })) {
    try {
      service = createMacUpdaterService(app);
    } catch (error) {
      // The app must start even if the updater cannot; the download page still works.
      console.warn("[updater] automatic updates are unavailable:", error && error.message);
    }
  }

  registerUpdaterHandlers({ ipcMain, service, getMainWindow, getAppOrigin });

  if (service) {
    // Shortly after launch (never delaying it), then a few times a day for an app left open.
    setTimeout(() => void service.check(), STARTUP_CHECK_DELAY_MS).unref();
    setInterval(() => void service.check(), AUTOMATIC_CHECK_INTERVAL_MS).unref();
  }
}

module.exports = {
  UPDATER_CHANNELS,
  createMacUpdaterService,
  createUpdaterLogger,
  findInstallBlocker,
  isUpdaterSupported,
  redactLogMessage,
  registerUpdaterHandlers,
  registerUpdaterIpc,
};
