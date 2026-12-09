import {
  ensureGroupOwnerColumnReady,
  getDatabase,
  getGroupOwnerMigrationError,
  initDatabase,
  isGroupOwnerColumnReady,
  waitForDatabase,
} from './database';
import {
  getCurrentOwnerId,
  GUEST_OWNER_ID,
  isLegacyOwnerId,
  ownerSqlClause,
  ReportStorageError,
  resolveHistoryScope,
} from './historyStorage';
import { HealthReport, Group, HealthMetrics, SyncStatus } from './types';
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import {
  buildCsvFileName,
  buildReportRows,
  CSV_BOM,
  CsvExportOutcome,
  EmptyGroupExportError,
  generateCSV,
} from './csvGenerator';
import type { SavedFileLabels } from './reportPdfShared';
import * as Crypto from "expo-crypto";
import { notifyLocalReportMutation } from "./reportSyncCoordinator";
import {
  discardNativeEntityMutations,
  enqueueNativeMutation,
  getNativeExpectedVersion,
  getNativeRelationshipExpectedVersion,
} from "./reportSyncStorage";
import { withNativeReportStorageLock } from "./nativeStorageLock";
import { announceReportsRemoved, assessmentReportId, storedReportHoldsContent } from "./assessmentSession";

const isWeb = Platform.OS === "web";
const webImpl = () => require("./reportService.web") as typeof import("./reportService.web");
const WEB_REPORTS_KEY = "web_reports";
const WEB_SETTINGS_KEY = "web_settings";

type WebStoredReport = { id: string; date: string; payload: unknown };
const webTodayKey = (): string => new Date().toISOString().split("T")[0];

