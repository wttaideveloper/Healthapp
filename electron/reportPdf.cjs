"use strict";

// Main-process implementation of "Save PDF" / "Share Report" for the desktop app, plus saving
// the bundled questionnaire / blank-report template PDFs.
//
// The renderer sends the report HTML over IPC (see preload.cjs). It is rendered to a PDF
// here with Chromium's own printToPDF in a hidden, locked-down window, validated, and then
// either written through a native Save dialog or handed to the macOS share sheet.
// Template PDFs arrive as bytes, are validated the same way, and use the same Save dialog.
// After any successful save a native confirmation names the file and folder and offers to
// reveal it in Finder; the renderer never supplies or receives a path to open.
// Everything is local: report data is never sent to a server or an external PDF service.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { types: utilTypes } = require("util");
const { BrowserWindow, ShareMenu, app, dialog, ipcMain, session, shell } = require("electron");
const { PDFDocument } = require("pdf-lib");
const { createSenderTrustCheck } = require("./trust.cjs");

const SAVE_CHANNEL = "healthage:report-pdf:save";
const SHARE_CHANNEL = "healthage:report-pdf:share";
// Saves a ready-made PDF (the bundled questionnaire / blank report templates) through the
// same Save dialog, validation and confirmation as the generated report.
const DOWNLOAD_CHANNEL = "healthage:pdf-download:save";
const CSV_DOWNLOAD_CHANNEL = "healthage:csv-download:save";

// Bundled templates are at most ~8 MB; this only bounds what a renderer can push over IPC.
const MAX_DOWNLOAD_PDF_BYTES = 64 * 1024 * 1024;
const MAX_DOWNLOAD_CSV_BYTES = 16 * 1024 * 1024;
const MAX_LABEL_LENGTH = 120;
const MAX_HTML_LENGTH = 1024 * 1024;
// Smaller-type versions of the same report, tried while it does not fit on one page.
const MAX_DENSER_DOCUMENTS = 12;
// Chromium rejects browser-initiated navigations to URLs longer than 2 MB.
const MAX_DATA_URL_LENGTH = 1900000;
const MAX_FILE_NAME_LENGTH = 120;
const RENDER_TIMEOUT_MS = 30 * 1000;
// A real report PDF with embedded fonts is far larger; anything this small is an empty shell.
const MIN_PDF_BYTES = 1024;
const RENDER_PARTITION = "healthage-report-pdf-render"; // no "persist:" prefix => in-memory
const SHARE_DIR_NAME = "HealthAgeReportShare";
// Shared files are only removed once they are this old, never right after sharing, because
// the share target (Mail, AirDrop, ...) may still be reading them.
const SHARE_FILE_MAX_AGE_MS = 2 * 60 * 60 * 1000;
// A share created by THIS running app is additionally protected for longer, whatever its age on
// disk says, and is never removed by the sweep that runs just before another share.
const SHARE_IN_USE_PROTECT_MS = 6 * 60 * 60 * 1000;
const SHARE_SWEEP_INTERVAL_MS = 30 * 60 * 1000;
// Only folders this module created (a UUID each) are ever removed from the share root.
const SHARE_ENTRY_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class ReportPdfError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ReportPdfError";
    this.code = code;
  }
}

function failure(error) {
  if (error instanceof ReportPdfError) {
    return { ok: false, code: error.code, message: error.message };
  }
  // Never forward raw error text (it can contain file paths); log it for diagnostics only.
  console.error("[report-pdf] unexpected error:", error && error.message ? error.message : error);
  return { ok: false, code: "generation-failed", message: "The PDF could not be created." };
}

const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function sanitizeFileName(rawName, extension = "pdf") {
  const ext = extension === "csv" ? "csv" : "pdf";
  const extRe = new RegExp(`\\.${ext}$`, "i");
  let stem = typeof rawName === "string" ? rawName : "";
  stem = stem.replace(/\\/g, "/").split("/").pop() || "";
  stem = stem
    .replace(extRe, "")
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (stem.length > MAX_FILE_NAME_LENGTH) {
    stem = stem.slice(0, MAX_FILE_NAME_LENGTH).replace(/[.\s]+$/g, "");
  }
  if (!stem) stem = ext === "csv" ? "Health_Age_Reports" : "Health_Age_Report";
  if (RESERVED_WINDOWS_NAMES.test(stem)) stem = `_${stem}`;
  return `${stem}.${ext}`;
}

