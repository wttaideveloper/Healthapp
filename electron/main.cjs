const { app, BrowserWindow, dialog, screen, session, shell } = require("electron");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { registerReportPdfIpc, cleanupStaleShareFiles } = require("./reportPdf.cjs");
const historyRecovery = require("./historyRecovery.cjs");
const { registerHistoryRecoveryIpc } = historyRecovery;
const { registerAppInfoIpc } = require("./appInfo.cjs");
const { registerBillingIpc } = require("./billing.cjs");
const { registerUpdateLinkIpc } = require("./updateLink.cjs");
const { registerDialogIpc } = require("./dialogs.cjs");
const { registerUpdaterIpc } = require("./updaterIpc.cjs");
const { resolveDistFile, isAppRoute } = require("./staticPaths.cjs");
const {
  SECURITY_HEADERS,
  getAllowedExternalUrl,
  isAppOriginUrl,
  isPermissionAllowed
} = require("./security.cjs");

const isDev = !app.isPackaged;
const startUrl = process.env.ELECTRON_START_URL;
const distPath = path.join(__dirname, "..", "dist");
let staticServer;
// Report PDF IPC only trusts requests from this window and this origin.
let activeWindow = null;
let appOrigin = null;

const mimeTypes = {
  ".css": "text/css",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

function startStaticServer() {
  if (staticServer) {
    return staticServer;
  }

  // Expo web exports reference assets from root paths, so packaged Electron
  // serves dist through localhost instead of loading index.html with file://.
  //
  // The export is built for the "/app" base path (app.json `experiments.baseUrl`): index.html asks
  // for "/app/_expo/..." while the files are in dist/_expo/.... staticPaths.cjs strips that prefix,
  // so "/app", "/app/" and "/app/<asset>" map onto dist/ and nothing outside dist/ is reachable.
  staticServer = http.createServer((request, response) => {
    // Every response, including errors, carries the security headers (CSP, nosniff, no framing...).
    // See security.cjs for what the policy allows and why.
    const writeHead = (status, headers) =>
      response.writeHead(status, { ...SECURITY_HEADERS, ...(headers || {}) });

    if (request.method !== "GET" && request.method !== "HEAD") {
      writeHead(405, { Allow: "GET, HEAD" });
      response.end();
      return;
    }

    let pathname;
    try {
      pathname = new URL(request.url, "http://127.0.0.1").pathname;
    } catch {
      writeHead(400);
      response.end("Bad request");
      return;
    }

    const filePath = resolveDistFile(distPath, pathname);
    if (!filePath) {
      writeHead(403);
      response.end("Forbidden");
      return;
    }

    const send = (status, headers, body) => {
      writeHead(status, headers);
      response.end(request.method === "HEAD" ? undefined : body);
    };

    fs.readFile(filePath, (error, data) => {
      if (!error) {
        send(
          200,
          { "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream" },
          data
        );
        return;
      }

      // Only app routes (no file extension) fall back to index.html. A missing script/style/image
      // is a real 404: answering it with HTML is what hid the "/app" base-path mismatch (the
      // browser got index.html where it expected the JavaScript bundle).
      if (!isAppRoute(pathname)) {
        send(404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
        return;
      }

      fs.readFile(path.join(distPath, "index.html"), (indexError, indexData) => {
        if (indexError) {
          send(404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found");
          return;
        }
        send(200, { "Content-Type": "text/html" }, indexData);
      });
    });
  });

  return staticServer;
}

let appServerInfo = null;

// A throw-away, in-memory session (no "persist:" prefix). Only used when the user explicitly chooses
// a temporary session; nothing in it is ever written to the profile, so it cannot leave data behind
// in an origin that the normal session can never reach.
const TEMPORARY_PARTITION = "healthage-temporary-session";
// What the Local Storage backup (taken before any page loads) produced; scanned for old origins.
let startupBackup = null;

function listenOnce(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", onError);
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  });
}

// The profile must really be persistent and writable. If it is not, Chromium can quietly keep
// localStorage in memory, which would look like a working app that forgets everything.
async function findStorageProblem() {
  try {
    if (!session.defaultSession.getStoragePath()) {
      return "Electron is not using a persistent storage folder.";
    }
    const probe = path.join(app.getPath("userData"), `.write-test-${process.pid}`);
    await fs.promises.writeFile(probe, "ok");
    await fs.promises.rm(probe, { force: true });
    return null;
  } catch (error) {
    return `The data folder cannot be written to (${error && error.code ? error.code : "unknown error"}).`;
  }
}

async function askAboutStartupProblem(message, detail) {
  const { response } = await dialog.showMessageBox({
    type: "error",
    message,
    detail:
      `${detail}\n\nNothing has been deleted. You can retry, or use a temporary session in which ` +
      "your saved reports and sign-in are NOT available and nothing you do is saved. Quit and fix " +
      "the problem if you want to keep working with your saved data.",
    buttons: ["Retry", "Use a temporary session", "Quit"],
    defaultId: 0,
    cancelId: 2,
    noLink: true
  });
  return response === 0 ? "retry" : response === 1 ? "temporary" : "quit";
}

// Starts the static server once and reuses it (createWindow() runs again when the macOS Dock icon
// is clicked after the window was closed; the server is still listening then, and listening twice
// throws).
//
// The app's data (sign-in session, report history, settings) lives in the web page's localStorage,
// and the browser keys localStorage by ORIGIN, port included. The server used to listen on a random
// free port (`listen(0)`), so every launch was a brand-new origin with empty storage: the previous
// session's login and report history were still on disk but unreachable, which looks exactly like
// being logged out with an empty History. A fixed port keeps the origin, and therefore the data,
// the same on every launch. It sits outside the OS ephemeral ranges so another program's outgoing
// connection is unlikely to hold it. Changing this number moves the app to a different origin and
// orphans its stored data, so do not change it.
//
// If the fixed port or the profile cannot be used the app does NOT silently start on a different
// origin (that would be a fresh, empty store that real data could be saved into and lost). The user
// chooses: retry, a clearly-labelled temporary session, or quit. Returns null when they quit.
const PREFERRED_PORT = 28719;

async function startAppServer() {
  if (appServerInfo) {
    return appServerInfo;
  }

  for (;;) {
    const problem = await findStorageProblem();
    if (!problem) break;
    const choice = await askAboutStartupProblem("Health Age cannot open its saved data.", problem);
    if (choice === "retry") continue;
    if (choice === "quit") {
      app.quit();
      return null;
    }
    return startTemporaryServer();
  }

  const server = startStaticServer();
  for (;;) {
    try {
      appServerInfo = { url: await listenOnce(server, PREFERRED_PORT), temporary: false };
      return appServerInfo;
    } catch (error) {
      const reason =
        error && error.code === "EADDRINUSE"
          ? `Port ${PREFERRED_PORT} is being used by another program.`
          : `The local server could not start (${error && error.code ? error.code : "unknown error"}).`;
      const choice = await askAboutStartupProblem("Health Age cannot open its saved data.", reason);
      if (choice === "retry") continue;
      if (choice === "quit") {
        app.quit();
        return null;
      }
      return startTemporaryServer(server);
    }
  }
}

async function startTemporaryServer(existingServer) {
  const server = existingServer || startStaticServer();
  appServerInfo = { url: await listenOnce(server, 0), temporary: true };
  historyRecovery.setRecoveryEnabled(false);
  return appServerInfo;
}

const isMainWindowAlive = () => Boolean(activeWindow && !activeWindow.isDestroyed());

// Opens a link in the user's own browser/mail app, but only for https: and mailto: (see
// security.cjs). Anything else is refused: handing an arbitrary URL to the OS can launch other
// programs. Returns whether the link was handed over.
function openExternalSafely(rawUrl) {
  const allowed = getAllowedExternalUrl(rawUrl);
  if (!allowed) {
    console.warn("[main] blocked an external link with an unsupported protocol or form");
    return false;
  }
  shell
    .openExternal(allowed)
    .catch((error) => console.warn("[main] could not open the link:", error && error.message));
  return true;
}

// The app window may only ever show the app's own origin. Anything else (a link without a target, a
// redirect, a file dropped on the window) is blocked in place; a normal web link that the person
// clicked is offered to their browser instead. Redirects are only blocked, never followed outside.
function guardNavigation(event, rest, { openExternally }) {
  const url = event && typeof event.url === "string" ? event.url : rest[0];
  if (isAppOriginUrl(url, appOrigin)) {
    return;
  }
  event.preventDefault();
  if (openExternally) {
    openExternalSafely(url);
  }
}

// Electron grants every permission request unless told otherwise. The app needs none of the
// sensitive ones, so everything is denied except clipboard writes, and only for the app's own origin.
function hardenSession(targetSession) {
  targetSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl =
      (details && details.requestingUrl) || (webContents && webContents.getURL && webContents.getURL());
    callback(isPermissionAllowed(permission, requestingUrl, appOrigin));
  });
  targetSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    isPermissionAllowed(permission, requestingOrigin, appOrigin)
  );
  if (typeof targetSession.setDevicePermissionHandler === "function") {
    targetSession.setDevicePermissionHandler(() => false);
  }
}

