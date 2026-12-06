import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import type * as SQLite from "expo-sqlite";
import { Platform } from "react-native";

import { getDatabase, waitForDatabase } from "./database";
import { isLegacyOwnerId } from "./historyStorage";
import { withNativeReportStorageLock } from "./nativeStorageLock";
import type {
  MutationResult,
  PendingMutation,
  PullResponse,
  RelationshipMutation,
  ReportSyncMutation,
} from "./reportSyncTypes";
import { validateReportSyncMutation } from "./reportSyncValidation";
import { canUploadReportMutation } from "./reportSyncPolicy";
import {
  commitWebReportStorageValuesUnlocked,
  withWebReportStorageLock,
} from "./webStorageLock";

const WEB_REPORTS_KEY = "web_reports";
const WEB_GROUPS_KEY = "web_groups";
const WEB_LINKS_KEY = "web_report_groups";
const WEB_QUEUE_KEY = "web_report_sync_mutations";
const WEB_STATE_KEY = "web_report_sync_state";
const WEB_DEFERRED_KEY = "web_report_sync_deferred_relationships";
const WEB_QUARANTINE_KEY = "web_report_sync_quarantine";

const isWeb = Platform.OS === "web";
const nowIso = () => new Date().toISOString();
const isRelationshipMutation = (
  mutation: ReportSyncMutation
): mutation is Extract<ReportSyncMutation, { type: "relationship.put" | "relationship.delete" }> =>
  mutation.type === "relationship.put" || mutation.type === "relationship.delete";
const isReportMutation = (
  mutation: ReportSyncMutation
): mutation is Extract<ReportSyncMutation, { type: "report.create" | "report.update" | "report.delete" }> =>
  mutation.type === "report.create" || mutation.type === "report.update" || mutation.type === "report.delete";
const isGroupMutation = (
  mutation: ReportSyncMutation
): mutation is Extract<ReportSyncMutation, { type: "group.create" | "group.update" | "group.delete" }> =>
  mutation.type === "group.create" || mutation.type === "group.update" || mutation.type === "group.delete";
const toIso = (value: unknown): string => {
  if (typeof value !== "string" || !value.trim()) return nowIso();
  // SQLite's historical default used local time without an offset. Parse that
  // shape as local time, then emit the explicit ISO instant required by the API.
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? nowIso() : parsed.toISOString();
};

const safeArray = (raw: string | null): any[] => {
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Report synchronization storage is unreadable.");
  return parsed;
};

const safeObject = (raw: string | null): Record<string, any> => {
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Report synchronization storage is unreadable.");
  }
  return parsed;
};

const entityIdOf = (mutation: ReportSyncMutation): string =>
  isRelationshipMutation(mutation)
    ? `${mutation.reportId}:${mutation.groupId}`
    : mutation.id;

const queueRow = (accountId: string, mutation: ReportSyncMutation): PendingMutation => {
  const timestamp = nowIso();
  return {
    accountId,
    mutation,
    state: "pending",
    attempts: 0,
    lastError: null,
    serverSnapshot: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
};

const parseJsonObject = (value: unknown): Record<string, unknown> | null => {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const parseAnswers = (value: unknown): Array<{ questionId: number; text: string; points: number }> | null => {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    if (!Array.isArray(parsed)) return null;
    if (
      !parsed.every(
        (item) =>
          item &&
          typeof item === "object" &&
          Number.isInteger(item.questionId) &&
          typeof item.text === "string" &&
          typeof item.points === "number"
      )
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const enqueueNativeMutation = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  mutation: ReportSyncMutation
): Promise<void> => {
  if (!accountId || isLegacyOwnerId(accountId) || accountId === "guest") return;
  const invalidReason = validateReportSyncMutation(mutation);
  if (invalidReason) throw new Error(`Report synchronization mutation is invalid: ${invalidReason}.`);
  const timestamp = nowIso();
  await db.runAsync(
    `INSERT INTO report_sync_mutations
      (mutation_id, account_id, operation, entity_id, report_id, group_id, payload, state, attempts, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)
     ON CONFLICT(mutation_id) DO NOTHING`,
    mutation.mutationId,
    accountId,
    mutation.type,
    entityIdOf(mutation),
    isRelationshipMutation(mutation) ? mutation.reportId : isReportMutation(mutation) ? mutation.id : null,
    isRelationshipMutation(mutation) ? mutation.groupId : isGroupMutation(mutation) ? mutation.id : null,
    JSON.stringify(mutation),
    timestamp,
    timestamp
  );
};

export const getNativeExpectedVersion = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  entityId: string,
  serverVersion: number,
  operation: "report.update" | "group.update"
): Promise<number> => {
  const conflict = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM report_sync_mutations
     WHERE account_id=? AND entity_id=? AND state='conflict'`,
    accountId,
    entityId
  );
  if ((conflict?.count ?? 0) > 0) {
    throw new Error("This item has a synchronization conflict that must be reviewed first.");
  }
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM report_sync_mutations
     WHERE account_id=? AND entity_id=? AND operation=? AND state='pending'`,
    accountId, entityId, operation
  );
  return Math.max(1, serverVersion) + (row?.count ?? 0);
};

export const getNativeRelationshipExpectedVersion = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  reportId: string,
  groupId: string,
  serverVersion: number
): Promise<number> => {
  const rows = await db.getAllAsync<{ payload: string; state: string }>(
    `SELECT payload, state FROM report_sync_mutations
     WHERE account_id=? AND report_id=? AND group_id=?
       AND operation LIKE 'relationship.%' AND state IN ('pending', 'conflict')
     ORDER BY created_at`,
    accountId,
    reportId,
    groupId
  );
  if (rows.some((row) => row.state === "conflict")) {
    throw new Error("This group relationship has a synchronization conflict that must be reviewed first.");
  }
  return rows.reduce((version, row) => {
    const mutation = JSON.parse(row.payload) as ReportSyncMutation;
    return isRelationshipMutation(mutation)
      ? Math.max(version, mutation.expectedVersion + 1)
      : version;
  }, Math.max(0, serverVersion));
};

export const discardNativeEntityMutations = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  entityType: "report" | "group",
  id: string
): Promise<void> => {
  const prefix = `${entityType}.%`;
  await db.runAsync(
    `DELETE FROM report_sync_mutations
     WHERE account_id = ? AND ((operation LIKE ? AND entity_id = ?)
       OR (operation LIKE 'relationship.%' AND (report_id = ? OR group_id = ?)))`,
    accountId,
    prefix,
    id,
    entityType === "report" ? id : "__never__",
    entityType === "group" ? id : "__never__"
  );
};

export const enqueueWebMutationUnlocked = async (
  accountId: string,
  mutation: ReportSyncMutation
): Promise<void> => {
  if (!accountId || isLegacyOwnerId(accountId) || accountId === "guest") return;
  const invalidReason = validateReportSyncMutation(mutation);
  if (invalidReason) throw new Error(`Report synchronization mutation is invalid: ${invalidReason}.`);
  const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
  if (!queue.some((entry) => entry.accountId === accountId && entry.mutation.mutationId === mutation.mutationId)) {
    queue.push(queueRow(accountId, mutation));
    // F5: Use journal-based commit so a failed write doesn't corrupt the queue atomically
    // while leaving an incorrect attempt count behind.
    await commitWebReportStorageValuesUnlocked([[WEB_QUEUE_KEY, JSON.stringify(queue)]]);
  }
};

type WebQueueEdit = {
  add?: ReportSyncMutation[];
  discardEntities?: Array<{ entityType: "report" | "group"; id: string }>;
  discardRelationships?: Array<{ reportId: string; groupId: string }>;
};

/**
 * Commits web entity changes and their queue changes through one recoverable journal.
 * Callers must already hold the web report-storage lock.
 */
export const commitWebLocalMutationUnlocked = async (
  accountId: string,
  values: Array<[string, string]>,
  edit: WebQueueEdit = {}
): Promise<void> => {
  let queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
  for (const discard of edit.discardEntities ?? []) {
    queue = queue.filter((entry) => {
      if (entry.accountId !== accountId) return true;
      const mutation = entry.mutation;
      if ((discard.entityType === "report" ? isReportMutation(mutation) : isGroupMutation(mutation)) &&
          entityIdOf(mutation) === discard.id) return false;
      return !isRelationshipMutation(mutation) ||
        (discard.entityType === "report" ? mutation.reportId !== discard.id : mutation.groupId !== discard.id);
    });
  }
  for (const discard of edit.discardRelationships ?? []) {
    queue = queue.filter((entry) => entry.accountId !== accountId || !isRelationshipMutation(entry.mutation) ||
      entry.mutation.reportId !== discard.reportId || entry.mutation.groupId !== discard.groupId);
  }
  if (accountId && accountId !== "guest" && !isLegacyOwnerId(accountId)) {
    for (const mutation of edit.add ?? []) {
      const invalidReason = validateReportSyncMutation(mutation);
      if (invalidReason) throw new Error(`Report synchronization mutation is invalid: ${invalidReason}.`);
      if (!queue.some((entry) => entry.accountId === accountId &&
          entry.mutation.mutationId === mutation.mutationId)) {
        queue.push(queueRow(accountId, mutation));
      }
    }
  }
  await commitWebReportStorageValuesUnlocked([
    ...values,
    [WEB_QUEUE_KEY, JSON.stringify(queue)],
  ]);
};

