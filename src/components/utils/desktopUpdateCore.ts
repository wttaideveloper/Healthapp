// Pure parts of the in-app update on the macOS desktop app: reading the state the main process sends
// (electron/updaterService.cjs) and deciding what to show for it. No React, window or runtime
// imports, so it runs under `node --test`. Run with: node --test src/components/utils/desktopUpdateCore.test.ts

export const DESKTOP_UPDATE_STATUSES = [
  "idle",
  "checking",
  "up-to-date",
  "available",
  "downloading",
  "downloaded",
  "installing",
  "cancelled",
  "error",
] as const;
export type DesktopUpdateStatus = (typeof DESKTOP_UPDATE_STATUSES)[number];

const ERROR_MESSAGE_KEYS = {
  network: "appUpdateErrorNetwork",
  server: "appUpdateErrorServer",
  "invalid-metadata": "appUpdateErrorServer",
  checksum: "appUpdateErrorVerification",
  signature: "appUpdateErrorVerification",
  location: "appUpdateErrorLocation",
  "disk-space": "appUpdateErrorDiskSpace",
  unknown: "appUpdateErrorGeneric",
} as const;
export type DesktopUpdateErrorCode = keyof typeof ERROR_MESSAGE_KEYS;

export type DesktopUpdateStage = "check" | "download" | "install";

export type DesktopUpdateState = {
  status: DesktopUpdateStatus;
  currentVersion: string | null;
  /** The newer version, once one has been found. */
  latestVersion: string | null;
  /** 0-100 while downloading, otherwise null. */
  progressPercent: number | null;
  /** Set only when status is "error". */
  error: { code: DesktopUpdateErrorCode; stage: DesktopUpdateStage } | null;
};

const readString = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** The state from the bridge, or null for anything that is not one. */
export const parseDesktopUpdateState = (value: unknown): DesktopUpdateState | null => {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const status = DESKTOP_UPDATE_STATUSES.find((candidate) => candidate === record.status);
  if (!status) return null;

  let error: DesktopUpdateState["error"] = null;
  if (status === "error") {
    const raw = (record.error ?? {}) as Record<string, unknown>;
    const code = String(raw.code);
    error = {
      code: Object.prototype.hasOwnProperty.call(ERROR_MESSAGE_KEYS, code) ? (code as DesktopUpdateErrorCode) : "unknown",
      stage: raw.stage === "download" || raw.stage === "install" ? raw.stage : "check",
    };
  }

  const percent = record.progressPercent;
  return {
    status,
    currentVersion: readString(record.currentVersion),
    latestVersion: readString(record.latestVersion),
    progressPercent:
      status === "downloading" && typeof percent === "number" && Number.isFinite(percent)
        ? Math.min(100, Math.max(0, Math.floor(percent)))
        : null,
    error,
  };
};

/**
 * Whether there is a newer version the person can act on (or is acting on). Checking, being up to
 * date and a failed *check* are not offers.
 */
export const isDesktopUpdateOffered = (state: DesktopUpdateState | null): state is DesktopUpdateState => {
  if (!state || !state.latestVersion) return false;
  switch (state.status) {
    case "available":
    case "downloading":
    case "downloaded":
    case "installing":
    case "cancelled":
      return true;
    case "error":
      return state.error?.stage !== "check";
    default:
      return false;
  }
};

/** A download or install that has started: the part a required-update screen must show. */
export const isDesktopUpdateUnderWay = (state: DesktopUpdateState | null): state is DesktopUpdateState =>
  isDesktopUpdateOffered(state) && state.status !== "available" && state.status !== "cancelled";

/**
 * Identifies the floating notice, so "Later" hides it for the session. "A version is available" and
 * "it is ready to install" are two notices: postponing the first does not swallow the second.
 */
export const getDesktopNoticeKey = (state: DesktopUpdateState | null): string | null => {
  if (!isDesktopUpdateOffered(state)) return null;
  const ready = state.status === "downloaded" || state.status === "installing";
  return `${state.latestVersion}|${ready ? "ready" : "offer"}`;
};

export const getDesktopUpdateErrorKey = (state: DesktopUpdateState): string =>
  ERROR_MESSAGE_KEYS[state.error?.code ?? "unknown"];

/** What "Retry" does: a failed installation is installed again, anything else is downloaded again. */
export const getDesktopRetryAction = (state: DesktopUpdateState): "download" | "install" =>
  state.error?.stage === "install" && state.error.code !== "signature" ? "install" : "download";
