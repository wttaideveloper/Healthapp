// Pure MAJOR.MINOR.PATCH version comparison for the app update check. No platform, network or
// React code (and no runtime imports), so it runs under `node --test` and can be reused anywhere.
// Run with: node --test src/components/utils/appVersionCompare.test.ts
import type { AppVersionEvaluation } from "./updateCheckTypes";

export type AppVersionParts = readonly [major: number, minor: number, patch: number];

/**
 * Same rule as the backend (Healthapp-Backend src/config/env.ts APP_VERSION_PATTERN): digits only,
 * at most 9 per part, no leading zeros, no pre-release or build suffix.
 */
const APP_VERSION_PATTERN = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

/** The numeric parts of a MAJOR.MINOR.PATCH version, or null for anything else (including null/undefined). */
export const parseAppVersion = (value: unknown): AppVersionParts | null => {
  if (typeof value !== "string") return null;
  const match = APP_VERSION_PATTERN.exec(value.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
};

export const isValidAppVersion = (value: unknown): value is string => parseAppVersion(value) !== null;

/**
 * Negative, zero or positive as `a` is lower than, equal to or higher than `b`, comparing each part
 * as a number (1.1.0 > 1.0.9, 1.0.10 > 1.0.9). Returns null when either value is missing or not
 * MAJOR.MINOR.PATCH, so a caller can never mistake "cannot compare" for "equal" or "older".
 */
export const compareAppVersions = (a: unknown, b: unknown): number | null => {
  const left = parseAppVersion(a);
  const right = parseAppVersion(b);
  if (!left || !right) return null;
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
};

/**
 * Compares the installed version with the backend's latest and minimum supported versions.
 *
 * Fails open: missing or invalid information never produces an update or a mandatory update.
 *  - Installed version unusable                      -> "invalid-current-version"
 *  - Latest version missing or invalid               -> "no-update-info" (the minimum is ignored too)
 *  - Minimum missing, invalid or above the latest    -> ignored (an update to the latest version
 *                                                       could never satisfy it)
 *  - Installed below the (usable) minimum            -> "update-required" (update and mandatory)
 *  - Installed below the latest                      -> "update-available"
 *  - Otherwise (equal or newer, e.g. a test build)   -> "up-to-date"
 */
export const evaluateAppVersion = (input: {
  currentVersion: unknown;
  latestVersion: unknown;
  minimumSupportedVersion: unknown;
}): AppVersionEvaluation => {
  const none = { updateAvailable: false, mandatoryUpdate: false };

  if (!isValidAppVersion(input.currentVersion)) {
    return { outcome: "invalid-current-version", ...none, latestVersion: null, minimumSupportedVersion: null };
  }
  const currentVersion = input.currentVersion.trim();

  if (!isValidAppVersion(input.latestVersion)) {
    return { outcome: "no-update-info", ...none, latestVersion: null, minimumSupportedVersion: null };
  }
  const latestVersion = input.latestVersion.trim();

  const minimumVersion = isValidAppVersion(input.minimumSupportedVersion)
    ? input.minimumSupportedVersion.trim()
    : null;
  const usableMinimum =
    minimumVersion !== null && (compareAppVersions(minimumVersion, latestVersion) ?? 1) <= 0
      ? minimumVersion
      : null;

  if (usableMinimum !== null && (compareAppVersions(currentVersion, usableMinimum) ?? 0) < 0) {
    return {
      outcome: "update-required",
      updateAvailable: true,
      mandatoryUpdate: true,
      latestVersion,
      minimumSupportedVersion: usableMinimum,
    };
  }

  if ((compareAppVersions(currentVersion, latestVersion) ?? 0) < 0) {
    return {
      outcome: "update-available",
      updateAvailable: true,
      mandatoryUpdate: false,
      latestVersion,
      minimumSupportedVersion: usableMinimum,
    };
  }

  return { outcome: "up-to-date", ...none, latestVersion, minimumSupportedVersion: usableMinimum };
};