const quarantineNativeRecord = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  entityKey: string,
  operation: string,
  reason: string,
  payload: unknown
): Promise<void> => {
  const timestamp = nowIso();
  await db.runAsync(
    `INSERT INTO report_sync_quarantine
      (account_id, entity_key, operation, reason, payload, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(account_id, entity_key, operation) DO UPDATE SET
       reason=excluded.reason, payload=excluded.payload, updated_at=excluded.updated_at`,
    accountId, entityKey, operation, reason, JSON.stringify(payload), timestamp, timestamp
  );
};

const quarantineWebRecord = async (
  accountId: string,
  entityKey: string,
  operation: string,
  reason: string,
  payload: unknown
): Promise<void> => {
  const rows = safeArray(await AsyncStorage.getItem(WEB_QUARANTINE_KEY));
  const index = rows.findIndex((row) =>
    row?.accountId === accountId && row?.entityKey === entityKey && row?.operation === operation
  );
  const timestamp = nowIso();
  const next = { accountId, entityKey, operation, reason, payload, updatedAt: timestamp,
    createdAt: index >= 0 ? rows[index].createdAt : timestamp };
  if (index >= 0) rows[index] = next; else rows.push(next);
  await commitWebReportStorageValuesUnlocked([[WEB_QUARANTINE_KEY, JSON.stringify(rows)]]);
};

export const getWebExpectedVersionUnlocked = async (
  accountId: string,
  entityId: string,
  serverVersion: number,
  operation: "report.update" | "group.update"
): Promise<number> => {
  const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
  if (queue.some(
    (entry) => entry.accountId === accountId && entityIdOf(entry.mutation) === entityId && entry.state === "conflict"
  )) {
    throw new Error("This item has a synchronization conflict that must be reviewed first.");
  }
  const pendingUpdates = queue.filter(
    (entry) => entry.accountId === accountId && entityIdOf(entry.mutation) === entityId &&
      entry.mutation.type === operation && entry.state === "pending"
  ).length;
  return Math.max(1, serverVersion) + pendingUpdates;
};

export const getWebRelationshipExpectedVersionUnlocked = async (
  accountId: string,
  reportId: string,
  groupId: string,
  serverVersion: number
): Promise<number> => {
  const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
  // The predicate tells the compiler what the checks below already guarantee: every entry kept is a relationship mutation.
  const related = queue.filter(
    (entry): entry is PendingMutation & { mutation: RelationshipMutation } =>
      entry.accountId === accountId &&
      isRelationshipMutation(entry.mutation) &&
      entry.mutation.reportId === reportId &&
      entry.mutation.groupId === groupId &&
      (entry.state === "pending" || entry.state === "conflict")
  );
  if (related.some((entry) => entry.state === "conflict")) {
    throw new Error("This group relationship has a synchronization conflict that must be reviewed first.");
  }
  return related.reduce(
    (version, entry) => Math.max(version, entry.mutation.expectedVersion + 1),
    Math.max(0, serverVersion)
  );
};

export const discardWebEntityMutationsUnlocked = async (
  accountId: string,
  entityType: "report" | "group",
  id: string
): Promise<void> => {
  const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
  const kept = queue.filter((entry) => {
    if (entry.accountId !== accountId) return true;
    const mutation = entry.mutation;
    if ((entityType === "report" ? isReportMutation(mutation) : isGroupMutation(mutation)) && entityIdOf(mutation) === id) return false;
    if (isRelationshipMutation(mutation)) {
      return entityType === "report" ? mutation.reportId !== id : mutation.groupId !== id;
    }
    return true;
  });
  // F5: Use journal-based commit so the queue update is recoverable on restart.
  await commitWebReportStorageValuesUnlocked([[WEB_QUEUE_KEY, JSON.stringify(kept)]]);
};

export const discardWebRelationshipMutationsUnlocked = async (
  accountId: string,
  reportId: string,
  groupId: string
): Promise<void> => {
  const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
  // F5: Use journal-based commit to keep queue and other state consistent on interrupted writes.
  await commitWebReportStorageValuesUnlocked([
    [WEB_QUEUE_KEY, JSON.stringify(queue.filter((entry) =>
      entry.accountId !== accountId ||
      !isRelationshipMutation(entry.mutation) ||
      entry.mutation.reportId !== reportId ||
      entry.mutation.groupId !== groupId
    ))],
  ]);
};

const mutationPriority = (mutation: ReportSyncMutation): number => {
  if (mutation.type === "report.create" || mutation.type === "group.create") return 0;
  if (mutation.type === "report.update" || mutation.type === "group.update") return 1;
  if (isRelationshipMutation(mutation)) return 2;
  return 3;
};

export const getPendingMutations = async (
  accountId: string,
  limit = 100,
  includePremiumOnly = true
): Promise<PendingMutation[]> => {
  if (isWeb) {
    return withWebReportStorageLock(async () => {
      const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
      let quarantined = false;
      for (const entry of queue) {
        if (entry.accountId !== accountId || entry.state !== "pending") continue;
        const reason = validateReportSyncMutation(entry.mutation);
        if (!reason) continue;
        entry.state = "quarantined";
        entry.lastError = `Permanent validation error: ${reason}.`;
        entry.updatedAt = nowIso();
        quarantined = true;
      }
      if (quarantined) {
        await commitWebReportStorageValuesUnlocked([[WEB_QUEUE_KEY, JSON.stringify(queue)]]);
      }
      const conflictedEntities = new Set(
        queue
          .filter((entry) => entry.accountId === accountId && entry.state === "conflict")
          .map((entry) => entityIdOf(entry.mutation))
      );
      return queue
        .filter((entry) =>
          entry.accountId === accountId &&
          entry.state === "pending" &&
          (includePremiumOnly || canUploadReportMutation(false, entry.mutation)) &&
          !conflictedEntities.has(entityIdOf(entry.mutation))
        )
        .sort((a, b) => mutationPriority(a.mutation) - mutationPriority(b.mutation) || a.createdAt.localeCompare(b.createdAt))
        .slice(0, limit);
    });
  }
  const db = await waitForDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM report_sync_mutations
     WHERE account_id = ? AND state IN ('pending', 'conflict') ORDER BY created_at, rowid`,
    accountId
  );
  const entries = rows
    .map((row) => ({
      accountId: row.account_id,
      mutation: JSON.parse(row.payload) as ReportSyncMutation,
      state: row.state,
      attempts: row.attempts,
      lastError: row.last_error,
      serverSnapshot: row.server_snapshot ? JSON.parse(row.server_snapshot) : null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  for (const entry of entries) {
    if (entry.state !== "pending") continue;
    const reason = validateReportSyncMutation(entry.mutation);
    if (!reason) continue;
    entry.state = "quarantined";
    entry.lastError = `Permanent validation error: ${reason}.`;
    await db.runAsync(
      `UPDATE report_sync_mutations SET state='quarantined', last_error=?, updated_at=?
       WHERE account_id=? AND mutation_id=?`,
      entry.lastError, nowIso(), accountId, entry.mutation.mutationId
    );
  }
  const conflictedEntities = new Set(
    entries
      .filter((entry) => entry.state === "conflict")
      .map((entry) => entityIdOf(entry.mutation))
  );
  return entries
    .filter((entry) => entry.state === "pending" &&
      (includePremiumOnly || canUploadReportMutation(false, entry.mutation)) &&
      !conflictedEntities.has(entityIdOf(entry.mutation)))
    .sort((a, b) => mutationPriority(a.mutation) - mutationPriority(b.mutation) || a.createdAt.localeCompare(b.createdAt))
    .slice(0, limit);
};

export const hasPendingPremiumOnlyMutation = async (accountId: string): Promise<boolean> => {
  if (isWeb) {
    return withWebReportStorageLock(async () => {
      const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
      return queue.some((entry) => entry.accountId === accountId && entry.state === "pending" && entry.mutation.type === "report.update");
    });
  }
  const db = await waitForDatabase();
  const row = await db.getFirstAsync<{ present: number }>(
    `SELECT 1 AS present FROM report_sync_mutations WHERE account_id=? AND operation='report.update' AND state='pending' LIMIT 1`,
    accountId
  );
  return Boolean(row);
};

export const getPullCursor = async (accountId: string): Promise<string> => {
  if (isWeb) {
    const states = safeObject(await AsyncStorage.getItem(WEB_STATE_KEY));
    return typeof states[accountId]?.pullCursor === "string" ? states[accountId].pullCursor : "0";
  }
  const db = await waitForDatabase();
  const row = await db.getFirstAsync<{ pull_cursor: string }>(
    `SELECT pull_cursor FROM report_sync_state WHERE account_id = ?`,
    accountId
  );
  return row?.pull_cursor ?? "0";
};

const hasNativePending = async (db: SQLite.SQLiteDatabase, accountId: string, entityId: string): Promise<boolean> => {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM report_sync_mutations
     WHERE account_id = ? AND entity_id = ? AND state IN ('pending', 'conflict')`,
    accountId,
    entityId
  );
  return (row?.count ?? 0) > 0;
};

