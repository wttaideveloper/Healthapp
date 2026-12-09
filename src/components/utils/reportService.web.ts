import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "../i18n";
import {
  getCurrentOwnerId,
  GUEST_OWNER_ID,
  isLegacyOwnerId,
  isVisibleInScope,
  ReportStorageError,
  resolveHistoryScope,
} from "./historyStorage";
import {
  buildCsvFileName,
  buildReportRows,
  CSV_BOM,
  CsvExportOutcome,
  EmptyGroupExportError,
  generateCSV,
} from "./csvGenerator";
import type { SavedFileLabels } from "./reportPdfShared";
import { downloadCsvBytes } from "./webCsvDownload";
import {
  recoverWebReportStorageJournalUnlocked,
  withWebReportStorageLock as withStorageLock,
} from "./webStorageLock";
import * as Crypto from "expo-crypto";
import { notifyLocalReportMutation } from "./reportSyncCoordinator";
import { announceReportsRemoved, assessmentReportId, storedReportHoldsContent } from "./assessmentSession";
import type { SyncStatus } from "./types";
import {
  commitWebLocalMutationUnlocked,
  getWebExpectedVersionUnlocked,
  getWebRelationshipExpectedVersionUnlocked,
} from "./reportSyncStorage";

// Web fallback implementation for reportService.
// The native implementation uses SQLite. On web we use AsyncStorage for persistence and
// return objects shaped like the SQLite rows used by screens (HistoryScreen expects
// `report_data` and `answers` string fields).

const REPORTS_KEY = "web_reports";
const GROUPS_KEY = "web_groups";
const REPORT_GROUPS_KEY = "web_report_groups";
const SETTINGS_KEY = "web_settings";
const SETTINGS_VERSION_KEY = "web_settings_version";
const SETTINGS_VERSION = "2";

/** The kind of a failure without its message: a parse error quotes the text it failed on, which is saved data. */
const errorKind = (error: unknown): string => (error instanceof Error ? error.name : typeof error);

type StoredReport = {
  id: string;
  user_id: string;
  user_name: string;
  user_email?: string;
  title: string;
  answers: string; // JSON string
  report_data: string; // JSON string
  date: string; // YYYY-MM-DD
  created_at: string; // ISO
  server_version?: number;
  updated_at?: string;
  deleted_at?: string | null;
  sync_status?: SyncStatus;
  last_mutation_id?: string | null;
};

type StoredGroup = {
  id: string;
  name: string;
  description?: string;
  created_at: string; // ISO
  // Account id (or "guest") that owns the group. Missing on groups created before groups had
  // owners: those are UNASSIGNED, listed for nobody, and left in storage untouched.
  owner_id?: string;
  server_version?: number;
  updated_at?: string;
  deleted_at?: string | null;
  sync_status?: string;
  last_mutation_id?: string | null;
};

type StoredReportGroup = {
  report_id: string;
  group_id: string;
  server_version?: number;
  updated_at?: string;
  deleted_at?: string | null;
  sync_status?: string;
  last_mutation_id?: string | null;
};

const todayKey = (): string => new Date().toISOString().split("T")[0];

const sanitizeJsonString = (value: unknown, fallback: string): string => {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "undefined" || trimmed === "null") return fallback;
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    return fallback;
  }
};

const safeJsonParse = <T,>(value: string, fallback: T): T => {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const isMeaningfulReportData = (obj: unknown): boolean => {
  if (!obj || typeof obj !== "object") return false;
  const o = obj as any;
  // Minimum set History/Report screens rely on.
  return (
    o.name != null ||
    o.age != null ||
    o.gender != null ||
    o.height != null ||
    o.weight != null ||
    o.healthAge != null ||
    o.potentialAge != null
  );
};

const isMeaningfulAnswers = (arr: unknown): boolean => {
  if (!Array.isArray(arr)) return false;
  return arr.length > 0;
};

const extractNested = (root: any, keys: string[]): any => {
  let cur: any = root;
  for (const key of keys) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = cur[key];
  }
  return cur;
};

const extractReportDataFromAny = (value: any): any => {
  if (!value) return undefined;
  if (typeof value === "string") return value;
  if (typeof value !== "object") return undefined;

  // Direct shapes
  if (value.reportData !== undefined) return value.reportData;
  if (value.report_data !== undefined) return value.report_data;

  // Common wrappers
  const a = extractNested(value, ["payload", "reportData"]);
  if (a !== undefined) return a;
  const b = extractNested(value, ["payload", "report_data"]);
  if (b !== undefined) return b;
  const c = extractNested(value, ["reportData", "reportData"]);
  if (c !== undefined) return c;

  // Sometimes the whole object is the wrapper that contains reportData + other fields.
  if (value.payload !== undefined) return extractReportDataFromAny(value.payload);

  return undefined;
};

const extractAnswersFromAny = (value: any): any => {
  if (!value) return undefined;
  if (typeof value === "string") return value;
  if (typeof value !== "object") return undefined;
  if (value.answers !== undefined) return value.answers;
  const a = extractNested(value, ["payload", "answers"]);
  if (a !== undefined) return a;
  if (value.payload !== undefined) return extractAnswersFromAny(value.payload);
  return undefined;
};

// ---------------------------------------------------------------------------------------------
// Storage access rules for report history (see also utils/historyStorage.ts)
//
//  - A read NEVER turns an error into "no data". If the stored value is missing the list is
//    empty; if it exists but cannot be read, the raw string is copied to a backup key and a
//    ReportStorageError is raised, so the UI can say so instead of showing an empty history and
//    a later write cannot silently replace it.
//  - A read NEVER writes. Records that cannot be displayed are skipped but stay in storage, and
//    legacy shapes are normalised in memory only.
//  - Every mutation re-reads the stored array, changes only what it means to change, and writes
//    the whole array back, all inside one queue so concurrent calls cannot lose each other's
//    updates (the old code read and wrote the array from several screens at once).
// ---------------------------------------------------------------------------------------------

const hashString = (value: string): string => {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
};

/** Keeps a byte-for-byte copy of a value we could not parse. Idempotent for identical content. */
const preserveUnreadableCopy = async (key: string, raw: string): Promise<void> => {
  const backupKey = `${key}_unreadable_${raw.length}_${hashString(raw)}`;
  try {
    const existing = await AsyncStorage.getItem(backupKey);
    if (existing !== raw) {
      await AsyncStorage.setItem(backupKey, raw);
    }
  } catch (error) {
    console.warn(`Could not back up the unreadable value of ${key}:`, errorKind(error));
  }
};

