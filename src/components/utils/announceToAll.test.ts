// Run with: node --test src/components/utils/announceToAll.test.ts
//
// Update announcements for EVERYONE ("announce_to_all"): who sees which popup on each update channel, what a dismissal
// hides and for whom, and that the ordinary ("update_only") behaviour and mandatory enforcement are unchanged. The logic
// is the one the screens use; the last tests read the screens' source, which cannot be rendered under node.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { evaluateAppVersion } from "./appVersionCompare.ts";
import {
  addDismissal,
  buildUpdateCheckResult,
  confirmationFor,
  dismissalRecord,
  dismissalToRemember,
  getNoticeKey,
  getNoticeKind,
  getUpdateNoticeKey,
  isBlockingUpdate,
  parseAppVersionResponse,
  parseDismissals,
  shouldShowUpdateNotice,
  unavailableUpdateCheckResult,
  wasDismissed,
  type UpdateViewer,
} from "./updateCheckCore.ts";
import type { AppVersionPlatform, UpdateCheckResult } from "./updateCheckTypes";

const PLATFORMS: readonly AppVersionPlatform[] = ["ios", "android", "windows-store", "windows-direct", "macos", "web"];
const LINKS: Record<AppVersionPlatform, string | null> = {
  ios: "https://apps.apple.com/in/app/health-age/id6744716742",
  android: "https://play.google.com/store/apps/details?id=com.wtt.healthAge",
  "windows-store": "https://apps.microsoft.com/detail/9P8MFP2CBVL5",
  "windows-direct": "https://downloads.example.com/healthage.exe",
  macos: "https://downloads.example.com/healthage.dmg",
  web: null,
};

const FIRST = "0b7a7c0e-2a0e-4b87-8b53-0a3c3d5b9b11";
const SECOND = "9f1d2c64-5a0b-4a1e-9f6c-1d2e3f4a5b6c";
const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

/** One check: what the server announces, compared with the version installed now. */
const check = (platform: AppVersionPlatform, installed: string, overrides: Record<string, unknown> = {}): UpdateCheckResult => {
  const policy = parseAppVersionResponse(
    {
      platform,
      latestVersion: "1.0.4",
      minimumSupportedVersion: null,
      updateUrl: LINKS[platform],
      releaseNotes: "Faster reports.",
      releasedAt: "2026-12-07T10:00:00.000Z",
      title: "HealthAge 1.0.4",
      updateType: "optional",
      announcementId: FIRST,
      notificationMode: "announce_to_all",
      ...overrides,
    },
    platform
  );
  assert.ok(policy);
  return buildUpdateCheckResult({
    platform,
    currentVersion: installed,
    currentBuild: null,
    policy,
    evaluation: evaluateAppVersion({
      currentVersion: installed,
      latestVersion: policy.latestVersion,
      minimumSupportedVersion: policy.minimumSupportedVersion,
    }),
    checkedAt: 1_000,
  });
};

const updateOnly = { notificationMode: undefined };
const mandatory = { updateType: "mandatory", minimumSupportedVersion: "1.0.2" };
const nothing: ReadonlySet<string> = new Set();

/** Whether a freshly started app (empty session) shows the popup, given what is stored on the device. */
const shownOnLaunch = (result: UpdateCheckResult, dismissals: readonly string[], userId: UpdateViewer = null): boolean =>
  shouldShowUpdateNotice(result, nothing, { dismissals, userId });

/** "Later" / "Got it": what ends up stored, as the app reads it back at the next launch. */
const close = (stored: string | null, result: UpdateCheckResult, userId: string | null): string => {
  const remembered = dismissalToRemember(result);
  const records = parseDismissals(stored);
  return JSON.stringify(remembered ? addDismissal(records, dismissalRecord(remembered.announcementId, remembered.kind, userId)) : records);
};