// Text for the "saved" confirmation. The renderer supplies translated strings; they are only
// ever displayed (never interpreted), and anything missing or oversized falls back to English.
const DEFAULT_SAVED_LABELS = {
  title: "Success",
  message: "PDF saved successfully.",
  close: "Close",
  // Optional, null = use this process's own wording (the Save dialog title, and the platform's
  // name for its file manager on the reveal button).
  saveTitle: null,
  reveal: null,
};

function cleanLabel(value, fallback) {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return cleaned.length > 0 && cleaned.length <= MAX_LABEL_LENGTH ? cleaned : fallback;
}

const DEFAULT_CSV_SAVED_LABELS = {
  title: "Success",
  message: "CSV saved successfully.",
  close: "Close",
  saveTitle: "Save CSV",
  reveal: null,
};

function parseSavedLabels(raw, defaults = DEFAULT_SAVED_LABELS) {
  const labels = raw && typeof raw === "object" ? raw : {};
  return {
    title: cleanLabel(labels.title, defaults.title),
    message: cleanLabel(labels.message, defaults.message),
    close: cleanLabel(labels.close, defaults.close),
    saveTitle: cleanLabel(labels.saveTitle, defaults.saveTitle),
    reveal: cleanLabel(labels.reveal, defaults.reveal),
  };
}

function parsePayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new ReportPdfError("invalid-input", "There is no report content to export.");
  }
  const { html, denserHtml = [], fileName, labels, paper } = payload;
  if (!Array.isArray(denserHtml) || denserHtml.length > MAX_DENSER_DOCUMENTS) {
    throw new ReportPdfError("invalid-input", "There is no report content to export.");
  }
  const documents = [html, ...denserHtml];
  if (documents.some((document) => typeof document !== "string" || document.trim().length === 0)) {
    throw new ReportPdfError("invalid-input", "There is no report content to export.");
  }
  if (documents.some((document) => document.length > MAX_HTML_LENGTH)) {
    throw new ReportPdfError("invalid-input", "The report is too large to export.");
  }
  if (paper !== "A4" && paper !== "Letter") {
    throw new ReportPdfError("invalid-input", "Select A4 or US Letter paper before exporting.");
  }
  return { documents, paper, fileName: sanitizeFileName(fileName), labels: parseSavedLabels(labels) };
}

function parseDownloadPayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new ReportPdfError("invalid-input", "There is no PDF data to save.");
  }
  const { bytes, fileName, labels } = payload;
  // util.types checks are realm-independent, unlike `instanceof`, for IPC-cloned values.
  let buffer;
  if (utilTypes.isAnyArrayBuffer(bytes)) {
    buffer = Buffer.from(bytes);
  } else if (ArrayBuffer.isView(bytes)) {
    buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } else {
    throw new ReportPdfError("invalid-input", "There is no PDF data to save.");
  }
  if (buffer.length > MAX_DOWNLOAD_PDF_BYTES) {
    throw new ReportPdfError("invalid-input", "The PDF is too large to save.");
  }
  return { buffer, fileName: sanitizeFileName(fileName), labels: parseSavedLabels(labels) };
}

function parseCsvDownloadPayload(payload) {
  if (!payload || typeof payload !== "object") {
    throw new ReportPdfError("invalid-input", "There is no CSV data to save.");
  }
  const { bytes, fileName, labels } = payload;
  let buffer;
  if (utilTypes.isAnyArrayBuffer(bytes)) {
    buffer = Buffer.from(bytes);
  } else if (ArrayBuffer.isView(bytes)) {
    buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  } else {
    throw new ReportPdfError("invalid-input", "There is no CSV data to save.");
  }
  if (buffer.length < 1) {
    throw new ReportPdfError("invalid-input", "There is no CSV data to save.");
  }
  if (buffer.length > MAX_DOWNLOAD_CSV_BYTES) {
    throw new ReportPdfError("invalid-input", "The CSV is too large to save.");
  }
  // CSV is UTF-8 text; reject NULs so this channel cannot be used to drop a binary.
  if (buffer.includes(0)) {
    throw new ReportPdfError("invalid-input", "The CSV data is not valid text.");
  }
  return {
    buffer,
    fileName: sanitizeFileName(fileName, "csv"),
    labels: parseSavedLabels(labels, DEFAULT_CSV_SAVED_LABELS),
  };
}