const readStoredArray = async (key: string): Promise<any[]> => {
  let raw: string | null;
  try {
    await recoverWebReportStorageJournalUnlocked();
    raw = await AsyncStorage.getItem(key);
  } catch (error) {
    throw new ReportStorageError("unavailable", `Storage could not be read (${key}).`, error);
  }
  if (!raw || raw === "undefined" || raw === "null") return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = undefined;
  }
  if (!Array.isArray(parsed)) {
    await preserveUnreadableCopy(key, raw);
    throw new ReportStorageError(
      "unreadable",
      `Stored data could not be read (${key}); a copy was preserved.`
    );
  }
  return parsed;
};

const writeStoredArray = async (key: string, rows: unknown[]): Promise<void> => {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(rows));
  } catch (error) {
    throw new ReportStorageError("write-failed", `Storage could not be written (${key}).`, error);
  }
};

/**
 * Brings one stored record into the current shape IN MEMORY, or returns null when nothing
 * displayable can be recovered from it. Pure: it never touches storage, so a null result only
 * hides the record, it does not delete it.
 */
const normalizeStoredReport = (item: any): StoredReport | null => {
  // Current shape
  if (
    item &&
    typeof item === "object" &&
    typeof item.id === "string" &&
    typeof item.date === "string" &&
    typeof item.created_at === "string" &&
    typeof item.report_data === "string" &&
    typeof item.answers === "string"
  ) {
    let nextAnswers = sanitizeJsonString(item.answers, "[]");
    let nextReportData = sanitizeJsonString(item.report_data, "{}");

    // If a record was partially migrated (e.g. has payload but empty report_data/answers),
    // try to reconstruct from payload.
    const parsedData = safeJsonParse<Record<string, unknown>>(nextReportData, {});
    const hasUsefulData = parsedData && Object.keys(parsedData).length > 0;
    if (!hasUsefulData) {
      // Some older code used camelCase `reportData` on the top-level.
      const topLevelReportData = (item as any).reportData;
      if (topLevelReportData !== undefined) {
        const asString =
          typeof topLevelReportData === "string"
            ? topLevelReportData
            : JSON.stringify(topLevelReportData);
        nextReportData = sanitizeJsonString(asString, "{}");
      }
    }

    const reParsedData = safeJsonParse<Record<string, unknown>>(nextReportData, {});
    const reHasUsefulData = reParsedData && Object.keys(reParsedData).length > 0;
    if (!reHasUsefulData && (item as any).payload) {
      const rawPayload = (item as any).payload;
      const payload =
        typeof rawPayload === "string" ? safeJsonParse<any>(rawPayload, {}) : rawPayload ?? {};
      const payloadReportData = extractReportDataFromAny(payload);
      const payloadAnswers = extractAnswersFromAny(payload);

      if (payloadReportData !== undefined) {
        const asString =
          typeof payloadReportData === "string"
            ? payloadReportData
            : JSON.stringify(payloadReportData);
        nextReportData = sanitizeJsonString(asString, "{}");
      }

      if (payloadAnswers !== undefined) {
        const asString =
          typeof payloadAnswers === "string" ? payloadAnswers : JSON.stringify(payloadAnswers);
        nextAnswers = sanitizeJsonString(asString, "[]");
      }
    }

    const finalData = safeJsonParse<any>(nextReportData, {});
    const finalAnswers = safeJsonParse<any>(nextAnswers, []);

    // Unwrap: some old saves stored a wrapper { reportData: {...}, answers: [...] }.
    if (
      !isMeaningfulReportData(finalData) &&
      finalData?.reportData &&
      typeof finalData.reportData === "object"
    ) {
      nextReportData = sanitizeJsonString(JSON.stringify(finalData.reportData), "{}");
    }

    // Nothing displayable (an old stub save): hide it from the list, but leave it in storage.
    const finalData2 = safeJsonParse<any>(nextReportData, {});
    if (!isMeaningfulReportData(finalData2) && !isMeaningfulAnswers(finalAnswers)) {
      return null;
    }

    if (nextAnswers !== item.answers || nextReportData !== item.report_data) {
      return {
        ...(item as StoredReport),
        answers: nextAnswers,
        report_data: nextReportData,
      };
    }
    return item as StoredReport;
  }

  // Legacy shape from older web fallback: { id, date, payload }
  if (
    item &&
    typeof item === "object" &&
    typeof item.id === "string" &&
    typeof item.date === "string" &&
    "payload" in item
  ) {
    const rawPayload = (item as any).payload;
    const payload =
      typeof rawPayload === "string" ? safeJsonParse<any>(rawPayload, {}) : rawPayload ?? {};
    const reportData = extractReportDataFromAny(payload) ?? payload ?? {};
    const answers = extractAnswersFromAny(payload) ?? [];
    const now = typeof item.created_at === "string" ? item.created_at : new Date().toISOString();

    const reportDataStr = sanitizeJsonString(
      typeof reportData === "string" ? reportData : JSON.stringify(reportData),
      "{}"
    );
    const answersStr = sanitizeJsonString(
      typeof answers === "string" ? answers : JSON.stringify(answers),
      "[]"
    );

    let parsedData = safeJsonParse<any>(reportDataStr, {});
    // Unwrap legacy wrapper shapes.
    let reportDataStrFinal = reportDataStr;
    if (
      !isMeaningfulReportData(parsedData) &&
      parsedData?.reportData &&
      typeof parsedData.reportData === "object"
    ) {
      reportDataStrFinal = sanitizeJsonString(JSON.stringify(parsedData.reportData), "{}");
      parsedData = safeJsonParse<any>(reportDataStrFinal, {});
    }
    const parsedAnswers = safeJsonParse<any>(answersStr, []);
    if (!isMeaningfulReportData(parsedData) && !isMeaningfulAnswers(parsedAnswers)) {
      // Can't display anything useful (kept in storage, just not listed).
      return null;
    }

    return {
      id: item.id,
      user_id: String(payload.userId ?? payload.user_id ?? "web"),
      user_name: String(payload.userName ?? payload.user_name ?? payload.name ?? "NA"),
      user_email: typeof payload.userEmail === "string" ? payload.userEmail : payload.user_email,
      title: String(payload.title ?? i18n.t("healthReport")),
      answers: answersStr,
      report_data: reportDataStrFinal,
      date: item.date,
      created_at: now,
    };
  }

  return null;
};

/** Every displayable report in storage, regardless of owner. Throws ReportStorageError. */
const readReports = async (): Promise<StoredReport[]> => {
  const stored = await readStoredArray(REPORTS_KEY);
  const reports: StoredReport[] = [];
  for (const item of stored) {
    try {
      const normalized = normalizeStoredReport(item);
      if (normalized) reports.push(normalized);
    } catch (error) {
      console.warn("Skipping a stored report that could not be interpreted:", errorKind(error));
    }
  }
  return reports;
};