// Schedules the history-recovery scan for THIS main window, after the app has loaded (never before,
// so it cannot slow or block startup). It is scheduled again for every new main window (for example
// after the macOS Dock icon reopens the app), and it does nothing when every candidate was already
// resolved on an earlier run, so no hidden window is created unless there is real work to do.
function scheduleRecoveryScan(mainWindow) {
  mainWindow.webContents.once("did-finish-load", () => {
    historyRecovery.startBackgroundScan({
      backup: startupBackup,
      excludePorts: [PREFERRED_PORT],
      delayMs: 4000,
      isMainWindowAlive
    });
  });
}

// createWindow() awaits the server start-up (which may show a dialog), so a second call (Dock click,
// second launch) arriving meanwhile must not open a second window or a second dialog.
let creatingWindow = false;

async function createWindow() {
  if (creatingWindow) {
    return;
  }
  creatingWindow = true;
  try {
    await openMainWindow();
  } finally {
    creatingWindow = false;
  }
}

// Brings the main window forward, or opens a new one if there is none. The check is on the MAIN
// window only: the history-recovery reader is a hidden window that must never count as "the app is
// still open" (it used to stop the Dock icon and a second launch from reopening the app).
async function ensureMainWindow() {
  if (isMainWindowAlive()) {
    if (activeWindow.isMinimized()) {
      activeWindow.restore();
    }
    if (!activeWindow.isVisible()) {
      activeWindow.show();
    }
    activeWindow.focus();
    return;
  }
  await createWindow();
}

