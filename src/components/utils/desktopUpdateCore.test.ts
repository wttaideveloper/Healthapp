// Run with: node --test src/components/utils/desktopUpdateCore.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getDesktopNoticeKey,
  getDesktopRetryAction,
  getDesktopUpdateErrorKey,
  isDesktopUpdateOffered,
  isDesktopUpdateUnderWay,
  parseDesktopUpdateState,
} from "./desktopUpdateCore.ts";

const state = (status: string, extra: Record<string, unknown> = {}) =>
  parseDesktopUpdateState({ status, currentVersion: "1.0.6", latestVersion: "1.0.7", progressPercent: null, error: null, ...extra })!;

test("anything that is not a state from the app is ignored", () => {
  for (const value of [null, undefined, "available", {}, { status: "ready" }]) {
    assert.equal(parseDesktopUpdateState(value), null);
  }
});

test("progress is a whole percentage, and only while downloading", () => {
  assert.equal(state("downloading", { progressPercent: 41.9 }).progressPercent, 41);
  assert.equal(state("downloading", { progressPercent: 180 }).progressPercent, 100);
  assert.equal(state("downloaded", { progressPercent: 50 }).progressPercent, null);
});

test("an update is on offer from 'available' until the restart, but not for a failed check", () => {
  for (const status of ["available", "downloading", "downloaded", "installing", "cancelled"]) {
    assert.ok(isDesktopUpdateOffered(state(status)), status);
  }
  for (const status of ["idle", "checking", "up-to-date"]) assert.equal(isDesktopUpdateOffered(state(status)), false, status);
  assert.equal(isDesktopUpdateOffered(state("error", { error: { code: "network", stage: "check" } })), false);
  assert.ok(isDesktopUpdateOffered(state("error", { error: { code: "network", stage: "download" } })));
  assert.equal(isDesktopUpdateOffered(state("available", { latestVersion: null })), false);
  assert.equal(isDesktopUpdateOffered(null), false);
});

test("the required-update screen shows progress only once something is happening", () => {
  assert.equal(isDesktopUpdateUnderWay(state("available")), false);
  assert.equal(isDesktopUpdateUnderWay(state("cancelled")), false);
  assert.ok(isDesktopUpdateUnderWay(state("downloading")));
  assert.ok(isDesktopUpdateUnderWay(state("downloaded")));
});

test("postponing the offer does not hide 'ready to install'", () => {
  assert.equal(getDesktopNoticeKey(state("available")), getDesktopNoticeKey(state("downloading")));
  assert.notEqual(getDesktopNoticeKey(state("available")), getDesktopNoticeKey(state("downloaded")));
  assert.equal(getDesktopNoticeKey(state("up-to-date")), null);
});

test("retry repeats the step that failed", () => {
  const failed = (code: string, stage: string) => state("error", { error: { code, stage } });
  assert.equal(getDesktopRetryAction(failed("network", "download")), "download");
  assert.equal(getDesktopRetryAction(failed("unknown", "install")), "install");
  // A package macOS rejected is fetched again, not installed again.
  assert.equal(getDesktopRetryAction(failed("signature", "install")), "download");
});

test("every text the update screens use exists in English", () => {
  const i18n = readFileSync(new URL("../i18n.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../DesktopUpdatePanel.tsx", import.meta.url), "utf8");
  const keys = new Set([...panel.matchAll(/"(appUpdate[A-Za-z]+|retryLabel)"/g)].map((match) => match[1]));
  for (const code of ["network", "server", "invalid-metadata", "checksum", "signature", "location", "disk-space", "unknown", "new-code"]) {
    keys.add(getDesktopUpdateErrorKey(state("error", { error: { code, stage: "download" } })));
  }
  assert.ok(keys.size > 15);
  for (const key of keys) assert.match(i18n, new RegExp(`\\b${key}: "[^"]+"`), key);
});