/** The reports the current session is allowed to see: its own. Unassigned reports are never visible. */
const readVisibleReports = async (): Promise<StoredReport[]> => {
  const scope = await resolveHistoryScope();
  const reports = await readReports();
  return reports.filter((report) => isVisibleInScope(report.user_id, scope));
};

const readGroups = (): Promise<StoredGroup[]> => readStoredArray(GROUPS_KEY);

/**
 * The stored group `groupId` if (and only if) `ownerId` owns it. Anything else, including a missing
 * group and an unassigned one, is refused rather than reported as empty.
 */
const requireOwnedGroup = (groups: StoredGroup[], groupId: string, ownerId: string): StoredGroup => {
  const group = groups.find((candidate) => candidate && candidate.id === groupId);
  if (!group || isLegacyOwnerId(group.owner_id) || String(group.owner_id) !== ownerId) {
    throw new ReportStorageError("not-allowed", "This group is not available to the current account.");
  }
  return group;
};
const writeGroups = (groups: StoredGroup[]): Promise<void> => writeStoredArray(GROUPS_KEY, groups);
const readReportGroups = (): Promise<StoredReportGroup[]> => readStoredArray(REPORT_GROUPS_KEY);
const writeReportGroups = (rows: StoredReportGroup[]): Promise<void> =>
  writeStoredArray(REPORT_GROUPS_KEY, rows);

/**
 * Appends a report and queues its creation (and its group links). Must run inside the web storage lock, which the
 * callers hold: addReport (a new record every time) and saveAssessmentReport (one record per assessment).
 */
const insertReportUnlocked = async (
  ownerId: string,
  id: string,
  userName: string,
  userEmail: string,
  title: string,
  answers: { questionId: number; text: string; points: number }[],
  reportData: unknown,
  groupIds?: string[]
): Promise<void> => {
  const now = new Date().toISOString();
  const mutationId = Crypto.randomUUID();

  // A report can only be put into groups its owner owns. Checked BEFORE anything is written, so a
  // refused group never leaves a half-saved report behind.
  if (groupIds && groupIds.length > 0) {
    const groups = await readGroups();
    for (const groupId of groupIds) {
      requireOwnedGroup(groups, groupId, ownerId);
    }
  }

  // Re-read the stored array as-is (including records this build cannot display) and append.
  const stored = await readStoredArray(REPORTS_KEY);
  stored.push({
    id,
    user_id: ownerId,
    user_name: userName,
    user_email: userEmail,
    title,
    answers: JSON.stringify(answers ?? []),
    report_data: JSON.stringify(reportData ?? {}),
    date: todayKey(),
    created_at: now,
    server_version: 0,
    updated_at: now,
    deleted_at: null,
    sync_status: ownerId === GUEST_OWNER_ID ? "local" : "pending",
    last_mutation_id: ownerId === GUEST_OWNER_ID ? null : mutationId,
  } as StoredReport);
  const mutations: any[] = [{
    type: "report.create", mutationId, id, userName, userEmail: userEmail || null, title,
    answers: answers ?? [], reportData: (reportData ?? {}) as Record<string, unknown>,
    date: todayKey(), createdAt: now,
  }];

  const values: Array<[string, string]> = [[REPORTS_KEY, JSON.stringify(stored)]];
  if (groupIds && groupIds.length > 0) {
    const rows = await readReportGroups();
    for (const groupId of groupIds) {
      const linkMutationId = Crypto.randomUUID();
      rows.push({ report_id: id, group_id: groupId, server_version: 0, updated_at: now,
        deleted_at: null, sync_status: ownerId === GUEST_OWNER_ID ? "local" : "pending",
        last_mutation_id: ownerId === GUEST_OWNER_ID ? null : linkMutationId });
      mutations.push({
        type: "relationship.put", mutationId: linkMutationId, reportId: id, groupId, expectedVersion: 0,
      });
    }
    values.push([REPORT_GROUPS_KEY, JSON.stringify(rows)]);
  }
  await commitWebLocalMutationUnlocked(ownerId, values, { add: mutations });

  // Read it back: a store that accepts the write but does not keep it must not look like success.
  const check = await AsyncStorage.getItem(REPORTS_KEY).catch(() => null);
  if (!check || !check.includes(`"${id}"`)) {
    throw new ReportStorageError("write-failed", "The saved report could not be read back.");
  }

  if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
};