const webReadReports = async (): Promise<WebStoredReport[]> => {
  const raw = await AsyncStorage.getItem(WEB_REPORTS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as WebStoredReport[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const webWriteReports = async (reports: WebStoredReport[]): Promise<void> => {
  await AsyncStorage.setItem(WEB_REPORTS_KEY, JSON.stringify(reports));
};

// ---------------------------------------------------------------------------------------------
// Group ownership (native). Every group has an `owner_id` (the account id, or "guest"); a group
// whose owner is NULL pre-dates ownership and is UNASSIGNED: listed for nobody, changed by nobody,
// and never deleted by this code (see historyStorage.ts and database.ts).
//
//  - A group is only readable or changeable by its owner.
//  - Only the owner's own reports can be put into the owner's group or removed from it.
//  - Deleting a group removes only links to the owner's own reports, and is refused outright if the
//    group somehow holds a link to someone else's report, so another account's associations are never
//    removed.
//  - Group writes run one at a time, so overlapping taps cannot start a transaction inside another.
// ---------------------------------------------------------------------------------------------

let groupWriteQueue: Promise<unknown> = Promise.resolve();

const withGroupLock = <T>(task: () => Promise<T>): Promise<T> => {
  const run = groupWriteQueue.then(task, task);
  groupWriteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
};

/**
 * Group operations need the owner column. If the migration has not finished (or failed earlier) it
 * is attempted again here, so a one-off failure heals by itself. If it still cannot be applied the
 * operation fails closed with "migration-failed" (never by falling back to shared groups), the
 * screens say so, and nothing is deleted or changed.
 */
const requireGroupOwnerSupport = async (): Promise<void> => {
  if (isGroupOwnerColumnReady()) return;
  if (await ensureGroupOwnerColumnReady()) return;
  throw new ReportStorageError(
    'migration-failed',
    'Groups are unavailable because the local database could not be prepared for per-account groups. ' +
      `Nothing was changed. (${getGroupOwnerMigrationError() ?? 'not ready'})`
  );
};

type DbHandle = Awaited<ReturnType<typeof waitForDatabase>>;

/** A row of the `reports` table as `SELECT *` returns it (columns from utils/database.ts, snake_case as stored). */
type ReportRow = {
  id: string;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  title: string;
  answers: string; // JSON string
  report_data: string; // JSON string
  date: string;
  created_at: string | null;
  server_version: number;
  updated_at: string | null;
  deleted_at: string | null;
  sync_status: SyncStatus;
  last_mutation_id: string | null;
};

const assertGroupOwned = async (db: DbHandle, groupId: string, ownerId: string): Promise<void> => {
  const row = await db.getFirstAsync<{ ok: number }>(
    `SELECT 1 AS ok FROM "groups" WHERE id = ? AND owner_id = ?`,
    groupId,
    ownerId
  );
  if (!row) {
    throw new ReportStorageError('not-allowed', 'This group is not available to the current account.');
  }
};

/** Throws unless every id names a report owned by `ownerId`. */
const assertReportsOwned = async (db: DbHandle, reportIds: string[], ownerId: string): Promise<void> => {
  if (reportIds.length === 0) return;
  const placeholders = reportIds.map(() => '?').join(', ');
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM reports WHERE id IN (${placeholders}) AND user_id = ?`,
    ...reportIds,
    ownerId
  );
  if (rows.length !== reportIds.length) {
    throw new ReportStorageError('not-allowed', 'Some of these reports are not available to the current account.');
  }
};

/**
 * Inserts a report and queues its creation (and its group links). Must run inside the native storage lock, which
 * the callers hold: addReport (a new record every time) and saveAssessmentReport (one record per assessment).
 */
const insertReportUnlocked = async (
  db: DbHandle,
  ownerId: string,
  reportId: string,
  userName: string,
  userEmail: string,
  title: string,
  answers: { questionId: number; text: string; points: number }[],
  reportData: HealthMetrics,
  groupIds?: string[]
): Promise<void> => {
  const currentDate = new Date().toISOString().split('T')[0]; // YYYY-MM-DD format
  const createdAt = new Date().toISOString();

  // A report can only be put into groups its owner owns. Checked BEFORE anything is written so a
  // refused group never leaves a half-saved report behind.
  if (groupIds && groupIds.length > 0) {
    await requireGroupOwnerSupport();
    for (const groupId of groupIds) {
      await assertGroupOwned(db, groupId, ownerId);
    }
  }

  await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
  try {
    const reportMutationId = Crypto.randomUUID();
    await db.runAsync(
      `INSERT INTO reports
      (id, user_id, user_name, user_email, title, answers, report_data, date, created_at,
       server_version, updated_at, sync_status, last_mutation_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      reportId, ownerId, userName, userEmail, title, JSON.stringify(answers),
      JSON.stringify(reportData), currentDate, createdAt, createdAt,
      ownerId === GUEST_OWNER_ID ? "local" : "pending",
      ownerId === GUEST_OWNER_ID ? null : reportMutationId
    );
    await enqueueNativeMutation(db, ownerId, {
      type: "report.create", mutationId: reportMutationId, id: reportId,
      userName, userEmail: userEmail || null, title, answers, reportData: reportData as unknown as Record<string, unknown>,
      date: currentDate, createdAt,
    });

    if (groupIds && groupIds.length > 0) {
      for (const groupId of groupIds) {
        const mutationId = Crypto.randomUUID();
        await db.runAsync(
          `INSERT INTO report_groups
           (report_id, group_id, server_version, updated_at, sync_status, last_mutation_id)
           VALUES (?, ?, 0, ?, ?, ?)`,
          reportId, groupId, createdAt,
          ownerId === GUEST_OWNER_ID ? "local" : "pending",
          ownerId === GUEST_OWNER_ID ? null : mutationId
        );
        await enqueueNativeMutation(db, ownerId, {
          type: "relationship.put", mutationId, reportId, groupId, expectedVersion: 0,
        });
      }
    }
    await db.execAsync("COMMIT");
  } catch (error) {
    await db.execAsync("ROLLBACK").catch(() => undefined);
    throw error;
  }
  if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
};

// Function to add a health report
export const addReport = async (
  userId: string,
  userName: string,
  userEmail: string,
  title: string,
  answers: { questionId: number; text: string; points: number }[],
  reportData: HealthMetrics,
  groupIds?: string[]
): Promise<string> => {
  if (isWeb) {
    return webImpl().addReport(userId, userName, userEmail, title, answers, reportData, groupIds);
  }
  return withNativeReportStorageLock(async () => {
  try {
    // Wait for the database instead of throwing when it is still opening: a failed save used to
    // be swallowed by the caller and the report was silently lost.
    const db = await waitForDatabase();
    // Never persist the legacy placeholder owner ("user"): attribute the report to whoever is
    // signed in (or the guest) unless the caller supplied a real owner id.
    // Ownership is resolved from the current authenticated session at write time. The legacy
    // argument remains for call-site compatibility but is never trusted as an owner assertion.
    const ownerId = await getCurrentOwnerId();
    const reportId = 'report_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); // Generate a unique report ID
    await insertReportUnlocked(db, ownerId, reportId, userName, userEmail, title, answers, reportData, groupIds);
    return reportId;
  } catch (error) {
    console.error('Error adding report:', error);
    throw error;
  }
  });
};

export type AssessmentReportSave = {
  /** The one report of the assessment session. */
  id: string;
  /** created: first save of this assessment; updated: saved again with different content; unchanged: nothing to write. */
  outcome: "created" | "updated" | "unchanged";
};

/**
 * Saves the report of ONE assessment session, at most once. The record id comes from the session (see
 * assessmentSession.ts), so asking again - Back and Next on the Interests step, a double tap, a refresh - finds the
 * record this assessment already has instead of making another one: unchanged content writes nothing and sends
 * nothing, changed content brings that same record up to date. A different session always gets its own record.
 * The check and the write happen under one storage lock, and the `reports.id` primary key backs them up.
 */
export const saveAssessmentReport = async (
  sessionId: string,
  userName: string,
  userEmail: string,
  title: string,
  answers: { questionId: number; text: string; points: number }[],
  reportData: HealthMetrics,
  groupIds?: string[]
): Promise<AssessmentReportSave> => {
  if (isWeb) {
    return webImpl().saveAssessmentReport(sessionId, userName, userEmail, title, answers, reportData, groupIds);
  }
  return withNativeReportStorageLock(async () => {
  try {
    const db = await waitForDatabase();
    const ownerId = await getCurrentOwnerId();
    const reportId = assessmentReportId(sessionId, ownerId);
    if (!reportId) throw new ReportStorageError("not-allowed", "This assessment cannot be saved to History.");

    const row = await db.getFirstAsync<any>(`SELECT * FROM reports WHERE id=? AND user_id=?`, reportId, ownerId);
    if (!row) {
      await insertReportUnlocked(db, ownerId, reportId, userName, userEmail, title, answers, reportData, groupIds);
      return { id: reportId, outcome: "created" as const };
    }
    if (storedReportHoldsContent(row, { userName, userEmail: userEmail || null, title, answers, reportData })) {
      return { id: reportId, outcome: "unchanged" as const };
    }
    // Same assessment, changed answers or name: the one record follows what the report now shows.
    await updateReportRow(db, ownerId, row, reportId, { userName, answers, reportData });
    return { id: reportId, outcome: "updated" as const };
  } catch (error) {
    console.error('Error saving assessment report:', error);
    throw error;
  }
  });
};

/** Whether the current account already has the report of this assessment session. Never throws. */
export const hasAssessmentReport = async (sessionId: unknown): Promise<boolean> => {
  if (isWeb) return webImpl().hasAssessmentReport(sessionId);
  try {
    const db = await waitForDatabase();
    const ownerId = await getCurrentOwnerId();
    const reportId = assessmentReportId(sessionId, ownerId);
    if (!reportId) return false;
    const row = await db.getFirstAsync<{ ok: number }>(
      `SELECT 1 AS ok FROM reports WHERE id=? AND user_id=?`, reportId, ownerId
    );
    return Boolean(row);
  } catch {
    return false;
  }
};

export type ReportUpdateFields = Partial<{
  userName: string;
  userEmail: string | null;
  title: string;
  answers: { questionId: number; text: string; points: number }[];
  reportData: HealthMetrics;
  date: string;
}>;

/** Writes `changes` onto an existing report row and queues the update. Runs inside the native storage lock. */
const updateReportRow = async (
  db: DbHandle,
  ownerId: string,
  row: any,
  reportId: string,
  changes: ReportUpdateFields
): Promise<void> => {
  const mutationId = Crypto.randomUUID();
  const expectedVersion = await getNativeExpectedVersion(
    db, ownerId, reportId, Number(row.server_version ?? 0), "report.update"
  );
  const updatedAt = new Date().toISOString();
  await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
  try {
    await db.runAsync(
      `UPDATE reports SET user_name=?, user_email=?, title=?, answers=?, report_data=?, date=?,
        updated_at=?, sync_status=?, last_mutation_id=? WHERE id=? AND user_id=?`,
      changes.userName ?? row.user_name,
      changes.userEmail !== undefined ? changes.userEmail ?? "" : row.user_email,
      changes.title ?? row.title,
      JSON.stringify(changes.answers ?? JSON.parse(row.answers)),
      JSON.stringify(changes.reportData ?? JSON.parse(row.report_data)),
      changes.date ?? row.date,
      updatedAt,
      ownerId === GUEST_OWNER_ID ? "local" : "pending",
      ownerId === GUEST_OWNER_ID ? null : mutationId,
      reportId, ownerId
    );
    await enqueueNativeMutation(db, ownerId, {
      type: "report.update", mutationId, id: reportId, expectedVersion,
      changes: changes as any,
    });
    await db.execAsync("COMMIT");
  } catch (error) {
    await db.execAsync("ROLLBACK").catch(() => undefined); throw error;
  }
  if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
};

export const updateReport = async (reportId: string, changes: ReportUpdateFields): Promise<void> => {
  if (isWeb) return webImpl().updateReport(reportId, changes);
  return withNativeReportStorageLock(async () => {
    const db = await waitForDatabase();
    const ownerId = await getCurrentOwnerId();
    const row = await db.getFirstAsync<any>(`SELECT * FROM reports WHERE id=? AND user_id=?`, reportId, ownerId);
    if (!row) throw new ReportStorageError("not-allowed", "This report is not available to the current account.");
    if (Object.keys(changes).length === 0) return;
    await updateReportRow(db, ownerId, row, reportId, changes);
  });
};


// function to get report count

export const getTodayReportCount = async (): Promise<number> => {
  if (isWeb) {
    return webImpl().getTodayReportCount();
  }
  try {
    await waitForDatabase();
    const db = getDatabase();
    const todayDate = new Date().toISOString().split('T')[0]; // Format: YYYY-MM-DD

    const result = await db.getFirstAsync<{
      count: number;
    }>(
      `SELECT COUNT(*) as count FROM reports WHERE date = ?`,
      todayDate
    );

    return result?.count || 0;
  } catch (error) {
    console.warn('Error fetching today\'s report count:', error);
    return 0;
  }
};


// Like getTodayReportCount, but returns null when the count cannot be read so callers
// enforcing the free-tier limit can fail closed instead of treating an error as 0.
export const getTodayReportCountOrNull = async (): Promise<number | null> => {
  try {
    if (isWeb) {
      // The fail-closed variant: a read error must give null, never 0.
      return await webImpl().getTodayReportCountOrNull();
    }
    await waitForDatabase();
    const db = getDatabase();
    const todayDate = new Date().toISOString().split('T')[0]; // Format: YYYY-MM-DD
    const result = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) as count FROM reports WHERE date = ?`,
      todayDate
    );
    return result?.count ?? 0;
  } catch (error) {
    console.warn("Error fetching today's report count:", error);
    return null;
  }
};


// Function to get all reports
export const getAllReports = async (
  filters: { name?: string; fromDate?: string; toDate?: string; gender?: string } = {},
  limit: number = 10,
  offset: number = 0
) => {
  if (isWeb) {
    return webImpl().getAllReports(filters, limit, offset);
  }
  try {
    const db = await waitForDatabase();
    // Only the current session's own reports (unassigned ones are never listed); see
    // utils/historyStorage.ts. One scope is resolved and reused for reports AND their groups, so an
    // account switch part-way through cannot mix two owners in one result.
    const scope = await resolveHistoryScope();
    const owner = ownerSqlClause(scope, 'user_id');
    let query = `SELECT * FROM reports WHERE ${owner.sql}`;
    const queryParams: any[] = [...owner.params];

    // Filtering
    if (filters.name) {
      query += ` AND user_name LIKE ?`;
      queryParams.push(`%${filters.name}%`);
    }

    if (filters.fromDate) {
      query += ` AND date >= ?`;
      queryParams.push(filters.fromDate);
    }

    if (filters.toDate) {
      query += ` AND date <= ?`;
      queryParams.push(filters.toDate);
    }

    if (filters.gender) {
       query += ` AND json_extract(report_data, '$.gender') = ?`;
      queryParams.push(filters.gender);
    }

    // Pagination & Sorting: Latest first
    query += ` ORDER BY created_at DESC LIMIT ? OFFSET ?`;
    queryParams.push(limit, offset);
    // Debug log (optional)
    // console.log("Final SQL Query:", query);
    // console.log("Params:", queryParams);

    const reports = await db.getAllAsync<ReportRow>(query, ...queryParams);

    // Get group IDs for each report: only groups the current session owns, so a link into someone
    // else's (or an unassigned) group is never exposed. If the owner column is unavailable no group
    // ids are reported at all; the reports themselves still list.
    const groupOwnerId = ownerSqlClause(scope, 'g.owner_id');
    const reportsWithGroups = await Promise.all(
      reports.map(async report => {
        const groups = isGroupOwnerColumnReady()
          ? await db.getAllAsync<{ group_id: string }>(
              `SELECT rg.group_id FROM report_groups rg
               INNER JOIN "groups" g ON g.id = rg.group_id
               WHERE rg.report_id = ? AND ${groupOwnerId.sql}`,
              report.id,
              ...groupOwnerId.params
            )
          : [];
        return {
          ...report,
          groupIds: groups.map(g => g.group_id),
        };
      })
    );

    return reportsWithGroups;
  } catch (error) {
    console.error('Error getting all reports:', error);
    throw error;
  }
};


// Function to delete a report
export const deleteReports = async (reportIds: string[]): Promise<void> => {
  if (isWeb) {
    return webImpl().deleteReports(reportIds);
  }
  return withNativeReportStorageLock(async () => {
  try {
    const db = await waitForDatabase();
    if (reportIds.length === 0) {
      console.log("No reports to delete.");
      return;
    }

    const placeholders = reportIds.map(() => "?").join(", ");
    // Only reports the current session can see may be deleted, so a stale list from another
    // account can never remove someone else's history.
    const scope = await resolveHistoryScope();
    const owner = ownerSqlClause(scope, 'user_id');
    const rows = await db.getAllAsync<any>(
      `SELECT id, server_version FROM reports WHERE id IN (${placeholders}) AND ${owner.sql}`,
      ...reportIds, ...owner.params
    );
    await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
    let result;
    try {
      for (const row of rows) {
        if (scope.ownerId !== GUEST_OWNER_ID) {
          const expectedVersion = await getNativeExpectedVersion(
            db, scope.ownerId, row.id, Number(row.server_version ?? 0), "report.update"
          );
          await enqueueNativeMutation(db, scope.ownerId, {
            type: "report.delete", mutationId: Crypto.randomUUID(), id: row.id,
            expectedVersion,
          });
        } else {
          await discardNativeEntityMutations(db, scope.ownerId, "report", row.id);
        }
      }
      result = await db.runAsync(`DELETE FROM reports WHERE id IN (${placeholders}) AND ${owner.sql}`, ...reportIds, ...owner.params);
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => undefined); throw error;
    }

    if (result.changes === 0) {
      throw new Error("No reports were found for deletion");
    }
    // An assessment whose report was just deleted goes on under a new identity (see assessmentSession.ts).
    announceReportsRemoved(scope.ownerId, rows.map((row) => row.id));
    if (scope.ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(scope.ownerId);
  } catch (error) {
    console.error("Error deleting reports:", error);
    throw error;
  }
  });
};

// Function to create a group with a unique ID
export const createGroup = async (name: string, description?: string): Promise<string> => {
  if (isWeb) {
    return webImpl().createGroup(name, description);
  }
  return withNativeReportStorageLock(async () => {
  try {
    const db = await waitForDatabase();
    await requireGroupOwnerSupport();
    // The group belongs to whoever is signed in right now (or the guest), from the moment it exists.
    const ownerId = await getCurrentOwnerId();
    const groupId = 'group_' + Math.random().toString(36).substr(2, 9); // Generate a unique group ID
    const createdAt = new Date().toISOString();
    const mutationId = Crypto.randomUUID();
    await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
    try {
      await db.runAsync(
        `INSERT INTO "groups"
         (id, name, description, owner_id, created_at, server_version, updated_at, sync_status, last_mutation_id)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        groupId, name, description || '', ownerId, createdAt, createdAt,
        ownerId === GUEST_OWNER_ID ? "local" : "pending",
        ownerId === GUEST_OWNER_ID ? null : mutationId
      );
      await enqueueNativeMutation(db, ownerId, {
        type: "group.create", mutationId, id: groupId, name, description: description || "", createdAt,
      });
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => undefined); throw error;
    }
    if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
    return groupId;
  } catch (error) {
    console.error('Error creating group:', error);
    throw error;
  }
  });
};

