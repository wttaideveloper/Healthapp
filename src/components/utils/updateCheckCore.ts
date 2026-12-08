// Pure parts of the app update check: validating the backend response, building results, and
// deciding when a check may run. No platform, network or React code (and no runtime imports), so it
// runs under `node --test`. Run with: node --test src/components/utils/updateCheckCore.test.ts
import type {
  AppUpdateType,
  AppVersionEvaluation,
  AppVersionPlatform,
  AppVersionPolicy,
  UpdateCheckResult,
  UpdateCheckUnavailableReason,
} from "./updateCheckTypes";

/** How often a successful check is repeated while the app keeps being brought back to the foreground. */
export const DEFAULT_UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** Minimum gap between two attempts, so a failing or flapping connection is not hammered. */
export const DEFAULT_UPDATE_CHECK_RETRY_INTERVAL_MS = 5 * 60 * 1000;

const MAX_RELEASE_NOTES_LENGTH = 4_000;
const MAX_TITLE_LENGTH = 200;
const MAX_ANNOUNCEMENT_ID_LENGTH = 64;

/**
 * https only, a host, no credentials (user:pass@host looks like one site and is another), no
 * whitespace. A regex rather than `new URL`: React Native's URL does not implement every getter.
 */
const HTTPS_URL_PATTERN = /^https:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/i;

/** True only for a plain https URL with a host, no credentials and no whitespace. */
export const isSafeUpdateUrl = (value: unknown): value is string =>
  typeof value === "string" && HTTPS_URL_PATTERN.test(value);

/** string -> trimmed string or null; null/undefined -> null; anything else -> undefined (invalid). */
const readNullableString = (value: unknown): string | null | undefined => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

/**
 * Validates the body of GET /api/v1/app-version/:platform. Returns null when it is not the expected
 * response (not an object, a different platform, a field of the wrong type), which the caller treats
 * as "unavailable". Individually unusable values are dropped instead: an updateUrl that is not a
 * plain https URL, an unparseable releasedAt. Version strings are checked later by
 * appVersionCompare.ts (an invalid latest version means "no update information").
 */
export const parseAppVersionResponse = (
  payload: unknown,
  platform: AppVersionPlatform
): AppVersionPolicy | null => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;
  if (record.platform !== platform) return null;

  const latestVersion = readNullableString(record.latestVersion);
  const minimumSupportedVersion = readNullableString(record.minimumSupportedVersion);
  const updateUrl = readNullableString(record.updateUrl);
  const releaseNotes = readNullableString(record.releaseNotes);
  const releasedAt = readNullableString(record.releasedAt);
  if (
    latestVersion === undefined ||
    minimumSupportedVersion === undefined ||
    updateUrl === undefined ||
    releaseNotes === undefined ||
    releasedAt === undefined
  ) {
    return null;
  }

  const releasedAtTime = releasedAt === null ? NaN : Date.parse(releasedAt);

  // An announcement's extras. A backend without announcements sends none, and a value of the wrong kind is dropped (the rest of
  // the answer is still good): it is never a reason to reject the answer or to treat the update as mandatory.
  const rawTitle = readNullableString(record.title);
  const rawUpdateType = record.updateType;
  const rawAnnouncementId = readNullableString(record.announcementId);
  const announcementId =
    typeof rawAnnouncementId === "string" && rawAnnouncementId.length <= MAX_ANNOUNCEMENT_ID_LENGTH ? rawAnnouncementId : null;

  return {
    platform,
    latestVersion,
    minimumSupportedVersion,
    updateUrl: isSafeUpdateUrl(updateUrl) ? updateUrl : null,
    releaseNotes: releaseNotes === null ? null : releaseNotes.slice(0, MAX_RELEASE_NOTES_LENGTH),
    releasedAt: Number.isNaN(releasedAtTime) ? null : new Date(releasedAtTime).toISOString(),
    title: typeof rawTitle === "string" ? rawTitle.slice(0, MAX_TITLE_LENGTH) : null,
    updateType: rawUpdateType === "mandatory" || rawUpdateType === "optional" ? (rawUpdateType as AppUpdateType) : null,
    announcementId,
    // "For everyone" needs an id: without one a dismissal could not be remembered and the popup would return forever.
    notificationMode: record.notificationMode === "announce_to_all" && announcementId !== null ? "announce_to_all" : "update_only",
  };
};

