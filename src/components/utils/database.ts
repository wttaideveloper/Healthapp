import * as SQLite from 'expo-sqlite';

let db: SQLite.SQLiteDatabase | undefined;
let dbInitPromise: Promise<SQLite.SQLiteDatabase> | null = null;

// ---------------------------------------------------------------------------------------------
// Schema change: groups gain a nullable `owner_id` (per-account groups, see historyStorage.ts).
//
// - ADDITIVE and IDEMPOTENT: it only runs `ALTER TABLE ... ADD COLUMN` when the column is missing,
//   and adding a nullable column rewrites no rows. Existing groups, reports and report_groups links
//   are preserved exactly as they are. No table is ever dropped, recreated or emptied.
// - Existing groups get NO owner (NULL). Nothing here, or anywhere else, assigns them to an account:
//   they stay "unassigned", are listed for nobody, and remain in the database.
// - A fresh install creates the column directly in CREATE TABLE below, so a new user never migrates.
// - BEFORE altering an existing database that holds data, a snapshot is taken (see
//   snapshotBeforeMigration). If the snapshot cannot be made the migration is NOT applied.
// - It runs on the device, when the app opens its database (and again, lazily, when a group
//   operation finds it unfinished). It is never run by the build or by tooling.
// - If it fails, the app keeps working for reports, and group operations fail closed with a clear
//   error (ReportStorageError "migration-failed"), never by falling back to shared groups.
// ---------------------------------------------------------------------------------------------

type GroupOwnerMigrationState = {
  ready: boolean;
  /** Short description of the last failure, or null. For logs and support; not shown verbatim. */
  lastError: string | null;
  attempts: number;
  lastAttemptAt: number;
};

const groupOwnerMigration: GroupOwnerMigrationState = {
  ready: false,
  lastError: null,
  attempts: 0,
  lastAttemptAt: 0,
};
let groupOwnerMigrationPromise: Promise<boolean> | null = null;

// A failed attempt is retried by later group operations, but not in a tight loop.
const MIGRATION_RETRY_MIN_INTERVAL_MS = 5_000;

// Name of the snapshot database (same folder as health_reports.db). It is NEVER deleted or
// overwritten once it is complete: it is the customer's pre-migration data.
const PRE_MIGRATION_SNAPSHOT_NAME = 'health_reports_pre_group_owner.db';
// Written (as PRAGMA user_version) into the snapshot only after it was copied and verified, so a
// half-written snapshot from an interrupted attempt is never mistaken for a good one.
const SNAPSHOT_COMPLETE_MARKER = 4201;

/** Whether `groups.owner_id` exists. Group operations are only offered when it does. */
export const isGroupOwnerColumnReady = (): boolean => groupOwnerMigration.ready;

/** Why the last migration attempt failed (null when it has not failed). */
export const getGroupOwnerMigrationError = (): string | null => groupOwnerMigration.lastError;

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message.slice(0, 200) : String(error).slice(0, 200);

const ensureColumns = async (
  database: SQLite.SQLiteDatabase,
  table: string,
  columns: Array<{ name: string; definition: string }>
): Promise<void> => {
  const existing = await database.getAllAsync<{ name: string }>(`PRAGMA table_info("${table}")`);
  const names = new Set(existing.map((column) => column.name));
  for (const column of columns) {
    if (!names.has(column.name)) {
      await database.execAsync(`ALTER TABLE "${table}" ADD COLUMN ${column.definition}`);
    }
  }
};