export const updateGroup = async (
  groupId: string,
  changes: { name?: string; description?: string }
): Promise<void> => {
  if (isWeb) return webImpl().updateGroup(groupId, changes);
  return withGroupLock(() => withNativeReportStorageLock(async () => {
    const db = await waitForDatabase();
    await requireGroupOwnerSupport();
    const ownerId = await getCurrentOwnerId();
    const row = await db.getFirstAsync<any>(`SELECT * FROM "groups" WHERE id=? AND owner_id=?`, groupId, ownerId);
    if (!row) throw new ReportStorageError("not-allowed", "This group is not available to the current account.");
    if (Object.keys(changes).length === 0) return;
    const mutationId = Crypto.randomUUID();
    const expectedVersion = await getNativeExpectedVersion(
      db, ownerId, groupId, Number(row.server_version ?? 0), "group.update"
    );
    const updatedAt = new Date().toISOString();
    await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
    try {
      await db.runAsync(
        `UPDATE "groups" SET name=?, description=?, updated_at=?, sync_status=?, last_mutation_id=?
         WHERE id=? AND owner_id=?`,
        changes.name ?? row.name, changes.description ?? row.description, updatedAt,
        ownerId === GUEST_OWNER_ID ? "local" : "pending",
        ownerId === GUEST_OWNER_ID ? null : mutationId,
        groupId, ownerId
      );
      await enqueueNativeMutation(db, ownerId, {
        type: "group.update", mutationId, id: groupId, expectedVersion, changes,
      });
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => undefined); throw error;
    }
    if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
  }));
};