/** A result that reports nothing: no update, nothing mandatory, no link. */
export const unavailableUpdateCheckResult = (
  reason: UpdateCheckUnavailableReason,
  details: { platform?: AppVersionPlatform | null; currentVersion?: string | null; currentBuild?: string | null },
  checkedAt: number
): UpdateCheckResult => ({
  status: "unavailable",
  reason,
  platform: details.platform ?? null,
  currentVersion: details.currentVersion ?? null,
  currentBuild: details.currentBuild ?? null,
  latestVersion: null,
  minimumSupportedVersion: null,
  updateAvailable: false,
  mandatoryUpdate: false,
  updateUrl: null,
  title: null,
  updateType: null,
  announcementId: null,
  notificationMode: "update_only",
  releaseNotes: null,
  releasedAt: null,
  checkedAt,
});

/** Combines the validated response with the version evaluation into the result the app sees. */
export const buildUpdateCheckResult = (input: {
  platform: AppVersionPlatform;
  currentVersion: string;
  currentBuild: string | null;
  policy: AppVersionPolicy;
  evaluation: AppVersionEvaluation;
  checkedAt: number;
}): UpdateCheckResult => {
  const { platform, currentVersion, currentBuild, policy, evaluation, checkedAt } = input;

  if (evaluation.outcome === "invalid-current-version") {
    return unavailableUpdateCheckResult(
      "unknown-installed-version",
      { platform, currentVersion, currentBuild },
      checkedAt
    );
  }

  return {
    status: evaluation.outcome,
    reason: null,
    platform,
    currentVersion,
    currentBuild,
    latestVersion: evaluation.latestVersion,
    minimumSupportedVersion: evaluation.minimumSupportedVersion,
    updateAvailable: evaluation.updateAvailable,
    mandatoryUpdate: evaluation.mandatoryUpdate,
    updateUrl: policy.updateUrl,
    title: policy.title,
    updateType: policy.updateType,
    announcementId: policy.announcementId,
    notificationMode: policy.notificationMode,
    releaseNotes: policy.releaseNotes,
    releasedAt: policy.releasedAt,
    checkedAt,
  };
};

/**
 * Where the mobile apps may send a person to update. A plain https link everywhere; on iOS and Android it must also be the
 * official store page (the App Store or Google Play), so a mistyped or foreign link can never become the destination of a
 * mandatory update. The Windows and macOS channels keep any plain https link (a store page or a download page).
 */
const OFFICIAL_STORE_HOSTS: Partial<Record<AppVersionPlatform, readonly string[]>> = {
  ios: ["apps.apple.com", "itunes.apple.com"],
  android: ["play.google.com"],
};