export const addReport = (
  userId: string,
  userName: string,
  userEmail: string,
  title: string,
  answers: { questionId: number; text: string; points: number }[],
  reportData: unknown,
  groupIds?: string[]
): Promise<string> =>
  withStorageLock(async () => {
    // Never persist the legacy placeholder owner: attribute the report to whoever is signed in
    // (or the guest) unless the caller supplied a real owner id.
    // Resolve ownership from the current session inside the storage lock. The legacy argument is
    // retained only for API compatibility and cannot assign a record to a different account.
    const ownerId = await getCurrentOwnerId();
    const id = `report_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await insertReportUnlocked(ownerId, id, userName, userEmail, title, answers, reportData, groupIds);
    return id;
  });

type ReportChanges = Partial<{
  userName: string; userEmail: string | null; title: string;
  answers: { questionId: number; text: string; points: number }[];
  reportData: unknown; date: string;
}>;

/** Writes `changes` onto the stored report at `index` and queues the update. Runs inside the web storage lock. */
const updateReportAtUnlocked = async (
  ownerId: string,
  stored: any[],
  index: number,
  reportId: string,
  changes: ReportChanges
): Promise<void> => {
  const row = stored[index] as StoredReport;
  const mutationId = Crypto.randomUUID();
  const expectedVersion = await getWebExpectedVersionUnlocked(
    ownerId, reportId, Number(row.server_version ?? 0), "report.update"
  );
  stored[index] = {
    ...row,
    user_name: changes.userName ?? row.user_name,
    user_email: changes.userEmail !== undefined ? changes.userEmail ?? "" : row.user_email,
    title: changes.title ?? row.title,
    answers: changes.answers !== undefined ? JSON.stringify(changes.answers) : row.answers,
    report_data: changes.reportData !== undefined ? JSON.stringify(changes.reportData) : row.report_data,
    date: changes.date ?? row.date,
    updated_at: new Date().toISOString(),
    sync_status: ownerId === GUEST_OWNER_ID ? "local" : "pending",
    last_mutation_id: ownerId === GUEST_OWNER_ID ? null : mutationId,
  };
  await commitWebLocalMutationUnlocked(ownerId, [[REPORTS_KEY, JSON.stringify(stored)]], { add: [{
    type: "report.update", mutationId, id: reportId, expectedVersion,
    changes: changes as any,
  }] });
  if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
};

export const updateReport = (
  reportId: string,
  changes: ReportChanges
): Promise<void> => withStorageLock(async () => {
  const ownerId = await getCurrentOwnerId();
  const stored = await readStoredArray(REPORTS_KEY);
  const index = stored.findIndex((item) => item?.id === reportId && ownerOfStoredItem(item) === ownerId);
  if (index < 0) throw new ReportStorageError("not-allowed", "This report is not available to the current account.");
  if (Object.keys(changes).length === 0) return;
  await updateReportAtUnlocked(ownerId, stored, index, reportId, changes);
});

/**
 * Saves the report of ONE assessment session, at most once: the record id comes from the session (see
 * assessmentSession.ts), so asking again finds the record this assessment already has. Unchanged content writes
 * nothing and sends nothing; changed content brings that same record up to date. The check and the write happen
 * under one storage lock.
 */
export const saveAssessmentReport = (
  sessionId: string,
  userName: string,
  userEmail: string,
  title: string,
  answers: { questionId: number; text: string; points: number }[],
  reportData: unknown,
  groupIds?: string[]
): Promise<{ id: string; outcome: "created" | "updated" | "unchanged" }> =>
  withStorageLock(async () => {
    const ownerId = await getCurrentOwnerId();
    const id = assessmentReportId(sessionId, ownerId);
    if (!id) throw new ReportStorageError("not-allowed", "This assessment cannot be saved to History.");

    const stored = await readStoredArray(REPORTS_KEY);
    const index = stored.findIndex((item) => item?.id === id && ownerOfStoredItem(item) === ownerId);
    if (index < 0) {
      await insertReportUnlocked(ownerId, id, userName, userEmail, title, answers, reportData, groupIds);
      return { id, outcome: "created" as const };
    }
    if (storedReportHoldsContent(stored[index] as StoredReport, {
      userName, userEmail: userEmail || null, title, answers, reportData,
    })) {
      return { id, outcome: "unchanged" as const };
    }
    // Same assessment, changed answers or name: the one record follows what the report now shows.
    await updateReportAtUnlocked(ownerId, stored, index, id, { userName, answers, reportData });
    return { id, outcome: "updated" as const };
  });

/** Whether the current account already has the report of this assessment session. Never throws. */
export const hasAssessmentReport = async (sessionId: unknown): Promise<boolean> => {
  try {
    const ownerId = await getCurrentOwnerId();
    const id = assessmentReportId(sessionId, ownerId);
    if (!id) return false;
    const stored = await readStoredArray(REPORTS_KEY);
    return stored.some((item) => item?.id === id && ownerOfStoredItem(item) === ownerId);
  } catch {
    return false;
  }
};

// Counts today's reports across the whole device. This feeds the free-tier daily limit
// (subscription logic), so it deliberately ignores the owner.
const countTodayReports = async (): Promise<number> => {
  const reports = await readReports();
  const today = todayKey();
  return reports.filter((r) => r.date === today).length;
};

export const getTodayReportCount = async (): Promise<number> => {
  try {
    return await countTodayReports();
  } catch (error) {
    console.warn("Error fetching today's report count:", error);
    return 0;
  }
};

// Metro resolves "./reportService" to this file on web, so every export that usageLimit.ts imports
// from reportService.ts must exist here too. Returns null (never 0) when the count cannot be read
// so the free-tier limit fails closed.
export const getTodayReportCountOrNull = async (): Promise<number | null> => {
  try {
    return await countTodayReports();
  } catch (error) {
    console.warn("Error fetching today's report count:", error);
    return null;
  }
};

export const getAllReports = async (
  filters: { name?: string; fromDate?: string; toDate?: string; gender?: string } = {},
  limit: number = 10,
  offset: number = 0
) => {
  const reports = await readVisibleReports();

  const filtered = reports.filter((r) => {
    if (filters.name) {
      const q = filters.name.toLowerCase();
      if (!String(r.user_name ?? "").toLowerCase().includes(q)) return false;
    }

    if (filters.fromDate) {
      if (r.date < filters.fromDate) return false;
    }

    if (filters.toDate) {
      if (r.date > filters.toDate) return false;
    }

    if (filters.gender) {
      try {
        const parsed = JSON.parse(r.report_data) as any;
        if (String(parsed?.gender ?? "") !== String(filters.gender)) return false;
      } catch {
        return false;
      }
    }

    return true;
  });

  filtered.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  return filtered.slice(offset, offset + limit);
};

/** Owner of a raw stored record as the display layer sees it (legacy shapes keep their payload owner). */
const ownerOfStoredItem = (item: any): unknown => {
  try {
    return normalizeStoredReport(item)?.user_id ?? item?.user_id;
  } catch {
    return item?.user_id;
  }
};

export const deleteReports = (reportIds: string[]): Promise<void> =>
  withStorageLock(async () => {
    if (!Array.isArray(reportIds) || reportIds.length === 0) return;

    // Only reports the current session can see may be deleted, so a stale list from another
    // account can never remove someone else's history.
    const scope = await resolveHistoryScope();
    const wanted = new Set(reportIds);
    const stored = await readStoredArray(REPORTS_KEY);

    const removedIds = new Set<string>();
    const removed: any[] = [];
    const kept = stored.filter((item) => {
      const removable =
        typeof item?.id === "string" &&
        wanted.has(item.id) &&
        isVisibleInScope(ownerOfStoredItem(item), scope);
      if (removable) { removedIds.add(item.id); removed.push(item); }
      return !removable;
    });
    if (removedIds.size === 0) return;
    const mutations: any[] = [];
    for (const item of removed) {
      if (scope.ownerId !== GUEST_OWNER_ID) {
        const expectedVersion = await getWebExpectedVersionUnlocked(
          scope.ownerId, item.id, Number(item.server_version ?? 0), "report.update"
        );
        mutations.push({
          type: "report.delete", mutationId: Crypto.randomUUID(), id: item.id,
          expectedVersion,
        });
      }
    }

    // Remove report-group mappings too.
    const rows = await readReportGroups();
    const keptRows = rows.filter((row) => !removedIds.has(row.report_id));
    await commitWebLocalMutationUnlocked(scope.ownerId, [
      [REPORTS_KEY, JSON.stringify(kept)],
      [REPORT_GROUPS_KEY, JSON.stringify(keptRows)],
    ], {
      add: mutations,
      discardEntities: scope.ownerId === GUEST_OWNER_ID
        ? [...removedIds].map((id) => ({ entityType: "report" as const, id }))
        : [],
    });
    // An assessment whose report was just deleted goes on under a new identity (see assessmentSession.ts).
    announceReportsRemoved(scope.ownerId, [...removedIds]);
    if (scope.ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(scope.ownerId);
  });

// ---------------------------------------------------------------------------------------------
// Group ownership (see utils/historyStorage.ts). Every group has an `owner_id` (the account id, or
// "guest"); a stored group without one pre-dates ownership and is UNASSIGNED: listed for nobody,
// changed by nobody, and kept in storage untouched.
//
//  - A group is only readable or changeable by its owner, checked INSIDE the storage queue at the
//    moment of the write, so a stale screen from another account cannot slip a change in.
//  - Only the owner's own reports can be put into the owner's group or removed from it.
//  - Deleting a group removes only links to the owner's own reports (and links to reports that no
//    longer exist), and is refused outright if the group holds a link to another account's report.
// ---------------------------------------------------------------------------------------------

export const createGroup = (name: string, description?: string): Promise<string> =>
  withStorageLock(async () => {
    const ownerId = await getCurrentOwnerId();
    const id = `group_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const mutationId = Crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const groups = await readGroups();
    groups.push({
      id,
      name,
      description: description ?? "",
      created_at: createdAt,
      owner_id: ownerId,
      server_version: 0,
      updated_at: createdAt,
      deleted_at: null,
      sync_status: ownerId === GUEST_OWNER_ID ? "local" : "pending",
      last_mutation_id: ownerId === GUEST_OWNER_ID ? null : mutationId,
    });
    await commitWebLocalMutationUnlocked(ownerId, [[GROUPS_KEY, JSON.stringify(groups)]], { add: [{
      type: "group.create", mutationId, id, name, description: description ?? "", createdAt,
    }] });
    if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
    return id;
  });