// Function to add multiple reports to a group
export const addReportsToGroup = async (groupId: string, reportIds: string[]): Promise<void> => {
  if (isWeb) {
    return webImpl().addReportsToGroup(groupId, reportIds);
  }
  return withGroupLock(() => withNativeReportStorageLock(async () => {
    try {
      const db = await waitForDatabase();
      await requireGroupOwnerSupport();
      const uniqueReportIds = [...new Set(reportIds)];
      if (uniqueReportIds.length === 0) return;

      // Owner resolved INSIDE the queue, at the moment of the write, never captured earlier.
      const ownerId = await getCurrentOwnerId();
      await assertGroupOwned(db, groupId, ownerId);
      await assertReportsOwned(db, uniqueReportIds, ownerId);

      await db.execAsync('BEGIN TRANSACTION');
      try {
        for (const reportId of uniqueReportIds) {
          // The primary key is (report_id, group_id): re-adding a report is a no-op.
          const mutationId = Crypto.randomUUID();
          const result = await db.runAsync(
            `INSERT OR IGNORE INTO report_groups
             (report_id, group_id, server_version, updated_at, sync_status, last_mutation_id)
             VALUES (?, ?, 0, ?, ?, ?)`,
            reportId, groupId, new Date().toISOString(),
            ownerId === GUEST_OWNER_ID ? "local" : "pending",
            ownerId === GUEST_OWNER_ID ? null : mutationId
          );
          if (result.changes > 0) {
            const expectedVersion = await getNativeRelationshipExpectedVersion(
              db,
              ownerId,
              reportId,
              groupId,
              0
            );
            await enqueueNativeMutation(db, ownerId, {
              type: "relationship.put", mutationId, reportId, groupId, expectedVersion,
            });
          }
        }
        await db.execAsync('COMMIT');
        if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
      } catch (error) {
        await db.execAsync('ROLLBACK').catch(() => {});
        throw error;
      }
    } catch (error) {
      console.error('Error adding reports to group:', error);
      throw error;
    }
  }));
};

