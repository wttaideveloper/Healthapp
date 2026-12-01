"use strict";

// Run with: node --test electron/billing.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const { getAllowedStripeBillingUrl, getAllowedExternalUrl } = require("./security.cjs");
const { handleBillingOpenRequest } = require("./billing.cjs");

// A real Checkout URL ends in a very long "#fid..." fragment.
const LONG_FRAGMENT = "#fid" + "A".repeat(6000);
const CHECKOUT_URL = "https://checkout.stripe.com/c/pay/cs_live_a1B2c3" + LONG_FRAGMENT;
const PORTAL_URL = "https://billing.stripe.com/p/session/live_abc123";

test("a long Stripe Checkout URL (over the generic 4096 limit) is allowed for 'checkout'", () => {
  assert.ok(CHECKOUT_URL.length > 4096);
  assert.equal(getAllowedExternalUrl(CHECKOUT_URL), null, "the generic filter is what refused it");
  assert.equal(getAllowedStripeBillingUrl("checkout", CHECKOUT_URL), CHECKOUT_URL);
});

test("the billing portal URL is allowed only for 'portal', and Checkout only for 'checkout'", () => {
  assert.equal(getAllowedStripeBillingUrl("portal", PORTAL_URL), PORTAL_URL);
  assert.equal(getAllowedStripeBillingUrl("checkout", PORTAL_URL), null);
  assert.equal(getAllowedStripeBillingUrl("portal", CHECKOUT_URL), null);
});

test("anything that is not https on the exact Stripe host is refused", () => {
  const refused = [
    "http://checkout.stripe.com/c/pay/cs_live_x",
    "https://evil.example/c/pay/cs_live_x",
    "https://checkout.stripe.com.evil.example/c/pay/cs_live_x",
    "https://evilcheckout.stripe.com/c/pay/cs_live_x",
    "https://stripe.com/",
    "https://checkout.stripe.com@evil.example/c/pay/cs_live_x",
    "https://user:pass@checkout.stripe.com/c/pay/cs_live_x",
    "https://checkout.stripe.com:8443/c/pay/cs_live_x",
    "javascript:alert(1)",
    "file:///C:/Windows/System32/calc.exe",
    "data:text/html,<script>1</script>",
    "ms-msdt:/id",
    "not a url",
    "",
  ];
  for (const url of refused) {
    assert.equal(getAllowedStripeBillingUrl("checkout", url), null, url);
  }
});

test("bad input types and unknown kinds are refused", () => {
  for (const value of [undefined, null, 42, {}, [], true]) {
    assert.equal(getAllowedStripeBillingUrl("checkout", value), null);
  }
  for (const kind of [undefined, null, "", "other", "__proto__", "constructor", 7]) {
    assert.equal(getAllowedStripeBillingUrl(kind, CHECKOUT_URL), null, String(kind));
  }
});

test("an absurdly long URL is refused", () => {
  assert.equal(getAllowedStripeBillingUrl("checkout", "https://checkout.stripe.com/c/pay/" + "a".repeat(20000)), null);
});

const quiet = () => undefined;

test("the main-process handler opens an allowed Checkout URL once and reports success", async () => {
  const opened = [];
  const result = await handleBillingOpenRequest({
    isTrusted: true,
    request: { kind: "checkout", url: CHECKOUT_URL },
    openExternal: async (url) => { opened.push(url); },
    warn: quiet,
  });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(opened, [CHECKOUT_URL]);
});

test("the handler refuses a sender that is not the app's own page, without opening anything", async () => {
  let called = false;
  const result = await handleBillingOpenRequest({
    isTrusted: false,
    request: { kind: "checkout", url: CHECKOUT_URL },
    openExternal: async () => { called = true; },
    warn: quiet,
  });
  assert.deepEqual(result, { ok: false, code: "unsupported" });
  assert.equal(called, false);
});

test("the handler refuses disallowed URLs and malformed requests without opening anything", async () => {
  let called = false;
  const openExternal = async () => { called = true; };
  for (const request of [
    { kind: "checkout", url: "https://evil.example/" },
    { kind: "checkout", url: "file:///C:/Windows/System32/calc.exe" },
    { kind: "portal", url: CHECKOUT_URL },
    { kind: "shell", url: CHECKOUT_URL },
    { url: CHECKOUT_URL },
    null,
    undefined,
    "https://checkout.stripe.com/",
  ]) {
    const result = await handleBillingOpenRequest({ isTrusted: true, request, openExternal, warn: quiet });
    assert.deepEqual(result, { ok: false, code: "invalid-url" });
  }
  assert.equal(called, false);
});

test("if the system cannot open the browser the handler reports it instead of throwing", async () => {
  const result = await handleBillingOpenRequest({
    isTrusted: true,
    request: { kind: "checkout", url: CHECKOUT_URL },
    openExternal: async () => { throw new Error("no browser"); },
    warn: quiet,
  });
  assert.deepEqual(result, { ok: false, code: "open-failed" });
});

test("a refused URL is never written to the log (a Checkout URL identifies a payment session)", async () => {
  const logged = [];
  await handleBillingOpenRequest({
    isTrusted: true,
    request: { kind: "checkout", url: "https://evil.example/secret-session" },
    openExternal: async () => undefined,
    warn: (...args) => logged.push(args.join(" ")),
  });
  assert.ok(logged.length > 0);
  assert.ok(logged.every((line) => !line.includes("secret-session")));
});
