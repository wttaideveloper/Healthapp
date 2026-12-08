// Run with: node --test src/components/utils/updateCheckCore.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAppVersion } from "./appVersionCompare.ts";
import {
  buildUpdateCheckResult,
  getUpdateNoticeKey,
  isAnsweredUpdateCheck,
  isBlockingUpdate,
  isRetryableUnavailableReason,
  isSafeUpdateUrl,
  parseAppVersionResponse,
  shouldShowUpdateNotice,
  shouldStartUpdateCheck,
  unavailableUpdateCheckResult,
} from "./updateCheckCore.ts";
import type { UpdateCheckResult } from "./updateCheckTypes";

const PLAY_URL = "https://play.google.com/store/apps/details?id=com.wtt.healthAge";

const response = (overrides: Record<string, unknown> = {}) => ({
  platform: "android",
  latestVersion: "1.0.3",
  minimumSupportedVersion: "1.0.0",
  updateUrl: PLAY_URL,
  releaseNotes: "Performance improvements and bug fixes.",
  releasedAt: "2026-11-26T00:00:00.000Z",
  ...overrides,
});

test("accepts the backend response", () => {
  assert.deepEqual(parseAppVersionResponse(response(), "android"), {
    platform: "android",
    latestVersion: "1.0.3",
    minimumSupportedVersion: "1.0.0",
    updateUrl: PLAY_URL,
    releaseNotes: "Performance improvements and bug fixes.",
    releasedAt: "2026-11-26T00:00:00.000Z",
    title: null,
    updateType: null,
    announcementId: null,
    notificationMode: "update_only",
  });
});

test("null and missing fields become null", () => {
  const policy = parseAppVersionResponse(
    { platform: "web", latestVersion: null, minimumSupportedVersion: null, updateUrl: null },
    "web"
  );
  assert.deepEqual(policy, {
    platform: "web",
    latestVersion: null,
    minimumSupportedVersion: null,
    updateUrl: null,
    releaseNotes: null,
    releasedAt: null,
    title: null,
    updateType: null,
    announcementId: null,
    notificationMode: "update_only",
  });
});

test("rejects a response that is not the expected one", () => {
  for (const payload of [null, undefined, "ok", 42, [], {}, response({ platform: "ios" }), response({ latestVersion: 103 })]) {
    assert.equal(parseAppVersionResponse(payload, "android"), null, JSON.stringify(payload));
  }
});

test("drops an update link that is not a plain https URL", () => {
  for (const updateUrl of [
    "http://play.google.com/store",
    "javascript:alert(1)",
    "ms-windows-store://pdp/?productid=9P8MFP2CBVL5",
    "https://user:pass@example.com/",
    "https:// example.com",
    "play.google.com/store",
  ]) {
    assert.equal(parseAppVersionResponse(response({ updateUrl }), "android")?.updateUrl, null, updateUrl);
  }
  assert.equal(
    parseAppVersionResponse(response({ updateUrl: "https://healthage.healthexporesources.com/download/" }), "android")?.updateUrl,
    "https://healthage.healthexporesources.com/download/"
  );
});

test("normalises the release date to UTC and drops an unreadable one", () => {
  assert.equal(
    parseAppVersionResponse(response({ releasedAt: "2026-11-26T05:30:00+05:30" }), "android")?.releasedAt,
    "2026-11-26T00:00:00.000Z"
  );
  assert.equal(parseAppVersionResponse(response({ releasedAt: "soon" }), "android")?.releasedAt, null);
});

test("builds an update-available result from the response and the evaluation", () => {
  const policy = parseAppVersionResponse(response(), "android");
  assert.ok(policy);
  const result = buildUpdateCheckResult({
    platform: "android",
    currentVersion: "1.0.2",
    currentBuild: "11",
    policy,
    evaluation: evaluateAppVersion({
      currentVersion: "1.0.2",
      latestVersion: policy.latestVersion,
      minimumSupportedVersion: policy.minimumSupportedVersion,
    }),
    checkedAt: 1_000,
  });
  assert.deepEqual(result, {
    status: "update-available",
    reason: null,
    platform: "android",
    currentVersion: "1.0.2",
    currentBuild: "11",
    latestVersion: "1.0.3",
    minimumSupportedVersion: "1.0.0",
    updateAvailable: true,
    mandatoryUpdate: false,
    updateUrl: PLAY_URL,
    title: null,
    updateType: null,
    announcementId: null,
    notificationMode: "update_only",
    releaseNotes: "Performance improvements and bug fixes.",
    releasedAt: "2026-11-26T00:00:00.000Z",
    checkedAt: 1_000,
  });
});

