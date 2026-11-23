"use strict";

// Best-effort, CONSERVATIVE recovery of report history that earlier desktop versions lost track of.
//
// WHY: those versions served the app from http://127.0.0.1:<random port>, and Chromium keys
// localStorage (where the web build keeps reports, groups and the session) by origin INCLUDING the
// port. Every launch was therefore a new, empty origin; the data of earlier launches is still in
// the profile's `Local Storage/leveldb` folder but nothing can reach it any more.
//
// WHAT ELECTRON GIVES US (verified against the installed Electron 36 typings): there is no API to
// list or read another origin's localStorage. The only storage calls are destructive
// (`clearStorageData`/`clearData`), `flushStorageData`, and `getStoragePath`. The only supported
// way to read an origin's localStorage is to load a page FROM that origin in Chromium.
//
// WHAT THIS MODULE DOES (and what it will never do):
//   1. BACKUP first. A raw copy of the profile's `Local Storage` folder is taken before any page
//      touches it. The copy is made in a temporary folder, verified file by file, given a
//      completion marker, and only then renamed into place, so a half-made copy can never be
//      mistaken for a complete one. The FIRST complete backup is pinned and is never pruned
//      automatically; later backups (once a day, newest 10 unpinned kept) are pruned.
//   2. DISCOVER candidate old origins by reading (never writing) the backup copy's files and
//      looking for the text `http://127.0.0.1:<port>`. This is a HEURISTIC: LevelDB prefix-compresses
//      keys and may compress blocks, so it can miss a port (the data stays where it is) or name a port
//      that holds nothing (harmless). Its on-disk format for this app has NOT been verified against a
//      real client profile. An empty result is therefore never evidence that nothing exists, and the
//      app says so (see `status`).
//   3. READ each candidate through Chromium itself: a throw-away loopback server is bound to that
//      exact port and ONE hidden window (reused for every port, destroyed when the scan ends or the
//      app window closes) loads it in the app's persistent session, so the page sees that origin's
//      real localStorage. Only `getItem` is ever called. A read that FAILS is recorded as a failure
//      and retried on a later run; only a successful read that finds nothing is recorded as empty.
//   4. STAGE what was read as a verbatim, content-addressed JSON file (never overwritten, never
//      deleted by this module) in our own folder.
//   5. QUARANTINE by default. A staged source is offered ONLY to the account whose session was found
//      in that same old origin (the only ownership evidence there is), and ONLY after the person
//      confirms in a native dialog raised by THIS process. A source with no such evidence is never
//      offered to anyone (it is not treated as a guest's): it stays staged and untouched.
//
// This module never clears, writes or deletes anything in Chromium's own storage.
//
// ----------------------------------------------------------------------------------------------
// DEFERRED FOR THIS RELEASE (RECOVERY_DEFERRED below)
//
// Legacy-history recovery is switched off so the release can concentrate on new users:
//   - no raw `Local Storage` backup is made (such a backup contains session tokens and health
//     records, and was only being taken to support recovery);
//   - no legacy-origin discovery or scan runs, so no hidden window is ever created;
//   - the IPC channels stay registered but answer "disabled", so the app shows no recovery UI.
//
// NOTHING is deleted: existing backups (`Health Age Storage Backups/`), staged sources and the
// recovery folder (`Health Age Recovered History/`) from earlier builds are left exactly where they
// are, and pruning only ever runs as part of creating a new backup, which no longer happens.
//
// All of the code below is kept intact and ready. To bring recovery back in a future phase, flip
// RECOVERY_DEFERRED to false AFTER settling the open questions: verifying discovery against a real
// old profile, a retention/encryption policy for backups and staged data, and the ownership rules
// (see README, "Desktop history recovery"). The fixed origin (127.0.0.1:28719) and all normal
// persistent storage are unaffected either way.
// ----------------------------------------------------------------------------------------------

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { BrowserWindow, app, dialog, ipcMain } = require("electron");
const { createSenderTrustCheck } = require("./trust.cjs");

const SUMMARY_CHANNEL = "healthage:history-recovery:summary";
const STATUS_CHANNEL = "healthage:history-recovery:status";
const SCAN_CHANNEL = "healthage:history-recovery:scan";
const FETCH_CHANNEL = "healthage:history-recovery:fetch";
const MARK_IMPORTED_CHANNEL = "healthage:history-recovery:mark-imported";

const BACKUP_DIR_NAME = "Health Age Storage Backups";
const RECOVERY_DIR_NAME = "Health Age Recovered History";
const BACKUP_PREFIX = "local-storage-";
// A finished backup. Anything still being copied lives under INCOMPLETE_PREFIX, which this pattern
// does not match, so it can never be listed, scanned or pruned as if it were complete.
const BACKUP_NAME_PATTERN = /^local-storage-\d{8}-\d{6}$/;
const INCOMPLETE_PREFIX = "incomplete-local-storage-";
const BACKUP_MARKER_NAME = "BACKUP-COMPLETE.json";
const BACKUP_PINS_NAME = "pinned-backups.json";
const MAX_BACKUPS = 10;

const STATE_VERSION = 2;
const MAX_CANDIDATE_PORTS_PER_RUN = 200;
const MAX_SCAN_FILE_BYTES = 64 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 8000;
const CONFIRMATION_TTL_MS = 15 * 60 * 1000;

// Port outcomes. RESOLVED ones are final (a successful read); everything else is retried on a later
// run, so a failed read can never turn into a permanent "empty".
const RESOLVED_STATUSES = new Set(["read", "empty"]);

