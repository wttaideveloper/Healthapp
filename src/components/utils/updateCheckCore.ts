// Pure parts of the app update check: validating the backend response, building results, and
// deciding when a check may run. No platform, network or React code (and no runtime imports), so it
// runs under `node --test`. Run with: node --test src/components/utils/updateCheckCore.test.ts
import type {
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

  return {
    platform,
    latestVersion,
    minimumSupportedVersion,
    updateUrl: isSafeUpdateUrl(updateUrl) ? updateUrl : null,
    releaseNotes: releaseNotes === null ? null : releaseNotes.slice(0, MAX_RELEASE_NOTES_LENGTH),
    releasedAt: Number.isNaN(releasedAtTime) ? null : new Date(releasedAtTime).toISOString(),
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
    releaseNotes: policy.releaseNotes,
    releasedAt: policy.releasedAt,
    checkedAt,
  };
};

/**
 * Identifies one update notice: the same platform, latest version and kind (optional or required).
 * null when there is nothing to show: no update, or a result that is not an update answer
 * ("unavailable", "up-to-date", "no-update-info").
 */
export const getUpdateNoticeKey = (result: UpdateCheckResult | null): string | null => {
  if (!result || !result.updateAvailable || !result.latestVersion) return null;
  if (result.status !== "update-available" && result.status !== "update-required") return null;
  return `${result.platform ?? "unknown"}|${result.latestVersion}|${result.mandatoryUpdate ? "required" : "available"}`;
};

/**
 * Whether the update notice should be on screen: there is an update and this exact notice was not
 * dismissed in this app session. A newer version, or the same version becoming required, is a new
 * notice and is shown again.
 */
export const shouldShowUpdateNotice = (
  result: UpdateCheckResult | null,
  dismissedKeys: ReadonlySet<string>
): result is UpdateCheckResult => {
  const key = getUpdateNoticeKey(result);
  return key !== null && !dismissedKeys.has(key);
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
  const { now, lastAttemptAt, lastAnsweredAt, lastResult, intervalMs, retryIntervalMs } = input;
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
