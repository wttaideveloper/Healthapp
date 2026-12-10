"use strict";

// Preload for the Health Age window. The window runs with contextIsolation + sandbox and
// without Node integration, so this is the ONLY surface the web app gets to the main
// process. It exposes a few fixed operations and nothing else: raw ipcRenderer, Node APIs,
// file paths and arbitrary channel names are never reachable from page code.

const { contextBridge, ipcRenderer } = require("electron");

const REPORT_PDF_SAVE_CHANNEL = "healthage:report-pdf:save";
const REPORT_PDF_SHARE_CHANNEL = "healthage:report-pdf:share";
const PDF_DOWNLOAD_SAVE_CHANNEL = "healthage:pdf-download:save";
const CSV_DOWNLOAD_SAVE_CHANNEL = "healthage:csv-download:save";
const HISTORY_RECOVERY_SUMMARY_CHANNEL = "healthage:history-recovery:summary";
const HISTORY_RECOVERY_STATUS_CHANNEL = "healthage:history-recovery:status";
const HISTORY_RECOVERY_SCAN_CHANNEL = "healthage:history-recovery:scan";
const HISTORY_RECOVERY_FETCH_CHANNEL = "healthage:history-recovery:fetch";
const HISTORY_RECOVERY_MARK_IMPORTED_CHANNEL = "healthage:history-recovery:mark-imported";
const APP_INFO_CHANNEL = "healthage:app-info:get";
const BILLING_OPEN_CHANNEL = "healthage:billing:open";
const UPDATE_LINK_OPEN_CHANNEL = "healthage:update-link:open";
const DIALOG_SHOW_CHANNEL = "healthage:dialog:show";

// Recovery arguments are reduced to plain strings / an integer before they cross the bridge; the
// main process validates them again and decides eligibility itself.
const asString = (value) => (typeof value === "string" ? value : "");

// Windows only: there, closing window.alert / window.confirm leaves the page unable to type (see
// electron/dialogs.cjs), so the app asks the main process for its message boxes instead. Elsewhere
// the bridge is absent and the app keeps using the page's own dialogs.
const showDialog = (kind, message) =>
  ipcRenderer.invoke(DIALOG_SHOW_CHANNEL, { kind, message: asString(message) });
const dialogBridge =
  process.platform === "win32"
    ? {
        dialog: {
          alert: (message) => showDialog("alert", message).then(() => undefined),
          confirm: (message) => showDialog("confirm", message).then((result) => result?.confirmed === true),
        },
      }
    : {};

// macOS only: in-app updates (see electron/updaterIpc.cjs). Five fixed requests that take no
// arguments, and a listener for state changes that receives the state only, never the IPC event.
const UPDATER_STATE_CHANNEL = "healthage:updater:state";
const updaterBridge =
  process.platform === "darwin"
    ? {
        updater: {
          getState: () => ipcRenderer.invoke("healthage:updater:get-state"),
          check: () => ipcRenderer.invoke("healthage:updater:check"),
          download: () => ipcRenderer.invoke("healthage:updater:download"),
          cancel: () => ipcRenderer.invoke("healthage:updater:cancel"),
          install: () => ipcRenderer.invoke("healthage:updater:install"),
          onState: (listener) => {
            if (typeof listener !== "function") return () => undefined;
            const forward = (_event, state) => listener(state);
            ipcRenderer.on(UPDATER_STATE_CHANNEL, forward);
            return () => ipcRenderer.removeListener(UPDATER_STATE_CHANNEL, forward);
          },
        },
      }
    : {};

// Display text for the Save dialog and the "saved" confirmation. Only these five string fields are
// forwarded; the main process validates and length-limits them again.
const toLabels = (labels) =>
  labels && typeof labels === "object"
    ? {
        title: typeof labels.title === "string" ? labels.title : undefined,
        message: typeof labels.message === "string" ? labels.message : undefined,
        close: typeof labels.close === "string" ? labels.close : undefined,
        saveTitle: typeof labels.saveTitle === "string" ? labels.saveTitle : undefined,
        reveal: typeof labels.reveal === "string" ? labels.reveal : undefined,
      }
    : undefined;