export const updateGroup = (
  groupId: string,
  changes: { name?: string; description?: string }
): Promise<void> => withStorageLock(async () => {
  const ownerId = await getCurrentOwnerId();
  const groups = await readGroups();
  const group = requireOwnedGroup(groups, groupId, ownerId);
  if (Object.keys(changes).length === 0) return;
  const mutationId = Crypto.randomUUID();
  const expectedVersion = await getWebExpectedVersionUnlocked(
    ownerId, groupId, Number(group.server_version ?? 0), "group.update"
  );
  Object.assign(group, {
    name: changes.name ?? group.name,
    description: changes.description ?? group.description ?? "",
    updated_at: new Date().toISOString(),
    sync_status: ownerId === GUEST_OWNER_ID ? "local" : "pending",
    last_mutation_id: ownerId === GUEST_OWNER_ID ? null : mutationId,
  });
  await commitWebLocalMutationUnlocked(ownerId, [[GROUPS_KEY, JSON.stringify(groups)]], { add: [{
    type: "group.update", mutationId, id: groupId, expectedVersion, changes,
  }] });
  if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
});

export const addReportsToGroup = (groupId: string, reportIds: string[]): Promise<void> =>
  withStorageLock(async () => {
    if (!groupId || !Array.isArray(reportIds) || reportIds.length === 0) return;
    const ownerId = await getCurrentOwnerId();
    requireOwnedGroup(await readGroups(), groupId, ownerId);

    // Every requested report must be this account's own; otherwise nothing is added.
    const ownReportIds = new Set(
      (await readReports()).filter((r) => isVisibleInScope(r.user_id, { ownerId })).map((r) => r.id)
    );
    const uniqueReportIds = [...new Set(reportIds)];
    if (!uniqueReportIds.every((reportId) => ownReportIds.has(reportId))) {
      throw new ReportStorageError(
        "not-allowed",
        "Some of these reports are not available to the current account."
      );
    }

    const rows = await readReportGroups();
    let changed = false;
    const mutations: any[] = [];
    for (const reportId of uniqueReportIds) {
      const exists = rows.some((r) => r.group_id === groupId && r.report_id === reportId);
      if (!exists) {
        const mutationId = Crypto.randomUUID();
        const expectedVersion = await getWebRelationshipExpectedVersionUnlocked(
          ownerId,
          reportId,
          groupId,
          0
        );
        rows.push({ group_id: groupId, report_id: reportId, server_version: 0,
          updated_at: new Date().toISOString(), deleted_at: null,
          sync_status: ownerId === GUEST_OWNER_ID ? "local" : "pending",
          last_mutation_id: ownerId === GUEST_OWNER_ID ? null : mutationId });
        mutations.push({
          type: "relationship.put", mutationId, reportId, groupId, expectedVersion,
        });
        changed = true;
      }
    }
    if (changed) {
      await commitWebLocalMutationUnlocked(ownerId, [[REPORT_GROUPS_KEY, JSON.stringify(rows)]], { add: mutations });
      if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
    }
  });

export const getReportsByGroup = async (
  groupId: string,
  filters: { name?: string; fromDate?: string; toDate?: string; gender?: string } = {}
) => {
  // One owner for the whole read. A group that is not the current account's is refused (not shown
  // as "empty"), so a screen left open from another account cannot keep reading it.
  const ownerId = await getCurrentOwnerId();
  requireOwnedGroup(await readGroups(), groupId, ownerId);
  const rows = await readReportGroups();
  const ids = new Set(rows.filter((r) => r.group_id === groupId).map((r) => r.report_id));
  const all = await getAllReports(filters, Number.MAX_SAFE_INTEGER, 0);
  return all.filter((r: StoredReport) => ids.has(r.id));
};