// `subject` only changes the wording of the messages ("generated PDF" for the report that is
// rendered here, "PDF file" for a template handed over by the renderer).
//
// Structural check, not a full parse: a PDF file starts with "%PDF-<major>.<minor>" and ends with
// "startxref <offset> %%EOF", where the offset points at the cross-reference data inside the file.
// That rejects an HTML or JSON error page saved under a .pdf name, an empty shell, a truncated file
// (no trailer) and a trailer that points outside the file, without needing a PDF library here. It
// holds for classic and compressed (object-stream) cross-references alike, so every PDF the app
// produces or bundles passes.
const PDF_HEADER = /^%PDF-[12]\.\d/;
const PDF_TAIL_WINDOW = 2048;

function assertValidPdf(buffer, subject = "generated PDF") {
  if (!Buffer.isBuffer(buffer) || buffer.length < MIN_PDF_BYTES) {
    throw new ReportPdfError("invalid-pdf", `The ${subject} was empty, so it was not saved.`);
  }
  if (!PDF_HEADER.test(buffer.subarray(0, 8).toString("latin1"))) {
    throw new ReportPdfError(
      "invalid-pdf",
      `The ${subject} is damaged (it is not a valid PDF), so it was not saved.`
    );
  }

  const tail = buffer.subarray(Math.max(0, buffer.length - PDF_TAIL_WINDOW)).toString("latin1");
  const eofIndex = tail.lastIndexOf("%%EOF");
  if (eofIndex === -1) {
    throw new ReportPdfError("invalid-pdf", `The ${subject} is incomplete, so it was not saved.`);
  }
  const trailer = /startxref\s+(\d+)\s*$/.exec(tail.slice(0, eofIndex));
  const xrefOffset = trailer ? Number(trailer[1]) : NaN;
  if (!Number.isSafeInteger(xrefOffset) || xrefOffset <= 0 || xrefOffset >= buffer.length) {
    throw new ReportPdfError(
      "invalid-pdf",
      `The ${subject} is damaged (its index is missing or wrong), so it was not saved.`
    );
  }
}

async function assertReportPdf(buffer, paper) {
  assertValidPdf(buffer);
  let pdf;
  try {
    pdf = await PDFDocument.load(buffer);
  } catch {
    throw new ReportPdfError("invalid-pdf", "The generated report PDF structure could not be read.");
  }
  const pages = pdf.getPages();
  if (pages.length > 1) {
    throw new ReportPdfError("page-overflow", "The report did not fit on one page. Reduce the report content and try again.");
  }
  if (pages.length !== 1) {
    throw new ReportPdfError("invalid-pdf", "The generated report PDF has no page.");
  }
  const size = pages[0].getSize();
  const expected = paper === "A4" ? { width: 595.28, height: 841.89 } : { width: 612, height: 792 };
  if (Math.abs(size.width - expected.width) > 1.5 || Math.abs(size.height - expected.height) > 1.5) {
    throw new ReportPdfError("invalid-pdf", `The report page size did not match ${paper}. Please try again.`);
  }
  console.info(`[report-pdf] validated ${paper} report: 1 page, ${Math.round(size.width)}x${Math.round(size.height)} pt`);
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new ReportPdfError("generation-failed", "Creating the PDF took too long.")),
      ms
    );
  });
  // If the timeout wins, the original promise may still reject later; don't leave it unhandled.
  promise.catch(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let renderSession = null;

// The report is plain HTML + CSS. Rendering happens in a session that blocks every request
// except data: URLs, in a window with JavaScript, Node and popups disabled, so a hostile
// value inside the report (for example a crafted name) cannot run code or reach the network.
function getRenderSession() {
  if (renderSession) return renderSession;
  renderSession = session.fromPartition(RENDER_PARTITION);
  renderSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith("data:") });
  });
  renderSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  return renderSession;
}