/**
 * Master switch: true = legacy-history recovery is not active in this release (see the header).
 * While true, no backup is made, no scan runs, and the IPC channels answer "disabled".
 */
const RECOVERY_DEFERRED = true;

let recoveryEnabled = !RECOVERY_DEFERRED;

/**
 * Turned off for a temporary (non-persistent) session, where there is nothing to recover into.
 * It can never turn recovery ON while it is deferred.
 */
function setRecoveryEnabled(value) {
  recoveryEnabled = Boolean(value) && !RECOVERY_DEFERRED;
  if (!recoveryEnabled) stopRecovery();
}

const userDataDir = () => app.getPath("userData");
const liveStorageDir = () => path.join(userDataDir(), "Local Storage");
const backupRoot = () => path.join(userDataDir(), BACKUP_DIR_NAME);
const recoveryDir = () => path.join(userDataDir(), RECOVERY_DIR_NAME);
const statePath = () => path.join(recoveryDir(), "scan-state.json");
const ledgerPath = () => path.join(recoveryDir(), "imported-ledger.json");
const diagnosticsPath = () => path.join(recoveryDir(), "recovery-diagnostics.txt");

async function pathExists(target) {
  try {
    await fs.promises.access(target);
    return true;
  } catch {
    return false;
  }
}

const pad = (n, width = 2) => String(n).padStart(width, "0");

function stamp(date) {
  return {
    day: `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`,
    time: `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`,
  };
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms);
  });
  promise.catch(() => {});
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.promises.readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

