/**
 * The identity of ONE assessment, and the saved report that belongs to it.
 *
 * Why this exists: the Interests step used to save a report every time "Next" was pressed there, under a new random id.
 * Opening the report, going Back to the Interests step and pressing Next again therefore saved the same assessment a
 * second time. Neither the device nor the backend could tell, because the two saves shared nothing.
 *
 * An assessment session id is made when an assessment is started (the form, healthAgeTest.tsx) and travels with the
 * assessment through the questions, the interests and the report. It is replaced when a NEW assessment is started on
 * the same form (the mobile drawer keeps one form route, so the route key cannot tell two assessments apart). The report
 * id is derived from the session id and the owner, so saving the same assessment again addresses the same record:
 * the device's `reports.id` primary key and the backend's `(user_id, id)` primary key then keep a single row per
 * assessment, however many times the save is requested (double tap, Back and Next again, a refresh, a retry).
 *
 * This module is import-free so that node's test runner can load it as it is.
 */

/**
 * The field of the assessment form's route draft (screenDraft.ts) that holds the session id. The form writes it when the
 * questions are started and clears it when a new assessment is started on the same form; the interests step reads it
 * through the form's route key (`assessmentKey`), so it needs no route parameter of its own to survive Back and forward.
 */
export const ASSESSMENT_SESSION_FIELD = "assessmentSessionId";

/** What newAssessmentSessionId makes; also all that is accepted, so a stray value can never become part of a record id. */
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;

export const isAssessmentSessionId = (value: unknown): value is string =>
  typeof value === "string" && SESSION_ID_PATTERN.test(value);

/** A new, practically unique assessment session id (letters and digits only). */
export const newAssessmentSessionId = (
  now: number = Date.now(),
  random: () => number = Math.random
): string => {
  const chunk = () => random().toString(36).slice(2).padEnd(8, "0").slice(0, 8);
  return `a${now.toString(36)}${chunk()}${chunk()}`;
};

/** A short, stable tag of an owner id (FNV-1a, 32 bit): enough to keep two owners' records for one session apart. */
const ownerTag = (ownerId: string): string => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < ownerId.length; index += 1) {
    hash ^= ownerId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

/**
 * The id of the report saved for `sessionId` by `ownerId`, or null when the session id is not usable.
 *
 * The owner is part of the id because the device keeps every owner's reports in one table keyed by id alone: a session
 * that was begun as a guest and carried on after signing in must not collide with the guest's record. It matches what
 * the backend accepts as a client record id (letters, digits, `_`, at most 128 characters).
 */
export const assessmentReportId = (sessionId: unknown, ownerId: string): string | null =>
  isAssessmentSessionId(sessionId) ? `report_${sessionId}_${ownerTag(ownerId)}` : null;

/**
 * A deleted report keeps its id for good (the backend never lets a deleted report's id be created again), so the assessment
 * that made it cannot go on addressing it. The stores announce every report they remove; the assessment drafts
 * (screenDraft.ts) listen and give any assessment whose report was removed a fresh session id, so running the Interests step
 * again in that assessment saves a NEW report instead of colliding with the deleted one.
 */
type RemovedReportsListener = (ownerId: string, reportIds: readonly string[]) => void;
const removedReportsListeners = new Set<RemovedReportsListener>();

export const onReportsRemoved = (listener: RemovedReportsListener): (() => void) => {
  removedReportsListeners.add(listener);
  return () => {
    removedReportsListeners.delete(listener);
  };
};

export const announceReportsRemoved = (ownerId: string, reportIds: readonly string[]): void => {
  if (reportIds.length === 0) return;
  removedReportsListeners.forEach((listener) => {
    try {
      listener(ownerId, reportIds);
    } catch {
      // A listener must never break the deletion that has already happened.
    }
  });
};

/** JSON with object keys in a fixed order, so equal values compare equal however their keys were ordered. */
const stableJson = (value: unknown): string => {
  const canonical = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(canonical);
    if (input && typeof input === "object") {
      return Object.fromEntries(
        Object.entries(input as Record<string, unknown>)
          .filter(([, entry]) => entry !== undefined)
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([key, entry]) => [key, canonical(entry)])
      );
    }
    return input;
  };
  return JSON.stringify(canonical(value)) ?? "null";
};

export type AssessmentReportContent = {
  userName: string;
  userEmail: string | null;
  title: string;
  answers: unknown;
  reportData: unknown;
};

/** The saved row's text columns, as both the device and the web store keep them. */
export type StoredAssessmentReportContent = {
  user_name?: string | null;
  user_email?: string | null;
  title?: string | null;
  answers?: string | null;
  report_data?: string | null;
};

const parseColumn = (text: string | null | undefined): unknown => {
  try {
    return JSON.parse(text ?? "null");
  } catch {
    return undefined; // unreadable: never equal to anything, so the saved row is brought up to date
  }
};

/**
 * Whether a saved report already holds exactly this assessment content. Compared by value, not by text: a report
 * that came back from the server may list its fields in another order. Nothing but the content is compared (not the
 * date or any bookkeeping column), so an unchanged assessment never causes a write or a sync request.
 */
export const storedReportHoldsContent = (
  stored: StoredAssessmentReportContent,
  incoming: AssessmentReportContent
): boolean => {
  const answers = parseColumn(stored.answers);
  const reportData = parseColumn(stored.report_data);
  if (answers === undefined || reportData === undefined) return false;
  return (
    stableJson({
      userName: stored.user_name ?? "",
      userEmail: stored.user_email || null,
      title: stored.title ?? "",
      answers,
      reportData,
    }) ===
    stableJson({
      userName: incoming.userName ?? "",
      userEmail: incoming.userEmail || null,
      title: incoming.title ?? "",
      answers: incoming.answers ?? [],
      reportData: incoming.reportData ?? {},
    })
  );
};