function toDataUrl(html) {
  const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    throw new ReportPdfError("invalid-input", "The report is too large to export.");
  }
  return dataUrl;
}

// `documents` is the same report from the largest type to the smallest. The first one that Chromium puts on exactly
// one page of the selected paper is the result.
async function renderReportPdf(documents, paper) {
  const renderWindow = new BrowserWindow({
    show: false,
    width: 816,
    height: 1056,
    webPreferences: {
      session: getRenderSession(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  renderWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  renderWindow.webContents.on("will-navigate", (event) => event.preventDefault());

  try {
    let overflow = null;
    for (const html of documents) {
      const dataUrl = toDataUrl(html);
      const buffer = await withTimeout(
        (async () => {
          await renderWindow.loadURL(dataUrl);
          // The report is a print document that declares its own paper with CSS @page (see
          // src/components/utils/reportHtml.ts). preferCSSPageSize makes Chromium use that page, and `pageSize`
          // is the same selection for a document that declares none. The size of this hidden window is
          // irrelevant: the PDF is laid out for the paper, never for a window or a phone screen.
          // printBackground keeps the tinted panels.
          return renderWindow.webContents.printToPDF({
            pageSize: paper,
            printBackground: true,
            preferCSSPageSize: true,
          });
        })(),
        RENDER_TIMEOUT_MS
      );
      try {
        await assertReportPdf(buffer, paper);
        return buffer;
      } catch (error) {
        if (!(error instanceof ReportPdfError) || error.code !== "page-overflow") throw error;
        overflow = error;
      }
    }
    throw overflow;
  } catch (error) {
    if (error instanceof ReportPdfError) throw error;
    console.error("[report-pdf] render failed:", error && error.message ? error.message : error);
    throw new ReportPdfError("generation-failed", "The report could not be converted to a PDF.");
  } finally {
    if (!renderWindow.isDestroyed()) renderWindow.destroy();
  }
}

function describeFileError(error) {
  switch (error && error.code) {
    case "EACCES":
    case "EPERM":
      return "The app does not have permission to save to that location.";
    case "ENOSPC":
      return "There is not enough free disk space to save the PDF.";
    case "ENOENT":
      return "The selected folder no longer exists.";
    case "EROFS":
      return "The selected location is read-only.";
    default:
      return "The PDF file could not be written.";
  }
}

// Writes to a temporary sibling first and renames, so a failure part-way (disk full,
// permissions) never leaves a truncated file or destroys an existing one at the target.
async function writePdfFile(targetPath, buffer) {
  const tempPath = path.join(
    path.dirname(targetPath),
    `.${path.basename(targetPath)}.${crypto.randomBytes(6).toString("hex")}.tmp`
  );
  try {
    await fs.promises.writeFile(tempPath, buffer);
    const stat = await fs.promises.stat(tempPath);
    if (stat.size !== buffer.length) {
      throw new Error("size mismatch after write");
    }
    await fs.promises.rename(tempPath, targetPath);
  } catch (error) {
    await fs.promises.rm(tempPath, { force: true }).catch(() => {});
    throw new ReportPdfError("write-failed", describeFileError(error));
  }
}

// Share folders created by THIS running app (folder path -> creation time). The share sheet has no
// "finished" callback, so the only safe signal that a file is still wanted is "recently shared".
const activeShares = new Map();

// Removes old share folders. A folder is only ever removed when ALL of these hold:
//   - it is one of ours (named like a UUID, inside our own share root, not a symlink);
//   - it is older than SHARE_FILE_MAX_AGE_MS on disk;
//   - it was not created by this running app within SHARE_IN_USE_PROTECT_MS (a share the person may
//     still be sending, e.g. a Mail draft left open).
// A share started by an earlier run of the app is protected by the on-disk age alone.
async function cleanupStaleShareFiles() {
  const root = path.join(app.getPath("temp"), SHARE_DIR_NAME);
  try {
    const entries = await fs.promises.readdir(root);
    const now = Date.now();
    await Promise.all(
      entries.map(async (name) => {
        if (!SHARE_ENTRY_NAME.test(name)) return; // not ours
        const entryPath = path.join(root, name);

        const sharedAt = activeShares.get(entryPath);
        if (sharedAt !== undefined) {
          if (now - sharedAt < SHARE_IN_USE_PROTECT_MS) return; // may still be in use
          activeShares.delete(entryPath);
        }

        const stat = await fs.promises.lstat(entryPath);
        if (!stat.isDirectory()) return; // never follow or remove a symlink or stray file
        if (now - stat.mtimeMs > SHARE_FILE_MAX_AGE_MS) {
          await fs.promises.rm(entryPath, { recursive: true, force: true });
        }
      })
    );
  } catch (error) {
    if (!error || error.code !== "ENOENT") {
      console.warn("[report-pdf] could not clean old shared files:", error && error.message);
    }
  }
}

// The macOS share sheet needs a real file on disk. It lives in a private (0700) per-share
// folder under the OS temp directory so it can carry its friendly name.
async function writeShareFile(fileName, buffer) {
  const root = path.join(app.getPath("temp"), SHARE_DIR_NAME);
  try {
    await fs.promises.mkdir(root, { recursive: true, mode: 0o700 });
    // The share root must be a real directory of ours, never a link someone else put there.
    const rootStat = await fs.promises.lstat(root);
    if (!rootStat.isDirectory()) {
      throw new Error("the share folder is not a directory");
    }
    await cleanupStaleShareFiles();
    const dir = path.join(root, crypto.randomUUID());
    await fs.promises.mkdir(dir, { mode: 0o700 });
    activeShares.set(dir, Date.now());
    const filePath = path.join(dir, fileName);
    await fs.promises.writeFile(filePath, buffer, { mode: 0o600 });
    const stat = await fs.promises.stat(filePath);
    if (stat.size !== buffer.length) {
      throw new Error("size mismatch after write");
    }
    return { dir, filePath };
  } catch (error) {
    throw new ReportPdfError("write-failed", describeFileError(error));
  }
}

let shareSweepTimer = null;

// Long-running sessions never relaunch, so sweep periodically as well. The timer never keeps the
// app alive.
function startShareSweepTimer() {
  if (shareSweepTimer) return;
  shareSweepTimer = setInterval(() => {
    cleanupStaleShareFiles().catch(() => {});
  }, SHARE_SWEEP_INTERVAL_MS);
  if (typeof shareSweepTimer.unref === "function") shareSweepTimer.unref();
}

// Where the Save dialog opens: the folder used for the previous save in this session, else the
// user's Downloads folder (the place they look first, and shown in the Finder sidebar).
let lastSaveDirectory = null;

function getDefaultSaveDirectory() {
  return lastSaveDirectory || app.getPath("downloads");
}

function defaultRevealLabel() {
  if (process.platform === "darwin") return "Show in Finder";
  if (process.platform === "win32") return "Show in File Explorer";
  return "Show in Folder";
}

// Native confirmation shown only AFTER the file has been written. It names the file and its
// folder and offers to reveal it. The path never travels back through the renderer: the reveal
// happens here, on the file this process just wrote. Returns whether the confirmation was shown.
async function confirmSaved(window, filePath, labels) {
  try {
    const { response } = await dialog.showMessageBox(window, {
      type: "info",
      title: labels.title,
      message: labels.message,
      detail: `${path.basename(filePath)}\n${path.dirname(filePath)}`,
      buttons: [labels.reveal || defaultRevealLabel(), labels.close],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    });
    if (response === 0) {
      shell.showItemInFolder(filePath);
    }
    return true;
  } catch (error) {
    console.warn("[report-pdf] could not show the saved confirmation:", error && error.message);
    return false;
  }
}

// Shared by the generated report and by downloaded templates: native Save dialog, then an
// atomic write, then the confirmation. Cancelling the dialog is a normal outcome, not an error,
// and the confirmation is never shown unless the write succeeded.
async function saveWithDialog(window, buffer, fileName, labels, dialogTitle, kind = "pdf") {
  const extension = kind === "csv" ? "csv" : "pdf";
  const filterName = kind === "csv" ? "CSV" : "PDF";
  const extRe = new RegExp(`\\.${extension}$`, "i");
  const choice = await dialog.showSaveDialog(window, {
    title: dialogTitle,
    defaultPath: path.join(getDefaultSaveDirectory(), fileName),
    filters: [{ name: filterName, extensions: [extension] }],
    properties: ["createDirectory"],
  });
  if (choice.canceled || !choice.filePath) {
    return { ok: true, status: "cancelled" };
  }

  const targetPath = extRe.test(choice.filePath) ? choice.filePath : `${choice.filePath}.${extension}`;
  await writePdfFile(targetPath, buffer);
  lastSaveDirectory = path.dirname(targetPath);

  const confirmed = await confirmSaved(window, targetPath, labels);
  return { ok: true, status: "saved", filePath: targetPath, confirmed };
}

async function runSave({ documents, paper, fileName, labels }, window) {
  const pdf = await renderReportPdf(documents, paper);
  return saveWithDialog(window, pdf, fileName, labels, labels.saveTitle || "Save Health Report");
}

async function runDownload({ buffer, fileName, labels }, window) {
  assertValidPdf(buffer, "PDF file");
  return saveWithDialog(window, buffer, fileName, labels, labels.saveTitle || "Save PDF");
}

async function runCsvDownload({ buffer, fileName, labels }, window) {
  return saveWithDialog(window, buffer, fileName, labels, labels.saveTitle || "Save CSV", "csv");
}

async function runShare({ documents, paper, fileName, labels }, window) {
  if (process.platform !== "darwin") {
    // Electron exposes the native share sheet only on macOS. Do not silently turn Share into
    // Save on Windows; the renderer presents its desktop sharing options instead.
    throw new ReportPdfError("sharing-unavailable", "Desktop file sharing is not available.");
  }

  const pdf = await renderReportPdf(documents, paper);
  const shared = await writeShareFile(fileName, pdf);
  try {
    // ShareMenu has no completion callback: the system sheet owns the outcome from here, so
    // we report "handed-off" (not "shared") and the app shows no success message.
    new ShareMenu({ filePaths: [shared.filePath] }).popup({ window });
  } catch (error) {
    console.error("[report-pdf] share sheet failed:", error && error.message ? error.message : error);
    // The sheet never opened, so nothing can be reading the file: safe to remove right away.
    activeShares.delete(shared.dir);
    await fs.promises.rm(shared.dir, { recursive: true, force: true }).catch(() => {});
    throw new ReportPdfError("sharing-unavailable", "The macOS share sheet could not be opened.");
  }
  return { ok: true, status: "handed-off" };
}

function registerReportPdfIpc({ getMainWindow, getAppOrigin }) {
  let jobInFlight = false;
  startShareSweepTimer();

  // Only the app's own top-level page in the app's own window may request exports
  // (same rule as every other desktop IPC channel; see trust.cjs).
  const isTrustedSender = createSenderTrustCheck({ getMainWindow, getAppOrigin });

  function handle(channel, parse, run) {
    ipcMain.handle(channel, async (event, payload) => {
      if (!isTrustedSender(event)) {
        return { ok: false, code: "unsupported", message: "The request was rejected." };
      }
      if (jobInFlight) {
        return {
          ok: false,
          code: "busy",
          message: "Another export is already in progress.",
        };
      }
      jobInFlight = true;
      try {
        const request = parse(payload);
        const window = BrowserWindow.fromWebContents(event.sender);
        if (!window || window.isDestroyed()) {
          throw new ReportPdfError("unsupported", "The report window is not available.");
        }
        return await run(request, window);
      } catch (error) {
        return failure(error);
      } finally {
        jobInFlight = false;
      }
    });
  }

  handle(SAVE_CHANNEL, parsePayload, runSave);
  handle(SHARE_CHANNEL, parsePayload, runShare);
  handle(DOWNLOAD_CHANNEL, parseDownloadPayload, runDownload);
  handle(CSV_DOWNLOAD_CHANNEL, parseCsvDownloadPayload, runCsvDownload);
}

module.exports = { registerReportPdfIpc, cleanupStaleShareFiles, assertReportPdf };