/** Additive local cloud-sync schema. Existing report content and ownership are never rewritten. */
const ensureReportSyncSchema = async (database: SQLite.SQLiteDatabase): Promise<void> => {
  await ensureColumns(database, "reports", [
    { name: "server_version", definition: "server_version INTEGER NOT NULL DEFAULT 0" },
    { name: "updated_at", definition: "updated_at TEXT" },
    { name: "deleted_at", definition: "deleted_at TEXT" },
    { name: "sync_status", definition: "sync_status TEXT NOT NULL DEFAULT 'local'" },
    { name: "last_mutation_id", definition: "last_mutation_id TEXT" },
  ]);
  await ensureColumns(database, "groups", [
    { name: "server_version", definition: "server_version INTEGER NOT NULL DEFAULT 0" },
    { name: "updated_at", definition: "updated_at TEXT" },
    { name: "deleted_at", definition: "deleted_at TEXT" },
    { name: "sync_status", definition: "sync_status TEXT NOT NULL DEFAULT 'local'" },
    { name: "last_mutation_id", definition: "last_mutation_id TEXT" },
  ]);
  await ensureColumns(database, "report_groups", [
    { name: "server_version", definition: "server_version INTEGER NOT NULL DEFAULT 0" },
    { name: "updated_at", definition: "updated_at TEXT" },
    { name: "deleted_at", definition: "deleted_at TEXT" },
    { name: "sync_status", definition: "sync_status TEXT NOT NULL DEFAULT 'local'" },
    { name: "last_mutation_id", definition: "last_mutation_id TEXT" },
  ]);

  await database.execAsync(`
    CREATE TABLE IF NOT EXISTS report_sync_state (
      account_id TEXT PRIMARY KEY NOT NULL,
      pull_cursor TEXT NOT NULL DEFAULT '0',
      last_synced_at TEXT,
      last_error TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS report_sync_mutations (
      mutation_id TEXT PRIMARY KEY NOT NULL,
      account_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      report_id TEXT,
      group_id TEXT,
      payload TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS report_sync_deferred_relationships (
      account_id TEXT NOT NULL,
      report_id TEXT NOT NULL,
      group_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (account_id, report_id, group_id)
    );

    CREATE TABLE IF NOT EXISTS report_sync_quarantine (
      account_id TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      operation TEXT NOT NULL,
      reason TEXT NOT NULL,
      payload TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (account_id, entity_key, operation)
    );

    CREATE INDEX IF NOT EXISTS idx_report_sync_mutations_account_state
      ON report_sync_mutations (account_id, state, created_at);

    UPDATE reports SET updated_at = COALESCE(updated_at, created_at) WHERE updated_at IS NULL;
    UPDATE "groups" SET updated_at = COALESCE(updated_at, created_at) WHERE updated_at IS NULL;
    UPDATE report_groups SET updated_at = COALESCE(updated_at, datetime('now')) WHERE updated_at IS NULL;
  `);
  await ensureColumns(database, "report_sync_mutations", [
    { name: "report_id", definition: "report_id TEXT" },
    { name: "group_id", definition: "group_id TEXT" },
    { name: "server_snapshot", definition: "server_snapshot TEXT" },
  ]);
  await database.execAsync(`
    CREATE INDEX IF NOT EXISTS idx_report_sync_mutations_report
      ON report_sync_mutations (account_id, report_id, state);
    CREATE INDEX IF NOT EXISTS idx_report_sync_mutations_group
      ON report_sync_mutations (account_id, group_id, state);
    CREATE INDEX IF NOT EXISTS idx_report_sync_deferred_account
      ON report_sync_deferred_relationships (account_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_report_sync_quarantine_account
      ON report_sync_quarantine (account_id, updated_at);
  `);
};

/**
 * Copies the whole database into a separate snapshot file using SQLite's online backup API, which
 * reads a consistent view of the database INCLUDING anything still in the write-ahead log. (Copying
 * `health_reports.db` as a plain file would miss committed pages that live only in the -wal file.)
 *
 * Skipped when there is nothing to protect (no reports and no groups): a new user's empty database
 * needs no snapshot. A complete snapshot from an earlier attempt is kept as it is.
 * Throws if the snapshot cannot be made or does not match, so the caller does not migrate.
 */
const snapshotBeforeMigration = async (database: SQLite.SQLiteDatabase): Promise<void> => {
  const counts = await database.getFirstAsync<{ reports: number; groups: number }>(
    'SELECT (SELECT COUNT(*) FROM "reports") AS reports, (SELECT COUNT(*) FROM "groups") AS groups'
  );
  if (!counts || (counts.reports === 0 && counts.groups === 0)) {
    return;
  }

  let snapshot: SQLite.SQLiteDatabase | null = null;
  try {
    snapshot = await SQLite.openDatabaseAsync(PRE_MIGRATION_SNAPSHOT_NAME);

    const existing = await snapshot.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    if (existing?.user_version === SNAPSHOT_COMPLETE_MARKER) {
      return; // a verified snapshot from an earlier attempt already exists: keep it
    }

    // Any content here is OUR incomplete earlier snapshot, never the live database.
    await SQLite.backupDatabaseAsync({ sourceDatabase: database, destDatabase: snapshot });

    const copied = await snapshot.getFirstAsync<{ reports: number; groups: number }>(
      'SELECT (SELECT COUNT(*) FROM "reports") AS reports, (SELECT COUNT(*) FROM "groups") AS groups'
    );
    if (!copied || copied.reports !== counts.reports || copied.groups !== counts.groups) {
      throw new Error('The pre-migration snapshot does not match the database.');
    }
    await snapshot.execAsync(`PRAGMA user_version = ${SNAPSHOT_COMPLETE_MARKER}`);
  } finally {
    if (snapshot) {
      await snapshot.closeAsync().catch(() => undefined);
    }
  }
};

