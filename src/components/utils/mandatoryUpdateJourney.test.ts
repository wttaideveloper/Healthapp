// Run with: node --test src/components/utils/mandatoryUpdateJourney.test.ts
//
// The mandatory-update behavior, step by step, for iOS and for Android SEPARATELY: what the server announces, what the installed
// binary reports, whether the app is held, what "Update Now" opens, what happens when the person comes back, and when the
// thank-you is shown. Everything here is the real logic the screens use; only the screen itself cannot run under node.
import test from "node:test";
import assert from "node:assert/strict";

import { evaluateAppVersion } from "./appVersionCompare.ts";
import { nativeInstalledInfo } from "./installedAppInfo.ts";
import {
  addAcknowledged,
  buildUpdateCheckResult,
  confirmationFor,
  hasUsableUpdateLink,
  isBlockingUpdate,
  isOfficialStoreUrl,
  parseAcknowledged,
  parseAppVersionResponse,
  unavailableUpdateCheckResult,
} from "./updateCheckCore.ts";
import { afterStoreOpened, idleTracker, onAppStateChange } from "./updateReturnTracker.ts";
import type { AppVersionPlatform, UpdateCheckResult } from "./updateCheckTypes";

const STORE: Record<"ios" | "android", string> = {
  ios: "https://apps.apple.com/in/app/health-age/id6744716742",
  android: "https://play.google.com/store/apps/details?id=com.wtt.healthAge",
};
const ANNOUNCEMENT_ID = "0b7a7c0e-2a0e-4b87-8b53-0a3c3d5b9b11";

/** What GET /api/v1/app-version/:platform answers while a mandatory announcement is published for the platform. */
const announced = (platform: AppVersionPlatform, overrides: Record<string, unknown> = {}) => ({
  platform,
  latestVersion: "1.0.4",
  minimumSupportedVersion: "1.0.3",
  updateUrl: platform === "ios" || platform === "android" ? STORE[platform] : null,
  releaseNotes: "Important fixes.",
  releasedAt: "2026-12-02T10:00:00.000Z",
  title: "HealthAge 1.0.4",
  updateType: "mandatory",
  announcementId: ANNOUNCEMENT_ID,
  ...overrides,
});

/** One check: the server's answer, compared with the version the installed binary reports right now. */
const check = (platform: "ios" | "android", installedVersion: string | null, overrides: Record<string, unknown> = {}): UpdateCheckResult => {
  const installed = nativeInstalledInfo({ os: platform, isMacCatalyst: false, version: installedVersion, build: "34" });
  if (installed.unavailableReason || !installed.platform || !installed.version) {
    return unavailableUpdateCheckResult(installed.unavailableReason ?? "unknown-installed-version", { platform: installed.platform }, 1_000);
  }
  const policy = parseAppVersionResponse(announced(platform, overrides), installed.platform);
  assert.ok(policy, "the announcement is a valid answer");
  return buildUpdateCheckResult({
    platform: installed.platform,
    currentVersion: installed.version,
    currentBuild: installed.build,
    policy,
    evaluation: evaluateAppVersion({
      currentVersion: installed.version,
      latestVersion: policy.latestVersion,
      minimumSupportedVersion: policy.minimumSupportedVersion,
    }),
    checkedAt: 1_000,
  });
};