const hasNativeRelationshipPending = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  reportId: string,
  groupId: string
): Promise<boolean> => {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM report_sync_mutations
     WHERE account_id=? AND report_id=? AND group_id=? AND state IN ('pending','conflict')`,
    accountId, reportId, groupId
  );
  return (row?.count ?? 0) > 0;
};

const hasNativePendingOperation = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  operation: ReportSyncMutation["type"],
  entityId: string
): Promise<boolean> => {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM report_sync_mutations
     WHERE account_id=? AND operation=? AND entity_id=? AND state='pending'`,
    accountId, operation, entityId
  );
  return (row?.count ?? 0) > 0;
};

const hasNativeRelationshipDeleteIntent = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  reportId: string,
  groupId: string
): Promise<boolean> => {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM report_sync_mutations
     WHERE account_id=? AND state='pending' AND (
       (operation='relationship.delete' AND report_id=? AND group_id=?) OR
       (operation='report.delete' AND entity_id=?) OR
       (operation='group.delete' AND entity_id=?)
     )`,
    accountId, reportId, groupId, reportId, groupId
  );
  return (row?.count ?? 0) > 0;
};

const hasNativeRelatedPending = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  entityType: "report" | "group",
  id: string
): Promise<boolean> => {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM report_sync_mutations WHERE account_id=?
     AND state IN ('pending','conflict')
     AND (entity_id=? OR (operation LIKE 'relationship.%' AND ${entityType === "report" ? "report_id" : "group_id"}=?))`,
    accountId, id, id
  );
  return (row?.count ?? 0) > 0;
};

const deferNativeRelationship = async (
  db: SQLite.SQLiteDatabase,
  accountId: string,
  change: Extract<PullResponse["changes"][number], { kind: "relationship" }>
): Promise<void> => {
  await db.runAsync(
    `INSERT INTO report_sync_deferred_relationships
      (account_id, report_id, group_id, payload, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(account_id, report_id, group_id) DO UPDATE SET
       payload=excluded.payload, updated_at=excluded.updated_at`,
    accountId, change.data.reportId, change.data.groupId, JSON.stringify(change), nowIso()
  );
};

const reconcileNativeDeferredRelationships = async (
  db: SQLite.SQLiteDatabase,
  accountId: string
): Promise<void> => {
  const rows = await db.getAllAsync<{ report_id: string; group_id: string; payload: string }>(
    `SELECT report_id, group_id, payload FROM report_sync_deferred_relationships WHERE account_id=?`,
    accountId
  );
  for (const row of rows) {
    const change = JSON.parse(row.payload) as Extract<PullResponse["changes"][number], { kind: "relationship" }>;
    const report = await db.getFirstAsync<any>(`SELECT 1 FROM reports WHERE id=? AND user_id=?`, row.report_id, accountId);
    const group = await db.getFirstAsync<any>(`SELECT 1 FROM "groups" WHERE id=? AND owner_id=?`, row.group_id, accountId);
    if (!report || !group) continue;
    const pending = await hasNativeRelationshipPending(db, accountId, row.report_id, row.group_id);
    if (pending) {
      await db.runAsync(
        `UPDATE report_sync_mutations SET server_snapshot=?, updated_at=?
         WHERE account_id=? AND report_id=? AND group_id=?`,
        row.payload, nowIso(), accountId, row.report_id, row.group_id
      );
    } else {
      await db.runAsync(
        `INSERT INTO report_groups
          (report_id, group_id, server_version, updated_at, deleted_at, sync_status, last_mutation_id)
         VALUES (?, ?, ?, ?, NULL, 'synced', NULL)
         ON CONFLICT(report_id, group_id) DO UPDATE SET server_version=excluded.server_version,
           updated_at=excluded.updated_at, deleted_at=NULL, sync_status='synced', last_mutation_id=NULL`,
        row.report_id, row.group_id, change.data.version, change.data.updatedAt
      );
    }
    await db.runAsync(
      `DELETE FROM report_sync_deferred_relationships WHERE account_id=? AND report_id=? AND group_id=?`,
      accountId, row.report_id, row.group_id
    );
  }
};