for (const platform of PLATFORMS) {
  test(`${platform}: an older version is offered the update, the latest and newer ones are shown what's new`, () => {
    const older = check(platform, "1.0.3");
    assert.equal(getNoticeKind(older), "update");
    assert.equal(older.updateAvailable, true);
    assert.equal(shownOnLaunch(older, []), true);
    assert.equal(isBlockingUpdate(older, false), false);

    for (const installed of ["1.0.4", "1.0.5"]) {
      const current = check(platform, installed);
      assert.equal(getNoticeKind(current), "whats-new", installed);
      assert.equal(current.updateAvailable, false, "nothing to download");
      assert.equal(current.mandatoryUpdate, false);
      assert.equal(getUpdateNoticeKey(current), null, "About must not offer an update that does not exist");
      assert.equal(shownOnLaunch(current, []), true);
    }
  });

  test(`${platform}: a version below the mandatory minimum is still held, whatever was dismissed before`, () => {
    const below = check(platform, "1.0.1", mandatory);
    // The web app reloads; every other channel has its link: all of them can be sent to the update.
    assert.equal(isBlockingUpdate(below, false), true);
    assert.equal(dismissalToRemember(below), null, "a required update is never remembered as dismissed");
    const everything = [dismissalRecord(FIRST, "update", null), dismissalRecord(FIRST, "whats-new", null)];
    assert.equal(shownOnLaunch(below, everything), true);

    const supported = check(platform, "1.0.2", mandatory);
    assert.equal(isBlockingUpdate(supported, false), false);
    assert.equal(getNoticeKind(supported), "update");
    assert.equal(getNoticeKind(check(platform, "1.0.4", mandatory)), "whats-new");
  });

  test(`${platform}: update_only is unchanged: nothing for the latest version, and Later is not remembered`, () => {
    assert.equal(getNoticeKind(check(platform, "1.0.4", updateOnly)), null);
    assert.equal(shownOnLaunch(check(platform, "1.0.4", updateOnly), []), false);

    const older = check(platform, "1.0.3", updateOnly);
    assert.equal(older.notificationMode, "update_only");
    assert.equal(dismissalToRemember(older), null);
    assert.equal(getUpdateNoticeKey(older), `${platform}|1.0.4|available`, "the same session key as before");
    // Shown without waiting for stored dismissals or the signed-in session, as it always was.
    assert.equal(shouldShowUpdateNotice(older, nothing), true);
    assert.equal(shownOnLaunch(older, [dismissalRecord(FIRST, "update", null)]), true);
    assert.equal(shouldShowUpdateNotice(older, new Set([getUpdateNoticeKey(older)!])), false, "hidden for this session");
  });
}

test("only an announcement with an id, in exactly this mode, is for everyone", () => {
  for (const overrides of [
    updateOnly,
    { notificationMode: "update_only" },
    { notificationMode: "ANNOUNCE_TO_ALL" },
    { notificationMode: true },
    { announcementId: undefined },
    { announcementId: "x".repeat(65) },
  ]) {
    const result = check("android", "1.0.4", overrides);
    assert.equal(result.notificationMode, "update_only", JSON.stringify(overrides));
    assert.equal(getNoticeKind(result), null);
  }
});

test("Got it stays dismissed on every later launch, until a new announcement is published", () => {
  const current = check("android", "1.0.4");
  const stored = close(null, current, null);
  assert.equal(shownOnLaunch(current, parseDismissals(stored)), false);
  assert.equal(shownOnLaunch(current, parseDismissals(close(stored, current, null))), false);
  assert.equal(shownOnLaunch(check("android", "1.0.4", { announcementId: SECOND }), parseDismissals(stored)), true);
});

test("Later on the update offer is remembered, and what's new is still shown once after updating", () => {
  const older = check("windows-direct", "1.0.3");
  const stored = close(null, older, null);
  assert.equal(shownOnLaunch(older, parseDismissals(stored)), false);

  const updated = check("windows-direct", "1.0.4");
  assert.equal(shownOnLaunch(updated, parseDismissals(stored)), true);
  assert.equal(shownOnLaunch(updated, parseDismissals(close(stored, updated, null))), false);
});

test("a dismissal belongs to the account that made it, and another account is shown the popup once", () => {
  const current = check("web", "1.0.4");
  const byAlice = parseDismissals(close(null, current, ALICE));
  assert.equal(shownOnLaunch(current, byAlice, ALICE), false);
  assert.equal(shownOnLaunch(current, byAlice, BOB), true);
  assert.equal(shownOnLaunch(current, byAlice, null), false, "signing out does not bring it back");

  const byDevice = parseDismissals(close(null, current, null));
  assert.equal(shownOnLaunch(current, byDevice, ALICE), false, "dismissed before signing in");
  assert.equal(shownOnLaunch(current, byDevice, BOB), false);
});

test("nothing is shown before the stored dismissals and the signed-in session are known", () => {
  const current = check("ios", "1.0.4");
  assert.equal(shouldShowUpdateNotice(current, nothing), false);
  assert.equal(shouldShowUpdateNotice(current, nothing, { dismissals: null, userId: null }), false);
  assert.equal(shouldShowUpdateNotice(current, nothing, { dismissals: [], userId: undefined }), false);
  assert.equal(shouldShowUpdateNotice(current, nothing, { dismissals: [], userId: ALICE }), true);
});