for (const platform of ["ios", "android"] as const) {
  const storeName = platform === "ios" ? "the App Store" : "Google Play";

  test(`${platform}: below the minimum, the app is held and Update Now leads to ${storeName}`, () => {
    const result = check(platform, "1.0.2");
    assert.equal(result.platform, platform);
    assert.equal(result.status, "update-required");
    assert.equal(isBlockingUpdate(result, false), true);
    assert.equal(result.updateUrl, STORE[platform]);
    assert.equal(hasUsableUpdateLink(result), true);
    assert.equal(isOfficialStoreUrl(platform, result.updateUrl), true);
  });

  test(`${platform}: versions are compared by number, never as text`, () => {
    // As text "1.0.10" < "1.0.9" and "1.0.9" > "1.0.10"; as versions it is the other way round.
    const needs = (installed: string) =>
      isBlockingUpdate(check(platform, installed, { latestVersion: "1.0.12", minimumSupportedVersion: "1.0.10" }), false);
    assert.equal(needs("1.0.9"), true, "1.0.9 is below 1.0.10");
    assert.equal(needs("1.0.10"), false, "1.0.10 meets 1.0.10");
    assert.equal(needs("1.0.11"), false);
    assert.equal(needs("1.1.0"), false, "1.1.0 is above 1.0.10");
    assert.equal(needs("1.0.2"), true);
    assert.equal(isBlockingUpdate(check(platform, "9.0.0", { latestVersion: "10.0.0", minimumSupportedVersion: "10.0.0" }), false), true, "9 < 10");
  });

  test(`${platform}: already on a supported version, the popup does not show`, () => {
    for (const installed of ["1.0.3", "1.0.4", "1.0.5", "2.0.0"]) {
      assert.equal(isBlockingUpdate(check(platform, installed), false), false, installed);
    }
  });

  test(`${platform}: the thank-you is for someone on the latest version, once per announcement`, () => {
    const upToDate = check(platform, "1.0.4");
    assert.deepEqual(confirmationFor(upToDate, []), { kind: "latest", announcementId: ANNOUNCEMENT_ID });
    assert.equal(confirmationFor(upToDate, [ANNOUNCEMENT_ID]), null, "not again once acknowledged");
    assert.equal(confirmationFor(check(platform, "2.0.0"), []) !== null, true, "a newer build counts as the latest");
    // Supported but not the very latest: the wording "latest version" would be untrue, so no thank-you on launch.
    assert.equal(confirmationFor(check(platform, "1.0.3"), []), null);
    // Below the minimum: the blocking screen, never a thank-you.
    assert.equal(confirmationFor(check(platform, "1.0.2"), []), null);
    assert.equal(confirmationFor(check(platform, "1.0.2"), [], { returnedFromStore: true }), null);
  });

  test(`${platform}: tapping Update Now claims nothing; only a fresh check on coming back decides`, () => {
    // 1. Held, below the minimum.
    const before = check(platform, "1.0.2");
    assert.equal(isBlockingUpdate(before, false), true);

    // 2. "Update Now" opens the store. That alone is not an update: nothing is confirmed, the app is still held.
    let tracker = afterStoreOpened();
    assert.equal(confirmationFor(before, [], { returnedFromStore: false }), null);
    assert.equal(isBlockingUpdate(before, false), true);

    // 3. An "active" event before the app was ever left is not a return.
    let step = onAppStateChange(tracker, "active");
    assert.equal(step.verify, false);
    tracker = step.tracker;

    // 4. The app goes to the store and the person comes back.
    tracker = onAppStateChange(tracker, platform === "ios" ? "inactive" : "background").tracker;
    tracker = onAppStateChange(tracker, "background").tracker;
    step = onAppStateChange(tracker, "active");
    assert.equal(step.verify, true, "coming back triggers a fresh check");
    assert.equal(onAppStateChange(step.tracker, "active").verify, false, "once per trip to the store");

    // 5a. Not updated: the installed version is the same, so the same screen stays and Update Now can be tried again.
    const stillOld = check(platform, "1.0.2");
    assert.equal(isBlockingUpdate(stillOld, false), true);
    assert.equal(confirmationFor(stillOld, [], { returnedFromStore: true }), null);

    // 5b. Updated to the latest: now the thank-you, "already using the latest version".
    const updated = check(platform, "1.0.4");
    assert.equal(isBlockingUpdate(updated, false), false);
    assert.deepEqual(confirmationFor(updated, [], { returnedFromStore: true }), { kind: "latest", announcementId: ANNOUNCEMENT_ID });

    // 5c. Updated to a supported version that is not the latest: thanked, with wording that is true.
    const supported = check(platform, "1.0.3");
    assert.equal(isBlockingUpdate(supported, false), false);
    assert.deepEqual(confirmationFor(supported, [], { returnedFromStore: true }), { kind: "supported", announcementId: ANNOUNCEMENT_ID });
  });

  test(`${platform}: a failed check never locks the person out, and says nothing about the update`, () => {
    const failed = unavailableUpdateCheckResult("network-error", { platform, currentVersion: "1.0.2" }, 2_000);
    assert.equal(isBlockingUpdate(failed, true), false);
    assert.equal(confirmationFor(failed, [], { returnedFromStore: true }), null, "no thank-you without an answer");
    // A kept required answer whose latest attempt failed is not blocking either.
    assert.equal(isBlockingUpdate(check(platform, "1.0.2"), true), false);
  });

  test(`${platform}: a link that is not the official store page cannot become the destination`, () => {
    const foreign = platform === "ios" ? STORE.android : STORE.ios;
    for (const bad of [
      foreign,
      "https://example.com/health-age",
      "https://apps.apple.com.evil.example/app/id1",
      "https://play.google.com.evil.example/store",
      "https://user:pw@play.google.com/store",
      "http://play.google.com/store/apps/details?id=x",
      "https://apps.apple.com:8443/app/id1",
      null,
    ]) {
      const result = check(platform, "1.0.2", { updateUrl: bad });
      assert.equal(hasUsableUpdateLink(result), false, String(bad));
      assert.equal(isBlockingUpdate(result, false), false, `${String(bad)}: the app is not held with nowhere to go`);
    }
  });

  test(`${platform}: an answer meant for the other platform is not used`, () => {
    const other: AppVersionPlatform = platform === "ios" ? "android" : "ios";
    assert.equal(parseAppVersionResponse(announced(other), platform), null);
  });
}