test("a backend with no versions configured reports no update", () => {
  const policy = parseAppVersionResponse(response({ latestVersion: null, minimumSupportedVersion: null }), "android");
  assert.ok(policy);
  const result = buildUpdateCheckResult({
    platform: "android",
    currentVersion: "1.0.0",
    currentBuild: null,
    policy,
    evaluation: evaluateAppVersion({ currentVersion: "1.0.0", latestVersion: null, minimumSupportedVersion: null }),
    checkedAt: 1_000,
  });
  assert.equal(result.status, "no-update-info");
  assert.equal(result.updateAvailable, false);
  assert.equal(result.mandatoryUpdate, false);
  assert.equal(isAnsweredUpdateCheck(result), true);
});

test("an unreadable installed version becomes an unavailable result", () => {
  const policy = parseAppVersionResponse(response(), "android");
  assert.ok(policy);
  const result = buildUpdateCheckResult({
    platform: "android",
    currentVersion: "1.0",
    currentBuild: null,
    policy,
    evaluation: evaluateAppVersion({ currentVersion: "1.0", latestVersion: "1.0.3", minimumSupportedVersion: "1.0.2" }),
    checkedAt: 1_000,
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "unknown-installed-version");
  assert.equal(result.updateAvailable, false);
  assert.equal(result.mandatoryUpdate, false);
  assert.equal(result.updateUrl, null);
});

test("unavailable results never report an update", () => {
  const result = unavailableUpdateCheckResult("network-error", { platform: "macos", currentVersion: "1.0.3" }, 5);
  assert.equal(result.status, "unavailable");
  assert.equal(result.updateAvailable, false);
  assert.equal(result.mandatoryUpdate, false);
  assert.equal(result.updateUrl, null);
  assert.equal(isAnsweredUpdateCheck(result), false);
});

test("only connection and server problems are worth retrying", () => {
  for (const reason of ["network-error", "server-error", "invalid-response", "unexpected-error"] as const) {
    assert.equal(isRetryableUnavailableReason(reason), true, reason);
  }
  for (const reason of ["unsupported-platform", "unknown-distribution-channel", "unknown-installed-version", "api-not-configured"] as const) {
    assert.equal(isRetryableUnavailableReason(reason), false, reason);
  }
});

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const timing = { intervalMs: 6 * HOUR, retryIntervalMs: 5 * MINUTE };
const answered = (checkedAt: number) => ({
  ...unavailableUpdateCheckResult("network-error", {}, checkedAt),
  status: "up-to-date" as const,
  reason: null,
});

test("the first check of the session always runs", () => {
  assert.equal(
    shouldStartUpdateCheck({ now: 0, lastAttemptAt: null, lastAnsweredAt: null, lastResult: null, ...timing }),
    true
  );
});

test("after an answer, the next automatic check waits for the interval", () => {
  const base = { lastAttemptAt: 0, lastAnsweredAt: 0, lastResult: answered(0), ...timing };
  assert.equal(shouldStartUpdateCheck({ ...base, now: 1 * HOUR }), false);
  assert.equal(shouldStartUpdateCheck({ ...base, now: 6 * HOUR - 1 }), false);
  assert.equal(shouldStartUpdateCheck({ ...base, now: 6 * HOUR }), true);
});

test("after a failure, the next automatic attempt waits for the retry interval", () => {
  const failed = unavailableUpdateCheckResult("network-error", {}, 0);
  const base = { lastAttemptAt: 0, lastAnsweredAt: null, lastResult: failed, ...timing };
  assert.equal(shouldStartUpdateCheck({ ...base, now: 1 * MINUTE }), false);
  assert.equal(shouldStartUpdateCheck({ ...base, now: 5 * MINUTE }), true);
});

test("an outcome that cannot change this session is not checked again automatically", () => {
  const unknownChannel = unavailableUpdateCheckResult("unknown-distribution-channel", {}, 0);
  assert.equal(
    shouldStartUpdateCheck({ now: 24 * HOUR, lastAttemptAt: 0, lastAnsweredAt: null, lastResult: unknownChannel, ...timing }),
    false
  );
});

test("only plain https update links are safe to open", () => {
  assert.equal(isSafeUpdateUrl(PLAY_URL), true);
  assert.equal(isSafeUpdateUrl("https://apps.microsoft.com/detail/9P8MFP2CBVL5"), true);
  for (const bad of [null, undefined, "", " https://example.com", "http://example.com", "javascript:alert(1)", "https://user:pass@example.com/", 42]) {
    assert.equal(isSafeUpdateUrl(bad), false, String(bad));
  }
});

const updateResult = (overrides: Partial<UpdateCheckResult> = {}): UpdateCheckResult => ({
  ...unavailableUpdateCheckResult("network-error", { platform: "ios", currentVersion: "1.0.1" }, 0),
  status: "update-available" as const,
  reason: null,
  latestVersion: "1.0.3",
  updateAvailable: true,
  updateUrl: "https://apps.apple.com/app/id6744716742",
  ...overrides,
});

test("an update notice exists only for an update answer", () => {
  assert.equal(getUpdateNoticeKey(updateResult()), "ios|1.0.3|available");
  assert.equal(
    getUpdateNoticeKey(updateResult({ status: "update-required", mandatoryUpdate: true })),
    "ios|1.0.3|required"
  );
  assert.equal(getUpdateNoticeKey(null), null);
  assert.equal(getUpdateNoticeKey(unavailableUpdateCheckResult("network-error", { platform: "ios" }, 0)), null);
  assert.equal(getUpdateNoticeKey(answered(0)), null);
  assert.equal(getUpdateNoticeKey(updateResult({ status: "no-update-info" })), null);
  assert.equal(getUpdateNoticeKey(updateResult({ updateAvailable: false })), null);
  assert.equal(getUpdateNoticeKey(updateResult({ latestVersion: null })), null);
});

test("Later hides that notice for the session; a newer or now-required version is a new notice", () => {
  const available = updateResult();
  const dismissed = new Set([getUpdateNoticeKey(available) as string]);

  assert.equal(shouldShowUpdateNotice(available, new Set()), true);
  assert.equal(shouldShowUpdateNotice(available, dismissed), false);
  assert.equal(shouldShowUpdateNotice(updateResult({ latestVersion: "1.0.4" }), dismissed), true);
  assert.equal(
    shouldShowUpdateNotice(updateResult({ status: "update-required", mandatoryUpdate: true }), dismissed),
    true
  );
  assert.equal(shouldShowUpdateNotice(null, new Set()), false);
});

test("a clock that moved backwards does not block checks", () => {
  assert.equal(
    shouldStartUpdateCheck({ now: 0, lastAttemptAt: 10 * HOUR, lastAnsweredAt: 10 * HOUR, lastResult: answered(10 * HOUR), ...timing }),
    true
  );
});

/* ------------------------------------------------------------------ admin announcements (App Updates) */

const announcement = (overrides: Record<string, unknown> = {}) =>
  response({
    title: "HealthAge 1.0.4",
    updateType: "mandatory",
    announcementId: "0b7a7c0e-2a0e-4b87-8b53-0a3c3d5b9b11",
    minimumSupportedVersion: "1.0.3",
    latestVersion: "1.0.4",
    ...overrides,
  });

const evaluated = (current: string, overrides: Record<string, unknown> = {}, platform: "android" | "web" = "android") => {
  const policy = parseAppVersionResponse(announcement({ platform, ...overrides }), platform);
  assert.ok(policy);
  return buildUpdateCheckResult({
    platform,
    currentVersion: current,
    currentBuild: null,
    policy,
    evaluation: evaluateAppVersion({
      currentVersion: current,
      latestVersion: policy.latestVersion,
      minimumSupportedVersion: policy.minimumSupportedVersion,
    }),
    checkedAt: 1_000,
  });
};

test("reads an administrator's announcement: its title and whether it is mandatory", () => {
  const policy = parseAppVersionResponse(announcement(), "android");
  assert.equal(policy?.title, "HealthAge 1.0.4");
  assert.equal(policy?.updateType, "mandatory");
  assert.equal(parseAppVersionResponse(announcement({ updateType: "optional", minimumSupportedVersion: null }), "android")?.updateType, "optional");
});

test("drops an update type of the wrong kind without rejecting the answer or making it mandatory", () => {
  for (const bad of [{ updateType: "forced" }, { updateType: 1 }, { updateType: "MANDATORY" }, { updateType: null }]) {
    const policy = parseAppVersionResponse(announcement(bad), "android");
    assert.ok(policy, JSON.stringify(bad));
    assert.equal(policy.updateType, null, JSON.stringify(bad));
  }
  assert.equal(parseAppVersionResponse(announcement({ title: 42 }), "android")?.title, null, "a title that is not text is dropped, the rest is kept");
  assert.equal(parseAppVersionResponse(announcement({ title: "   " }), "android")?.title, null);
  assert.equal(parseAppVersionResponse(announcement({ title: "x".repeat(500) }), "android")?.title?.length, 200);
});

test("the update link is the one for the asking platform, and only if it is a plain https link", () => {
  const url = "https://apps.apple.com/in/app/health-age/id6744716742";
  assert.equal(parseAppVersionResponse(announcement({ platform: "ios", updateUrl: url }), "ios")?.updateUrl, url);
  assert.equal(parseAppVersionResponse(announcement({ platform: "ios", updateUrl: "javascript:alert(1)" }), "ios")?.updateUrl, null);
  // An answer meant for another platform is not used at all.
  assert.equal(parseAppVersionResponse(announcement({ platform: "ios", updateUrl: url }), "android"), null);
});

test("an installed version below the minimum of a mandatory announcement blocks the app", () => {
  const result = evaluated("1.0.2");
  assert.equal(result.status, "update-required");
  assert.equal(result.mandatoryUpdate, true);
  assert.equal(result.updateType, "mandatory");
  assert.equal(isBlockingUpdate(result, false), true);
});

test("a version at or above the minimum is offered the update, never blocked", () => {
  const atMinimum = evaluated("1.0.3");
  assert.equal(atMinimum.status, "update-available");
  assert.equal(atMinimum.updateAvailable, true);
  assert.equal(isBlockingUpdate(atMinimum, false), false);

  const latest = evaluated("1.0.4");
  assert.equal(latest.updateAvailable, false);
  assert.equal(isBlockingUpdate(latest, false), false);

  // Numbers, not text: 1.0.10 is newer than 1.0.9.
  assert.equal(evaluated("1.0.10", { latestVersion: "1.0.11", minimumSupportedVersion: "1.0.9" }).status, "update-available");
  assert.equal(evaluated("1.0.9", { latestVersion: "1.0.11", minimumSupportedVersion: "1.0.10" }).status, "update-required");
});

test("an optional announcement, or one from the backend's configuration alone, never blocks", () => {
  const optional = evaluated("1.0.0", { updateType: "optional", minimumSupportedVersion: null });
  assert.equal(optional.status, "update-available");
  assert.equal(isBlockingUpdate(optional, false), false);

  // The configuration's own minimum (no announcement): required wording, but still postponable as before.
  const configuration = evaluated("1.0.0", { updateType: undefined, title: undefined });
  assert.equal(configuration.status, "update-required");
  assert.equal(configuration.updateType, null);
  assert.equal(isBlockingUpdate(configuration, false), false);
});

test("nothing blocks unless the latest check was answered", () => {
  const required = evaluated("1.0.0");
  assert.equal(isBlockingUpdate(required, false), true);
  assert.equal(isBlockingUpdate(required, true), false, "a failed check (offline, server error) lifts it");
  assert.equal(isBlockingUpdate(null, false), false);
  assert.equal(isBlockingUpdate(unavailableUpdateCheckResult("network-error", { platform: "android" }, 0), false), false);
});

test("a required update with nowhere to go is not blocking, except on the web where the page reloads", () => {
  assert.equal(isBlockingUpdate(evaluated("1.0.0", { updateUrl: null }), false), false);
  assert.equal(isBlockingUpdate(evaluated("1.0.0", { updateUrl: "http://example.com/app" }), false), false);
  assert.equal(isBlockingUpdate(evaluated("1.0.0", { updateUrl: null }, "web"), false), true);
});

test("a required update is rechecked as often as after a failure, so withdrawing it lifts the block soon", () => {
  const required = evaluated("1.0.0");
  const base = { lastAttemptAt: 0, lastAnsweredAt: 0, lastResult: required, ...timing };
  assert.equal(shouldStartUpdateCheck({ ...base, now: 1 * MINUTE }), false);
  assert.equal(shouldStartUpdateCheck({ ...base, now: 5 * MINUTE }), true);
  // An ordinary answer keeps the long interval.
  const ordinary = { lastAttemptAt: 0, lastAnsweredAt: 0, lastResult: evaluated("1.0.3"), ...timing };
  assert.equal(shouldStartUpdateCheck({ ...ordinary, now: 5 * MINUTE }), false);
  assert.equal(shouldStartUpdateCheck({ ...ordinary, now: 6 * HOUR }), true);
});

test("a withdrawn announcement is simply no longer in the answer: the next check reports no update", () => {
  const withdrawn = parseAppVersionResponse(
    { platform: "android", latestVersion: null, minimumSupportedVersion: null, updateUrl: PLAY_URL, releaseNotes: null, releasedAt: null },
    "android"
  );
  assert.ok(withdrawn);
  const result = buildUpdateCheckResult({
    platform: "android",
    currentVersion: "1.0.0",
    currentBuild: null,
    policy: withdrawn,
    evaluation: evaluateAppVersion({ currentVersion: "1.0.0", latestVersion: null, minimumSupportedVersion: null }),
    checkedAt: 2_000,
  });
  assert.equal(result.status, "no-update-info");
  assert.equal(isBlockingUpdate(result, false), false);
  assert.equal(getUpdateNoticeKey(result), null);
});

test("the same update is one notice for the session, and a different one is shown again (no repeated popups)", () => {
  const required = evaluated("1.0.0");
  const dismissed = new Set([getUpdateNoticeKey(required) as string]);
  assert.equal(shouldShowUpdateNotice(required, dismissed), false);
  assert.equal(shouldShowUpdateNotice(evaluated("1.0.0", { latestVersion: "1.0.5" }), dismissed), true);
});