// Write to a temp file, flush it to disk, then rename: a crash can never leave a half-written
// state/ledger/staged file under its real name.
async function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp-${crypto.randomBytes(4).toString("hex")}`;
  try {
    const handle = await fs.promises.open(tmp, "w", 0o600);
    try {
      await handle.writeFile(JSON.stringify(value, null, 2), "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.promises.rename(tmp, file);
  } catch (error) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw error;
  }
}

/* ------------------------------------------------------------------ *
 * 1. Backup (temporary folder -> verified -> marker -> atomic rename)
 * ------------------------------------------------------------------ */

class BackupAbandonedError extends Error {
  constructor() {
    super("the backup was abandoned because the app window had already started");
    this.name = "BackupAbandonedError";
  }
}

/**
 * Regular files (LevelDB's LOCK excluded: Chromium holds it open and it carries no data) and
 * sub-folders under `root`, as forward-slash relative paths. Symlinks and special files are neither
 * followed nor copied.
 */
async function listTree(root) {
  const files = [];
  const dirs = [];
  const visit = async (dir, rel) => {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        dirs.push(relPath);
        await visit(full, relPath);
      } else if (entry.isFile()) {
        if (entry.name === "LOCK") continue;
        const stat = await fs.promises.stat(full);
        files.push({ path: relPath, size: stat.size });
      }
    }
  };
  await visit(root, "");
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, dirs };
}

const fromRel = (base, rel) => path.join(base, ...rel.split("/"));

/** Copies the tree and proves the copy matches the source. Throws on ANY mismatch. */
async function copyVerified(source, dest, isAbandoned) {
  const before = await listTree(source);
  await fs.promises.mkdir(dest, { recursive: true, mode: 0o700 });
  for (const dir of before.dirs) {
    await fs.promises.mkdir(fromRel(dest, dir), { recursive: true, mode: 0o700 });
  }

  for (const file of before.files) {
    if (isAbandoned && isAbandoned()) throw new BackupAbandonedError();
    const to = fromRel(dest, file.path);
    await fs.promises.copyFile(fromRel(source, file.path), to, fs.constants.COPYFILE_EXCL);
    // Flush the copy itself; the completion marker must never outlive data that is still only in
    // the OS cache.
    const handle = await fs.promises.open(to, "r+");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
    const copiedSize = (await fs.promises.stat(to)).size;
    if (copiedSize !== file.size) {
      throw new Error(`the copy of ${file.path} is ${copiedSize} bytes but the original is ${file.size}`);
    }
  }

  // The original must not have changed while it was being copied (nothing has opened it yet, so
  // any change means the copy cannot be trusted as a snapshot).
  const after = await listTree(source);
  const signature = (list) => list.map((f) => `${f.path}\u0000${f.size}`).join("\n");
  if (signature(after.files) !== signature(before.files)) {
    throw new Error("the Local Storage folder changed while it was being copied");
  }
  return before.files;
}

/** True only for a folder that has a valid marker AND still contains every file the marker lists. */
async function readCompleteBackup(root, name) {
  if (!BACKUP_NAME_PATTERN.test(name)) return null;
  const dir = path.join(root, name);
  const marker = await readJson(path.join(dir, BACKUP_MARKER_NAME), null);
  if (!marker || marker.schemaVersion !== 1 || !Array.isArray(marker.files)) return null;
  try {
    for (const file of marker.files) {
      if (!file || typeof file.path !== "string" || file.path.split("/").includes("..")) return null;
      const stat = await fs.promises.stat(fromRel(dir, file.path));
      if (!stat.isFile() || stat.size !== file.size) return null;
    }
  } catch {
    return null;
  }
  return { name, dir, completedAt: marker.completedAt || null, fileCount: marker.files.length };
}

/** Complete, verified backups, oldest first. Incomplete or damaged folders are simply not listed. */
async function listCompleteBackups(root) {
  let names;
  try {
    names = await fs.promises.readdir(root);
  } catch {
    return [];
  }
  const complete = [];
  for (const name of names.sort()) {
    const backup = await readCompleteBackup(root, name);
    if (backup) complete.push(backup);
  }
  return complete;
}

async function readPins(root) {
  const stored = await readJson(path.join(root, BACKUP_PINS_NAME), null);
  return stored && Array.isArray(stored.pinned) ? stored : { version: 1, pinned: [] };
}

/**
 * The FIRST complete backup is the only snapshot taken before any of this version's code touched
 * the profile, so it is pinned: pruning never removes it, and nothing here ever un-pins it. (There
 * is no automated "recovery verified" step, so there is no automatic release either.)
 */
async function ensureFirstBackupPinned(root, completeBackups) {
  const pins = await readPins(root);
  if (pins.pinned.length > 0 || completeBackups.length === 0) return pins;
  pins.pinned.push({
    name: completeBackups[0].name,
    pinnedAt: new Date().toISOString(),
    reason: "first-complete-backup",
  });
  await writeJsonAtomic(path.join(root, BACKUP_PINS_NAME), pins);
  return pins;
}

async function pruneBackups(root) {
  const complete = await listCompleteBackups(root);
  const pinned = new Set((await readPins(root)).pinned.map((entry) => entry.name));
  const prunable = complete.filter((backup) => !pinned.has(backup.name));
  const excess = prunable.slice(0, Math.max(0, prunable.length - MAX_BACKUPS));
  for (const backup of excess) {
    // Only folders this module made (exact name pattern + valid marker) inside its own backup folder.
    await fs.promises.rm(backup.dir, { recursive: true, force: true }).catch(() => {});
  }
}

let lastBackup = { status: "not-run", dir: null };

/**
 * Copies the profile's `Local Storage` folder to a dated backup folder, at most once a day.
 * Call BEFORE the first window loads the app. Never throws. Returns { status, dir } where `dir` is
 * the verified backup to scan (or null). A backup is only ever reported as created/available when
 * it is complete.
 *
 * `isAbandoned` lets the caller cancel (for example when the window had to open anyway): an
 * abandoned or failed copy is discarded, never promoted to a backup.
 */
async function backupLocalStorage({ isAbandoned } = {}) {
  if (RECOVERY_DEFERRED) {
    // Deferred: do not copy tokens and health records. Existing backups are not touched.
    lastBackup = { status: "deferred", dir: null };
    return lastBackup;
  }
  try {
    const source = liveStorageDir();
    if (!(await pathExists(source))) {
      lastBackup = { status: "no-source", dir: null };
      return lastBackup;
    }
    const root = backupRoot();
    await fs.promises.mkdir(root, { recursive: true, mode: 0o700 });

    const now = new Date();
    const { day, time } = stamp(now);
    const complete = await listCompleteBackups(root);
    const todays = complete.filter((backup) => backup.name.startsWith(`${BACKUP_PREFIX}${day}`));
    if (todays.length > 0) {
      await ensureFirstBackupPinned(root, complete);
      lastBackup = { status: "already-today", dir: todays[todays.length - 1].dir };
      return lastBackup;
    }

    const finalName = `${BACKUP_PREFIX}${day}-${time}`;
    const finalDir = path.join(root, finalName);
    const tempDir = path.join(
      root,
      `${INCOMPLETE_PREFIX}${day}-${time}-${crypto.randomBytes(3).toString("hex")}`
    );
    try {
      const files = await copyVerified(source, tempDir, isAbandoned);
      await writeJsonAtomic(path.join(tempDir, BACKUP_MARKER_NAME), {
        schemaVersion: 1,
        completedAt: new Date().toISOString(),
        source: "Local Storage",
        fileCount: files.length,
        totalBytes: files.reduce((sum, file) => sum + file.size, 0),
        files,
      });
      if (isAbandoned && isAbandoned()) throw new BackupAbandonedError();
      // Atomic on one volume: the final name either does not exist or is a finished backup.
      await fs.promises.rename(tempDir, finalDir);
    } catch (error) {
      // Remove only the temporary folder created by THIS call, never the source or any real backup.
      await fs.promises.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }

    const afterCreate = await listCompleteBackups(root);
    await ensureFirstBackupPinned(root, afterCreate);
    await pruneBackups(root);
    lastBackup = { status: "created", dir: finalDir };
    return lastBackup;
  } catch (error) {
    const abandoned = error instanceof BackupAbandonedError;
    console.warn("[history-recovery] storage backup", abandoned ? "abandoned:" : "failed:", error && error.message);
    lastBackup = { status: abandoned ? "abandoned" : "failed", dir: null };
    return lastBackup;
  }
}

/* ------------------------------------------------------------------ *
 * 2. Discovery (read-only heuristic)
 * ------------------------------------------------------------------ */

async function discoverCandidatePorts(storageDirs) {
  const ports = new Set();
  const report = { filesScanned: 0, filesSkipped: 0, filesFailed: 0, foldersMissing: 0 };

  for (const storageDir of storageDirs) {
    const leveldbDir = path.join(storageDir, "leveldb");
    let names;
    try {
      names = await fs.promises.readdir(leveldbDir);
    } catch {
      report.foldersMissing += 1;
      continue;
    }

    for (const name of names) {
      if (!/\.(log|ldb|sst)$/i.test(name)) continue;
      const file = path.join(leveldbDir, name);
      try {
        const stat = await fs.promises.stat(file);
        if (!stat.isFile()) continue;
        if (stat.size > MAX_SCAN_FILE_BYTES) {
          report.filesSkipped += 1; // too large to scan here: NOT the same as "contains nothing"
          continue;
        }
        if (stat.size > 0) {
          const text = (await fs.promises.readFile(file)).toString("latin1");
          const pattern = /http:\/\/127\.0\.0\.1:(\d{4,5})(?!\d)/g;
          let match;
          while ((match = pattern.exec(text)) !== null) {
            const port = Number(match[1]);
            if (port >= 1024 && port <= 65535) ports.add(port);
          }
        }
        report.filesScanned += 1;
      } catch (error) {
        report.filesFailed += 1;
        console.warn(`[history-recovery] could not scan ${name}:`, error && error.message);
      }
    }
  }
  return { ports: [...ports].sort((a, b) => a - b), ...report };
}

/** What to scan: this launch's verified backup, the pinned first backup, or the live folder. */
async function resolveScanTargets(backup) {
  const root = backupRoot();
  const complete = await listCompleteBackups(root);
  const dirs = [];
  let usedCurrentBackup = false;

  if (backup && backup.dir && complete.some((entry) => entry.dir === backup.dir)) {
    dirs.push(backup.dir);
    usedCurrentBackup = true;
  }
  for (const pin of (await readPins(root)).pinned) {
    const entry = complete.find((candidate) => candidate.name === pin.name);
    if (entry && !dirs.includes(entry.dir)) dirs.push(entry.dir);
  }
  // No verified backup of THIS launch: read the live folder too (still strictly read-only).
  if (!usedCurrentBackup && (await pathExists(liveStorageDir()))) dirs.push(liveStorageDir());

  return { dirs, source: usedCurrentBackup ? "backup" : dirs.length > 0 ? "live" : "none" };
}

/* ------------------------------------------------------------------ *
 * 3. Read an old origin through Chromium (one reusable hidden window)
 * ------------------------------------------------------------------ */

const REPORT_KEYS = ["web_reports", "web_groups", "web_report_groups"];

// Runs inside the old origin's page. READ ONLY: getItem only, never setItem/removeItem/clear.
// It reports, per key, whether the value was PRESENT, MISSING or could not be READ, so a failed read
// can never be mistaken for an empty store. The session token is deliberately never returned: only
// the account id/e-mail it belonged to.
const READ_SCRIPT = `(() => {
  const out = { origin: String(window.location.origin), storageAvailable: false, keys: {}, authState: "missing", evidence: null };
  let storage;
  try { storage = window.localStorage; } catch (e) { out.error = "localStorage unavailable: " + (e && e.name); return out; }
  if (!storage) { out.error = "localStorage unavailable"; return out; }
  out.storageAvailable = true;
  for (const key of ${JSON.stringify(REPORT_KEYS)}) {
    try {
      const v = storage.getItem(key);
      out.keys[key] = typeof v === "string" ? { state: "present", value: v } : { state: "missing" };
    } catch (e) { out.keys[key] = { state: "error", message: String(e && e.name) }; }
  }
  try {
    const raw = storage.getItem("auth_state");
    if (typeof raw === "string") {
      out.authState = "present";
      try {
        const user = (JSON.parse(raw) || {}).user;
        if (user && typeof user.id === "string" && user.id.trim().length > 0) {
          out.evidence = { userId: user.id.trim(), email: typeof user.email === "string" ? user.email : null };
        } else { out.authState = "no-user"; }
      } catch (e) { out.authState = "unreadable"; }
    }
  } catch (e) { out.authState = "error"; }
  return out;
})()`;

function listenOnce(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (error) => reject(error);
    server.once("error", onError);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", onError);
      resolve();
    });
  });
}

const isEffectivelyEmpty = (value) =>
  typeof value !== "string" || ["", "[]", "null", "undefined"].includes(value.trim());

let readerWindow = null;
let cancelRequested = false;

function ensureReaderWindow() {
  if (readerWindow && !readerWindow.isDestroyed()) return readerWindow;
  // No `partition`: the app's own persistent session, so the page sees that origin's real data.
  // No preload and no Node: the page is our own one-line HTML served from the loopback server.
  const win = new BrowserWindow({
    show: false,
    width: 400,
    height: 300,
    skipTaskbar: true,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  // Page-initiated navigations are blocked (programmatic loadURL calls are not affected).
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.on("closed", () => {
    if (readerWindow === win) readerWindow = null;
  });
  readerWindow = win;
  return win;
}

/** Destroys the hidden reader (if any). Safe to call at any time; this is what aborts an in-flight load. */
function destroyReaderWindow() {
  const win = readerWindow;
  readerWindow = null;
  if (win && !win.isDestroyed()) win.destroy();
}

/**
 * Turns the page's report into one of:
 *   "busy" | "failed" | "read-error"   not read; retried on a later run
 *   "empty"                            read successfully; there is nothing to recover there
 *   "data"                             read successfully; `data` holds the verbatim values
 */
function interpretRead(port, result) {
  if (!result || typeof result !== "object") {
    return { status: "read-error", message: "the page returned nothing" };
  }
  if (result.origin !== `http://127.0.0.1:${port}`) {
    return { status: "failed", message: "the page was not on the expected origin" };
  }
  if (result.error || !result.storageAvailable) {
    return { status: "read-error", message: result.error || "localStorage was not available" };
  }
  const keys = result.keys || {};
  for (const key of REPORT_KEYS) {
    const entry = keys[key];
    if (!entry || entry.state === "error") {
      return { status: "read-error", message: `could not read ${key}` };
    }
  }
  if (result.authState === "error") {
    return { status: "read-error", message: "could not read the stored session" };
  }

  const reports = keys.web_reports;
  if (reports.state === "missing" || isEffectivelyEmpty(reports.value)) {
    return { status: "empty" };
  }
  const valueOf = (entry) => (entry && entry.state === "present" ? entry.value : null);
  return {
    status: "data",
    data: {
      reportsRaw: reports.value,
      groupsRaw: valueOf(keys.web_groups),
      reportGroupsRaw: valueOf(keys.web_report_groups),
      evidence: result.evidence && typeof result.evidence.userId === "string" ? result.evidence : null,
    },
  };
}

