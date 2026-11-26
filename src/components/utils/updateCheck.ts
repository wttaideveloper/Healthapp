// One app update check: which platform/channel and version this is, what the backend says for it
// (GET /api/v1/app-version/:platform), and how the two compare. Never throws and never blocks
// anything: every failure becomes an "unavailable" result that reports no update.
//
// Timing (startup, foreground, interval, de-duplication) lives in updateCheckCoordinator.ts.
import { ApiError, apiRequest, getApiRoot } from "./api";
import { getInstalledAppInfo } from "./appVersion";
import { evaluateAppVersion, isValidAppVersion } from "./appVersionCompare";
import { buildUpdateCheckResult, parseAppVersionResponse, unavailableUpdateCheckResult } from "./updateCheckCore";
import type { InstalledAppInfo, UpdateCheckResult } from "./updateCheckTypes";

const readInstalledAppInfo = async (): Promise<InstalledAppInfo> => {
  try {
    return await getInstalledAppInfo();
  } catch {
    return { platform: null, version: null, build: null, unavailableReason: "unknown-installed-version" };
  }
};

export const checkForAppUpdate = async (): Promise<UpdateCheckResult> => {
  try {
    const installed = await readInstalledAppInfo();
    const details = {
      platform: installed.platform,
      currentVersion: installed.version,
      currentBuild: installed.build,
    };

    if (installed.unavailableReason || !installed.platform) {
      return unavailableUpdateCheckResult(
        installed.unavailableReason ?? "unknown-distribution-channel",
        details,
        Date.now()
      );
    }
    if (!isValidAppVersion(installed.version)) {
      return unavailableUpdateCheckResult("unknown-installed-version", details, Date.now());
    }
    // apiRequest would log an error for a build without an API URL; there is nothing to ask then.
    if (!getApiRoot()) {
      return unavailableUpdateCheckResult("api-not-configured", details, Date.now());
    }

    let payload: unknown;
    try {
      // Public endpoint: no access token, so a signed-out user is checked the same way and a
      // rejected request can never affect the session.
      payload = await apiRequest<unknown>(`/app-version/${encodeURIComponent(installed.platform)}`);
    } catch (error) {
      const reason = error instanceof ApiError && error.isNetworkError ? "network-error" : "server-error";
      return unavailableUpdateCheckResult(reason, details, Date.now());
    }

    const policy = parseAppVersionResponse(payload, installed.platform);
    if (!policy) {
      return unavailableUpdateCheckResult("invalid-response", details, Date.now());
    }

    return buildUpdateCheckResult({
      platform: installed.platform,
      currentVersion: installed.version.trim(),
      currentBuild: installed.build,
      policy,
      evaluation: evaluateAppVersion({
        currentVersion: installed.version,
        latestVersion: policy.latestVersion,
        minimumSupportedVersion: policy.minimumSupportedVersion,
      }),
      checkedAt: Date.now(),
    });
  } catch (error) {
    console.warn("[UpdateCheck] check failed:", error instanceof Error ? error.message : String(error));
    return unavailableUpdateCheckResult("unexpected-error", {}, Date.now());
  }
};