export const isOfficialStoreUrl = (platform: AppVersionPlatform | null, value: unknown): value is string => {
  if (!isSafeUpdateUrl(value)) return false;
  const hosts = platform ? OFFICIAL_STORE_HOSTS[platform] : undefined;
  if (!hosts) return true;
  // The text between https:// and the first / ? or # is the host exactly (isSafeUpdateUrl already refused credentials).
  const authority = /^https:\/\/([^\s/?#@]+)/i.exec(value)?.[1]?.toLowerCase();
  return authority !== undefined && hosts.includes(authority);
};

/** Whether "Update Now" has somewhere acceptable to go: the web app reloads; every other platform needs its link. */
export const hasUsableUpdateLink = (result: Pick<UpdateCheckResult, "platform" | "updateUrl">): boolean =>
  result.platform === "web" || isOfficialStoreUrl(result.platform, result.updateUrl);

/** True for an administrator's announcement that is meant for everyone, up to date or not. */
export const isAnnouncementForEveryone = (
  result: UpdateCheckResult | null
): result is UpdateCheckResult & { announcementId: string } =>
  result !== null && result.notificationMode === "announce_to_all" && result.announcementId !== null;

/**
 * Identifies one UPDATE notice: the same platform, latest version and kind (optional or required). An announcement for
 * everyone adds its id, so a republished announcement is a new notice.
 * null when there is no update: a result that is not an update answer ("unavailable", "up-to-date", "no-update-info").
 */
export const getUpdateNoticeKey = (result: UpdateCheckResult | null): string | null => {
  if (!result || !result.updateAvailable || !result.latestVersion) return null;
  if (result.status !== "update-available" && result.status !== "update-required") return null;
  const key = `${result.platform ?? "unknown"}|${result.latestVersion}|${result.mandatoryUpdate ? "required" : "available"}`;
  return isAnnouncementForEveryone(result) ? `${key}|${result.announcementId}` : key;
};

/* ------------------------------------------------------------------------------------ announcements for everyone */

/** "update": the person is offered the new version. "whats-new": they already have it and are shown the release notes. */
export type UpdateNoticeKind = "update" | "whats-new";

/** Which popup the answer calls for, if any. "whats-new" exists only for an announcement for everyone. */
export const getNoticeKind = (result: UpdateCheckResult | null): UpdateNoticeKind | null => {
  if (getUpdateNoticeKey(result) !== null) return "update";
  // "up-to-date" covers a newer build too (a test build): there is nothing to download either way.
  return isAnnouncementForEveryone(result) && result.status === "up-to-date" ? "whats-new" : null;
};

/** Identifies the popup on screen for this app session, whichever kind it is. null when there is none. */
export const getNoticeKey = (result: UpdateCheckResult | null): string | null => {
  const updateKey = getUpdateNoticeKey(result);
  if (updateKey !== null) return updateKey;
  return getNoticeKind(result) === "whats-new" && result
    ? `${result.platform ?? "unknown"}|whats-new|${result.announcementId}`
    : null;
};

/**
 * What a dismissal of the popup on screen should be remembered as, across launches; null when it must not be remembered:
 *  - "update_only" popups keep their original behaviour (hidden for this app session only);
 *  - a REQUIRED update is never remembered. Where it cannot block (no link, offline) it can be postponed, but it returns.
 */
export const dismissalToRemember = (
  result: UpdateCheckResult | null
): { announcementId: string; kind: UpdateNoticeKind } | null => {
  const kind = getNoticeKind(result);
  if (kind === null || !isAnnouncementForEveryone(result) || result.mandatoryUpdate) return null;
  return { announcementId: result.announcementId, kind };
};

/**
 * Who is looking: an account id, null when signed out, undefined while the app does not know yet (the session is still
 * being restored).
 */
export type UpdateViewer = string | null | undefined;

const SIGNED_OUT_VIEWER = "device";
const MAX_DISMISSALS = 100;
const MAX_DISMISSAL_LENGTH = 200;

const dismissalPrefix = (announcementId: string, kind: UpdateNoticeKind): string => `${announcementId}|${kind}|`;

/** One stored dismissal: which announcement, which popup, and who dismissed it (an account, or the signed-out device). */
export const dismissalRecord = (announcementId: string, kind: UpdateNoticeKind, userId: string | null): string =>
  `${dismissalPrefix(announcementId, kind)}${userId === null ? SIGNED_OUT_VIEWER : `user:${userId}`}`;

/**
 * Whether this viewer has already dismissed that popup on this device.
 *  - Signed in: they dismissed it, or someone did while signed out. Another account has not, and is shown it once.
 *  - Signed out: anyone dismissed it here, so signing out never brings a dismissed popup back.
 * Dismissing the update offer does not dismiss "what's new": after updating, the release notes are shown once.
 */
export const wasDismissed = (
  records: readonly string[],
  announcementId: string,
  kind: UpdateNoticeKind,
  userId: string | null
): boolean => {
  if (userId === null) {
    const prefix = dismissalPrefix(announcementId, kind);
    return records.some((record) => record.startsWith(prefix));
  }
  return records.includes(dismissalRecord(announcementId, kind, userId)) || records.includes(dismissalRecord(announcementId, kind, null));
};

/** The list with `record` added once, keeping the most recent entries. */
export const addDismissal = (records: readonly string[], record: string): string[] =>
  [...records.filter((entry) => entry !== record), record].slice(-MAX_DISMISSALS);

/** The dismissals stored on the device, read defensively: anything unusable is an empty list. */
export const parseDismissals = (raw: string | null): string[] => parseStoredList(raw, MAX_DISMISSAL_LENGTH, MAX_DISMISSALS);

/**
 * Whether the app must stop at the "Update required" screen until it is updated.
 *
 * Only when ALL of these hold:
 *  - the installed version is below the minimum supported version (a version between the minimum and the latest is offered
 *    the update, not forced to take it);
 *  - the answer is an administrator's MANDATORY announcement. The backend's configuration alone (APP_VERSION_*_MINIMUM) keeps
 *    its earlier behavior: a firmer notice that can be postponed;
 *  - the server answered on the latest check. If that check failed (offline, server error) nothing blocks: a person is never
 *    shut out of their health reports because of a connection problem, and the screen lifts as soon as a check says so
 *    (a withdrawn announcement is the usual reason);
 *  - there is somewhere to go: the web app (which reloads) or a plain https link. A required update with nowhere to send the
 *    person would be a dead end, so it stays a postponable notice instead.
 */
export const isBlockingUpdate = (result: UpdateCheckResult | null, lastAttemptFailed: boolean): boolean => {
  if (!result || lastAttemptFailed) return false;
  if (result.status !== "update-required" || !result.mandatoryUpdate || result.updateType !== "mandatory") return false;
  return hasUsableUpdateLink(result);
};

/* ------------------------------------------------------------------------------------ the thank-you */

/**
 * Which friendly confirmation, if any, to show for the answer: "Thank you! You're already using the latest version" or, for
 * a person who updated to a supported version that is not yet the very latest, "Thank you for updating".
 *
 * Only for a MANDATORY announcement that the installed version already satisfies (below the minimum is the blocking screen
 * instead), and never for opening the store: callers pass `returnedFromStore` only after a fresh check on coming back.
 *  - On launch it is shown once per announcement, and only to someone already on the latest version (the wording says so).
 *  - Right after coming back from the store it is shown whenever the requirement is now met.
 */
export type UpdateConfirmation = { kind: "latest" | "supported"; announcementId: string };

export const confirmationFor = (
  result: UpdateCheckResult | null,
  acknowledgedIds: readonly string[],
  options: { returnedFromStore?: boolean } = {}
): UpdateConfirmation | null => {
  if (!result || !isAnsweredUpdateCheck(result)) return null;
  // For an announcement to everyone, the "what's new" card is what greets someone on launch: never a second message.
  if (!options.returnedFromStore && isAnnouncementForEveryone(result)) return null;
  if (result.updateType !== "mandatory" || !result.announcementId || result.minimumSupportedVersion === null) return null;
  if (result.status !== "up-to-date" && result.status !== "update-available") return null;

  const kind = result.status === "up-to-date" ? "latest" : "supported";
  if (options.returnedFromStore) return { kind, announcementId: result.announcementId };
  if (kind !== "latest" || acknowledgedIds.includes(result.announcementId)) return null;
  return { kind, announcementId: result.announcementId };
};

const MAX_ACKNOWLEDGED = 20;

/** A stored JSON list of short texts, or an empty list for anything else. */
function parseStoredList(raw: string | null, maxLength: number, maxEntries: number): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string" && entry.length > 0 && entry.length <= maxLength).slice(-maxEntries);
  } catch {
    return [];
  }
}

