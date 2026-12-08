// Types for the app update check. Types only: no runtime code, so the pure modules
// (appVersionCompare.ts, updateCheckCore.ts) can import them and still run under `node --test`.
//
// Backend contract: GET /api/v1/app-version/:platform (Healthapp-Backend src/modules/app-version).

/** Every platform the backend serves, one per build and update channel. */
export type AppVersionPlatform =
  | "android"
  | "ios"
  | "windows-store"
  | "windows-direct"
  | "macos"
  | "web";

/**
 * The backend's answer for one platform, after validation. Every field may be null ("not
 * configured"). Versions are passed through as text; whether they are usable MAJOR.MINOR.PATCH values
 * is decided by appVersionCompare.ts. `updateUrl` is only ever an https URL.
 */
export type AppVersionPolicy = {
  platform: AppVersionPlatform;
  latestVersion: string | null;
  minimumSupportedVersion: string | null;
  updateUrl: string | null;
  releaseNotes: string | null;
  releasedAt: string | null;
  /**
   * Only set while an administrator's announcement is published for this platform (Admin Site -> App Updates). null for an
   * answer from the backend's configuration, and for a backend that predates announcements.
   */
  title: string | null;
  /** "mandatory" or "optional" for an announcement, null otherwise. Only a "mandatory" announcement can block the app. */
  updateType: AppUpdateType | null;
  /** The announcement's id, when there is one. Remembers what a person has already dismissed or been thanked for. */
  announcementId: string | null;
  /** Who the popup is for. Anything but an announcement with an id and "announce_to_all" is "update_only". */
  notificationMode: AppNotificationMode;
};

/** What an administrator chose for an announcement. */
export type AppUpdateType = "optional" | "mandatory";

/**
 * "update_only": only people below the latest version see anything (the original behaviour).
 * "announce_to_all": people already on the latest version also see the release notes, and dismissals are remembered.
 */
export type AppNotificationMode = "update_only" | "announce_to_all";

/** Why no update information could be produced. */
export type UpdateCheckUnavailableReason =
  /** Not Android, iOS, the desktop app or a browser (for example a native desktop runtime). */
  | "unsupported-platform"
  /** The build/update channel cannot be told safely (Mac Catalyst, an unpackaged or older desktop app, ...). */
  | "unknown-distribution-channel"
  /** The installed version could not be read or is not MAJOR.MINOR.PATCH. */
  | "unknown-installed-version"
  /** EXPO_PUBLIC_API_BASE_URL is not set in this build. */
  | "api-not-configured"
  /** No answer: offline, timed out, DNS, ... */
  | "network-error"
  /** The server answered with an error status (404 before the endpoint is deployed, 429, 5xx, ...). */
  | "server-error"
  /** The server answered 2xx with something that is not the expected response. */
  | "invalid-response"
  /** A bug in the check itself; never thrown to the app. */
  | "unexpected-error";

/** What this installed copy of the app is, as far as it can tell. */
export type InstalledAppInfo = {
  /** null when the platform or the distribution channel cannot be determined safely. */
  platform: AppVersionPlatform | null;
  /** The installed binary's user-facing version (for example "1.0.3"), or null when unknown. */
  version: string | null;
  /** Build number (Android versionCode / iOS CFBundleVersion) when the platform has one. Informational only. */
  build: string | null;
  /** Set when the update check cannot run for this install. */
  unavailableReason: UpdateCheckUnavailableReason | null;
};

/** Result of comparing the installed version with the backend's versions (appVersionCompare.ts). */
export type AppVersionEvaluation = {
  outcome: "update-required" | "update-available" | "up-to-date" | "no-update-info" | "invalid-current-version";
  updateAvailable: boolean;
  mandatoryUpdate: boolean;
  /** The latest version when it is a valid MAJOR.MINOR.PATCH value, otherwise null. */
  latestVersion: string | null;
  /** The minimum version when it is valid and not above the latest version, otherwise null (ignored). */
  minimumSupportedVersion: string | null;
};

export type UpdateCheckStatus =
  /** Installed version is below the minimum supported version (implies updateAvailable). */
  | "update-required"
  /** A newer version is available. */
  | "update-available"
  /** Installed version is the latest (or newer). */
  | "up-to-date"
  /** The backend has no usable latest version for this platform: nothing to report. */
  | "no-update-info"
  /** The check could not be completed; see `reason`. Never means "update needed". */
  | "unavailable";

/** The structured result made available to the app (and to the update UI in a later phase). */
export type UpdateCheckResult = {
  status: UpdateCheckStatus;
  /** Set only when status is "unavailable". */
  reason: UpdateCheckUnavailableReason | null;
  platform: AppVersionPlatform | null;
  currentVersion: string | null;
  currentBuild: string | null;
  latestVersion: string | null;
  minimumSupportedVersion: string | null;
  updateAvailable: boolean;
  mandatoryUpdate: boolean;
  /** https link to the store or download page for this platform, or null. */
  updateUrl: string | null;
  /** The administrator's title for this update, when there is one. */
  title: string | null;
  /** Set when the answer is an administrator's announcement. */
  updateType: AppUpdateType | null;
  announcementId: string | null;
  notificationMode: AppNotificationMode;
  releaseNotes: string | null;
  /** ISO 8601 UTC date-time, or null. */
  releasedAt: string | null;
  /** When this result was produced (ms since epoch). */
  checkedAt: number;
};

/** What the coordinator exposes to React (updateCheckContext.tsx). */
export type UpdateCheckSnapshot = {
  /**
   * The latest answer the server gave this session. When a later check fails (offline, server error)
   * this stays the earlier answer and `lastAttemptFailed` is true. null before the first check ends.
   */
  result: UpdateCheckResult | null;
  isChecking: boolean;
  /** The most recent check did not produce an answer from the server. */
  lastAttemptFailed: boolean;
};

export type UpdateCheckTrigger = "startup" | "foreground" | "manual";