const applyNativePage = async (accountId: string, page: PullResponse): Promise<void> => {
  const db = getDatabase();
  await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
  try {
    const orderedChanges = [...page.changes].sort((left, right) => {
      const priority = (kind: typeof left.kind) => kind === "report" ? 0 : kind === "group" ? 1 : 2;
      return priority(left.kind) - priority(right.kind);
    });
    for (const change of orderedChanges) {
      if (change.kind === "report") {
        const item = change.data;
        const existing = await db.getFirstAsync<any>(`SELECT * FROM reports WHERE id = ?`, item.id);
        if (existing && existing.user_id !== accountId) throw new Error("A cloud report id collides with another local account.");
        const pending = await hasNativePending(db, accountId, item.id);
        const relatedPending = await hasNativeRelatedPending(db, accountId, "report", item.id);
        if (item.deletedAt) {
          if (relatedPending) {
            const matchingDelete = await hasNativePendingOperation(db, accountId, "report.delete", item.id);
            await db.runAsync(
              `UPDATE reports SET server_version=MAX(server_version, ?),
                 sync_status=CASE WHEN ? THEN sync_status ELSE 'conflict' END
               WHERE id=? AND user_id=?`,
              item.version, matchingDelete ? 1 : 0, item.id, accountId
            );
            if (matchingDelete) {
              await db.runAsync(
                `UPDATE report_sync_mutations SET server_snapshot=?, updated_at=?
                 WHERE account_id=? AND state='pending'
                   AND (entity_id=? OR (operation LIKE 'relationship.%' AND report_id=?))`,
                JSON.stringify(change), nowIso(), accountId, item.id, item.id
              );
            } else {
              await db.runAsync(
                `UPDATE report_sync_mutations SET state='conflict', last_error=?, server_snapshot=?, updated_at=?
                 WHERE account_id=? AND state='pending'
                   AND (entity_id=? OR (operation LIKE 'relationship.%' AND report_id=?))`,
                "This report was deleted on another device.", JSON.stringify(change), nowIso(), accountId,
                item.id, item.id
              );
            }
          } else {
            await db.runAsync(`DELETE FROM report_groups WHERE report_id = ?`, item.id);
            await db.runAsync(`DELETE FROM reports WHERE id = ? AND user_id = ?`, item.id, accountId);
          }
        } else if (pending) {
          await db.runAsync(
            `UPDATE reports SET server_version=? WHERE id=? AND user_id=?`,
            item.version, item.id, accountId
          );
          await db.runAsync(
            `UPDATE report_sync_mutations SET server_snapshot=?, updated_at=?
             WHERE account_id=? AND entity_id=?`,
            JSON.stringify(change), nowIso(), accountId, item.id
          );
        } else {
          await db.runAsync(
            `INSERT INTO reports
              (id, user_id, user_name, user_email, title, answers, report_data, date, created_at,
               server_version, updated_at, deleted_at, sync_status, last_mutation_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'synced', NULL)
             ON CONFLICT(id) DO UPDATE SET
               user_name=excluded.user_name, user_email=excluded.user_email, title=excluded.title,
               answers=excluded.answers, report_data=excluded.report_data, date=excluded.date,
               created_at=excluded.created_at, server_version=excluded.server_version,
               updated_at=excluded.updated_at, deleted_at=NULL, sync_status='synced', last_mutation_id=NULL
             WHERE reports.user_id = excluded.user_id`,
            item.id, accountId, item.userName, item.userEmail ?? "", item.title,
            JSON.stringify(item.answers), JSON.stringify(item.reportData), item.date, item.createdAt,
            item.version, item.updatedAt
          );
        }
      } else if (change.kind === "group") {
        const item = change.data;
        const existing = await db.getFirstAsync<any>(`SELECT * FROM "groups" WHERE id = ?`, item.id);
        if (existing && existing.owner_id !== accountId) throw new Error("A cloud group id collides with another local account.");
        const pending = await hasNativePending(db, accountId, item.id);
        const relatedPending = await hasNativeRelatedPending(db, accountId, "group", item.id);
        if (item.deletedAt) {
          if (relatedPending) {
            const matchingDelete = await hasNativePendingOperation(db, accountId, "group.delete", item.id);
            await db.runAsync(
              `UPDATE "groups" SET server_version=MAX(server_version, ?),
                 sync_status=CASE WHEN ? THEN sync_status ELSE 'conflict' END
               WHERE id=? AND owner_id=?`,
              item.version, matchingDelete ? 1 : 0, item.id, accountId
            );
            if (matchingDelete) {
              await db.runAsync(
                `UPDATE report_sync_mutations SET server_snapshot=?, updated_at=?
                 WHERE account_id=? AND state='pending'
                   AND (entity_id=? OR (operation LIKE 'relationship.%' AND group_id=?))`,
                JSON.stringify(change), nowIso(), accountId, item.id, item.id
              );
            } else {
              await db.runAsync(
                `UPDATE report_sync_mutations SET state='conflict', last_error=?, server_snapshot=?, updated_at=?
                 WHERE account_id=? AND state='pending'
                   AND (entity_id=? OR (operation LIKE 'relationship.%' AND group_id=?))`,
                "This group was deleted on another device.", JSON.stringify(change), nowIso(), accountId,
                item.id, item.id
              );
            }
          } else {
            await db.runAsync(`DELETE FROM report_groups WHERE group_id = ?`, item.id);
            await db.runAsync(`DELETE FROM "groups" WHERE id = ? AND owner_id = ?`, item.id, accountId);
          }
        } else if (pending) {
          await db.runAsync(
            `UPDATE "groups" SET server_version=? WHERE id=? AND owner_id=?`,
            item.version, item.id, accountId
          );
          await db.runAsync(
            `UPDATE report_sync_mutations SET server_snapshot=?, updated_at=?
             WHERE account_id=? AND entity_id=?`,
            JSON.stringify(change), nowIso(), accountId, item.id
          );
        } else {
          await db.runAsync(
            `INSERT INTO "groups"
              (id, name, description, created_at, owner_id, server_version, updated_at, deleted_at, sync_status, last_mutation_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'synced', NULL)
             ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description,
               created_at=excluded.created_at, server_version=excluded.server_version,
               updated_at=excluded.updated_at, deleted_at=NULL, sync_status='synced', last_mutation_id=NULL
             WHERE "groups".owner_id = excluded.owner_id`,
            item.id, item.name, item.description, item.createdAt, accountId, item.version, item.updatedAt
          );
        }
      } else {
        const item = change.data;
        const existingLink = await db.getFirstAsync<any>(
          `SELECT 1 FROM report_groups WHERE report_id=? AND group_id=?`,
          item.reportId,
          item.groupId
        );
        const localReport = await db.getFirstAsync<{ user_id: string }>(
          `SELECT user_id FROM reports WHERE id=?`,
          item.reportId
        );
        const localGroup = await db.getFirstAsync<{ owner_id: string | null }>(
          `SELECT owner_id FROM "groups" WHERE id=?`,
          item.groupId
        );
        if (
          (localReport && localReport.user_id !== accountId) ||
          (localGroup && localGroup.owner_id !== accountId) ||
          (existingLink && (!localReport || !localGroup))
        ) {
          throw new Error("A cloud relationship collides with another local account.");
        }
        const pending = await hasNativeRelationshipPending(db, accountId, item.reportId, item.groupId);
        if (item.deletedAt) {
          if (pending) {
            const matchingDelete = await hasNativeRelationshipDeleteIntent(
              db, accountId, item.reportId, item.groupId
            );
            await db.runAsync(
              `UPDATE report_groups SET server_version=MAX(server_version, ?),
                 sync_status=CASE WHEN ? THEN sync_status ELSE 'conflict' END
               WHERE report_id=? AND group_id=?`,
              item.version, matchingDelete ? 1 : 0, item.reportId, item.groupId
            );
            if (matchingDelete) {
              await db.runAsync(
                `UPDATE report_sync_mutations SET server_snapshot=?, updated_at=?
                 WHERE account_id=? AND report_id=? AND group_id=? AND state='pending'`,
                JSON.stringify(change), nowIso(), accountId, item.reportId, item.groupId
              );
            } else {
              await db.runAsync(
                `UPDATE report_sync_mutations SET state='conflict', last_error=?, server_snapshot=?, updated_at=?
                 WHERE account_id=? AND report_id=? AND group_id=? AND state='pending'`,
                "This group relationship changed on another device.", JSON.stringify(change), nowIso(), accountId,
                item.reportId, item.groupId
              );
            }
          } else {
            await db.runAsync(`DELETE FROM report_groups WHERE report_id = ? AND group_id = ?`, item.reportId, item.groupId);
          }
          await db.runAsync(
            `DELETE FROM report_sync_deferred_relationships WHERE account_id=? AND report_id=? AND group_id=?`,
            accountId, item.reportId, item.groupId
          );
        } else if (pending) {
          await db.runAsync(
            `UPDATE report_groups SET server_version=? WHERE report_id=? AND group_id=?`,
            item.version, item.reportId, item.groupId
          );
          await db.runAsync(
            `UPDATE report_sync_mutations SET server_snapshot=?, updated_at=?
             WHERE account_id=? AND report_id=? AND group_id=?`,
            JSON.stringify(change), nowIso(), accountId, item.reportId, item.groupId
          );
        } else {
          const report = await db.getFirstAsync<any>(`SELECT 1 FROM reports WHERE id=? AND user_id=?`, item.reportId, accountId);
          const group = await db.getFirstAsync<any>(`SELECT 1 FROM "groups" WHERE id=? AND owner_id=?`, item.groupId, accountId);
          if (!report || !group) {
            await deferNativeRelationship(db, accountId, change);
            continue;
          }
          await db.runAsync(
            `INSERT INTO report_groups
              (report_id, group_id, server_version, updated_at, deleted_at, sync_status, last_mutation_id)
             VALUES (?, ?, ?, ?, NULL, 'synced', NULL)
             ON CONFLICT(report_id, group_id) DO UPDATE SET server_version=excluded.server_version,
               updated_at=excluded.updated_at, deleted_at=NULL, sync_status='synced', last_mutation_id=NULL`,
            item.reportId, item.groupId, item.version, item.updatedAt
          );
        }
      }
    }
    await reconcileNativeDeferredRelationships(db, accountId);
    await db.runAsync(
      `INSERT INTO report_sync_state (account_id, pull_cursor, last_synced_at, last_error, updated_at)
       VALUES (?, ?, ?, NULL, ?)
       ON CONFLICT(account_id) DO UPDATE SET pull_cursor=excluded.pull_cursor,
         last_synced_at=excluded.last_synced_at, last_error=NULL, updated_at=excluded.updated_at`,
      accountId, page.nextCursor, nowIso(), nowIso()
    );
    await db.execAsync("COMMIT");
  } catch (error) {
    await db.execAsync("ROLLBACK").catch(() => undefined);
    throw error;
  }
};