async function openMainWindow() {
  const usesDevServer = Boolean(isDev && startUrl);
  let appUrl = null;
  let temporary = false;

  if (!usesDevServer) {
    // Decide where the app is served from BEFORE any window exists, so a temporary session can be
    // given its own in-memory partition from the start.
    const info = await startAppServer();
    if (!info) {
      return; // the user chose to quit
    }
    appUrl = info.url;
    temporary = info.temporary;
  }

  if (temporary) {
    // The temporary session has its own in-memory session; it needs the same permission rules.
    hardenSession(session.fromPartition(TEMPORARY_PARTITION));
  }

  // Fit the window to the screen's usable area. A fixed 800px height / 700px minimum is taller than
  // the work area on common setups (a 1080p laptop at 150% scaling has ~670px above the taskbar),
  // so the bottom of the window - including the assessment's Back/Next row - sat under the taskbar
  // and could not be reached, even when maximized. 700 is still the minimum wherever it fits.
  const { workAreaSize } = screen.getPrimaryDisplay();
  const mainWindow = new BrowserWindow({
    width: Math.min(1200, workAreaSize.width),
    height: Math.min(800, workAreaSize.height),
    minWidth: Math.min(390, workAreaSize.width),
    minHeight: Math.min(700, workAreaSize.height),
    backgroundColor: "#ffffff",
    title: temporary ? "Health Age (temporary session - nothing is saved)" : "Health Age",
    icon: path.join(__dirname, "..", "assets", "healthAge_Icon.png"),
    webPreferences: {
      // The preload only exposes the fixed desktop bridges (see preload.cjs).
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      ...(temporary ? { partition: TEMPORARY_PARTITION } : {})
    }
  });

  activeWindow = mainWindow;
  mainWindow.on("closed", () => {
    if (activeWindow === mainWindow) {
      activeWindow = null;
    }
    // Closing the app window ends any history-recovery work: the hidden reader window is destroyed
    // here, so it can neither keep the process alive (Windows/Linux: "window-all-closed" cannot
    // fire while it exists) nor linger on macOS. Progress is saved per port, so the next launch or
    // Dock reopen simply continues.
    historyRecovery.stopRecovery();
  });

  mainWindow.setMenuBarVisibility(false);

  if (temporary) {
    // Keep the "temporary session" wording visible instead of letting the page title replace it.
    mainWindow.on("page-title-updated", (event) => event.preventDefault());
  }

  // New windows are never created: https:/mailto: links go to the user's browser or mail app,
  // everything else is refused.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: "deny" };
  });
  // Navigation and redirects (main frame and sub-frames) stay on the app's own origin.
  mainWindow.webContents.on("will-navigate", (event, ...rest) =>
    guardNavigation(event, rest, { openExternally: true })
  );
  mainWindow.webContents.on("will-frame-navigate", (event, ...rest) =>
    guardNavigation(event, rest, { openExternally: false })
  );
  mainWindow.webContents.on("will-redirect", (event, ...rest) =>
    guardNavigation(event, rest, { openExternally: false })
  );
  // <webview> is not used; make sure nothing can attach one.
  mainWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());

  if (usesDevServer) {
    appOrigin = new URL(startUrl).origin;
    mainWindow.loadURL(startUrl);
    mainWindow.webContents.openDevTools({ mode: "detach" });
    return;
  }

  appOrigin = new URL(appUrl).origin;
  mainWindow.loadURL(appUrl);

  if (!temporary) {
    scheduleRecoveryScan(mainWindow);
  }

  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: "detach" });
  }
}