// Function to get all reports from a specific group


export const getReportsByGroup = async (
  groupId: string,
  filters: { name?: string; fromDate?: string; toDate?: string; gender?: string } = {}
) => {
  if (isWeb) {
    return webImpl().getReportsByGroup(groupId, filters);
  }
  try {
    const db = await waitForDatabase();
    await requireGroupOwnerSupport();
    const scope = await resolveHistoryScope();
    // A group that is not the current account's is refused (not shown as "empty"), so a screen left
    // open from another account cannot keep reading it.
    await assertGroupOwned(db, groupId, scope.ownerId);
    const owner = ownerSqlClause(scope, 'r.user_id');
    let query = `
      SELECT r.* FROM reports r
      INNER JOIN report_groups rg ON r.id = rg.report_id
      WHERE rg.group_id = ? AND ${owner.sql}
    `;
    const queryParams: any[] = [groupId, ...owner.params];

    if (filters.name) {
      query += ` AND r.user_name LIKE ?`;
      queryParams.push(`%${filters.name}%`);
    }

    if (filters.fromDate) {
      query += ` AND r.date >= ?`;
      queryParams.push(filters.fromDate);
    }

    if (filters.toDate) {
      query += ` AND r.date <= ?`;
      queryParams.push(filters.toDate);
    }

    if (filters.gender) {
       query += ` AND json_extract(report_data, '$.gender') = ?`;
      queryParams.push(filters.gender);
    }

    query += ` ORDER BY r.date DESC`;

    const reports = await db.getAllAsync<ReportRow>(query, ...queryParams);
    return reports;
  } catch (error) {
    console.error('Error getting reports by group with filters:', error);
    throw error;
  }
};