async function readOriginStorage(port) {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    response.end("<!doctype html><title>Health Age history recovery</title>");
  });

  try {
    await listenOnce(server, port);
  } catch (error) {
    // Something else owns the port right now. We never talk to it; try again on a later run.
    return {
      status: error && error.code === "EADDRINUSE" ? "busy" : "failed",
      message: error && error.code,
    };
  }

  try {
    const win = ensureReaderWindow();
    // A unique query keeps any cached copy of the old app's index page from being served instead of ours.
    await withTimeout(
      win.loadURL(`http://127.0.0.1:${port}/__healthage_history_recovery__?n=${Date.now()}`),
      PAGE_TIMEOUT_MS,
      "loading the old origin"
    );
    const result = await withTimeout(
      win.webContents.executeJavaScript(READ_SCRIPT, true),
      PAGE_TIMEOUT_MS,
      "reading the old origin"
    );
    return interpretRead(port, result);
  } catch (error) {
    if (cancelRequested) return { status: "cancelled" };
    // A hung or crashed page must not poison the next port: start the next one in a fresh window.
    destroyReaderWindow();
    return { status: "failed", message: error && error.message };
  } finally {
    server.close();
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
  }
}

/* ------------------------------------------------------------------ *
 * 4. Stage (verbatim, content-addressed, never overwritten)
 * ------------------------------------------------------------------ */

