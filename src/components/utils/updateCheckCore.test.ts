// Run with: node --test src/components/utils/updateCheckCore.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAppVersion } from "./appVersionCompare.ts";
import {
  buildUpdateCheckResult,
  getUpdateNoticeKey,
  isAnsweredUpdateCheck,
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