// Function to delete multiple reports from a specific group
export const deleteReportsFromGroup = async (groupId: string, reportIds: string[]): Promise<void> => {
  if (isWeb) {
    return webImpl().deleteReportsFromGroup(groupId, reportIds);
  }
  return withGroupLock(() => withNativeReportStorageLock(async () => {
    try {
      const db = await waitForDatabase();
      await requireGroupOwnerSupport();
      const uniqueReportIds = [...new Set(reportIds)];
      if (uniqueReportIds.length === 0) return;

      const ownerId = await getCurrentOwnerId();
      await assertGroupOwned(db, groupId, ownerId);

      // One statement, so it is all-or-nothing. Only links to THIS account's own reports can be
      // removed; a link to anyone else's report is never touched.
      const placeholders = uniqueReportIds.map(() => '?').join(', ');
      const rows = await db.getAllAsync<any>(
        `SELECT rg.report_id, rg.server_version FROM report_groups rg
         INNER JOIN reports r ON r.id=rg.report_id
         WHERE rg.group_id=? AND rg.report_id IN (${placeholders}) AND r.user_id=?`,
        groupId, ...uniqueReportIds, ownerId
      );
      await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
      try {
        for (const row of rows) {
          const entityId = `${row.report_id}:${groupId}`;
          if (ownerId !== GUEST_OWNER_ID) {
            const expectedVersion = await getNativeRelationshipExpectedVersion(
              db,
              ownerId,
              row.report_id,
              groupId,
              Number(row.server_version ?? 0)
            );
            await enqueueNativeMutation(db, ownerId, {
              type: "relationship.delete", mutationId: Crypto.randomUUID(), reportId: row.report_id,
              groupId, expectedVersion,
            });
          } else {
            await db.runAsync(`DELETE FROM report_sync_mutations WHERE account_id=? AND entity_id=?`, ownerId, entityId);
          }
        }
        await db.runAsync(
          `DELETE FROM report_groups WHERE group_id=?
           AND report_id IN (SELECT id FROM reports WHERE id IN (${placeholders}) AND user_id=?)`,
          groupId, ...uniqueReportIds, ownerId
        );
        await db.execAsync("COMMIT");
      } catch (error) {
        await db.execAsync("ROLLBACK").catch(() => undefined); throw error;
      }
      if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
    } catch (error) {
      console.error('Error deleting reports from group:', error);
      throw error;
    }
  }));
};


// Function to get the count of reports in a group
export const getReportCountByGroup = async (groupId: string): Promise<number> => {
  if (isWeb) {
    return webImpl().getReportCountByGroup(groupId);
  }
  try {
    const db = await waitForDatabase();
    await requireGroupOwnerSupport();
    const scope = await resolveHistoryScope();
    await assertGroupOwned(db, groupId, scope.ownerId);
    const owner = ownerSqlClause(scope, 'r.user_id');
    const result = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(rg.report_id) as count FROM report_groups rg
       INNER JOIN reports r ON r.id = rg.report_id
       WHERE rg.group_id = ? AND ${owner.sql}`,
      groupId,
      ...owner.params
    );
    return result?.count || 0;
  } catch (error) {
    console.error('Error getting report count by group:', error);
    throw error;
  }
};

// Function to get all groups with report counts
export const getAllGroups = async () => {
  if (isWeb) {
    return webImpl().getAllGroups();
  }
  try {
    const db = await waitForDatabase();
    await requireGroupOwnerSupport();
    const scope = await resolveHistoryScope();
    const owner = ownerSqlClause(scope, 'r.user_id');
    const groupOwner = ownerSqlClause(scope, 'g.owner_id');
    // Only groups owned by the current session, empty or not. Groups with no owner (created before
    // groups had owners) are unassigned and are listed for nobody; they stay in the database.
    // report_count only counts the session's own reports in the group.
    return await db.getAllAsync<any>(
      `SELECT g.*, (
        SELECT COUNT(rg.report_id) FROM report_groups rg
        INNER JOIN reports r ON r.id = rg.report_id
        WHERE rg.group_id = g.id AND ${owner.sql}
      ) as report_count,
      strftime('%Y-%m-%d', g.created_at) as created_at
      FROM "groups" g WHERE ${groupOwner.sql} ORDER BY g.created_at DESC`,
      ...owner.params,
      ...groupOwner.params
    );
  } catch (error) {
    console.error('Error getting all groups:', error);
    throw error;
  }
};

// Function to delete multiple groups
export const deleteGroups = async (groupIds: string[]): Promise<void> => {
  if (isWeb) {
    return webImpl().deleteGroups(groupIds);
  }
  return withGroupLock(() => withNativeReportStorageLock(async () => {
    try {
      const db = await waitForDatabase();
      await requireGroupOwnerSupport();
      const uniqueGroupIds = [...new Set(groupIds)];
      if (uniqueGroupIds.length === 0) {
        console.log("No groups to delete.");
        return;
      }

      const ownerId = await getCurrentOwnerId();
      const placeholders = uniqueGroupIds.map(() => "?").join(", ");

      // Every requested group must be this account's own. If any is not, NOTHING is deleted.
      const owned = await db.getAllAsync<{ id: string; server_version: number }>(
        `SELECT id, server_version FROM "groups" WHERE id IN (${placeholders}) AND owner_id = ?`,
        ...uniqueGroupIds,
        ownerId
      );
      if (owned.length !== uniqueGroupIds.length) {
        throw new ReportStorageError("not-allowed", "Some of these groups are not available to the current account.");
      }

      // Deleting a group removes its links, so refuse if one points at a report that is not this
      // account's: another account's association must never be removed as a side effect. (Links are
      // only ever created to the owner's own reports, so this is a guard, not an expected case.)
      const foreign = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM report_groups rg
         INNER JOIN reports r ON r.id = rg.report_id
         WHERE rg.group_id IN (${placeholders}) AND r.user_id <> ?`,
        ...uniqueGroupIds,
        ownerId
      );
      if ((foreign?.count ?? 0) > 0) {
        throw new ReportStorageError("not-allowed", "A group contains reports from another account and cannot be deleted.");
      }

      await db.execAsync("BEGIN TRANSACTION");
      try {
        for (const group of owned) {
          if (ownerId !== GUEST_OWNER_ID) {
            const expectedVersion = await getNativeExpectedVersion(
              db, ownerId, group.id, Number(group.server_version ?? 0), "group.update"
            );
            await enqueueNativeMutation(db, ownerId, {
              type: "group.delete", mutationId: Crypto.randomUUID(), id: group.id,
              expectedVersion,
            });
          } else {
            await discardNativeEntityMutations(db, ownerId, "group", group.id);
          }
        }
        await db.runAsync(`DELETE FROM report_groups WHERE group_id IN (${placeholders})`, uniqueGroupIds);
        await db.runAsync(`DELETE FROM "groups" WHERE id IN (${placeholders}) AND owner_id = ?`, [
          ...uniqueGroupIds,
          ownerId,
        ]);
        await db.execAsync("COMMIT");
        if (ownerId !== GUEST_OWNER_ID) notifyLocalReportMutation(ownerId);
      } catch (error) {
        await db.execAsync("ROLLBACK").catch(() => {});
        throw error;
      }
    } catch (error) {
      console.error("Error deleting groups:", error);
      throw error;
    }
  }));
};

