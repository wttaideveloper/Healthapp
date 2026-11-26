// Run with: node --test src/components/utils/appVersionCompare.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  compareAppVersions,
  evaluateAppVersion,
  isValidAppVersion,
  parseAppVersion,
} from "./appVersionCompare.ts";

test("parses MAJOR.MINOR.PATCH into numbers", () => {
  assert.deepEqual(parseAppVersion("1.0.3"), [1, 0, 3]);
  assert.deepEqual(parseAppVersion("10.20.30"), [10, 20, 30]);
  assert.deepEqual(parseAppVersion(" 2.0.0 "), [2, 0, 0]);
});

test("rejects anything that is not MAJOR.MINOR.PATCH", () => {
  for (const bad of [
    null,
    undefined,
    "",
    "1",
    "1.0",
    "1.0.0.0",
    "v1.0.0",
    "1.0.0-beta",
    "1.0.0+5",
    "01.0.0",
    "1.a.0",
    "1.0.1234567890",
    103,
    {},
  ]) {
    assert.equal(parseAppVersion(bad), null, String(bad));
    assert.equal(isValidAppVersion(bad), false, String(bad));
  }
});

test("compares each part as a number, not as text", () => {
  assert.ok((compareAppVersions("1.0.3", "1.0.2") ?? 0) > 0);
  assert.ok((compareAppVersions("1.1.0", "1.0.9") ?? 0) > 0);
  assert.ok((compareAppVersions("2.0.0", "1.9.9") ?? 0) > 0);
  assert.ok((compareAppVersions("1.0.10", "1.0.9") ?? 0) > 0);
  assert.ok((compareAppVersions("1.2.0", "1.10.0") ?? 0) < 0);
  assert.equal(compareAppVersions("1.0.3", "1.0.3"), 0);
});

test("cannot compare a missing or invalid version (null, never 'equal' or 'older')", () => {
  assert.equal(compareAppVersions(null, "1.0.0"), null);
  assert.equal(compareAppVersions("1.0.0", undefined), null);
  assert.equal(compareAppVersions("1.0", "1.0.0"), null);
});

test("update available when installed is below latest", () => {
  const result = evaluateAppVersion({ currentVersion: "1.0.2", latestVersion: "1.0.3", minimumSupportedVersion: null });
  assert.equal(result.outcome, "update-available");
  assert.equal(result.updateAvailable, true);
  assert.equal(result.mandatoryUpdate, false);
  assert.equal(result.latestVersion, "1.0.3");
});

test("up to date when installed equals or is newer than latest", () => {
  for (const currentVersion of ["1.0.3", "1.0.4", "2.0.0"]) {
    const result = evaluateAppVersion({ currentVersion, latestVersion: "1.0.3", minimumSupportedVersion: "1.0.0" });
    assert.equal(result.outcome, "up-to-date", currentVersion);
    assert.equal(result.updateAvailable, false);
    assert.equal(result.mandatoryUpdate, false);
  }
});

test("update required when installed is below a valid minimum", () => {
  const result = evaluateAppVersion({ currentVersion: "1.0.0", latestVersion: "1.0.3", minimumSupportedVersion: "1.0.2" });
  assert.equal(result.outcome, "update-required");
  assert.equal(result.updateAvailable, true);
  assert.equal(result.mandatoryUpdate, true);
  assert.equal(result.minimumSupportedVersion, "1.0.2");
});

test("at or above the minimum is not mandatory", () => {
  const result = evaluateAppVersion({ currentVersion: "1.0.2", latestVersion: "1.0.3", minimumSupportedVersion: "1.0.2" });
  assert.equal(result.outcome, "update-available");
  assert.equal(result.mandatoryUpdate, false);
});

test("missing or invalid latest version reports nothing, even with a minimum", () => {
  for (const latestVersion of [null, undefined, "", "1.0", "latest"]) {
    const result = evaluateAppVersion({ currentVersion: "1.0.0", latestVersion, minimumSupportedVersion: "1.0.5" });
    assert.equal(result.outcome, "no-update-info", String(latestVersion));
    assert.equal(result.updateAvailable, false);
    assert.equal(result.mandatoryUpdate, false);
    assert.equal(result.latestVersion, null);
    assert.equal(result.minimumSupportedVersion, null);
  }
});

test("an invalid minimum, or one above the latest version, is ignored (never mandatory)", () => {
  for (const minimumSupportedVersion of ["1.0", "abc", "1.0.9"]) {
    const result = evaluateAppVersion({ currentVersion: "1.0.0", latestVersion: "1.0.3", minimumSupportedVersion });
    assert.equal(result.outcome, "update-available", minimumSupportedVersion);
    assert.equal(result.mandatoryUpdate, false);
    assert.equal(result.minimumSupportedVersion, null);
  }
});

test("an unreadable installed version reports nothing", () => {
  for (const currentVersion of [null, "", "1.0", "1.0.0 (34)"]) {
    const result = evaluateAppVersion({ currentVersion, latestVersion: "9.9.9", minimumSupportedVersion: "9.9.9" });
    assert.equal(result.outcome, "invalid-current-version", String(currentVersion));
    assert.equal(result.updateAvailable, false);
    assert.equal(result.mandatoryUpdate, false);
  }
});
