// Run with: node --test src/components/utils/purchaseAuth.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  PURCHASE_RETURN_TTL_MS,
  PurchaseAuthRequiredError,
  assertPurchaseIdentity,
  clearPurchaseReturn,
  consumePurchaseReturn,
  hasPurchaseIdentity,
  isPurchaseAuthRequiredError,
  rememberPurchaseReturn,
} from "./purchaseAuth.ts";

test("a purchase needs BOTH an access token and a user id", () => {
  assert.equal(hasPurchaseIdentity({ accessToken: "t", userId: "u" }), true);
  assert.equal(hasPurchaseIdentity({ accessToken: "t", userId: null }), false);
  assert.equal(hasPurchaseIdentity({ accessToken: null, userId: "u" }), false);
  assert.equal(hasPurchaseIdentity({ accessToken: "  ", userId: "u" }), false);
  assert.equal(hasPurchaseIdentity({ accessToken: "t", userId: "" }), false);
  assert.equal(hasPurchaseIdentity(undefined), false);
  assert.equal(hasPurchaseIdentity(null), false);
});

test("assertPurchaseIdentity rejects guests and a missing identity argument", () => {
  for (const identity of [undefined, null, {}, { accessToken: "t" }, { userId: "u" }, { accessToken: "", userId: "" }]) {
    assert.throws(() => assertPurchaseIdentity(identity as any), PurchaseAuthRequiredError);
  }
});

test("assertPurchaseIdentity returns the trimmed identity for a signed-in user", () => {
  assert.deepEqual(assertPurchaseIdentity({ accessToken: " token ", userId: " user-1 " }), {
    accessToken: "token",
    userId: "user-1",
  });
});

test("the auth error is recognizable by class and by code", () => {
  assert.equal(isPurchaseAuthRequiredError(new PurchaseAuthRequiredError()), true);
  assert.equal(isPurchaseAuthRequiredError({ code: "PURCHASE_AUTH_REQUIRED" }), true);
  assert.equal(isPurchaseAuthRequiredError(new Error("other")), false);
  assert.equal(isPurchaseAuthRequiredError(null), false);
});

test("the return-to-purchase request is consumed exactly once", () => {
  clearPurchaseReturn();
  assert.equal(consumePurchaseReturn(), false, "nothing requested");
  rememberPurchaseReturn(1_000);
  assert.equal(consumePurchaseReturn(2_000), true);
  assert.equal(consumePurchaseReturn(2_000), false, "already consumed");
});

test("the return-to-purchase request expires", () => {
  rememberPurchaseReturn(0);
  assert.equal(consumePurchaseReturn(PURCHASE_RETURN_TTL_MS + 1), false);
  rememberPurchaseReturn(0);
  assert.equal(consumePurchaseReturn(PURCHASE_RETURN_TTL_MS), true);
});

test("clearing drops a pending return (the guest backed out of sign-in)", () => {
  rememberPurchaseReturn(5);
  clearPurchaseReturn();
  assert.equal(consumePurchaseReturn(6), false);
});