test("the installed version is read per platform, from the binary, and never guessed", () => {
  assert.deepEqual(nativeInstalledInfo({ os: "ios", isMacCatalyst: false, version: " 1.0.4 ", build: "34" }), {
    platform: "ios", version: "1.0.4", build: "34", unavailableReason: null,
  });
  assert.deepEqual(nativeInstalledInfo({ os: "android", isMacCatalyst: false, version: "1.0.4", build: 11 }), {
    platform: "android", version: "1.0.4", build: null, unavailableReason: null,
  });
  assert.equal(nativeInstalledInfo({ os: "ios", isMacCatalyst: false, version: null, build: null }).unavailableReason, "unknown-installed-version");
  assert.equal(nativeInstalledInfo({ os: "android", isMacCatalyst: false, version: "  ", build: null }).unavailableReason, "unknown-installed-version");
  assert.equal(nativeInstalledInfo({ os: "ios", isMacCatalyst: true, version: "1.0.4", build: "34" }).unavailableReason, "unknown-distribution-channel");
  assert.equal(nativeInstalledInfo({ os: "web", isMacCatalyst: false, version: "1.0.4", build: null }).unavailableReason, "unsupported-platform");
  // A new binary reports its new version: the same function, a different installed value.
  assert.equal(nativeInstalledInfo({ os: "android", isMacCatalyst: false, version: "1.0.5", build: "12" }).version, "1.0.5");
});

test("iOS and Android only accept their own store's pages", () => {
  assert.equal(isOfficialStoreUrl("ios", STORE.ios), true);
  assert.equal(isOfficialStoreUrl("ios", "https://itunes.apple.com/app/id6744716742"), true);
  assert.equal(isOfficialStoreUrl("ios", STORE.android), false);
  assert.equal(isOfficialStoreUrl("android", STORE.android), true);
  assert.equal(isOfficialStoreUrl("android", STORE.ios), false);
  // The desktop channels keep any plain https link (a Store page or a download page).
  assert.equal(isOfficialStoreUrl("windows-direct", "https://healthage.example.com/download"), true);
  assert.equal(isOfficialStoreUrl("macos", "https://healthage.healthexporesources.com/download/"), true);
  assert.equal(isOfficialStoreUrl("windows-direct", "http://healthage.example.com/download"), false);
});

test("an optional update is never a mandatory screen or a thank-you", () => {
  for (const platform of ["ios", "android"] as const) {
    const optional = check(platform, "1.0.0", { updateType: "optional", minimumSupportedVersion: null });
    assert.equal(optional.status, "update-available");
    assert.equal(isBlockingUpdate(optional, false), false);
    assert.equal(confirmationFor(check(platform, "1.0.4", { updateType: "optional", minimumSupportedVersion: null }), []), null);
  }
});

test("the thank-you needs a real mandatory announcement, not the backend's own configuration", () => {
  const configuration = check("android", "1.0.4", { updateType: undefined, announcementId: undefined, title: undefined });
  assert.equal(configuration.updateType, null);
  assert.equal(confirmationFor(configuration, []), null);
  const noId = check("android", "1.0.4", { announcementId: undefined });
  assert.equal(confirmationFor(noId, []), null, "without an id it could not be remembered, so it is never shown");
});

test("the announcement's id is read defensively", () => {
  assert.equal(parseAppVersionResponse(announced("ios"), "ios")?.announcementId, ANNOUNCEMENT_ID);
  assert.equal(parseAppVersionResponse(announced("ios", { announcementId: 5 }), "ios")?.announcementId, null);
  assert.equal(parseAppVersionResponse(announced("ios", { announcementId: "x".repeat(65) }), "ios")?.announcementId, null);
  assert.equal(parseAppVersionResponse(announced("ios", { announcementId: "  " }), "ios")?.announcementId, null);
});

test("the list of thanked announcements is read defensively and stays short", () => {
  assert.deepEqual(parseAcknowledged(null), []);
  assert.deepEqual(parseAcknowledged("not json"), []);
  assert.deepEqual(parseAcknowledged('{"a":1}'), []);
  assert.deepEqual(parseAcknowledged('["a", 1, null, "", "b"]'), ["a", "b"]);
  assert.deepEqual(addAcknowledged(["a"], "b"), ["a", "b"]);
  assert.deepEqual(addAcknowledged(["a", "b"], "a"), ["b", "a"], "no duplicates");
  const many = Array.from({ length: 30 }, (_, i) => `id-${i}`).reduce<string[]>((ids, id) => addAcknowledged(ids, id), []);
  assert.equal(many.length, 20);
  assert.equal(many.at(-1), "id-29");
});

test("the return tracker ignores everything until the store has been opened, and only fires after the app was left", () => {
  for (const state of ["active", "background", "inactive"]) assert.equal(onAppStateChange(idleTracker, state).verify, false, state);
  const opened = afterStoreOpened();
  assert.equal(onAppStateChange(opened, "active").verify, false);
  const left = onAppStateChange(opened, "inactive").tracker;
  assert.equal(left.left, true);
  assert.equal(onAppStateChange(left, "unknown-state").verify, false);
  assert.equal(onAppStateChange(left, "active").verify, true);
  // Opening the store again after a return starts over.
  assert.equal(onAppStateChange(afterStoreOpened(), "active").verify, false);
});