const applyWebPage = async (accountId: string, page: PullResponse): Promise<void> => {
  const reports = safeArray(await AsyncStorage.getItem(WEB_REPORTS_KEY));
  const groups = safeArray(await AsyncStorage.getItem(WEB_GROUPS_KEY));
  const links = safeArray(await AsyncStorage.getItem(WEB_LINKS_KEY));
  const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
  const deferred = safeArray(await AsyncStorage.getItem(WEB_DEFERRED_KEY));
  const states = safeObject(await AsyncStorage.getItem(WEB_STATE_KEY));
  const hasPending = (entityId: string) =>
    queue.some((entry) => entry.accountId === accountId && entityIdOf(entry.mutation) === entityId &&
      (entry.state === "pending" || entry.state === "conflict"));
  const hasRelationshipPending = (reportId: string, groupId: string) =>
    queue.some((entry) => entry.accountId === accountId && isRelationshipMutation(entry.mutation) &&
      entry.mutation.reportId === reportId && entry.mutation.groupId === groupId);
  const hasRelatedPending = (kind: "report" | "group", id: string) =>
    queue.some((entry) => entry.accountId === accountId && (
      entityIdOf(entry.mutation) === id ||
      (isRelationshipMutation(entry.mutation) &&
        (kind === "report" ? entry.mutation.reportId === id : entry.mutation.groupId === id))
    ));
  const hasPendingOperation = (type: ReportSyncMutation["type"], entityId: string) =>
    queue.some((entry) => entry.accountId === accountId && entry.state === "pending" &&
      entry.mutation.type === type && entityIdOf(entry.mutation) === entityId);
  const hasRelationshipDeleteIntent = (reportId: string, groupId: string) =>
    queue.some((entry) => entry.accountId === accountId && entry.state === "pending" && (
      (entry.mutation.type === "relationship.delete" && entry.mutation.reportId === reportId && entry.mutation.groupId === groupId) ||
      (entry.mutation.type === "report.delete" && entry.mutation.id === reportId) ||
      (entry.mutation.type === "group.delete" && entry.mutation.id === groupId)
    ));

  const orderedChanges = [...page.changes].sort((left, right) => {
    const priority = (kind: typeof left.kind) => kind === "report" ? 0 : kind === "group" ? 1 : 2;
    return priority(left.kind) - priority(right.kind);
  });
  for (const change of orderedChanges) {
    if (change.kind === "report") {
      const item = change.data;
      const index = reports.findIndex((row) => row?.id === item.id);
      if (index >= 0 && reports[index].user_id !== accountId) throw new Error("A cloud report id collides with another local account.");
      if (item.deletedAt) {
        if (hasRelatedPending("report", item.id)) {
          const matchingDelete = hasPendingOperation("report.delete", item.id);
          if (index >= 0) Object.assign(reports[index], {
            server_version: Math.max(Number(reports[index].server_version ?? 0), item.version),
            sync_status: matchingDelete ? reports[index].sync_status : "conflict",
          });
          for (const entry of queue) if (entry.accountId === accountId && (
            entityIdOf(entry.mutation) === item.id ||
            (isRelationshipMutation(entry.mutation) && entry.mutation.reportId === item.id)
          )) {
            if (!matchingDelete) {
              entry.state = "conflict"; entry.lastError = "This report was deleted on another device.";
            }
            entry.serverSnapshot = change; entry.updatedAt = nowIso();
          }
        } else if (index >= 0) {
          reports.splice(index, 1);
          for (let linkIndex = links.length - 1; linkIndex >= 0; linkIndex -= 1) {
            if (links[linkIndex]?.report_id === item.id) links.splice(linkIndex, 1);
          }
        }
      } else if (hasPending(item.id)) {
        if (index >= 0) reports[index].server_version = item.version;
        for (const entry of queue) if (entry.accountId === accountId && entityIdOf(entry.mutation) === item.id) {
          entry.serverSnapshot = change; entry.updatedAt = nowIso();
        }
      } else {
        const row = {
          id: item.id, user_id: accountId, user_name: item.userName, user_email: item.userEmail ?? "",
          title: item.title, answers: JSON.stringify(item.answers), report_data: JSON.stringify(item.reportData),
          date: item.date, created_at: item.createdAt, server_version: item.version,
          updated_at: item.updatedAt, deleted_at: null, sync_status: "synced", last_mutation_id: null,
        };
        if (index >= 0) reports[index] = row; else reports.push(row);
      }
    } else if (change.kind === "group") {
      const item = change.data;
      const index = groups.findIndex((row) => row?.id === item.id);
      if (index >= 0 && groups[index].owner_id !== accountId) throw new Error("A cloud group id collides with another local account.");
      if (item.deletedAt) {
        if (hasRelatedPending("group", item.id)) {
          const matchingDelete = hasPendingOperation("group.delete", item.id);
          if (index >= 0) Object.assign(groups[index], {
            server_version: Math.max(Number(groups[index].server_version ?? 0), item.version),
            sync_status: matchingDelete ? groups[index].sync_status : "conflict",
          });
          for (const entry of queue) if (entry.accountId === accountId && (
            entityIdOf(entry.mutation) === item.id ||
            (isRelationshipMutation(entry.mutation) && entry.mutation.groupId === item.id)
          )) {
            if (!matchingDelete) {
              entry.state = "conflict"; entry.lastError = "This group was deleted on another device.";
            }
            entry.serverSnapshot = change; entry.updatedAt = nowIso();
          }
        } else if (index >= 0) {
          groups.splice(index, 1);
          for (let linkIndex = links.length - 1; linkIndex >= 0; linkIndex -= 1) {
            if (links[linkIndex]?.group_id === item.id) links.splice(linkIndex, 1);
          }
        }
      } else if (hasPending(item.id)) {
        if (index >= 0) groups[index].server_version = item.version;
        for (const entry of queue) if (entry.accountId === accountId && entityIdOf(entry.mutation) === item.id) {
          entry.serverSnapshot = change; entry.updatedAt = nowIso();
        }
      } else {
        const row = { id: item.id, name: item.name, description: item.description, created_at: item.createdAt,
          owner_id: accountId, server_version: item.version, updated_at: item.updatedAt,
          deleted_at: null, sync_status: "synced", last_mutation_id: null };
        if (index >= 0) groups[index] = row; else groups.push(row);
      }
    } else {
      const item = change.data;
      const index = links.findIndex((row) => row?.report_id === item.reportId && row?.group_id === item.groupId);
      const localReport = reports.find((row) => row?.id === item.reportId);
      const localGroup = groups.find((row) => row?.id === item.groupId);
      if (
        (localReport && localReport.user_id !== accountId) ||
        (localGroup && localGroup.owner_id !== accountId) ||
        (index >= 0 && (!localReport || !localGroup))
      ) {
        throw new Error("A cloud relationship collides with another local account.");
      }
      if (item.deletedAt) {
        if (hasRelationshipPending(item.reportId, item.groupId)) {
          const matchingDelete = hasRelationshipDeleteIntent(item.reportId, item.groupId);
          if (index >= 0) Object.assign(links[index], {
            server_version: Math.max(Number(links[index].server_version ?? 0), item.version),
            sync_status: matchingDelete ? links[index].sync_status : "conflict",
          });
          for (const entry of queue) if (
            entry.accountId === accountId && isRelationshipMutation(entry.mutation) &&
            entry.mutation.reportId === item.reportId && entry.mutation.groupId === item.groupId
          ) {
            if (!matchingDelete) {
              entry.state = "conflict"; entry.lastError = "This group relationship changed on another device.";
            }
            entry.serverSnapshot = change; entry.updatedAt = nowIso();
          }
        } else if (index >= 0) links.splice(index, 1);
        for (let deferredIndex = deferred.length - 1; deferredIndex >= 0; deferredIndex -= 1) {
          if (deferred[deferredIndex]?.accountId === accountId &&
              deferred[deferredIndex]?.reportId === item.reportId &&
              deferred[deferredIndex]?.groupId === item.groupId) deferred.splice(deferredIndex, 1);
        }
      } else if (hasRelationshipPending(item.reportId, item.groupId)) {
        if (index >= 0) links[index].server_version = item.version;
        for (const entry of queue) if (
          entry.accountId === accountId && isRelationshipMutation(entry.mutation) &&
          entry.mutation.reportId === item.reportId && entry.mutation.groupId === item.groupId
        ) {
          entry.serverSnapshot = change; entry.updatedAt = nowIso();
        }
      } else {
        if (!localReport || !localGroup) {
          const deferredIndex = deferred.findIndex((row) => row?.accountId === accountId &&
            row?.reportId === item.reportId && row?.groupId === item.groupId);
          const value = { accountId, reportId: item.reportId, groupId: item.groupId, change, updatedAt: nowIso() };
          if (deferredIndex >= 0) deferred[deferredIndex] = value; else deferred.push(value);
          continue;
        }
        const row = { report_id: item.reportId, group_id: item.groupId, server_version: item.version,
          updated_at: item.updatedAt, deleted_at: null, sync_status: "synced", last_mutation_id: null };
        if (index >= 0) links[index] = row; else links.push(row);
      }
    }
  }
  for (let deferredIndex = deferred.length - 1; deferredIndex >= 0; deferredIndex -= 1) {
    const row = deferred[deferredIndex];
    if (row?.accountId !== accountId || row?.change?.kind !== "relationship") continue;
    const item = row.change.data;
    const report = reports.find((candidate) => candidate?.id === item.reportId && candidate?.user_id === accountId);
    const group = groups.find((candidate) => candidate?.id === item.groupId && candidate?.owner_id === accountId);
    if (!report || !group) continue;
    if (hasRelationshipPending(item.reportId, item.groupId)) {
      for (const entry of queue) if (entry.accountId === accountId && isRelationshipMutation(entry.mutation) &&
        entry.mutation.reportId === item.reportId && entry.mutation.groupId === item.groupId) {
        entry.serverSnapshot = row.change; entry.updatedAt = nowIso();
      }
    } else {
      const linkIndex = links.findIndex((candidate) => candidate?.report_id === item.reportId && candidate?.group_id === item.groupId);
      const value = { report_id: item.reportId, group_id: item.groupId, server_version: item.version,
        updated_at: item.updatedAt, deleted_at: null, sync_status: "synced", last_mutation_id: null };
      if (linkIndex >= 0) links[linkIndex] = value; else links.push(value);
    }
    deferred.splice(deferredIndex, 1);
  }
  states[accountId] = { pullCursor: page.nextCursor, lastSyncedAt: nowIso(), lastError: null };
  await commitWebReportStorageValuesUnlocked([
    [WEB_REPORTS_KEY, JSON.stringify(reports)], [WEB_GROUPS_KEY, JSON.stringify(groups)],
    [WEB_LINKS_KEY, JSON.stringify(links)], [WEB_QUEUE_KEY, JSON.stringify(queue)],
    [WEB_DEFERRED_KEY, JSON.stringify(deferred)],
    [WEB_STATE_KEY, JSON.stringify(states)],
  ]);
};