function countValidReports(reportsRaw) {
  let parsed;
  try {
    parsed = JSON.parse(reportsRaw);
  } catch {
    return { count: 0, parseable: false };
  }
  if (!Array.isArray(parsed)) return { count: 0, parseable: false };
  let count = 0;
  for (const item of parsed) {
    if (
      item &&
      typeof item === "object" &&
      typeof item.id === "string" &&
      (typeof item.report_data === "string" || item.payload !== undefined || item.reportData !== undefined)
    ) {
      count += 1;
    }
  }
  return { count, parseable: true };
}

async function stageSource(port, data) {
  const { reportsRaw, groupsRaw, reportGroupsRaw, evidence } = data;
  const sourceId = crypto
    .createHash("sha256")
    .update(`${reportsRaw}\u0000${groupsRaw || ""}\u0000${reportGroupsRaw || ""}`)
    .digest("hex")
    .slice(0, 16);

  const file = path.join(recoveryDir(), `source-${sourceId}.json`);
  const { count, parseable } = countValidReports(reportsRaw);
  if (await pathExists(file)) {
    return { sourceId, staged: false, reports: count };
  }

  await writeJsonAtomic(file, {
    schemaVersion: 1,
    sourceId,
    sourceOrigin: `http://127.0.0.1:${port}`,
    discoveredAt: new Date().toISOString(),
    // The account found signed in INSIDE that old origin: the only ownership evidence there is.
    // null means there is none, and then the source is quarantined (offered to nobody).
    evidence: evidence || null,
    counts: { reports: count, parseable },
    reportsRaw,
    groupsRaw: groupsRaw || null,
    reportGroupsRaw: reportGroupsRaw || null,
  });
  return { sourceId, staged: true, reports: count };
}

/* ------------------------------------------------------------------ *
 * Scan orchestration (single flight, one window, cancellable) + diagnostics
 * ------------------------------------------------------------------ */

async function listStagedSources() {
  let names;
  try {
    names = await fs.promises.readdir(recoveryDir());
  } catch {
    return [];
  }
  const sources = [];
  for (const name of names) {
    if (!/^source-[a-f0-9]{16}\.json$/.test(name)) continue;
    const record = await readJson(path.join(recoveryDir(), name), null);
    if (record && record.schemaVersion === 1 && typeof record.sourceId === "string") {
      sources.push(record);
    }
  }
  return sources;
}

const shortHash = (value) =>
  crypto.createHash("sha256").update(String(value)).digest("hex").slice(0, 8);

async function loadState() {
  const stored = await readJson(statePath(), null);
  if (stored && stored.version === STATE_VERSION && stored.ports && typeof stored.ports === "object") {
    return stored;
  }
  // An older state file (or none): start from nothing. Staged sources are content-addressed, so
  // re-reading a port can only ever re-find what is already staged.
  return { version: STATE_VERSION, ports: {}, lastRun: null, lastDiscovery: null };
}

function portCounts(state) {
  const entries = Object.values(state.ports);
  const count = (...statuses) => entries.filter((entry) => statuses.includes(entry.status)).length;
  const resolved = entries.filter((entry) => RESOLVED_STATUSES.has(entry.status)).length;
  return {
    total: entries.length,
    resolved,
    unresolved: entries.length - resolved,
    withData: count("read"),
    empty: count("empty"),
    byStatus: entries.reduce((acc, entry) => {
      acc[entry.status] = (acc[entry.status] || 0) + 1;
      return acc;
    }, {}),
  };
}

