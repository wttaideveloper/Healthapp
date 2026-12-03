// Run with: node --test src/components/mandatoryUpdateGate.test.ts
//
// The update screens cannot be rendered in a plain node test, so these read their source. They keep the rules that matter
// from being quietly lost: a mandatory update cannot be dismissed, opening the store is never treated as an update, the app
// checks again when the person returns, a failed check never locks anyone out, and every way of opening an update goes
// through the one link check. (mandatoryUpdateJourney.test.ts runs the same rules, step by step, for iOS and Android.)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const gate = read("./MandatoryUpdateGate.tsx");
const notice = read("./UpdateNotice.tsx");
const app = read("../../App.tsx");
const context = read("../context/updateCheckContext.tsx");
const actions = read("./utils/appUpdateActions.ts");
const about = read("./AppUpdateSection.tsx");
const installed = read("./utils/appVersion.ts");
const i18n = read("./i18n.ts");

/** The body of `const <name> = ... => { ... };` up to the next top-level handler, for checking what a handler does and does not do. */
const handler = (name: string): string => {
  const start = gate.indexOf(`const ${name} = `);
  assert.ok(start >= 0, `${name} exists`);
  const next = gate.indexOf("\n  const ", start + 10);
  return gate.slice(start, next === -1 ? undefined : next);
};