export const applyPullPage = async (accountId: string, page: PullResponse): Promise<void> => {
  if (isWeb) return withWebReportStorageLock(() => applyWebPage(accountId, page));
  return withNativeReportStorageLock(() => applyNativePage(accountId, page));
};

export const acknowledgeMutations = async (
  accountId: string,
  sent: PendingMutation[],
  results: MutationResult[]
): Promise<void> => {
  const resultById = new Map(results.map((result) => [result.mutationId, result]));
  const assertReceipt = (mutation: ReportSyncMutation, result: MutationResult) => {
    if (result.type !== mutation.type || result.entityId !== entityIdOf(mutation)) {
      throw new Error("The report sync service acknowledged a different entity.");
    }
  };
  if (isWeb) {
    return withWebReportStorageLock(async () => {
      let queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
      const reports = safeArray(await AsyncStorage.getItem(WEB_REPORTS_KEY));
      const groups = safeArray(await AsyncStorage.getItem(WEB_GROUPS_KEY));
      const links = safeArray(await AsyncStorage.getItem(WEB_LINKS_KEY));
      for (const entry of sent) {
        const result = resultById.get(entry.mutation.mutationId);
        if (!result) throw new Error("The server did not acknowledge every report mutation.");
        const mutation = entry.mutation;
        assertReceipt(mutation, result);
        if (isReportMutation(mutation)) {
          const index = reports.findIndex((item) => item?.id === mutation.id && item?.user_id === accountId);
          const row = index >= 0 ? reports[index] : null;
          const snapshot = entry.serverSnapshot?.kind === "report" ? entry.serverSnapshot.data : null;
          const canApplySnapshot = Boolean(row && row.last_mutation_id === mutation.mutationId && result.replayed &&
            snapshot && snapshot.version > result.version);
          if (canApplySnapshot && snapshot) {
            if (snapshot.deletedAt) {
              reports.splice(index, 1);
              for (let linkIndex = links.length - 1; linkIndex >= 0; linkIndex -= 1) {
                if (links[linkIndex]?.report_id === mutation.id) links.splice(linkIndex, 1);
              }
            } else {
              reports[index] = {
                id: snapshot.id, user_id: accountId, user_name: snapshot.userName,
                user_email: snapshot.userEmail ?? "", title: snapshot.title,
                answers: JSON.stringify(snapshot.answers), report_data: JSON.stringify(snapshot.reportData),
                date: snapshot.date, created_at: snapshot.createdAt, server_version: snapshot.version,
                updated_at: snapshot.updatedAt, deleted_at: null, sync_status: "synced", last_mutation_id: null,
              };
            }
          } else if (row) {
            row.server_version = Math.max(Number(row.server_version ?? 0), result.version, snapshot?.version ?? 0);
            if (row.last_mutation_id === mutation.mutationId) {
              row.sync_status = "synced";
              row.last_mutation_id = null;
            }
          }
        } else if (isGroupMutation(mutation)) {
          const index = groups.findIndex((item) => item?.id === mutation.id && item?.owner_id === accountId);
          const row = index >= 0 ? groups[index] : null;
          const snapshot = entry.serverSnapshot?.kind === "group" ? entry.serverSnapshot.data : null;
          const canApplySnapshot = Boolean(row && row.last_mutation_id === mutation.mutationId && result.replayed &&
            snapshot && snapshot.version > result.version);
          if (canApplySnapshot && snapshot) {
            if (snapshot.deletedAt) {
              groups.splice(index, 1);
              for (let linkIndex = links.length - 1; linkIndex >= 0; linkIndex -= 1) {
                if (links[linkIndex]?.group_id === mutation.id) links.splice(linkIndex, 1);
              }
            } else {
              groups[index] = {
                id: snapshot.id, name: snapshot.name, description: snapshot.description,
                created_at: snapshot.createdAt, owner_id: accountId, server_version: snapshot.version,
                updated_at: snapshot.updatedAt, deleted_at: null, sync_status: "synced", last_mutation_id: null,
              };
            }
          } else if (row) {
            row.server_version = Math.max(Number(row.server_version ?? 0), result.version, snapshot?.version ?? 0);
            if (row.last_mutation_id === mutation.mutationId) {
              row.sync_status = "synced";
              row.last_mutation_id = null;
            }
          }
        } else {
          const index = links.findIndex((item) => item?.report_id === mutation.reportId && item?.group_id === mutation.groupId);
          const row = index >= 0 ? links[index] : null;
          const snapshot = entry.serverSnapshot?.kind === "relationship" ? entry.serverSnapshot.data : null;
          const canApplySnapshot = Boolean(row && row.last_mutation_id === mutation.mutationId && result.replayed &&
            snapshot && snapshot.version > result.version);
          if (canApplySnapshot && snapshot?.deletedAt) {
            links.splice(index, 1);
          } else if (canApplySnapshot && snapshot) {
            links[index] = { report_id: snapshot.reportId, group_id: snapshot.groupId,
              server_version: snapshot.version, updated_at: snapshot.updatedAt, deleted_at: null,
              sync_status: "synced", last_mutation_id: null };
          } else if (row) {
            row.server_version = Math.max(Number(row.server_version ?? 0), result.version, snapshot?.version ?? 0);
            if (row.last_mutation_id === mutation.mutationId) {
              row.sync_status = "synced";
              row.last_mutation_id = null;
            }
          }
        }
      }
      const ids = new Set(sent.map((entry) => entry.mutation.mutationId));
      queue = queue.filter((entry) => entry.accountId !== accountId || !ids.has(entry.mutation.mutationId));
      await commitWebReportStorageValuesUnlocked([
        [WEB_QUEUE_KEY, JSON.stringify(queue)], [WEB_REPORTS_KEY, JSON.stringify(reports)],
        [WEB_GROUPS_KEY, JSON.stringify(groups)], [WEB_LINKS_KEY, JSON.stringify(links)],
      ]);
    });
  }
  return withNativeReportStorageLock(async () => {
    const db = getDatabase();
    await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
    try {
      for (const entry of sent) {
        const mutation = entry.mutation;
        const result = resultById.get(mutation.mutationId);
        if (!result) throw new Error("The server did not acknowledge every report mutation.");
        assertReceipt(mutation, result);
        if (isReportMutation(mutation)) {
          const row = await db.getFirstAsync<any>(`SELECT * FROM reports WHERE id=? AND user_id=?`, mutation.id, accountId);
          const snapshot = entry.serverSnapshot?.kind === "report" ? entry.serverSnapshot.data : null;
          if (row?.last_mutation_id === mutation.mutationId && result.replayed && snapshot && snapshot.version > result.version) {
            if (snapshot.deletedAt) {
              await db.runAsync(`DELETE FROM report_groups WHERE report_id=?`, mutation.id);
              await db.runAsync(`DELETE FROM reports WHERE id=? AND user_id=?`, mutation.id, accountId);
            } else {
              await db.runAsync(
                `UPDATE reports SET user_name=?, user_email=?, title=?, answers=?, report_data=?, date=?, created_at=?,
                   server_version=?, updated_at=?, deleted_at=NULL, sync_status='synced', last_mutation_id=NULL
                 WHERE id=? AND user_id=?`,
                snapshot.userName, snapshot.userEmail ?? "", snapshot.title, JSON.stringify(snapshot.answers),
                JSON.stringify(snapshot.reportData), snapshot.date, snapshot.createdAt, snapshot.version,
                snapshot.updatedAt, mutation.id, accountId
              );
            }
          } else {
            await db.runAsync(
              `UPDATE reports SET server_version=MAX(server_version, ?),
                 sync_status=CASE WHEN last_mutation_id=? THEN 'synced' ELSE sync_status END,
                 last_mutation_id=CASE WHEN last_mutation_id=? THEN NULL ELSE last_mutation_id END
               WHERE id=? AND user_id=?`,
              Math.max(result.version, snapshot?.version ?? 0), mutation.mutationId, mutation.mutationId,
              mutation.id, accountId
            );
          }
        } else if (isGroupMutation(mutation)) {
          const row = await db.getFirstAsync<any>(`SELECT * FROM "groups" WHERE id=? AND owner_id=?`, mutation.id, accountId);
          const snapshot = entry.serverSnapshot?.kind === "group" ? entry.serverSnapshot.data : null;
          if (row?.last_mutation_id === mutation.mutationId && result.replayed && snapshot && snapshot.version > result.version) {
            if (snapshot.deletedAt) {
              await db.runAsync(`DELETE FROM report_groups WHERE group_id=?`, mutation.id);
              await db.runAsync(`DELETE FROM "groups" WHERE id=? AND owner_id=?`, mutation.id, accountId);
            } else {
              await db.runAsync(
                `UPDATE "groups" SET name=?, description=?, created_at=?, server_version=?, updated_at=?,
                   deleted_at=NULL, sync_status='synced', last_mutation_id=NULL WHERE id=? AND owner_id=?`,
                snapshot.name, snapshot.description, snapshot.createdAt, snapshot.version, snapshot.updatedAt,
                mutation.id, accountId
              );
            }
          } else {
            await db.runAsync(
              `UPDATE "groups" SET server_version=MAX(server_version, ?),
                 sync_status=CASE WHEN last_mutation_id=? THEN 'synced' ELSE sync_status END,
                 last_mutation_id=CASE WHEN last_mutation_id=? THEN NULL ELSE last_mutation_id END
               WHERE id=? AND owner_id=?`,
              Math.max(result.version, snapshot?.version ?? 0), mutation.mutationId, mutation.mutationId,
              mutation.id, accountId
            );
          }
        } else {
          const row = await db.getFirstAsync<any>(
            `SELECT * FROM report_groups WHERE report_id=? AND group_id=?`, mutation.reportId, mutation.groupId
          );
          const snapshot = entry.serverSnapshot?.kind === "relationship" ? entry.serverSnapshot.data : null;
          if (row?.last_mutation_id === mutation.mutationId && result.replayed && snapshot && snapshot.version > result.version) {
            if (snapshot.deletedAt) {
              await db.runAsync(`DELETE FROM report_groups WHERE report_id=? AND group_id=?`, mutation.reportId, mutation.groupId);
            } else {
              await db.runAsync(
                `UPDATE report_groups SET server_version=?, updated_at=?, deleted_at=NULL,
                   sync_status='synced', last_mutation_id=NULL WHERE report_id=? AND group_id=?`,
                snapshot.version, snapshot.updatedAt, mutation.reportId, mutation.groupId
              );
            }
          } else {
            await db.runAsync(
              `UPDATE report_groups SET server_version=MAX(server_version, ?),
                 sync_status=CASE WHEN last_mutation_id=? THEN 'synced' ELSE sync_status END,
                 last_mutation_id=CASE WHEN last_mutation_id=? THEN NULL ELSE last_mutation_id END
               WHERE report_id=? AND group_id=?`,
              Math.max(result.version, snapshot?.version ?? 0), mutation.mutationId, mutation.mutationId,
              mutation.reportId, mutation.groupId
            );
          }
        }
        await db.runAsync(`DELETE FROM report_sync_mutations WHERE account_id=? AND mutation_id=?`, accountId, mutation.mutationId);
      }
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => undefined);
      throw error;
    }
  });
};