async function writeDiagnostics(state, notes) {
  const sources = await listStagedSources();
  const ledger = await readJson(ledgerPath(), { imported: {} });
  const counts = portCounts(state);
  const discovery = state.lastDiscovery || {};
  const lines = [
    "Health Age - history recovery diagnostics",
    `Generated: ${new Date().toISOString()}`,
    `Profile folder: ${userDataDir()}`,
    `Storage backup this launch: ${lastBackup.dir ? lastBackup.dir : "(none)"} [${lastBackup.status}]`,
    `Discovery source: ${discovery.source || "n/a"}; files scanned ${discovery.filesScanned ?? "n/a"}, ` +
      `skipped (too large) ${discovery.filesSkipped ?? "n/a"}, unreadable ${discovery.filesFailed ?? "n/a"}`,
    `Candidate old origins: ${counts.total} (read with data ${counts.withData}, read and empty ${counts.empty}, ` +
      `not read yet / failed ${counts.unresolved})`,
    `Port results: ${JSON.stringify(counts.byStatus)}`,
    "",
    "IMPORTANT: discovery is a heuristic text scan that has NOT been verified against a real client",
    "profile. It can miss old origins. Finding nothing is NOT proof that nothing was saved.",
    "",
    "Recovered sources (no report contents are listed here):",
    ...(sources.length === 0
      ? ["  (none)"]
      : sources.map((source) => {
          const owner =
            source.evidence && source.evidence.userId
              ? `account ${shortHash(source.evidence.userId)}`
              : "NO ownership evidence (quarantined, offered to nobody)";
          const done = ledger.imported && ledger.imported[source.sourceId] ? "imported" : "not imported";
          return `  ${source.sourceId}  reports=${source.counts && source.counts.reports}  ${owner}  ${done}  from ${source.sourceOrigin}`;
        })),
    "",
    ...notes,
    "",
    "Nothing in the original Chromium storage is ever deleted or changed by this process.",
    "Staged files (source-*.json) are verbatim copies of the recovered records and are never deleted by it.",
  ];
  await fs.promises.writeFile(diagnosticsPath(), lines.join("\n"), "utf8");
}

let scanPromise = null;
let scanTimer = null;
let scanContext = null;

async function runRecoveryScan(context) {
  await fs.promises.mkdir(recoveryDir(), { recursive: true, mode: 0o700 });
  const state = await loadState();
  const startedAt = new Date().toISOString();

  const targets = await resolveScanTargets(context.backup);
  const discovery = await discoverCandidatePorts(targets.dirs);
  const excluded = new Set(context.excludePorts || []);

  for (const port of discovery.ports) {
    if (!excluded.has(port) && !state.ports[port]) {
      state.ports[port] = { status: "pending", attempts: 0 };
    }
  }
  state.lastDiscovery = {
    at: startedAt,
    source: targets.source,
    candidatesFound: discovery.ports.length,
    filesScanned: discovery.filesScanned,
    filesSkipped: discovery.filesSkipped,
    filesFailed: discovery.filesFailed,
    foldersMissing: discovery.foldersMissing,
  };
  state.lastRun = { startedAt, finishedAt: null, cancelled: false };
  await writeJsonAtomic(statePath(), state);

  // Every unresolved candidate is retried on every run (a failed read is never final); only a
  // successful read ("read"/"empty") takes a port out of the list.
  const todo = Object.keys(state.ports)
    .map(Number)
    .filter((port) => !excluded.has(port))
    .filter((port) => !RESOLVED_STATUSES.has(state.ports[port].status))
    .sort((a, b) => a - b)
    .slice(0, MAX_CANDIDATE_PORTS_PER_RUN);

  let cancelled = false;
  try {
    for (const port of todo) {
      if (cancelRequested || !context.isMainWindowAlive()) {
        cancelled = true;
        break;
      }
      const entry = state.ports[port];
      const result = await readOriginStorage(port);
      if (result.status === "cancelled") {
        cancelled = true;
        break;
      }

      entry.attempts = (entry.attempts || 0) + 1;
      entry.lastAt = new Date().toISOString();
      if (result.status === "data") {
        const staged = await stageSource(port, result.data);
        entry.status = "read";
        entry.sourceId = staged.sourceId;
      } else {
        entry.status = result.status; // "empty" (final) or "busy" | "failed" | "read-error" (retried)
        if (result.message) entry.lastError = String(result.message).slice(0, 200);
      }
      // After every port, so an interruption loses at most the port being read.
      await writeJsonAtomic(statePath(), state);
    }
  } finally {
    destroyReaderWindow();
  }

  state.lastRun = { startedAt, finishedAt: new Date().toISOString(), cancelled };
  await writeJsonAtomic(statePath(), state);

  const counts = portCounts(state);
  await writeDiagnostics(state, [
    discovery.ports.length === 0
      ? "No candidate old origins were found. That does NOT prove there is no old data: the discovery step is a heuristic."
      : `Processed ${todo.length} candidate port(s) this run; ${counts.unresolved} still unresolved.`,
    ...(cancelled ? ["This run was interrupted before it finished; progress so far was saved."] : []),
  ]);
}

