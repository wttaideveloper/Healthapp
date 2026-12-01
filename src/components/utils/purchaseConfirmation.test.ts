// Run with: node --test src/components/utils/purchaseConfirmation.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CONFIRMATION_MESSAGE_KEYS,
  CONFIRM_SCHEDULES,
  confirmWithBackend,
  messageKeysFor,
  type ConfirmAction,
  type ConfirmationOutcome,
} from "./purchaseConfirmation.ts";

const entitled = { ok: true, data: { hasAccess: true }, verification: { result: "entitled" } };
const notYet = { ok: true, data: { hasAccess: false }, verification: { result: "no_active_entitlement" } };
const claimRequired = { ok: true, data: { hasAccess: false }, verification: { result: "claim_required" } };

const apiError = (status: number | undefined, extra: Record<string, unknown> = {}) =>
  Object.assign(new Error("api"), { status, ...extra });

/** Plays back answers in order; each is a response or an error to throw. Records the waits. */
const scripted = (answers: Array<unknown>) => {
  const waits: number[] = [];
  let calls = 0;
  return {
    waits,
    get calls() {
      return calls;
    },
    sync: async () => {
      const answer = answers[Math.min(calls, answers.length - 1)];
      calls += 1;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    sleep: async (ms: number) => {
      waits.push(ms);
    },
  };
};

test("Pro is confirmed the moment the backend says so, with no waiting", async () => {
  const script = scripted([entitled]);
  const outcome = await confirmWithBackend({ action: "purchase", sync: script.sync, sleep: script.sleep });
  assert.equal(outcome.kind, "confirmed");
  assert.equal(script.calls, 1);
  assert.deepEqual(script.waits, []);
});

test("after a purchase, 'not yet' is retried until the backend catches up, and announced once", async () => {
  const script = scripted([notYet, notYet, entitled]);
  let announced = 0;
  const outcome = await confirmWithBackend({
    action: "purchase",
    sync: script.sync,
    sleep: script.sleep,
    onWaiting: () => {
      announced += 1;
    },
  });
  assert.equal(outcome.kind, "confirmed");
  assert.equal(script.calls, 3);
  assert.deepEqual(script.waits, CONFIRM_SCHEDULES.purchase.slice(0, 2));
  assert.equal(announced, 1, "the 'confirming' state is shown once, not flickered per attempt");
});

test("a purchase the backend never confirms ends as PENDING, never as a failure", async () => {
  const script = scripted([notYet]);
  const outcome = await confirmWithBackend({ action: "purchase", sync: script.sync, sleep: script.sleep });
  assert.deepEqual(outcome, { kind: "pending" });
  assert.equal(script.calls, CONFIRM_SCHEDULES.purchase.length + 1);
});

test("a backend outage (503) or no network after a purchase is retried and ends as pending, not as an error", async () => {
  for (const failure of [apiError(503), apiError(500), apiError(429), apiError(undefined, { isNetworkError: true }), apiError(undefined, { isTimeout: true })]) {
    const script = scripted([failure]);
    const outcome = await confirmWithBackend({ action: "purchase", sync: script.sync, sleep: script.sleep });
    assert.deepEqual(outcome, { kind: "pending" });
    assert.equal(script.calls, CONFIRM_SCHEDULES.purchase.length + 1);
  }
});

test("the backend recovering mid-way confirms the purchase", async () => {
  const script = scripted([apiError(503), apiError(503), entitled]);
  const outcome = await confirmWithBackend({ action: "purchase", sync: script.sync, sleep: script.sleep });
  assert.equal(outcome.kind, "confirmed");
});

test("a purchase owned by another account stops at once and is never retried or reported as success", async () => {
  const script = scripted([apiError(409)]);
  const outcome = await confirmWithBackend({ action: "restore", sync: script.sync, sleep: script.sleep });
  assert.deepEqual(outcome, { kind: "owned_by_another" });
  assert.equal(script.calls, 1);
});

test("an unclaimed purchase is reported as claim_required, not as Pro", async () => {
  const script = scripted([claimRequired]);
  const outcome = await confirmWithBackend({ action: "status_check", sync: script.sync, sleep: script.sleep });
  assert.equal(outcome.kind, "claim_required");
  assert.equal(script.calls, 1);
});

test("restore: nothing active at RevenueCat is 'no purchase', after one short retry", async () => {
  const script = scripted([notYet]);
  const outcome = await confirmWithBackend({ action: "restore", sync: script.sync, sleep: script.sleep });
  assert.deepEqual(outcome, { kind: "no_purchase" });
  assert.equal(script.calls, 2);
});

test("restore with the backend unreachable is pending, not 'nothing found'", async () => {
  const script = scripted([apiError(503)]);
  const outcome = await confirmWithBackend({ action: "restore", sync: script.sync, sleep: script.sleep });
  assert.deepEqual(outcome, { kind: "pending" });
});

test("a background check asks once and never loops", async () => {
  const script = scripted([notYet]);
  const outcome = await confirmWithBackend({ action: "status_check", sync: script.sync, sleep: script.sleep });
  assert.deepEqual(outcome, { kind: "no_purchase" });
  assert.equal(script.calls, 1);
  assert.deepEqual(script.waits, []);
});

test("a rejected session (401) or a bad request is surfaced, not swallowed as 'pending'", async () => {
  for (const status of [401, 403, 400, 404]) {
    const script = scripted([apiError(status)]);
    await assert.rejects(
      confirmWithBackend({ action: "purchase", sync: script.sync, sleep: script.sleep }),
      (error: any) => error.status === status
    );
    assert.equal(script.calls, 1);
  }
});

test("access granted by the response body alone also counts (older server shape)", async () => {
  const script = scripted([{ ok: true, data: { hasAccess: true } }]);
  const outcome = await confirmWithBackend({ action: "purchase", sync: script.sync, sleep: script.sleep });
  assert.equal(outcome.kind, "confirmed");
});

test("the store's word is never an input: only the backend's answer decides", async () => {
  // The function has no parameter through which an app-side 'isPro' could be passed.
  const script = scripted([notYet]);
  const outcome = await confirmWithBackend({ action: "purchase", sync: script.sync, sleep: script.sleep, schedule: [] });
  assert.deepEqual(outcome, { kind: "pending" });
});

test("a charged purchase is never described as failed, and a pending one always says not to pay again", () => {
  const pending = messageKeysFor("pending", "purchase");
  assert.equal(pending.title, "purchaseCompletedTitle");
  assert.equal(pending.body, "purchaseConfirmPendingDesc");
  for (const action of ["purchase", "restore", "status_check"] as ConfirmAction[]) {
    for (const kind of ["confirmed", "pending", "no_purchase", "claim_required", "owned_by_another"] as ConfirmationOutcome["kind"][]) {
      const keys = messageKeysFor(kind, action);
      assert.ok(keys.title && keys.body);
      // The "subscription failed" / "restore failed" messages are reserved for real errors, never for a confirmation outcome.
      assert.ok(keys.title !== "subscriptionFailed" && keys.title !== "restoreFailed", `${kind}/${action}`);
    }
  }
});

test("every message key the purchase flow can show exists in all 23 language bundles", () => {
  // Only the translation resources: the file also holds a second per-language map (validation messages).
  const i18n = fs
    .readFileSync(path.join(import.meta.dirname, "..", "i18n.ts"), "utf8")
    .split("const validationMessages")[0]!;
  // The 23 languages the app offers. (An extra bundle that is not offered falls back to English.)
  const OFFERED_LANGUAGES = 23;
  const bundles = (i18n.match(/^  [a-z]{2}: \{$/gm) ?? []).length;
  assert.ok(bundles >= OFFERED_LANGUAGES, `found ${bundles} bundles`);
  for (const key of CONFIRMATION_MESSAGE_KEYS) {
    const occurrences = (i18n.match(new RegExp(`^\\s*${key}:`, "gm")) ?? []).length;
    assert.ok(occurrences >= OFFERED_LANGUAGES, `${key} is in ${occurrences} of ${OFFERED_LANGUAGES} offered bundles`);
  }
});