export const markMutationBatchConflict = async (accountId: string, entries: PendingMutation[]): Promise<void> => {
  const ids = new Set(entries.map((entry) => entry.mutation.mutationId));
  const message = "A newer copy exists on another device. Review is required before retrying.";
  if (isWeb) return withWebReportStorageLock(async () => {
    const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
    const reports = safeArray(await AsyncStorage.getItem(WEB_REPORTS_KEY));
    const groups = safeArray(await AsyncStorage.getItem(WEB_GROUPS_KEY));
    const links = safeArray(await AsyncStorage.getItem(WEB_LINKS_KEY));
    for (const entry of queue) if (entry.accountId === accountId && ids.has(entry.mutation.mutationId)) {
      entry.state = "conflict"; entry.lastError = message; entry.updatedAt = nowIso();
    }
    for (const row of reports) if (ids.has(row?.last_mutation_id)) row.sync_status = "conflict";
    for (const row of groups) if (ids.has(row?.last_mutation_id)) row.sync_status = "conflict";
    for (const row of links) if (ids.has(row?.last_mutation_id)) row.sync_status = "conflict";
    await commitWebReportStorageValuesUnlocked([
      [WEB_QUEUE_KEY, JSON.stringify(queue)],
      [WEB_REPORTS_KEY, JSON.stringify(reports)],
      [WEB_GROUPS_KEY, JSON.stringify(groups)],
      [WEB_LINKS_KEY, JSON.stringify(links)],
    ]);
  });
  return withNativeReportStorageLock(async () => {
    const db = getDatabase();
    await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
    try {
      for (const id of ids) {
        await db.runAsync(
          `UPDATE report_sync_mutations SET state='conflict', last_error=?, updated_at=?
           WHERE account_id=? AND mutation_id=?`,
          message, nowIso(), accountId, id
        );
        await db.runAsync(
          `UPDATE reports SET sync_status='conflict' WHERE user_id=? AND last_mutation_id=?`,
          accountId,
          id
        );
        await db.runAsync(
          `UPDATE "groups" SET sync_status='conflict' WHERE owner_id=? AND last_mutation_id=?`,
          accountId,
          id
        );
        await db.runAsync(
          `UPDATE report_groups SET sync_status='conflict' WHERE last_mutation_id=?`,
          id
        );
      }
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => undefined);
      throw error;
    }
  });
};

export const markMutationBatchQuarantined = async (
  accountId: string,
  entries: PendingMutation[]
): Promise<void> => {
  const ids = new Set(entries.map((entry) => entry.mutation.mutationId));
  const message = "Permanent server validation error. This local change was preserved for recovery.";
  if (isWeb) return withWebReportStorageLock(async () => {
    const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
    const reports = safeArray(await AsyncStorage.getItem(WEB_REPORTS_KEY));
    const groups = safeArray(await AsyncStorage.getItem(WEB_GROUPS_KEY));
    const links = safeArray(await AsyncStorage.getItem(WEB_LINKS_KEY));
    for (const entry of queue) if (entry.accountId === accountId && ids.has(entry.mutation.mutationId)) {
      entry.state = "quarantined";
      entry.lastError = message;
      entry.updatedAt = nowIso();
    }
    for (const row of reports) if (ids.has(row?.last_mutation_id)) row.sync_status = "quarantined";
    for (const row of groups) if (ids.has(row?.last_mutation_id)) row.sync_status = "quarantined";
    for (const row of links) if (ids.has(row?.last_mutation_id)) row.sync_status = "quarantined";
    await commitWebReportStorageValuesUnlocked([
      [WEB_QUEUE_KEY, JSON.stringify(queue)], [WEB_REPORTS_KEY, JSON.stringify(reports)],
      [WEB_GROUPS_KEY, JSON.stringify(groups)], [WEB_LINKS_KEY, JSON.stringify(links)],
    ]);
  });
  return withNativeReportStorageLock(async () => {
    const db = getDatabase();
    await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
    try {
      for (const id of ids) {
        await db.runAsync(
          `UPDATE report_sync_mutations SET state='quarantined', last_error=?, updated_at=?
           WHERE account_id=? AND mutation_id=?`, message, nowIso(), accountId, id
        );
        await db.runAsync(`UPDATE reports SET sync_status='quarantined' WHERE user_id=? AND last_mutation_id=?`, accountId, id);
        await db.runAsync(`UPDATE "groups" SET sync_status='quarantined' WHERE owner_id=? AND last_mutation_id=?`, accountId, id);
        await db.runAsync(`UPDATE report_groups SET sync_status='quarantined' WHERE last_mutation_id=?`, id);
      }
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => undefined);
      throw error;
    }
  });
};

export const getQueueCounts = async (accountId: string): Promise<{ pending: number; conflicts: number }> => {
  if (isWeb) {
    const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
    return {
      pending: queue.filter((entry) => entry.accountId === accountId && entry.state === "pending").length,
      conflicts: queue.filter((entry) => entry.accountId === accountId &&
        (entry.state === "conflict" || entry.state === "quarantined")).length,
    };
  }
  const db = await waitForDatabase();
  const rows = await db.getAllAsync<{ state: string; count: number }>(
    `SELECT state, COUNT(*) AS count FROM report_sync_mutations WHERE account_id=? GROUP BY state`, accountId
  );
  return {
    pending: rows.find((row) => row.state === "pending")?.count ?? 0,
    conflicts: (rows.find((row) => row.state === "conflict")?.count ?? 0) +
      (rows.find((row) => row.state === "quarantined")?.count ?? 0),
  };
};

export const recordMutationAttemptFailure = async (
  accountId: string,
  entries: PendingMutation[],
  message: string
): Promise<void> => {
  const ids = new Set(entries.map((entry) => entry.mutation.mutationId));
  if (isWeb) return withWebReportStorageLock(async () => {
    const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
    for (const entry of queue) if (entry.accountId === accountId && ids.has(entry.mutation.mutationId)) {
      entry.attempts += 1; entry.lastError = message; entry.updatedAt = nowIso();
    }
    // F5: Use journal-based commit so a failed write doesn't corrupt the queue atomically
    // while leaving an incorrect attempt count behind.
    await commitWebReportStorageValuesUnlocked([[WEB_QUEUE_KEY, JSON.stringify(queue)]]);
  });
  return withNativeReportStorageLock(async () => {
    const db = getDatabase();
    for (const id of ids) await db.runAsync(
      `UPDATE report_sync_mutations SET attempts=attempts+1, last_error=?, updated_at=?
       WHERE account_id=? AND mutation_id=?`,
      message, nowIso(), accountId, id
    );
  });
};