const runGroupOwnerMigration = async (database: SQLite.SQLiteDatabase): Promise<boolean> => {
  groupOwnerMigration.attempts += 1;
  groupOwnerMigration.lastAttemptAt = Date.now();

  const hasColumn = async (): Promise<boolean> => {
    const columns = await database.getAllAsync<{ name: string }>('PRAGMA table_info("groups")');
    return columns.some((column) => column.name === 'owner_id');
  };

  try {
    if (!(await hasColumn())) {
      // Snapshot first; if it cannot be made, do not touch the schema.
      await snapshotBeforeMigration(database);
      await database.execAsync('ALTER TABLE "groups" ADD COLUMN owner_id TEXT');
    }
    groupOwnerMigration.ready = await hasColumn();
    groupOwnerMigration.lastError = groupOwnerMigration.ready ? null : 'The groups table has no owner column.';
  } catch (error) {
    // Another call may have added the column between the check and the ALTER; trust the schema, not
    // the error.
    try {
      groupOwnerMigration.ready = await hasColumn();
    } catch {
      groupOwnerMigration.ready = false;
    }
    groupOwnerMigration.lastError = groupOwnerMigration.ready ? null : describeError(error);
    if (!groupOwnerMigration.ready) {
      console.error('Could not prepare the groups table for per-account groups:', error);
    }
  }
  return groupOwnerMigration.ready;
};

/**
 * Makes sure `groups.owner_id` exists, migrating if needed. Safe to call at any time and from many
 * places: calls share one in-flight attempt, a finished migration answers immediately, and after a
 * failure the next attempt waits MIGRATION_RETRY_MIN_INTERVAL_MS. Never throws.
 */
export const ensureGroupOwnerColumnReady = async (
  database: SQLite.SQLiteDatabase | undefined = db
): Promise<boolean> => {
  if (groupOwnerMigration.ready) return true;
  if (!database) return false;
  if (groupOwnerMigrationPromise) return groupOwnerMigrationPromise;
  if (
    groupOwnerMigration.attempts > 0 &&
    Date.now() - groupOwnerMigration.lastAttemptAt < MIGRATION_RETRY_MIN_INTERVAL_MS
  ) {
    return false;
  }

  groupOwnerMigrationPromise = runGroupOwnerMigration(database).finally(() => {
    groupOwnerMigrationPromise = null;
  });
  return groupOwnerMigrationPromise;
};

export const initDatabase = async (): Promise<SQLite.SQLiteDatabase> => {
  if (db) {
    return db;
  }

  if (dbInitPromise) {
    return dbInitPromise;
  }

  dbInitPromise = (async () => {
    try {
      // `db` is only published once every table exists, so a failure part-way can be retried
      // instead of handing out a half-initialised database.
      const opened = await SQLite.openDatabaseAsync('health_reports.db');

      await opened.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT,
        user_email TEXT,
        title TEXT NOT NULL,
        answers TEXT NOT NULL,
        report_data TEXT NOT NULL,
        date TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now','localtime'))
      );

      CREATE TABLE IF NOT EXISTS "groups" (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        created_at TEXT DEFAULT (datetime('now','localtime')),
        owner_id TEXT
      );

      CREATE TABLE IF NOT EXISTS report_groups (
        report_id TEXT NOT NULL,
        group_id TEXT NOT NULL,
        PRIMARY KEY (report_id, group_id),
        FOREIGN KEY (report_id) REFERENCES reports (id) ON DELETE CASCADE,
        FOREIGN KEY (group_id) REFERENCES "groups" (id) ON DELETE CASCADE
      );

         CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      image TEXT,
      phone_number TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      zip_code TEXT,
      email TEXT
    );
    -- Settings is a singleton record used by report branding/contact screens.
    INSERT OR IGNORE INTO settings (id) VALUES (1);
    `);

      await ensureColumns(opened, "settings", [
        { name: "city", definition: "city TEXT" },
        { name: "state", definition: "state TEXT" },
        { name: "zip_code", definition: "zip_code TEXT" },
        { name: "email", definition: "email TEXT" },
      ]);

      await ensureReportSyncSchema(opened);

      db = opened;

      // After the tables exist: bring an older groups table up to date (additive, snapshot first,
      // see above). Never throws, and a failure here does not stop the app from using reports.
      await ensureGroupOwnerColumnReady(opened);

      console.log('Database initialized successfully');
      return opened;
    } catch (error) {
      dbInitPromise = null;
      db = undefined;
      console.error('Error initializing database:', error);
      throw error;
    }
  })();

  return dbInitPromise;
};

export const waitForDatabase = async (): Promise<SQLite.SQLiteDatabase> => initDatabase();

export const isDatabaseReady = (): boolean => Boolean(db);

export const getDatabase = () => {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
};