export const saveSettings = async (
  phoneNumber: string,
  address: string,
  image?: string | null,
  city?: string | null,
  state?: string | null,
  zipCode?: string | null,
  email?: string | null
) => {
  if (isWeb) {
    // Web implementation supports partial updates; preserve existing fields.
    return webImpl().saveSettings(image, phoneNumber, address, city, state, zipCode, email);
  }
  try {
    // Opens the database if nothing has yet: getDatabase() throws until some earlier call did, and
    // nothing opens it at startup, so a first visit to Report Settings failed.
    const db = await waitForDatabase();
    await db.runAsync(
      `UPDATE settings
       SET image = ?, phone_number = ?, address = ?, city = ?, state = ?, zip_code = ?, email = ?
       WHERE id = 1`,
      [image || null, phoneNumber, address, city ?? null, state ?? null, zipCode ?? null, email ?? null]
    );
    return true;
  } catch (error) {
    console.error("Error saving settings:", error);
    throw error;
  }
};

// Get current settings
export const getSettings = async () => {
  if (isWeb) {
    return webImpl().getSettings();
  }
  try {
    // See saveSettings: open the database if needed instead of throwing "not initialized".
    const db = await waitForDatabase();
    return await db.getFirstAsync(
      `SELECT image, phone_number as phoneNumber, address, city, state, zip_code as zipCode, email
       FROM settings WHERE id = 1`
    );
  } catch (error) {
    console.error("Error getting settings:", error);
    throw error;
  }
};

// Update just the image
export const updateImage = async (image: string) => {
  if (isWeb) {
    return webImpl().updateImage(image);
  }
  const db = getDatabase();
  await db.runAsync(`UPDATE settings SET image = ? WHERE id = 1`, [image]);
};

// Update just the phone number
export const updatePhoneNumber = async (phoneNumber: string) => {
  if (isWeb) {
    return webImpl().updatePhoneNumber(phoneNumber);
  }
  const db = getDatabase();
  await db.runAsync(
    `UPDATE settings SET phone_number = ? WHERE id = 1`, 
    [phoneNumber]
  );
};

// Update just the address
export const updateAddress = async (address: string) => {
  if (isWeb) {
    return webImpl().updateAddress(address);
  }
  const db = getDatabase();
  await db.runAsync(`UPDATE settings SET address = ? WHERE id = 1`, [address]);
};

interface ReportData {
  id: string;
  user_name: string;
  user_email?: string;
  title: string;
  date: string;
  report_data: string;
}

export const exportGroupReportsToCSV = async (
  groupId: string,
  groupName: string,
  labels?: SavedFileLabels
): Promise<CsvExportOutcome> => {
  if (isWeb) {
    return webImpl().exportGroupReportsToCSV(groupId, groupName, labels);
  }
  try {
    const db = await waitForDatabase();
    await requireGroupOwnerSupport();
    // 1. Fetch reports: only the current session's own reports, from a group the session owns.
    // Unassigned reports and groups never reach an export.
    const scope = await resolveHistoryScope();
    await assertGroupOwned(db, groupId, scope.ownerId);
    const owner = ownerSqlClause(scope, 'r.user_id');
    const reports = await db.getAllAsync<ReportData>(`
      SELECT r.* FROM reports r
      JOIN report_groups rg ON r.id = rg.report_id
      WHERE rg.group_id = ? AND ${owner.sql}
      ORDER BY r.date DESC
    `, groupId, ...owner.params);

    if (!reports.length) {
      throw new EmptyGroupExportError();
    }

    // 2. Format + generate CSV (escaping lives in csvGenerator)
    const csvContent = CSV_BOM + generateCSV(buildReportRows(reports));

    // 3. Save file
    const fileName = buildCsvFileName(groupName);
    const fileUri = `${FileSystem.documentDirectory}${fileName}`;

    await FileSystem.writeAsStringAsync(fileUri, csvContent, {
      encoding: FileSystem.EncodingType.UTF8,
    });

    // 4. Share file
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(fileUri, {
        mimeType: 'text/csv',
        dialogTitle: `Export ${groupName} Reports`,
      });
    }

    return { status: "saved", location: fileUri };
  } catch (error) {
    console.error('Export failed:', error);
    throw error;
  }
};


// ---------------------------------------------------------------------------------------------
// Guest -> account transfer
//
// Someone who used the app before signing in has reports (and possibly groups) stored under the
// device's GUEST owner. After signing in they can choose to move them into their account.
//
//  - Only records owned by the guest on THIS device move. Unassigned legacy records (owner "user",
//    "web", empty) are never touched, and nothing is ever moved without the person's confirmation
//    (the caller asks first; see utils/guestTransfer.ts).
//  - A move CHANGES THE OWNER of existing rows in one transaction. Ids do not change, so no report
//    can be duplicated, no existing account report can be overwritten, and the report_groups
//    links (which are keyed by id) are preserved untouched.
//  - A guest group moves together with its reports. If a guest group somehow links to a report that
//    belongs to neither the guest nor the account, ownership cannot be verified and the whole
//    transfer is refused.
//  - All or nothing: on any failure the transaction is rolled back and the guest data stays exactly
//    as it was.
//  - The transfer is only allowed for the account that is signed in right now.
// ---------------------------------------------------------------------------------------------