export const getLastSyncedAt = async (accountId: string): Promise<string | null> => {
  if (isWeb) {
    const states = safeObject(await AsyncStorage.getItem(WEB_STATE_KEY));
    return typeof states[accountId]?.lastSyncedAt === "string" ? states[accountId].lastSyncedAt : null;
  }
  const db = await waitForDatabase();
  const row = await db.getFirstAsync<{ last_synced_at: string | null }>(
    `SELECT last_synced_at FROM report_sync_state WHERE account_id=?`, accountId
  );
  return row?.last_synced_at ?? null;
};

export const bootstrapOwnedLocalData = async (accountId: string): Promise<void> => {
  if (!accountId || isLegacyOwnerId(accountId) || accountId === "guest") return;
  if (isWeb) return withWebReportStorageLock(async () => {
    const reports = safeArray(await AsyncStorage.getItem(WEB_REPORTS_KEY));
    const groups = safeArray(await AsyncStorage.getItem(WEB_GROUPS_KEY));
    const links = safeArray(await AsyncStorage.getItem(WEB_LINKS_KEY));
    const queue = safeArray(await AsyncStorage.getItem(WEB_QUEUE_KEY)) as PendingMutation[];
    const exists = (type: string, id: string) => queue.some((entry) => entry.accountId === accountId && entry.mutation.type === type && entityIdOf(entry.mutation) === id);
    const relationshipExists = (reportId: string, groupId: string) => queue.some(
      (entry) => entry.accountId === accountId && entry.mutation.type === "relationship.put" &&
        entry.mutation.reportId === reportId && entry.mutation.groupId === groupId
    );
    for (const row of reports.filter((item) => item?.user_id === accountId && Number(item.server_version ?? 0) === 0)) {
      if (exists("report.create", row.id)) continue;
      const answers = parseAnswers(row.answers); const reportData = parseJsonObject(row.report_data);
      if (!answers || !reportData) {
        await quarantineWebRecord(accountId, String(row.id), "report.create",
          "Stored report JSON cannot be interpreted safely.", row);
        continue;
      }
      const mutation: ReportSyncMutation = { type: "report.create", mutationId: Crypto.randomUUID(), id: row.id,
        userName: row.user_name, userEmail: row.user_email || null, title: row.title, answers, reportData,
        date: row.date, createdAt: toIso(row.created_at) };
      const invalidReason = validateReportSyncMutation(mutation);
      if (invalidReason) {
        await quarantineWebRecord(accountId, String(row.id), mutation.type, invalidReason, row);
        continue;
      }
      queue.push(queueRow(accountId, mutation)); Object.assign(row, { sync_status: "pending", last_mutation_id: mutation.mutationId });
    }
    for (const row of groups.filter((item) => item?.owner_id === accountId && Number(item.server_version ?? 0) === 0)) {
      if (exists("group.create", row.id)) continue;
      const mutation: ReportSyncMutation = { type: "group.create", mutationId: Crypto.randomUUID(), id: row.id,
        name: row.name, description: row.description ?? "", createdAt: toIso(row.created_at) };
      const invalidReason = validateReportSyncMutation(mutation);
      if (invalidReason) {
        await quarantineWebRecord(accountId, String(row.id), mutation.type, invalidReason, row);
        continue;
      }
      queue.push(queueRow(accountId, mutation)); Object.assign(row, { sync_status: "pending", last_mutation_id: mutation.mutationId });
    }
    for (const row of links.filter((item) => Number(item.server_version ?? 0) === 0)) {
      const ownedReport = reports.some((item) => item?.id === row.report_id && item?.user_id === accountId);
      const ownedGroup = groups.some((item) => item?.id === row.group_id && item?.owner_id === accountId);
      if (!ownedReport || !ownedGroup || relationshipExists(row.report_id, row.group_id)) continue;
      const mutation: ReportSyncMutation = { type: "relationship.put", mutationId: Crypto.randomUUID(),
        reportId: row.report_id, groupId: row.group_id, expectedVersion: 0 };
      const invalidReason = validateReportSyncMutation(mutation);
      if (invalidReason) {
        await quarantineWebRecord(accountId, `${row.report_id}:${row.group_id}`, mutation.type, invalidReason, row);
        continue;
      }
      queue.push(queueRow(accountId, mutation)); Object.assign(row, { sync_status: "pending", last_mutation_id: mutation.mutationId });
    }
    await commitWebReportStorageValuesUnlocked([
      [WEB_QUEUE_KEY, JSON.stringify(queue)], [WEB_REPORTS_KEY, JSON.stringify(reports)],
      [WEB_GROUPS_KEY, JSON.stringify(groups)], [WEB_LINKS_KEY, JSON.stringify(links)],
    ]);
  });
  return withNativeReportStorageLock(async () => {
    const db = getDatabase();
    await db.execAsync("BEGIN IMMEDIATE TRANSACTION");
    try {
      const reports = await db.getAllAsync<any>(`SELECT * FROM reports WHERE user_id=? AND server_version=0 AND deleted_at IS NULL`, accountId);
      for (const row of reports) {
        const existing = await db.getFirstAsync<any>(`SELECT 1 FROM report_sync_mutations WHERE account_id=? AND operation='report.create' AND entity_id=?`, accountId, row.id);
        const answers = parseAnswers(row.answers); const reportData = parseJsonObject(row.report_data);
        if (existing) continue;
        if (!answers || !reportData) {
          await quarantineNativeRecord(db, accountId, String(row.id), "report.create",
            "Stored report JSON cannot be interpreted safely.", row);
          continue;
        }
        const mutation: ReportSyncMutation = { type: "report.create", mutationId: Crypto.randomUUID(), id: row.id,
          userName: row.user_name, userEmail: row.user_email || null, title: row.title, answers, reportData,
          date: row.date, createdAt: toIso(row.created_at) };
        const invalidReason = validateReportSyncMutation(mutation);
        if (invalidReason) {
          await quarantineNativeRecord(db, accountId, String(row.id), mutation.type, invalidReason, row);
          continue;
        }
        await enqueueNativeMutation(db, accountId, mutation);
        await db.runAsync(`UPDATE reports SET sync_status='pending', last_mutation_id=? WHERE id=? AND user_id=?`, mutation.mutationId, row.id, accountId);
      }
      const groups = await db.getAllAsync<any>(`SELECT * FROM "groups" WHERE owner_id=? AND server_version=0 AND deleted_at IS NULL`, accountId);
      for (const row of groups) {
        const existing = await db.getFirstAsync<any>(`SELECT 1 FROM report_sync_mutations WHERE account_id=? AND operation='group.create' AND entity_id=?`, accountId, row.id);
        if (existing) continue;
        const mutation: ReportSyncMutation = { type: "group.create", mutationId: Crypto.randomUUID(), id: row.id,
          name: row.name, description: row.description ?? "", createdAt: toIso(row.created_at) };
        const invalidReason = validateReportSyncMutation(mutation);
        if (invalidReason) {
          await quarantineNativeRecord(db, accountId, String(row.id), mutation.type, invalidReason, row);
          continue;
        }
        await enqueueNativeMutation(db, accountId, mutation);
        await db.runAsync(`UPDATE "groups" SET sync_status='pending', last_mutation_id=? WHERE id=? AND owner_id=?`, mutation.mutationId, row.id, accountId);
      }
      const links = await db.getAllAsync<any>(`SELECT rg.* FROM report_groups rg JOIN reports r ON r.id=rg.report_id JOIN "groups" g ON g.id=rg.group_id WHERE r.user_id=? AND g.owner_id=? AND rg.server_version=0 AND rg.deleted_at IS NULL`, accountId, accountId);
      for (const row of links) {
        const existing = await db.getFirstAsync<any>(`SELECT 1 FROM report_sync_mutations WHERE account_id=? AND operation='relationship.put' AND report_id=? AND group_id=?`, accountId, row.report_id, row.group_id);
        if (existing) continue;
        const mutation: ReportSyncMutation = { type: "relationship.put", mutationId: Crypto.randomUUID(), reportId: row.report_id, groupId: row.group_id, expectedVersion: 0 };
        const invalidReason = validateReportSyncMutation(mutation);
        if (invalidReason) {
          await quarantineNativeRecord(db, accountId, `${row.report_id}:${row.group_id}`, mutation.type, invalidReason, row);
          continue;
        }
        await enqueueNativeMutation(db, accountId, mutation);
        await db.runAsync(`UPDATE report_groups SET sync_status='pending', last_mutation_id=? WHERE report_id=? AND group_id=?`, mutation.mutationId, row.report_id, row.group_id);
      }
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => undefined); throw error;
    }
  });
};