test("closing hides the popup for the rest of the session even while it cannot be remembered", () => {
  const current = check("macos", "1.0.4");
  assert.equal(shouldShowUpdateNotice(current, new Set([getNoticeKey(current)!]), { dismissals: [], userId: null }), false);
  // A republished announcement is a new popup in the same session too, offer or what's new.
  for (const installed of ["1.0.3", "1.0.4"]) {
    assert.notEqual(getNoticeKey(check("macos", installed)), getNoticeKey(check("macos", installed, { announcementId: SECOND })), installed);
  }
});

test("a damaged or oversized store is harmless", () => {
  for (const raw of [null, "", "{", "{}", "42", JSON.stringify([1, "", "x".repeat(201)])]) {
    assert.deepEqual(parseDismissals(raw), [], String(raw));
  }
  let records: string[] = [];
  for (let i = 0; i < 150; i += 1) records = addDismissal(records, dismissalRecord(`announcement-${i}`, "update", null));
  assert.equal(records.length, 100);
  assert.equal(wasDismissed(records, "announcement-149", "update", null), true, "the newest are kept");
  assert.equal(wasDismissed(records, "announcement-0", "update", null), false);
});

test("a failed check or no announcement shows nothing", () => {
  const failed = unavailableUpdateCheckResult("network-error", { platform: "android", currentVersion: "1.0.4" }, 1);
  assert.equal(getNoticeKind(failed), null);
  assert.equal(shownOnLaunch(failed, []), false);
  const withdrawn = check("android", "1.0.4", { announcementId: undefined, notificationMode: undefined, latestVersion: null });
  assert.equal(shownOnLaunch(withdrawn, []), false);
});

test("on launch the what's new card replaces the mandatory thank-you, so there are never two messages", () => {
  const current = check("android", "1.0.4", mandatory);
  assert.equal(confirmationFor(current, []), null);
  assert.equal(confirmationFor(current, [], { returnedFromStore: true })?.kind, "latest", "coming back from the store is unchanged");
  assert.equal(confirmationFor(check("android", "1.0.4", { ...mandatory, ...updateOnly }), [])?.kind, "latest", "update_only is unchanged");
});

/* ------------------------------------------------------------------------------------------------- the screens */

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const notice = read("../UpdateNotice.tsx");
const app = read("../../../App.tsx");
const context = read("../../context/updateCheckContext.tsx");

test("what's new has Got it and no way to download; the update offer has Download Update", () => {
  const start = notice.indexOf('if (getNoticeKind(result) === "whats-new")');
  const end = notice.indexOf("\n  const onUpdateNow", start);
  assert.ok(start >= 0 && end > start);
  const whatsNew = notice.slice(start, end);
  assert.match(whatsNew, /t\("appUpdateReleaseNotes"\)/);
  assert.match(whatsNew, /result\.releaseNotes/);
  assert.match(whatsNew, /t\("appUpdateGotIt"\)/);
  assert.doesNotMatch(whatsNew, /appUpdateDownload|appUpdateNow|appUpdateLater|openAppUpdate|onUpdateNow/);
  assert.match(notice, /t\(forEveryone \? "appUpdateDownload" : "appUpdateNow"\)/);
});

test("the popup knows who is signed in, and Later and Got it are what get remembered", () => {
  assert.match(notice, /isHydrated \? \(user\?\.id \?\? null\) : undefined/);
  assert.match(notice, /closeUpdateNotice\(result, userId\)/);
  const provider = app.slice(app.indexOf("<AuthProvider>"), app.indexOf("</AuthProvider>"));
  assert.match(provider, /<UpdateNotice \/>/, "inside AuthProvider");
  assert.match(context, /loadDismissals\(\)/);
  assert.match(context, /saveDismissal\(record\)/);
});

test("the new texts exist in every language", () => {
  const i18n = read("../i18n.ts");
  const bundles = i18n.match(/\n\s+appUpdateNow: /g)!.length;
  assert.equal(i18n.match(/\n\s+appUpdateDownload: "[^"]+"/g)!.length, bundles);
  assert.equal(i18n.match(/\n\s+appUpdateGotIt: "[^"]+"/g)!.length, bundles);
  assert.match(i18n, /appUpdateDownload: "Download Update"/);
  assert.match(i18n, /appUpdateGotIt: "Got it"/);
});