/** The ids stored on the device, read defensively: anything that is not a list of short texts is an empty list. */
export const parseAcknowledged = (raw: string | null): string[] => parseStoredList(raw, MAX_ANNOUNCEMENT_ID_LENGTH, MAX_ACKNOWLEDGED);

/** The list with `id` added once, keeping the most recent entries. */
export const addAcknowledged = (ids: readonly string[], id: string): string[] =>
  [...ids.filter((entry) => entry !== id), id].slice(-MAX_ACKNOWLEDGED);

/**
 * Whether the popup should be on screen: there is one to show and it was not dismissed in this app session. A newer
 * version, or the same version becoming required, is a new notice and is shown again.
 *
 * An announcement for everyone is also remembered across launches (`history`). Until the stored dismissals AND the
 * viewer are both known it is not shown, so a dismissed popup never flashes up while the app is still starting.
 */
export const shouldShowUpdateNotice = (
  result: UpdateCheckResult | null,
  dismissedKeys: ReadonlySet<string>,
  history: { dismissals: readonly string[] | null; userId: UpdateViewer } = { dismissals: null, userId: undefined }
): result is UpdateCheckResult => {
  const key = getNoticeKey(result);
  if (key === null || dismissedKeys.has(key)) return false;

  const remembered = dismissalToRemember(result);
  if (remembered === null) return true;
  const { dismissals, userId } = history;
  if (dismissals === null || userId === undefined) return false;
  return !wasDismissed(dismissals, remembered.announcementId, remembered.kind, userId);
};

