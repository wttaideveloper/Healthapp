"use strict";

// The macOS update lifecycle: one state machine around electron-updater's autoUpdater. Everything it
// needs is passed in (no Electron imports), so it can be tested with plain node.
//
//   idle -> checking -> up-to-date | available | error
//   available -> downloading -> downloaded | cancelled | error
//   downloaded -> installing -> (the app restarts) | error
//
// Nothing is downloaded or installed unless the person asks for it, and only one operation runs at a
// time: a request that does not fit the current state changes nothing and returns that state.

const { findUpdateInfoProblem } = require("./updateFeed.cjs");

// Installing normally takes well under a minute. If macOS neither restarts the app nor reports an
// error, the screen must not say "Installing" forever.
const INSTALL_TIMEOUT_MS = 5 * 60 * 1000;

const HOLDS_AN_UPDATE = new Set(["downloading", "downloaded", "installing"]);

/** Turns whatever electron-updater, Chromium or macOS reported into one of a few codes the UI explains. */
function classifyUpdateError(error) {
  const text = `${(error && error.code) || ""} ${(error && error.message) || error || ""}`;
  if (/ERR_CHECKSUM_MISMATCH|checksum mismatch/i.test(text)) return "checksum";
  if (/read-only volume/i.test(text)) return "location";
  if (/code signature|code requirement|did not pass validation|SQRLCodeSignature/i.test(text)) return "signature";
  if (/ENOSPC|no space left|disk is full/i.test(text)) return "disk-space";
  // ERR_BLOCKED_BY_CLIENT is the app's own guard refusing an address outside the update folder.
  if (/ERR_UPDATER_(INVALID_UPDATE_INFO|INVALID_VERSION|ZIP_FILE_NOT_FOUND|NO_FILES_PROVIDED)|ERR_BLOCKED_BY_CLIENT/i.test(text)) {
    return "invalid-metadata";
  }
  if (/ERR_UPDATER_CHANNEL_FILE_NOT_FOUND|HTTP_ERROR_\d{3}|HttpError/i.test(text)) return "server";
  if (/net::ERR_|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|socket hang up|timed out|aborted/i.test(text)) {
    return "network";
  }
  return "unknown";
}

const toPercent = (value) => Math.min(100, Math.max(0, Math.floor(Number(value) || 0)));

function createUpdaterService({
  updater,
  feedUrl,
  currentVersion,
  createCancellationToken,
  // Returns an error code when this copy of the app cannot be replaced (see updaterIpc.cjs).
  getInstallBlocker = () => null,
  logger = console,
  installTimeoutMs = INSTALL_TIMEOUT_MS,
}) {
  // The person decides when to download and when to restart.
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.allowDowngrade = false;
  updater.allowPrerelease = false;

  let state = Object.freeze({
    status: "idle",
    currentVersion,
    latestVersion: null,
    progressPercent: null,
    error: null,
  });
  const listeners = new Set();
  let checkInFlight = null;
  let reportCheckFailure = false;
  let downloadToken = null;
  let installTimer = null;

  const publish = (patch) => {
    state = Object.freeze({ ...state, ...patch });
    for (const listener of listeners) {
      try {
        listener(state);
      } catch (error) {
        logger.warn(`a state listener failed: ${error && error.message}`);
      }
    }
  };

  const fail = (stage, error, code = classifyUpdateError(error)) => {
    clearTimeout(installTimer);
    logger.warn(`${stage} failed (${code}): ${(error && error.message) || error}`);
    publish({ status: "error", progressPercent: null, error: Object.freeze({ code, stage }) });
  };

  updater.on("download-progress", (progress) => {
    if (state.status !== "downloading") return;
    publish({ progressPercent: toPercent(progress && progress.percent) });
  });

  // Checking and downloading also reject their promises and are handled there. Installing reports
  // only through this event. (An EventEmitter without an "error" listener would crash the app.)
  updater.on("error", (error) => {
    if (state.status === "installing") fail("install", error);
  });

  async function runCheck() {
    const before = state;
    publish({ status: "checking", progressPercent: null, error: null });
    try {
      const result = await updater.checkForUpdates();
      if (!result) throw new Error("The updater is not active in this build");

      if (!result.isUpdateAvailable) {
        publish({ status: "up-to-date", latestVersion: null });
        return state;
      }

      const problem = findUpdateInfoProblem(result.updateInfo, feedUrl);
      if (problem) {
        const error = new Error(`Rejected the update information: ${problem}`);
        error.code = "ERR_UPDATER_INVALID_UPDATE_INFO";
        throw error;
      }
      publish({ status: "available", latestVersion: result.updateInfo.version });
    } catch (error) {
      if (reportCheckFailure) {
        fail("check", error);
      } else {
        // A background check that fails says nothing: go back to what was known before it.
        logger.warn(`background check failed (${classifyUpdateError(error)}): ${error && error.message}`);
        publish(before);
      }
    }
    return state;
  }

  /** `manual` is a person pressing the button: only then is a failed check shown to them. */
  function check({ manual = false } = {}) {
    if (HOLDS_AN_UPDATE.has(state.status)) return Promise.resolve(state);
    if (manual) reportCheckFailure = true;
    if (!checkInFlight) {
      checkInFlight = runCheck().finally(() => {
        checkInFlight = null;
        reportCheckFailure = false;
      });
    }
    return checkInFlight;
  }

  function startDownload() {
    const token = createCancellationToken();
    downloadToken = token;
    publish({ status: "downloading", progressPercent: 0, error: null });

    Promise.resolve()
      .then(() => updater.downloadUpdate(token))
      .then(
        () => publish({ status: "downloaded", progressPercent: null }),
        (error) => {
          if (token.cancelled) publish({ status: "cancelled", progressPercent: null });
          else fail("download", error);
        }
      )
      .finally(() => {
        if (downloadToken === token) downloadToken = null;
      });
  }

  /** Starts the download and returns at once; progress arrives through `subscribe`. */
  async function download() {
    if (HOLDS_AN_UPDATE.has(state.status)) return state;
    // After a failure or a cancellation, ask the server again first: the release may have changed.
    if (state.status !== "available") await check({ manual: true });
    if (state.status !== "available") return state;

    const blocker = getInstallBlocker();
    if (blocker) {
      fail("download", new Error("This copy of the app cannot be replaced"), blocker);
      return state;
    }
    startDownload();
    return state;
  }

  function cancel() {
    if (state.status === "downloading" && downloadToken) downloadToken.cancel();
    return state;
  }

  /** Closes the app, installs the downloaded update and starts it again. Only after a download. */
  function install() {
    const retrying = state.status === "error" && state.error.stage === "install";
    if (state.status !== "downloaded" && !retrying) return state;

    publish({ status: "installing", error: null });
    clearTimeout(installTimer);
    installTimer = setTimeout(() => {
      if (state.status === "installing") fail("install", new Error("Installing did not finish"), "unknown");
    }, installTimeoutMs);
    if (installTimer.unref) installTimer.unref();

    try {
      updater.quitAndInstall();
    } catch (error) {
      fail("install", error);
    }
    return state;
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return { getState: () => state, subscribe, check, download, cancel, install };
}

module.exports = { classifyUpdateError, createUpdaterService };