export type GuestHistorySummary = { reports: number; groups: number };

/** How much history is owned by the guest on this device. Counts only. */
export const getGuestHistorySummary = async (): Promise<GuestHistorySummary> => {
  if (isWeb) {
    return webImpl().getGuestHistorySummary();
  }
  const db = await waitForDatabase();
  const reports = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM reports WHERE user_id = ?`,
    GUEST_OWNER_ID
  );
  let groups = 0;
  if (isGroupOwnerColumnReady()) {
    const row = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM "groups" WHERE owner_id = ?`,
      GUEST_OWNER_ID
    );
    groups = row?.count ?? 0;
  }
  return { reports: reports?.count ?? 0, groups };
};

/**
 * Moves the guest's reports and groups into `accountId`'s account. Returns how many of each moved.
 * Throws ReportStorageError ("not-allowed" if `accountId` is not the signed-in account or ownership
 * cannot be verified) and leaves everything unchanged on any failure.
 */
export const transferGuestHistoryToAccount = async (
  accountId: string
): Promise<GuestHistorySummary> => {
  if (isWeb) {
    return webImpl().transferGuestHistoryToAccount(accountId);
  }
  return withGroupLock(() => withNativeReportStorageLock(async () => {
    if (!accountId || accountId === GUEST_OWNER_ID || isLegacyOwnerId(accountId)) {
      throw new ReportStorageError('not-allowed', 'Reports can only be moved to a signed-in account.');
    }
    // Checked INSIDE the queue, at the moment of the write: the account may have changed while the
    // confirmation was open.
    if ((await getCurrentOwnerId()) !== accountId) {
      throw new ReportStorageError('not-allowed', 'Reports can only be moved to the account that is signed in.');
    }

    const db = await waitForDatabase();
    const groupsSupported = isGroupOwnerColumnReady() || (await ensureGroupOwnerColumnReady());

    await db.execAsync('BEGIN TRANSACTION');
    try {
      let movedGroups = 0;
      if (groupsSupported) {
        const unverifiable = await db.getFirstAsync<{ count: number }>(
          `SELECT COUNT(*) AS count FROM "groups" g
           WHERE g.owner_id = ?
             AND EXISTS (
               SELECT 1 FROM report_groups rg
               INNER JOIN reports r ON r.id = rg.report_id
               WHERE rg.group_id = g.id AND r.user_id NOT IN (?, ?)
             )`,
          GUEST_OWNER_ID,
          GUEST_OWNER_ID,
          accountId
        );
        if ((unverifiable?.count ?? 0) > 0) {
          throw new ReportStorageError(
            'not-allowed',
            'A group contains reports whose owner cannot be verified, so nothing was moved.'
          );
        }
        const groupResult = await db.runAsync(
          `UPDATE "groups" SET owner_id = ? WHERE owner_id = ?`,
          accountId,
          GUEST_OWNER_ID
        );
        movedGroups = groupResult.changes;
      }

      const reportResult = await db.runAsync(
        `UPDATE reports SET user_id = ? WHERE user_id = ?`,
        accountId,
        GUEST_OWNER_ID
      );
      await db.execAsync('COMMIT');
      notifyLocalReportMutation(accountId);
      return { reports: reportResult.changes, groups: movedGroups };
    } catch (error) {
      await db.execAsync('ROLLBACK').catch(() => undefined);
      console.error('Moving the guest history failed; nothing was changed:', error);
      throw error;
    }
  }));
};

/**
 * How many reports are unassigned (legacy owner) on this device. They are visible to nobody; this
 * only feeds the "kept safely, not shown" notice in History. It reveals a number, never a record.
 */
export const countUnassignedLegacyReports = async (): Promise<number> => {
  if (isWeb) {
    return webImpl().countUnassignedLegacyReports();
  }
  try {
    const db = await waitForDatabase();
    const result = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) as count FROM reports WHERE user_id IS NULL OR user_id IN ('', 'user', 'web')`
    );
    return result?.count ?? 0;
  } catch (error) {
    console.error('Error counting unassigned reports:', error);
    throw error;
  }
};

export type RecoveredHistoryPayload = {
  reportsRaw?: string | null;
  groupsRaw?: string | null;
  reportGroupsRaw?: string | null;
};

/**
 * Recovered-history import exists for the desktop (Electron) app only, where earlier versions lost
 * track of their storage. Native builds have no such source, so this is never called there.
 */
export const importRecoveredHistory = async (
  ownerId: string,
  payload: RecoveredHistoryPayload
): Promise<{ imported: number; alreadyPresent: number; skipped: number }> => {
  if (isWeb) {
    return webImpl().importRecoveredHistory(ownerId, payload);
  }
  throw new Error('Recovered history can only be imported in the desktop app.');
};

export const getTotalReportCount = async () => {
  if (isWeb) {
    return webImpl().getTotalReportCount();
  }
  try {
    const db = await waitForDatabase();
    const owner = ownerSqlClause(await resolveHistoryScope(), 'user_id');
    const result = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) as count FROM reports WHERE ${owner.sql}`,
      ...owner.params
    );
    return result?.count || 0;
  } catch (error) {
    console.error('Error getting total report count:', error);
    throw error;
  }
};