/** True for a result that carries the server's answer (anything except "unavailable"). */
export const isAnsweredUpdateCheck = (result: UpdateCheckResult | null): result is UpdateCheckResult =>
  result !== null && result.status !== "unavailable";

/**
 * Reasons that can change while the app is running (connection, server). The others (platform,
 * channel, installed version, missing API URL) stay the same until the app is reinstalled or rebuilt,
 * so there is no point checking again for them.
 */
export const isRetryableUnavailableReason = (reason: UpdateCheckUnavailableReason | null): boolean =>
  reason === "network-error" ||
  reason === "server-error" ||
  reason === "invalid-response" ||
  reason === "unexpected-error";

/**
 * Whether an automatic check (startup or foreground) should start now. A manual check bypasses this.
 *  - Nothing tried yet this session                        -> yes
 *  - The last outcome cannot change this session          -> no
 *  - Less than `retryIntervalMs` since the last attempt   -> no
 *  - Less than `intervalMs` since the last answer         -> no
 * A clock that moved backwards counts as "enough time has passed" rather than blocking checks.
 */
export const shouldStartUpdateCheck = (input: {
  now: number;
  lastAttemptAt: number | null;
  lastAnsweredAt: number | null;
  lastResult: UpdateCheckResult | null;
  intervalMs: number;
  retryIntervalMs: number;
}): boolean => {
  const { now, lastAttemptAt, lastAnsweredAt, lastResult, retryIntervalMs } = input;
  // While the app is held at a required update, look again as often as after a failure: lifting the block (the
  // announcement was withdrawn) should not wait for the long interval.
  const intervalMs = lastResult?.mandatoryUpdate && lastAnsweredAt !== null ? Math.min(input.intervalMs, retryIntervalMs) : input.intervalMs;
  if (lastAttemptAt === null) return true;

  if (lastAnsweredAt === null && lastResult !== null && !isRetryableUnavailableReason(lastResult.reason)) {
    return false;
  }

  const sinceAttempt = now - lastAttemptAt;
  if (sinceAttempt >= 0 && sinceAttempt < retryIntervalMs) return false;

  if (lastAnsweredAt !== null) {
    const sinceAnswer = now - lastAnsweredAt;
    if (sinceAnswer >= 0 && sinceAnswer < intervalMs) return false;
  }

  return true;
};
