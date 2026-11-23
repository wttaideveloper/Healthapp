// Report-history ownership, shared by the native (SQLite) and web/Electron (AsyncStorage) stores.
//
// Model
//   - Every NEW report or group is stored with an owner: `user_id` / `owner_id` = the signed-in
//     account's id, or "guest" when nobody is signed in. Logging out never touches report data; it
//     only changes which owner the next read resolves to, so logging back in to the same account shows
//     the same reports and groups.
//   - Reports saved before accounts were tracked all carry the placeholder owner "user" (or "web", or
//     no owner at all), and groups created before groups had an owner have none. Their real owner is
//     UNKNOWABLE: nothing in the stored data says whose they are, and "who was signed in when this
//     version first ran" is only a guess (a shared computer, several accounts, a signed-out guest...).
//     They are therefore UNASSIGNED, and:
//       * they are visible to NOBODY: not to any signed-in account and not to a signed-out guest (a
//         guest would otherwise read another person's health records on a shared device);
//       * they are never rewritten, moved, merged into an account, or deleted, and are never counted
//         in History, group views or CSV exports. They stay on the device untouched;
//       * the app only ever shows how MANY there are, with an explanation (historyOffers.ts).
//     No code path assigns an unassigned report or group to an account. If ownership can be
//     established reliably in future, that must be a deliberate, separately designed feature.
//   - Guest reports are NOT merged into an account when someone signs in.
//   - Who is "current" is read from the persisted session (AUTH_STORAGE_KEY), not from React state,
//     so it is correct regardless of component effect ordering.
//
// Keys written by an earlier, never-released draft (`history_legacy_owner_v1`,
// `history_legacy_adopted_v2`, `history_legacy_evidence_v1`) are no longer read or written. If they
// exist on a development machine they are simply ignored and left in place, never deleted.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { AUTH_STORAGE_KEY } from "./authStorageKey";

export const GUEST_OWNER_ID = "guest";

// Owner values written by earlier versions: the hardcoded "user" (InterestScreen) and the web
// fallback default "web". Empty / missing owners are unassigned too.
const LEGACY_OWNER_IDS: readonly string[] = ["user", "web"];

export type HistoryScope = {
  /** The only owner whose reports and groups are visible. */
  ownerId: string;
};

export type ReportStorageErrorCode =
  /** The underlying store could not be read (storage disabled, database not available, ...). */
  | "unavailable"
  /** Stored data exists but could not be parsed. It is preserved untouched (see reportService.web). */
  | "unreadable"
  /** Writing failed (quota exceeded, storage locked, ...). Nothing was changed. */
  | "write-failed"
  /** The operation is not allowed for the current session (someone else's, or unassigned, data). */
  | "not-allowed"
  /**
   * The local database could not be prepared for per-account groups (see database.ts). Reports are
   * unaffected; nothing was deleted; the preparation is retried on a later group operation.
   */
  | "migration-failed";

export class ReportStorageError extends Error {
  readonly code: ReportStorageErrorCode;
  readonly originalError?: unknown;

  constructor(code: ReportStorageErrorCode, message: string, originalError?: unknown) {
    super(message);
    this.name = "ReportStorageError";
    this.code = code;
    this.originalError = originalError;
    Object.setPrototypeOf(this, ReportStorageError.prototype);
  }
}

/** Name-based so it still works if the class is duplicated across bundles. */
export const isReportStorageError = (error: unknown): error is ReportStorageError =>
  error instanceof Error &&
  error.name === "ReportStorageError" &&
  typeof (error as { code?: unknown }).code === "string";

/**
 * True for owners that carry no real ownership (see header): the old placeholders and missing /
 * empty values. Used for both reports (`user_id`) and groups (`owner_id`).
 */
export const isLegacyOwnerId = (ownerId: unknown): boolean =>
  ownerId === null ||
  ownerId === undefined ||
  ownerId === "" ||
  LEGACY_OWNER_IDS.includes(String(ownerId));

/**
 * Id of the account that is signed in right now, or GUEST_OWNER_ID. Read from the persisted
 * session so it matches what AuthProvider hydrated. A storage read failure is raised (not turned
 * into "guest"), so a broken store can never be mistaken for an account with no history.
 */
export const getCurrentOwnerId = async (): Promise<string> => {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
  } catch (error) {
    throw new ReportStorageError("unavailable", "The saved session could not be read.", error);
  }
  if (!raw) return GUEST_OWNER_ID;

  try {
    const id = (JSON.parse(raw) as { user?: { id?: unknown } } | null)?.user?.id;
    if (typeof id === "string" && id.trim().length > 0) {
      const trimmed = id.trim();
      // An account id equal to the guest owner or to a placeholder would read someone else's pool.
      // Real ids are server-generated and never look like this; refuse rather than guess.
      if (trimmed === GUEST_OWNER_ID || isLegacyOwnerId(trimmed)) {
        throw new ReportStorageError("unavailable", "The signed-in account id cannot be used for history.");
      }
      return trimmed;
    }
  } catch (error) {
    if (isReportStorageError(error)) throw error;
    // A corrupt session is treated as signed out by AuthProvider too.
  }
  return GUEST_OWNER_ID;
};

/**
 * What the current session may see: its own reports and groups and nothing else. Unassigned
 * (legacy) data is never visible, to accounts or to guests. This only ever READS.
 */
export const resolveHistoryScope = async (): Promise<HistoryScope> => ({
  ownerId: await getCurrentOwnerId(),
});

/**
 * JS-side visibility check (web/Electron store) for a report's `user_id` or a group's `owner_id`.
 * Unassigned owners are never visible.
 */
export const isVisibleInScope = (rowOwnerId: unknown, scope: HistoryScope): boolean =>
  !isLegacyOwnerId(rowOwnerId) && String(rowOwnerId) === scope.ownerId;

/**
 * SQL-side visibility check (native store) as a parenthesised fragment plus its bound params.
 * `column` is the owner column, optionally table-qualified (e.g. "r.user_id"). NULL, '' and the
 * placeholders never equal a real owner id, so unassigned rows never match.
 */
export const ownerSqlClause = (
  scope: HistoryScope,
  column: string = "user_id"
): { sql: string; params: string[] } => {
  // A scope whose id is itself a placeholder would match unassigned rows; make it match nothing.
  if (isLegacyOwnerId(scope.ownerId)) {
    return { sql: "(1 = 0)", params: [] };
  }
  return { sql: `(${column} = ?)`, params: [scope.ownerId] };
};