export const deleteReportsFromGroup = (groupId: string, reportIds: string[]): Promise<void> =>
  withStorageLock(async () => {
    if (!groupId || !Array.isArray(reportIds) || reportIds.length === 0) return;
    const ownerId = await getCurrentOwnerId();
    requireOwnedGroup(await readGroups(), groupId, ownerId);

    // Only links to THIS account's own reports can be removed.
    const ownReportIds = new Set(
      (await readReports()).filter((r) => isVisibleInScope(r.user_id, { ownerId })).map((r) => r.id)
    );
    const rows = await readReportGroups();
    const removed = rows.filter(
      (r) => r.group_id === groupId && reportIds.includes(r.report_id) && ownReportIds.has(r.report_id)
    );
    const mutations: any[] = [];
    for (const row of removed) {
      if (ownerId !== GUEST_OWNER_ID) {
        const expectedVersion = await getWebRelationshipExpectedVersionUnlocked(
          ownerId,
          row.report_id,
          groupId,
          Number(row.server_version ?? 0)
        );
        mutations.push({
          type: "relationship.delete", mutationId: Crypto.randomUUID(), reportId: row.report_id,
          groupId, expectedVersion,
        });
      }
    }
    const kept = rows.filter((r) => !removed.includes(r));
    if (kept.length !== rows.length) await commitWebLocalMutationUnlocked(
      ownerId,
      [[REPORT_GROUPS_KEY, JSON.stringify(kept)]],
      {
        add: mutations,
        discardRelationships: ownerId === GUEST_OWNER_ID
          ? removed.map((row) => ({ reportId: row.report_id, groupId }))
          : [],
      }
    );
    if (removed.length && ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
  });

export const getReportCountByGroup = async (groupId: string): Promise<number> => {
  const scope = await resolveHistoryScope();
  requireOwnedGroup(await readGroups(), groupId, scope.ownerId);
  const rows = await readReportGroups();
  const visibleIds = new Set((await readVisibleReports()).map((r) => r.id));
  return rows.filter((r) => r.group_id === groupId && visibleIds.has(r.report_id)).length;
};

export const getAllGroups = async () => {
  const scope = await resolveHistoryScope();
  const groups = await readGroups();
  const rows = await readReportGroups();
  const visibleIds = new Set((await readVisibleReports()).map((r) => r.id));

  // Per group: how many of its reports this session can see (its own).
  const visibleMembers: Record<string, number> = {};
  for (const row of rows) {
    if (visibleIds.has(row.report_id)) {
      visibleMembers[row.group_id] = (visibleMembers[row.group_id] ?? 0) + 1;
    }
  }

  return (
    groups
      .slice()
      // Only groups this session owns, empty or not. Groups with no owner (created before groups
      // had owners) are unassigned and are listed for nobody; they stay in storage.
      .filter((g) => g && typeof g.id === "string" && isVisibleInScope(g.owner_id, scope))
      .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
      .map((g) => ({
        ...g,
        report_count: visibleMembers[g.id] ?? 0,
        created_at: g.created_at.split("T")[0],
      }))
  );
};

export const deleteGroups = (groupIds: string[]): Promise<void> =>
  withStorageLock(async () => {
    if (!Array.isArray(groupIds) || groupIds.length === 0) return;
    const ownerId = await getCurrentOwnerId();
    const uniqueGroupIds = [...new Set(groupIds)];
    const groups = await readGroups();

    // Every requested group must be this account's own. If any is not, NOTHING is deleted.
    for (const groupId of uniqueGroupIds) {
      requireOwnedGroup(groups, groupId, ownerId);
    }

    // Another account's association must never be removed as a side effect of deleting this group.
    // Raw stored records are used (not only those this build can display) so a hidden report is
    // still protected. A link to a report that no longer exists is safe to drop.
    const stored = await readStoredArray(REPORTS_KEY);
    const ownerById = new Map<string, unknown>();
    for (const item of stored) {
      if (typeof item?.id === "string") ownerById.set(item.id, ownerOfStoredItem(item));
    }
    const rows = await readReportGroups();
    const inDeletedGroups = rows.filter((r) => uniqueGroupIds.includes(r.group_id));
    const hasForeignLink = inDeletedGroups.some(
      (r) => ownerById.has(r.report_id) && String(ownerById.get(r.report_id)) !== ownerId
    );
    if (hasForeignLink) {
      throw new ReportStorageError(
        "not-allowed",
        "A group contains reports from another account and cannot be deleted."
      );
    }

    // Links first, then the groups: an interruption between the two leaves a group with fewer
    // links, never a link pointing at a group that is gone.
    const keptRows = rows.filter((r) => !uniqueGroupIds.includes(r.group_id));
    const mutations: any[] = [];
    for (const groupId of uniqueGroupIds) {
      const group = groups.find((item) => item.id === groupId)!;
      if (ownerId !== GUEST_OWNER_ID) {
        const expectedVersion = await getWebExpectedVersionUnlocked(
          ownerId, groupId, Number(group.server_version ?? 0), "group.update"
        );
        mutations.push({
          type: "group.delete", mutationId: Crypto.randomUUID(), id: groupId,
          expectedVersion,
        });
      }
    }
    await commitWebLocalMutationUnlocked(ownerId, [
      [REPORT_GROUPS_KEY, JSON.stringify(keptRows)],
      [GROUPS_KEY, JSON.stringify(groups.filter((g) => !uniqueGroupIds.includes(g.id)))],
    ], {
      add: mutations,
      discardEntities: ownerId === GUEST_OWNER_ID
        ? uniqueGroupIds.map((id) => ({ entityType: "group" as const, id }))
        : [],
    });
    if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
  });

// ---------------------------------------------------------------------------------------------
// Guest -> account transfer (same rules as reportService.ts; read the comment there).
//
// A move CHANGES THE OWNER of existing records in place. Ids do not change, so nothing is
// duplicated, no account report is overwritten, and the report-group links (keyed by id) are
// preserved. Only records whose owner is exactly the device's guest move; unassigned legacy records
// are never touched. The report and group ownership changes use the same recoverable journal as
// synchronization writes, so a restart completes every intended key before the operation is read.
// ---------------------------------------------------------------------------------------------

export const getGuestHistorySummary = async (): Promise<{ reports: number; groups: number }> => {
  const reports = (await readReports()).filter((report) => report.user_id === GUEST_OWNER_ID).length;
  const groups = (await readGroups()).filter((group) => group && group.owner_id === GUEST_OWNER_ID).length;
  return { reports, groups };
};

export const transferGuestHistoryToAccount = (
  accountId: string
): Promise<{ reports: number; groups: number }> =>
  withStorageLock(async () => {
    if (!accountId || accountId === GUEST_OWNER_ID || isLegacyOwnerId(accountId)) {
      throw new ReportStorageError("not-allowed", "Reports can only be moved to a signed-in account.");
    }
    // Checked INSIDE the queue, at the moment of the write: the account may have changed while the
    // confirmation was open.
    if ((await getCurrentOwnerId()) !== accountId) {
      throw new ReportStorageError(
        "not-allowed",
        "Reports can only be moved to the account that is signed in."
      );
    }

    // Raw arrays, exactly as stored (records this build cannot display are carried along untouched).
    const storedReports = await readStoredArray(REPORTS_KEY);
    const storedGroups = await readGroups();
    const links = await readReportGroups();

    const isGuestReport = (item: any): boolean =>
      Boolean(item) && typeof item.id === "string" && item.user_id === GUEST_OWNER_ID;

    // An id that already belongs to somebody else's record must never end up on two records.
    const idsOwnedByOthers = new Set<string>();
    const ownerById = new Map<string, unknown>();
    for (const item of storedReports) {
      if (item && typeof item.id === "string") {
        ownerById.set(item.id, ownerOfStoredItem(item));
        if (item.user_id !== GUEST_OWNER_ID) idsOwnedByOthers.add(item.id);
      }
    }
    if (storedReports.some((item) => isGuestReport(item) && idsOwnedByOthers.has(item.id))) {
      throw new ReportStorageError(
        "not-allowed",
        "A report id is used twice, so nothing was moved."
      );
    }

    // A guest group may only move if every report in it is the guest's or already the account's.
    const guestGroupIds = new Set(
      storedGroups.filter((group) => group && group.owner_id === GUEST_OWNER_ID).map((group) => group.id)
    );
    for (const link of links) {
      if (!guestGroupIds.has(link.group_id)) continue;
      const owner = ownerById.get(link.report_id);
      if (owner !== undefined && owner !== GUEST_OWNER_ID && owner !== accountId) {
        throw new ReportStorageError(
          "not-allowed",
          "A group contains reports whose owner cannot be verified, so nothing was moved."
        );
      }
    }

    let movedReports = 0;
    const nextReports = storedReports.map((item) => {
      if (!isGuestReport(item)) return item;
      movedReports += 1;
      return { ...item, user_id: accountId };
    });
    let movedGroups = 0;
    const nextGroups = storedGroups.map((group) => {
      if (!group || group.owner_id !== GUEST_OWNER_ID) return group;
      movedGroups += 1;
      return { ...group, owner_id: accountId };
    });

    if (movedReports === 0 && movedGroups === 0) {
      return { reports: 0, groups: 0 };
    }

    try {
      const values: Array<[string, string]> = [];
      if (movedReports > 0) values.push([REPORTS_KEY, JSON.stringify(nextReports)]);
      if (movedGroups > 0) values.push([GROUPS_KEY, JSON.stringify(nextGroups)]);
      await commitWebLocalMutationUnlocked(accountId, values);
      // Read it back: a store that accepts the write but does not keep it must not look like success.
      if (movedReports > 0) {
        const check = await AsyncStorage.getItem(REPORTS_KEY).catch(() => null);
        if (!check || !check.includes(JSON.stringify(accountId))) {
          throw new ReportStorageError("write-failed", "The moved reports could not be read back.");
        }
      }
    } catch (error) {
      throw error;
    }

    notifyLocalReportMutation(accountId);
    return { reports: movedReports, groups: movedGroups };
  });

/**
 * How many reports are unassigned (legacy owner) on this device. They are visible to nobody; this
 * only feeds the "kept safely, not shown" notice in History. It reveals a number, never a record.
 */
export const countUnassignedLegacyReports = async (): Promise<number> => {
  const reports = await readReports();
  return reports.filter((report) => isLegacyOwnerId(report.user_id)).length;
};

export type RecoveredHistoryPayload = {
  reportsRaw?: string | null;
  groupsRaw?: string | null;
  reportGroupsRaw?: string | null;
};

const parseRecoveredArray = (raw: string | null | undefined): any[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

/**
 * Imports history recovered from an earlier desktop version, as COPIES owned by `ownerId`. The
 * source (a verbatim backup on disk, kept by the desktop app) is never modified.
 *  - Only a signed-in ACCOUNT can import, never a guest: recovered history is offered only to the
 *    account found signed in inside the old storage, and unowned data is never treated as a guest's.
 *  - Each record is validated/normalised like every stored report; unusable ones are skipped.
 *  - A record that already names a DIFFERENT real owner (or the guest) is skipped, never copied
 *    into this account. Only unassigned records, or ones already naming this account, are imported.
 *  - Duplicates are skipped by report id, so running it again (or after an interruption) never
 *    creates a second copy and still completes anything left unfinished (group links).
 *  - Imported groups become this account's groups. Links into a group that already exists are only
 *    added if this account owns that group.
 *  - All changes happen inside the storage queue; the reports array is written in one step.
 */
export const importRecoveredHistory = (
  ownerId: string,
  payload: RecoveredHistoryPayload
): Promise<{ imported: number; alreadyPresent: number; skipped: number }> =>
  withStorageLock(async () => {
    if (!ownerId || ownerId === GUEST_OWNER_ID || isLegacyOwnerId(ownerId)) {
      throw new ReportStorageError("not-allowed", "Recovered history needs a signed-in account.");
    }
    // Only the signed-in account itself may import.
    if ((await getCurrentOwnerId()) !== ownerId) {
      throw new ReportStorageError("not-allowed", "Recovered history can only be added by its owner.");
    }

    const incomingReports = parseRecoveredArray(payload.reportsRaw);
    const stored = await readStoredArray(REPORTS_KEY);
    const ownerById = new Map<string, unknown>();
    for (const item of stored) {
      if (typeof item?.id === "string") ownerById.set(item.id, ownerOfStoredItem(item));
    }

    let imported = 0;
    let alreadyPresent = 0;
    let skipped = 0;
    const linkable = new Set<string>(); // ids whose group links may be (re)created
    for (const item of incomingReports) {
      let normalized: StoredReport | null = null;
      try {
        normalized = normalizeStoredReport(item);
      } catch {
        normalized = null;
      }
      if (!normalized) {
        skipped += 1;
        continue;
      }
      // Already attributed to someone else (another account, or the guest): not ours to copy.
      if (!isLegacyOwnerId(normalized.user_id) && String(normalized.user_id) !== ownerId) {
        skipped += 1;
        continue;
      }
      if (ownerById.has(normalized.id)) {
        alreadyPresent += 1;
        // Same id already here: only continue linking it if an earlier import of ours made it.
        if (String(ownerById.get(normalized.id)) === ownerId) linkable.add(normalized.id);
        continue;
      }
      stored.push({ ...normalized, user_id: ownerId });
      ownerById.set(normalized.id, ownerId);
      linkable.add(normalized.id);
      imported += 1;
    }
    if (imported > 0) {
      await writeStoredArray(REPORTS_KEY, stored);
    }

    // Groups the imported reports belonged to, and their links. Existing groups/links are kept.
    const incomingGroups = parseRecoveredArray(payload.groupsRaw).filter(
      (g) => g && typeof g.id === "string" && typeof g.name === "string"
    );
    const incomingLinks = parseRecoveredArray(payload.reportGroupsRaw).filter(
      (row) =>
        row &&
        typeof row.report_id === "string" &&
        typeof row.group_id === "string" &&
        linkable.has(row.report_id)
    );
    if (incomingLinks.length > 0) {
      const groups = await readGroups();
      const groupIds = new Set(groups.map((g) => g.id));
      // Groups this account may link into: the ones it owns now, plus the ones imported below.
      const linkableGroupIds = new Set(
        groups.filter((g) => String(g.owner_id) === ownerId && !isLegacyOwnerId(g.owner_id)).map((g) => g.id)
      );
      let groupsChanged = false;
      for (const group of incomingGroups) {
        if (!groupIds.has(group.id) && incomingLinks.some((row) => row.group_id === group.id)) {
          groups.push({
            id: group.id,
            name: group.name,
            description: typeof group.description === "string" ? group.description : "",
            created_at: typeof group.created_at === "string" ? group.created_at : new Date().toISOString(),
            owner_id: ownerId,
          });
          groupIds.add(group.id);
          linkableGroupIds.add(group.id);
          groupsChanged = true;
        }
      }
      if (groupsChanged) await writeGroups(groups);

      const rows = await readReportGroups();
      let rowsChanged = false;
      for (const link of incomingLinks) {
        // A group that already exists but is not this account's (another account's, or unassigned)
        // is never linked into.
        if (!linkableGroupIds.has(link.group_id)) continue;
        if (!rows.some((r) => r.report_id === link.report_id && r.group_id === link.group_id)) {
          rows.push({ report_id: link.report_id, group_id: link.group_id });
          rowsChanged = true;
        }
      }
      if (rowsChanged) await writeReportGroups(rows);
    }

    return { imported, alreadyPresent, skipped };
  });

export const saveSettings = async (
  image?: string | null,
  phoneNumber?: string | null,
  address?: string | null,
  city?: string | null,
  state?: string | null,
  zipCode?: string | null,
  email?: string | null
) => {
  const current = (await getSettings()) ?? {};
  const payload = {
    image: image === undefined ? current.image ?? null : image,
    phoneNumber: phoneNumber === undefined ? current.phoneNumber ?? null : phoneNumber,
    address: address === undefined ? current.address ?? null : address,
    city: city === undefined ? current.city ?? null : city,
    state: state === undefined ? current.state ?? null : state,
    zipCode: zipCode === undefined ? current.zipCode ?? null : zipCode,
    email: email === undefined ? current.email ?? null : email,
  };
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
  return payload;
};

type StoredSettings = {
  image?: string | null;
  phoneNumber?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  email?: string | null;
};

/** A logo the web screen keeps in storage: a data URL (or a blob: URL from older saves). Never typed by a person. */
const INLINE_LOGO_RE = /^(data:image\/|blob:)/i;
/** Only digits and phone punctuation, with at least one digit. */
const PHONE_LIKE_RE = /^[+\d().\s-]*\d[+\d().\s-]*$/;

/**
 * For a short while ReportSettings.web.tsx called saveSettings(phone, address, logo, ...), the NATIVE argument
 * order, against this file's (image, phone, address, ...). Settings saved then hold the logo in `address`
 * (a multi-megabyte data URL that was loaded into the address text box and froze the page), the phone number in
 * `image` and the address in `phoneNumber`. This recognises that layout by its two tell-tale signs (a logo in
 * `address`, or a bare phone number in `image`; correctly saved settings have neither) and reads it the right
 * way round. Nothing is written: the stored bytes stay as they are until the person saves again.
 */
const repairMisorderedSettings = (stored: StoredSettings): StoredSettings => {
  const address = typeof stored.address === "string" ? stored.address : "";
  const image = typeof stored.image === "string" ? stored.image.trim() : "";
  const logoInAddress = INLINE_LOGO_RE.test(address);
  const phoneInImage = image !== "" && image.length <= 40 && PHONE_LIKE_RE.test(image);
  if (!logoInAddress && !phoneInImage) return stored;
  return {
    ...stored,
    image: logoInAddress ? address : null,
    phoneNumber: stored.image ?? null,
    address: stored.phoneNumber ?? null,
  };
};

export const getSettings = async () => {
  const raw = await AsyncStorage.getItem(SETTINGS_KEY);
  if (!raw) {
    await AsyncStorage.setItem(SETTINGS_VERSION_KEY, SETTINGS_VERSION);
    return null;
  }
  try {
    const stored = JSON.parse(raw) as StoredSettings;
    const version = await AsyncStorage.getItem(SETTINGS_VERSION_KEY);
    if (version !== SETTINGS_VERSION) {
      let migrated = stored;
      const legacyLogo = typeof stored.phoneNumber === "string" && /^(data:image\/|blob:|https?:\/\/)/i.test(stored.phoneNumber);
      if (legacyLogo) {
        // Earlier web saves passed logo/phone/address to the shared service in the wrong order.
        migrated = {
          ...stored,
          image: stored.phoneNumber,
          phoneNumber: stored.address ?? null,
          address: stored.image ?? null,
        };
      } else {
        const legacyAddress = typeof stored.image === "string" ? stored.image : "";
        const legacyPhone = typeof stored.address === "string" ? stored.address : "";
        const imageLooksLikeAddress = legacyAddress.length > 0 && !/^(data:image\/|blob:|https?:\/\/)/i.test(legacyAddress);
        const phoneLooksLikePhone = (legacyPhone.match(/\d/g) ?? []).length >= 5 && /^[+\d().\s-]+$/.test(legacyPhone);
        if (stored.phoneNumber == null && (!legacyAddress || imageLooksLikeAddress) && (!legacyPhone || phoneLooksLikePhone)) {
          migrated = {
            ...stored,
            image: null,
            phoneNumber: legacyPhone || null,
            address: legacyAddress,
          };
        }
      }
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(migrated));
      await AsyncStorage.setItem(SETTINGS_VERSION_KEY, SETTINGS_VERSION);
      return repairMisorderedSettings(migrated);
    }
    return repairMisorderedSettings(stored);
  } catch (error) {
    console.error("Error parsing report settings:", error);
    throw error;
  }
};

export const updateImage = async (image: string) => saveSettings(image, undefined, undefined);
export const updatePhoneNumber = async (phoneNumber: string) => saveSettings(undefined, phoneNumber, undefined);
export const updateAddress = async (address: string) => saveSettings(undefined, undefined, address);

export const exportGroupReportsToCSV = async (
  groupId: string,
  groupName: string,
  labels?: SavedFileLabels
): Promise<CsvExportOutcome> => {
  const reports = await getReportsByGroup(groupId);
  if (!reports.length) {
    throw new EmptyGroupExportError();
  }

  const csv = CSV_BOM + generateCSV(buildReportRows(reports));
  const fileName = buildCsvFileName(groupName);
  const bytes = new TextEncoder().encode(csv);
  const outcome = await downloadCsvBytes(bytes, fileName, labels);

  if (outcome.status === "cancelled") {
    return { status: "cancelled", location: "" };
  }
  if (outcome.status === "saved") {
    return {
      status: "saved",
      location: outcome.location || fileName,
      confirmed: outcome.confirmed,
    };
  }
  return { status: "browser-download", location: fileName };
};

export const getTotalReportCount = async () => {
  const reports = await readVisibleReports();
  return reports.length;
};