function scheduleRun(delayMs) {
  if (scanPromise || scanTimer || !scanContext) return false;
  const context = scanContext;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    if (!recoveryEnabled || !context.isMainWindowAlive()) return;
    cancelRequested = false;
    scanPromise = runRecoveryScan(context)
      .catch((error) => {
        console.warn("[history-recovery] scan failed:", error && error.message);
      })
      .finally(() => {
        scanPromise = null;
        destroyReaderWindow();
      });
  }, Math.max(0, delayMs));
  // A pending scan must never keep the process alive.
  if (typeof scanTimer.unref === "function") scanTimer.unref();
  return true;
}

/**
 * Starts (after `delayMs`) one background scan for the current main window. Never throws and never
 * blocks startup. Calling it again while a scan is pending or running does nothing.
 */
function startBackgroundScan({ backup, excludePorts, delayMs, isMainWindowAlive }) {
  if (!recoveryEnabled) return;
  if (backup) lastBackup = backup;
  scanContext = {
    backup: backup || lastBackup,
    excludePorts: excludePorts || [],
    isMainWindowAlive: typeof isMainWindowAlive === "function" ? isMainWindowAlive : () => true,
  };
  scheduleRun(typeof delayMs === "number" ? delayMs : 0);
}

/**
 * Ends recovery work NOW: cancels a pending scan, destroys the hidden reader window (which aborts
 * an in-flight read) and forgets the window context. Progress is saved after every port, so the
 * next scan continues; nothing staged is touched. Called when the app window closes and on quit,
 * so the hidden window can never keep the app from closing or reopening.
 */
function stopRecovery() {
  cancelRequested = true;
  if (scanTimer) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }
  scanContext = null;
  destroyReaderWindow();
}

/** Manual "check again": only possible while the app window exists. */
function requestScanNow() {
  if (!recoveryEnabled || !scanContext || !scanContext.isMainWindowAlive()) return false;
  return scheduleRun(0);
}

/* ------------------------------------------------------------------ *
 * 5. Status + offering staged history (IPC)
 * ------------------------------------------------------------------ */

// A staged source is offered ONLY to the account that was signed in inside the old origin it came
// from, and only once. No evidence = no offer, to anyone (it is NOT treated as a guest's).
function isEligible(source, ownerId, ledger) {
  const evidenceOwner =
    source.evidence && typeof source.evidence.userId === "string" ? source.evidence.userId : null;
  return (
    evidenceOwner !== null &&
    evidenceOwner === ownerId &&
    source.counts &&
    source.counts.parseable === true &&
    source.counts.reports > 0 &&
    !(ledger.imported && ledger.imported[source.sourceId])
  );
}

/** Counts only: what the app may say about recovery without revealing any record or e-mail. */
async function buildStatus(ownerId) {
  const state = await loadState();
  const ledger = await readJson(ledgerPath(), { imported: {} });
  const staged = await listStagedSources();
  const counts = portCounts(state);
  const run = state.lastRun;
  const discovery = state.lastDiscovery || null;

  const discoveryProblems =
    !discovery ||
    discovery.filesFailed > 0 ||
    discovery.filesSkipped > 0 ||
    discovery.foldersMissing > 0 ||
    discovery.source !== "backup";
  const backupProblem = !["created", "already-today"].includes(lastBackup.status);

  // "no-source" at startup means the profile had NO Local Storage folder at all before this app ever
  // loaded a page, i.e. nothing was saved by any earlier version: that is a definite fact about the
  // profile, unlike an empty heuristic scan, so it is not reported as "incomplete".
  const profileWasEmpty = lastBackup.status === "no-source" && counts.total === 0;

  let scanState;
  if (scanPromise) scanState = "running";
  else if (scanTimer) scanState = "scheduled";
  else if (profileWasEmpty) scanState = "no-previous-data";
  else if (!run) scanState = "never-run";
  else if (run.cancelled || counts.unresolved > 0 || discoveryProblems || backupProblem) scanState = "incomplete";
  else scanState = "finished";

  let forYou = { sources: 0, reports: 0 };
  let notLinked = { sources: 0, reports: 0 };
  let imported = 0;
  let unreadable = 0;
  for (const source of staged) {
    if (ledger.imported && ledger.imported[source.sourceId]) {
      imported += 1;
    } else if (!source.counts || source.counts.parseable !== true) {
      unreadable += 1;
    } else if (isEligible(source, ownerId, ledger)) {
      forYou = { sources: forYou.sources + 1, reports: forYou.reports + source.counts.reports };
    } else if (source.counts.reports > 0) {
      notLinked = { sources: notLinked.sources + 1, reports: notLinked.reports + source.counts.reports };
    }
  }

  let firstBackupPinned = false;
  try {
    firstBackupPinned = (await readPins(backupRoot())).pinned.length > 0;
  } catch {
    firstBackupPinned = false;
  }

  return {
    ok: true,
    enabled: true,
    scan: {
      state: scanState,
      candidates: counts.total,
      resolved: counts.resolved,
      unresolved: counts.unresolved,
      lastRunAt: run ? run.finishedAt || run.startedAt || null : null,
      interrupted: Boolean(run && run.cancelled),
    },
    discovery: {
      method: "text-scan",
      verifiedAgainstRealProfile: false,
      filesScanned: discovery ? discovery.filesScanned : 0,
      filesSkipped: discovery ? discovery.filesSkipped : 0,
      filesFailed: discovery ? discovery.filesFailed : 0,
    },
    backup: { status: lastBackup.status, firstBackupPinned },
    sources: { forYou, notLinked, unreadable, imported },
  };
}

const validOwnerId = (value) => typeof value === "string" && value.length > 0 && value.length <= 256;
const validSourceId = (value) => typeof value === "string" && /^[a-f0-9]{16}$/.test(value);