// Copy only the expected fields so nothing else from page code is forwarded.
const toPayload = (input) => ({
  html: input && typeof input.html === "string" ? input.html : "",
  denserHtml:
    input && Array.isArray(input.denserHtml)
      ? input.denserHtml.filter((html) => typeof html === "string").slice(0, 12)
      : [],
  fileName: input && typeof input.fileName === "string" ? input.fileName : "",
  paper: input && input.paper === "A4" ? "A4" : input && input.paper === "Letter" ? "Letter" : "",
  labels: toLabels(input && input.labels),
});

// `bytes` is forwarded untouched (ArrayBuffer or typed array); the main process verifies the
// type, the size and that it really is a PDF before anything is written.
const toDownloadPayload = (input) => ({
  bytes: input ? input.bytes : undefined,
  fileName: input && typeof input.fileName === "string" ? input.fileName : "",
  labels: toLabels(input && input.labels),
});

contextBridge.exposeInMainWorld("healthAgeDesktop", {
  ...dialogBridge,
  ...updaterBridge,
  reportPdf: {
    save: (input) => ipcRenderer.invoke(REPORT_PDF_SAVE_CHANNEL, toPayload(input)),
    share: (input) => ipcRenderer.invoke(REPORT_PDF_SHARE_CHANNEL, toPayload(input)),
  },
  pdfDownload: {
    save: (input) => ipcRenderer.invoke(PDF_DOWNLOAD_SAVE_CHANNEL, toDownloadPayload(input)),
  },
  csvDownload: {
    save: (input) => ipcRenderer.invoke(CSV_DOWNLOAD_SAVE_CHANNEL, toDownloadPayload(input)),
  },
  // Installed version, OS, CPU architecture and distribution channel, for the app update check
  // (see electron/appInfo.cjs). Read-only and takes no arguments.
  app: {
    getInfo: () => ipcRenderer.invoke(APP_INFO_CHANNEL),
  },
  // Opens the Stripe page the backend returned (Checkout to subscribe, the billing portal to
  // manage) in the user's default browser. Only the URL crosses the bridge, reduced to a string;
  // the main process accepts nothing but a Stripe URL of that kind (electron/billing.cjs).
  billing: {
    openCheckout: (url) => ipcRenderer.invoke(BILLING_OPEN_CHANNEL, { kind: "checkout", url: asString(url) }),
    openPortal: (url) => ipcRenderer.invoke(BILLING_OPEN_CHANNEL, { kind: "portal", url: asString(url) }),
  },
  // Opens one validated HTTPS update page in the system browser and returns an explicit result.
  updateLink: {
    open: (url) => ipcRenderer.invoke(UPDATE_LINK_OPEN_CHANNEL, { url: asString(url) }),
  },
  // History saved by earlier desktop versions (see electron/historyRecovery.cjs). `summary` and
  // `status` only ever return counts/progress; the records come back from `fetch`, and only after
  // the main process itself has asked the person to confirm in a native dialog.
  historyRecovery: {
    summary: (ownerId) =>
      ipcRenderer.invoke(HISTORY_RECOVERY_SUMMARY_CHANNEL, { ownerId: asString(ownerId) }),
    status: (ownerId) =>
      ipcRenderer.invoke(HISTORY_RECOVERY_STATUS_CHANNEL, { ownerId: asString(ownerId) }),
    scan: () => ipcRenderer.invoke(HISTORY_RECOVERY_SCAN_CHANNEL, {}),
    fetch: (ownerId, sourceId) =>
      ipcRenderer.invoke(HISTORY_RECOVERY_FETCH_CHANNEL, {
        ownerId: asString(ownerId),
        sourceId: asString(sourceId),
      }),
    markImported: (ownerId, sourceId, count) =>
      ipcRenderer.invoke(HISTORY_RECOVERY_MARK_IMPORTED_CHANNEL, {
        ownerId: asString(ownerId),
        sourceId: asString(sourceId),
        count: Number.isInteger(count) ? count : null,
      }),
  },
});