test("the 'Update required' screen cannot be dismissed", () => {
  assert.doesNotMatch(gate, /dismissUpdateNotice/, "no dismiss path");
  assert.doesNotMatch(gate, /appUpdateLater/, "no Later button");
  assert.match(gate, /onRequestClose=\{view === "blocking" \? \(\) => undefined/, "the Android back button does nothing while it is required");
  assert.match(gate, /<Modal\s+visible\b/, "a full-screen modal that is visible whenever it renders");
  assert.match(gate, /accessibilityViewIsModal/);
});

test("Update Now opens the official store page, and Check again asks the server", () => {
  assert.match(handler("onUpdateNow"), /openAppUpdate\(held, t\)/);
  assert.match(gate, /t\("appUpdateNow"\)/);
  assert.match(gate, /t\("appUpdateCheckAgain"\)/);
  assert.match(handler("onTryAgain"), /checkNow\(\)/);
  assert.match(actions, /isOfficialStoreUrl\(result\?\.platform \?\? null, url\)/, "only the official store link is ever opened on iOS and Android");
  assert.match(actions, /Linking\.openURL\(url\)/);
});

test("opening the store is never treated as a successful update", () => {
  const updateNow = handler("onUpdateNow");
  assert.doesNotMatch(updateNow, /setConfirmation|setHeld\(null\)|acknowledge/, "Update Now confirms nothing and releases nothing");
  assert.match(updateNow, /afterStoreOpened\(\)/, "it only starts waiting for the person to come back");
  assert.match(actions, /NOT a sign that\s+\* the app was updated/);
});

test("when the person comes back, the server is asked again and the installed version is read again", () => {
  assert.match(gate, /AppState\.addEventListener\("change"/);
  assert.match(gate, /onAppStateChange\(trackerRef\.current, next\)/);
  assert.match(gate, /if \(verify\) \{\s*void verifyAfterStore\(\)/);
  // The recheck is a manual one: it ignores the usual interval, so it really runs.
  assert.match(handler("verifyAfterStore"), /await checkNow\(\)/);
  // A person who updated some other way is also checked on coming back, not only after "Update Now".
  assert.match(gate, /next === "active" && heldRef\.current\) \{\s*void checkNow\(\)/);
  // The installed version comes from the binary on every check (never cached).
  assert.match(installed, /nativeApplicationVersion/);
  assert.match(installed, /Read from the installed binary on every call, never cached/);
});

test("after coming back: satisfied -> thank-you; still outdated -> the same screen, with a note and Update Now to retry", () => {
  const verify = handler("verifyAfterStore");
  assert.match(verify, /isBlockingUpdate\(snapshot\.result, false\)\) \{\s*setStillOutdated\(true\)/);
  assert.match(verify, /confirmationFor\(snapshot\.result, acknowledgedRef\.current \?\? \[\], \{ returnedFromStore: true \}\)/);
  assert.match(gate, /t\("appUpdateStillOutdated"\)/);
  assert.match(handler("onUpdateNow"), /setStillOutdated\(false\)/, "trying again clears the note");
});

test("a failed check offers Retry and Continue, and never leaves the person locked out", () => {
  assert.match(gate, /if \(lastAttemptFailed\) \{[\s\S]{0,200}setCheckFailed\(true\)/);
  assert.match(gate, /view === "failed" \? "appUpdateCheckFailedMessage"/);
  assert.match(gate, /t\("retryLabel"\)/);
  assert.match(handler("onContinueAnyway"), /setHeld\(null\)/);
  assert.match(gate, /onRequestClose=\{view === "blocking" \? \(\) => undefined : view === "failed" \? onContinueAnyway : onContinue\}/);
});

test("the thank-you is a friendly screen with Continue, remembered once per announcement", () => {
  assert.match(gate, /t\(confirmation\.kind === "latest" \? "appUpdateThanksLatest" : "appUpdateThanksSupported"\)/);
  assert.match(gate, /t\("appUpdateContinue"\)/);
  assert.match(handler("onContinue"), /acknowledgeAnnouncement\(announcementId\)/);
  assert.match(i18n, /appUpdateThanksLatest: "Thank you! You're already using the latest version of HealthAge\."/);
  assert.match(i18n, /appUpdateContinue: "Continue"/);
});

test("it shows only for the blocking case, never for a failed check on its own", () => {
  assert.match(gate, /isBlockingUpdate\(result, lastAttemptFailed\)/);
  assert.match(gate, /view === null\) return null/);
});

test("the ordinary notice steps aside for the full-screen one, so there is never a second popup", () => {
  assert.match(notice, /isBlockingUpdate\(result, lastAttemptFailed\)\) return null/);
  assert.match(notice, /result\.title \?\? t\(/, "the administrator's title is the heading");
  assert.equal(app.split("<UpdateNotice />").length - 1, 1, "one notice for the whole app");
  assert.equal(app.split("<MandatoryUpdateGate />").length - 1, 1, "one required-update screen for the whole app");
  assert.match(app, /import MandatoryUpdateGate from/);
});

test("optional updates are unchanged: still the card with Later, once per session", () => {
  assert.match(notice, /appUpdateLater/);
  assert.match(notice, /dismissUpdateNotice\(result\)/);
  assert.doesNotMatch(gate, /updateType === "optional"/, "the gate never handles optional updates");
});

test("the app checks at launch and whenever it returns to the foreground, without waiting for the check", () => {
  assert.match(context, /requestUpdateCheck\("startup"/);
  assert.match(context, /AppState\.addEventListener\("change"/);
  assert.match(context, /nextState === "active"[\s\S]{0,80}requestUpdateCheck\("foreground"/);
  assert.match(context, /renders its children straight away/, "the check never delays the app");
});

test("a person can check by hand from About", () => {
  assert.match(about, /checkNow\(\)/);
  assert.match(about, /appUpdateCheckButton/);
});

test("there is one update API and one management system: the screens only read the existing endpoint", () => {
  const check = read("./utils/updateCheck.ts");
  assert.match(check, /\/app-version\/\$\{encodeURIComponent\(installed\.platform\)\}/);
  for (const text of [gate, read("./utils/updateConfirmationStorage.ts"), read("./utils/updateReturnTracker.ts")]) {
    assert.doesNotMatch(text, /apiRequest|fetch\(/, "no second endpoint");
  }
});

test("the update screens carry no link of their own", () => {
  for (const [name, text] of [["gate", gate], ["notice", notice], ["about", about]] as const) {
    assert.doesNotMatch(text, /https?:\/\//, `${name}: no hardcoded address`);
  }
});

test("the English wording exists", () => {
  for (const key of [
    "appUpdateBlockingMessage",
    "appUpdateCheckAgain",
    "appUpdateThanksLatest",
    "appUpdateThanksSupported",
    "appUpdateContinue",
    "appUpdateVerifying",
    "appUpdateStillOutdated",
    "appUpdateCheckFailedMessage",
  ]) {
    assert.match(i18n, new RegExp(`${key}: "[^"]+"`), key);
  }
});