function registerHistoryRecoveryIpc({ getMainWindow, getAppOrigin }) {
  const isTrustedSender = createSenderTrustCheck({ getMainWindow, getAppOrigin });

  // `disabledResult` is what an untrusted/disabled call gets; it never contains data.
  const handle = (channel, disabledResult, run) => {
    ipcMain.handle(channel, async (event, payload) => {
      if (!isTrustedSender(event)) return { ok: false, code: "rejected" };
      if (!recoveryEnabled) return disabledResult;
      try {
        return await run(payload || {});
      } catch (error) {
        console.warn("[history-recovery] request failed:", error && error.message);
        return { ok: false, code: "failed" };
      }
    });
  };

  // Counts only: the renderer learns THAT something can be offered, never what it contains.
  handle(SUMMARY_CHANNEL, { ok: true, sources: [] }, async ({ ownerId }) => {
    if (!validOwnerId(ownerId)) return { ok: true, sources: [] };
    const ledger = await readJson(ledgerPath(), { imported: {} });
    const sources = (await listStagedSources())
      .filter((source) => isEligible(source, ownerId, ledger))
      .map((source) => ({ sourceId: source.sourceId, reports: source.counts.reports }));
    return { ok: true, sources };
  });

  // Recovery progress for the History screen. Counts only; works without any eligible source, so an
  // incomplete scan is visible even when nothing could be offered.
  handle(STATUS_CHANNEL, { ok: true, enabled: false }, async ({ ownerId }) =>
    buildStatus(validOwnerId(ownerId) ? ownerId : "")
  );

  // "Check again": starts a scan now (only while the app window exists). Returns immediately.
  handle(SCAN_CHANNEL, { ok: true, started: false }, async () => ({ ok: true, started: requestScanNow() }));

  // The records themselves, for one eligible source. THIS process asks for the ownership
  // confirmation in a native dialog (the page cannot skip or fake it) and returns data only if it is
  // accepted. Nothing is added to any account here; the renderer imports copies afterwards.
  const confirmations = new Map();
  let confirmationOpen = false;
  handle(FETCH_CHANNEL, { ok: false, code: "disabled" }, async ({ ownerId, sourceId }) => {
    if (!validOwnerId(ownerId) || !validSourceId(sourceId)) return { ok: false, code: "invalid" };
    if (confirmationOpen) return { ok: false, code: "busy" };
    const ledger = await readJson(ledgerPath(), { imported: {} });
    const source = (await listStagedSources()).find((s) => s.sourceId === sourceId);
    if (!source || !isEligible(source, ownerId, ledger)) return { ok: false, code: "not-eligible" };

    const parent = getMainWindow();
    const who =
      source.evidence && typeof source.evidence.email === "string" && source.evidence.email.length <= 254
        ? source.evidence.email
        : "your account";
    confirmationOpen = true;
    let choice;
    try {
      choice = await dialog.showMessageBox(parent && !parent.isDestroyed() ? parent : undefined, {
        type: "question",
        message: `Add ${source.counts.reports} report(s) from an earlier version to the account you are signed in with?`,
        detail:
          `They were found on this computer, saved by an earlier version of Health Age while ${who} was signed in. ` +
          "That is the only evidence of who they belong to, and it is not proof: on a computer used by several " +
          "people they could belong to someone else. Only continue if they are yours.\n\n" +
          "Copies are added to your account. The original files are not changed or deleted.",
        buttons: ["Add reports", "Cancel"],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
    } finally {
      confirmationOpen = false;
    }
    if (choice.response !== 0) return { ok: false, code: "declined" };

    confirmations.set(`${ownerId}|${sourceId}`, Date.now() + CONFIRMATION_TTL_MS);
    return {
      ok: true,
      reportsRaw: source.reportsRaw,
      groupsRaw: source.groupsRaw,
      reportGroupsRaw: source.reportGroupsRaw,
    };
  });

  // Called after the renderer has stored its copies. Only valid right after a confirmed fetch. Re-running
  // an import is safe (it de-duplicates by report id), so an interruption before this point just
  // offers the same source again.
  handle(MARK_IMPORTED_CHANNEL, { ok: false, code: "disabled" }, async ({ ownerId, sourceId, count }) => {
    if (!validOwnerId(ownerId) || !validSourceId(sourceId)) return { ok: false, code: "invalid" };
    const key = `${ownerId}|${sourceId}`;
    const expiresAt = confirmations.get(key);
    if (!expiresAt || expiresAt < Date.now()) {
      confirmations.delete(key);
      return { ok: false, code: "not-confirmed" };
    }
    const ledger = await readJson(ledgerPath(), { imported: {} });
    if (!ledger.imported || typeof ledger.imported !== "object") ledger.imported = {};
    const source = (await listStagedSources()).find((s) => s.sourceId === sourceId);
    if (!source || !isEligible(source, ownerId, ledger)) return { ok: false, code: "not-eligible" };
    ledger.imported[sourceId] = {
      ownerHash: shortHash(ownerId),
      at: new Date().toISOString(),
      count: Number.isInteger(count) && count >= 0 ? count : null,
    };
    await writeJsonAtomic(ledgerPath(), ledger);
    confirmations.delete(key);
    return { ok: true };
  });
}

module.exports = {
  RECOVERY_DEFERRED,
  backupLocalStorage,
  startBackgroundScan,
  stopRecovery,
  registerHistoryRecoveryIpc,
  setRecoveryEnabled,
};