// One instance per user profile. Two instances would fight over the fixed port (so the second one
// would silently land on a different origin with different data) and over the profile's storage.
// A second launch just brings the existing window forward.
const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  // A second launch restores the existing window, or opens a new one if the first instance has none
  // (for example it is still starting up after a dialog, or its window was closed).
  app.on("second-instance", () => {
    app
      .whenReady()
      .then(ensureMainWindow)
      .catch((error) => console.warn("[main] could not restore the window:", error && error.message));
  });

  app.whenReady().then(async () => {
    registerReportPdfIpc({
      getMainWindow: () => activeWindow,
      getAppOrigin: () => appOrigin
    });
    registerHistoryRecoveryIpc({
      getMainWindow: () => activeWindow,
      getAppOrigin: () => appOrigin
    });
    // Installed version and distribution channel for the app update check (read-only).
    registerAppInfoIpc({
      getMainWindow: () => activeWindow,
      getAppOrigin: () => appOrigin
    });
    // Opens Stripe Checkout / the billing portal in the user's browser (Stripe URLs only).
    registerBillingIpc({
      getMainWindow: () => activeWindow,
      getAppOrigin: () => appOrigin
    });
    // Opens a validated HTTPS update page and returns an explicit success or failure result.
    registerUpdateLinkIpc({
      getMainWindow: () => activeWindow,
      getAppOrigin: () => appOrigin
    });
    // The app's alert / confirm boxes. window.alert breaks typing on Windows (see dialogs.cjs).
    registerDialogIpc({
      getMainWindow: () => activeWindow,
      getAppOrigin: () => appOrigin
    });
    // In-app updates for the macOS download (does nothing on other platforms; see updaterIpc.cjs).
    registerUpdaterIpc({
      getMainWindow: () => activeWindow,
      getAppOrigin: () => appOrigin
    });
    // Deny every permission request except the few the app needs (see hardenSession).
    hardenSession(session.defaultSession);

    // Drop report PDFs left in the temp folder by earlier macOS share-sheet sessions (never one that
    // may still be being shared; see reportPdf.cjs).
    cleanupStaleShareFiles();

    // Legacy history recovery is DEFERRED for this release (historyRecovery.cjs RECOVERY_DEFERRED):
    // no raw Local Storage backup is made (it would copy session tokens and health records for a
    // feature that is switched off) and no scan runs. Existing backups and recovery files are left
    // exactly as they are.
    //
    // When recovery is re-enabled: copy the profile's Local Storage folder BEFORE any page loads (and
    // so before Chromium opens it) so there is always a raw backup of every origin's data, including
    // history that earlier versions saved under random ports. Never throws; capped at 15s so it
    // cannot block startup. If the cap is reached the copy is ABANDONED (not left running): once a
    // window loads the app, Chromium may change the folder, and a copy taken meanwhile must never be
    // marked complete.
    if (historyRecovery.RECOVERY_DEFERRED) {
      startupBackup = { status: "deferred", dir: null };
    } else if (!(isDev && startUrl)) {
      let abandoned = false;
      startupBackup = await Promise.race([
        historyRecovery.backupLocalStorage({ isAbandoned: () => abandoned }),
        new Promise((resolve) =>
          setTimeout(() => {
            abandoned = true;
            resolve({ status: "timeout", dir: null });
          }, 15000)
        )
      ]);
    }

    createWindow().catch((error) =>
      console.warn("[main] could not open the window:", error && error.message)
    );

    // macOS: clicking the Dock icon after the window was closed. Only the MAIN window counts.
    app.on("activate", () => {
      ensureMainWindow().catch((error) =>
        console.warn("[main] could not reopen the window:", error && error.message)
      );
    });
  });
}

// Never leave a hidden recovery reader behind while the app is quitting.
app.on("before-quit", () => {
  historyRecovery.stopRecovery();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
