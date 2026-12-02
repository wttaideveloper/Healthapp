// Run with: node --test src/components/utils/subscriptionPricingCore.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canStartStripePurchase,
  checkoutPriceFields,
  formatSubscriptionPrice,
  parseSubscriptionPricing,
  readPriceChangedError,
} from "./subscriptionPricingCore.ts";

const backend = (overrides: Record<string, unknown> = {}) => ({
  productId: "healthage_pro",
  billingPeriod: "yearly",
  displayPrice: 49,
  currency: "USD",
  promotionEnabled: false,
  billingProvider: "stripe",
  ...overrides,
});

/* ------------------------------------------------------------------------------- what the backend says */

test("reads the regular price: $49 a year, no promotion", () => {
  assert.deepEqual(parseSubscriptionPricing(backend()), {
    productId: "healthage_pro",
    billingPeriod: "yearly",
    displayPrice: 49,
    currency: "USD",
    promotionEnabled: false,
  });
});

test("reads the temporary price: $1 a year, promotion on", () => {
  const pricing = parseSubscriptionPricing(backend({ displayPrice: 1, promotionEnabled: true }));
  assert.equal(pricing?.displayPrice, 1);
  assert.equal(pricing?.promotionEnabled, true);
});

test("reads whatever amount the backend sends, not a fixed one", () => {
  for (const displayPrice of [0.99, 1, 19.5, 49, 59, 99.99]) {
    assert.equal(parseSubscriptionPricing(backend({ displayPrice }))?.displayPrice, displayPrice);
  }
});

test("tolerates extra fields and the optional ones being absent (an older or newer backend)", () => {
  const { billingProvider, promotionEnabled, productId, ...minimal } = backend({ somethingNew: 1 });
  void billingProvider; void promotionEnabled; void productId;
  const pricing = parseSubscriptionPricing(minimal);
  assert.equal(pricing?.displayPrice, 49);
  assert.equal(pricing?.promotionEnabled, false);
  assert.equal(pricing?.productId, "healthage_pro");
});

test("treats anything that is not a usable Stripe price as unavailable, never as a made-up number", () => {
  const bad: unknown[] = [
    null,
    undefined,
    "49",
    49,
    [],
    {},
    backend({ displayPrice: undefined }),
    backend({ displayPrice: "49" }),
    backend({ displayPrice: 0 }),
    backend({ displayPrice: -1 }),
    backend({ displayPrice: Number.NaN }),
    backend({ displayPrice: Number.POSITIVE_INFINITY }),
    backend({ displayPrice: 10_000_000 }),
    backend({ currency: undefined }),
    backend({ currency: "usd" }),
    backend({ currency: "US" }),
    backend({ currency: 1 }),
    backend({ billingPeriod: "monthly" }),
    backend({ billingPeriod: undefined }),
    backend({ billingProvider: "apple" }),
    backend({ promotionEnabled: "yes" }),
  ];
  for (const payload of bad) assert.equal(parseSubscriptionPricing(payload), null, JSON.stringify(payload));
});

/* ------------------------------------------------------------------------------------------ the display */

test("formats the price the way the screens have always shown it", () => {
  assert.equal(formatSubscriptionPrice({ displayPrice: 49, currency: "USD" }), "$49");
  assert.equal(formatSubscriptionPrice({ displayPrice: 1, currency: "USD" }), "$1");
  assert.equal(formatSubscriptionPrice({ displayPrice: 0.99, currency: "USD" }), "$0.99");
  assert.equal(formatSubscriptionPrice({ displayPrice: 49.5, currency: "USD" }), "$49.50");
});

test("the displayed text follows the backend's amount", () => {
  assert.equal(formatSubscriptionPrice(parseSubscriptionPricing(backend({ displayPrice: 49 }))!), "$49");
  assert.equal(formatSubscriptionPrice(parseSubscriptionPricing(backend({ displayPrice: 1, promotionEnabled: true }))!), "$1");
  // switched back
  assert.equal(formatSubscriptionPrice(parseSubscriptionPricing(backend({ displayPrice: 49 }))!), "$49");
});

/* --------------------------------------------------------------------------------- what checkout sends */

test("checkout carries only the price that was shown, so the server can tell when it changed", () => {
  assert.deepEqual(checkoutPriceFields({ displayPrice: 1 }), { expectedDisplayPrice: 1 });
  assert.deepEqual(checkoutPriceFields({ displayPrice: 49 }), { expectedDisplayPrice: 49 });
  assert.deepEqual(checkoutPriceFields(null), {});
  assert.deepEqual(checkoutPriceFields(undefined), {});
});

test("the app never sends a Stripe Price id or an amount to charge", () => {
  const fields = checkoutPriceFields(parseSubscriptionPricing(backend({ displayPrice: 1 })));
  assert.deepEqual(Object.keys(fields), ["expectedDisplayPrice"]);
  assert.equal("priceId" in fields, false);
  assert.equal("amount" in fields, false);
});

test("a purchase may start only from a price the backend has confirmed", () => {
  const pricing = parseSubscriptionPricing(backend());
  assert.equal(canStartStripePurchase("ready", pricing), true);
  assert.equal(canStartStripePurchase("ready", null), false);
  for (const status of ["idle", "loading", "error"] as const) {
    assert.equal(canStartStripePurchase(status, pricing), false, status);
    assert.equal(canStartStripePurchase(status, null), false, status);
  }
});

/* ------------------------------------------------------------------------- "the price changed" answer */

const apiError = (status: number, details: unknown) => Object.assign(new Error("x"), { status, details });

test("recognises a price that changed since the screen was drawn, and takes the new price from it", () => {
  const changed = readPriceChangedError(apiError(409, { code: "PRICE_CHANGED", pricing: backend({ displayPrice: 1, promotionEnabled: true }) }));
  assert.equal(changed?.updated?.displayPrice, 1);
  assert.equal(changed?.updated?.promotionEnabled, true);
});

test("a price-changed answer with an unusable new price still counts as a price change, with nothing to show", () => {
  assert.deepEqual(readPriceChangedError(apiError(409, { code: "PRICE_CHANGED", pricing: { displayPrice: "x" } })), { updated: null });
  assert.deepEqual(readPriceChangedError(apiError(409, { code: "PRICE_CHANGED" })), { updated: null });
});

test("any other error is not mistaken for a price change", () => {
  assert.equal(readPriceChangedError(apiError(409, { code: "ALREADY_SUBSCRIBED" })), null);
  assert.equal(readPriceChangedError(apiError(409, null)), null);
  assert.equal(readPriceChangedError(apiError(400, { code: "PRICE_CHANGED" })), null);
  assert.equal(readPriceChangedError(apiError(503, undefined)), null);
  assert.equal(readPriceChangedError(new Error("network")), null);
  assert.equal(readPriceChangedError(null), null);
  assert.equal(readPriceChangedError("PRICE_CHANGED"), null);
});

/* ---------------------------------------------------------------- the screens use it (source guards) */

// The screens cannot be rendered in a plain node test, so these read their source. They exist so that a hardcoded price,
// or a purchase that does not go through the shared pricing service, cannot be quietly reintroduced.
const source = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const webScreen = source("../../screens/PurchaseScreen.web.tsx");
const nativeScreen = source("../../screens/PurchaseScreen.tsx");
const modal = source("../upgradeModal.tsx");
const purchaseNative = source("./purchase.ts");
const purchaseWeb = source("./purchase.web.ts");
const hook = source("./useSubscriptionPricing.ts");
const fetcher = source("./subscriptionPricing.ts");

test("no purchase screen contains a price of its own", () => {
  for (const [name, text] of [["PurchaseScreen.web", webScreen], ["PurchaseScreen", nativeScreen], ["upgradeModal", modal]] as const) {
    assert.doesNotMatch(text, /\$\s?\d/, `${name}: a literal dollar amount`);
    assert.doesNotMatch(text, /WEB_PLAN_PRICE|FALLBACK_PLAN_PRICE/, `${name}: the old hardcoded price constants`);
    assert.doesNotMatch(text, /(?:price|Price)\s*[:=]\s*["'`]?\$?\d/, `${name}: a numeric price assignment`);
  }
});

test("the web, Windows and macOS screen shows the backend's price and starts checkout only from it", () => {
  assert.match(webScreen, /useSubscriptionPricing\(canPurchase && screenFocused\)/);
  assert.match(webScreen, /formatSubscriptionPrice\(stripePricing\.pricing\)/);
  assert.match(webScreen, /canStartStripePurchase\(stripePricing\.status, stripePricing\.pricing\)/);
  assert.match(webScreen, /startStripeCheckout\(identity, stripePricing\.pricing\)/);
  assert.match(webScreen, /disabled=\{actionLoading \|\| !canSubscribe\}/, "Subscribe stays disabled until the price is confirmed");
  assert.match(webScreen, /readPriceChangedError\(/, "a changed price is shown, not charged unseen");
});

test("the native screen asks for the Stripe price only where Stripe is used, and keeps the store price for store purchases", () => {
  assert.match(nativeScreen, /const paysThroughStripe = Platform\.OS === "web" \|\| !isNativeStorePurchaseEnabled\(\)/);
  assert.match(nativeScreen, /useSubscriptionPricing\(paysThroughStripe && canPurchase && screenFocused\)/);
  // The store price is still the RevenueCat package's own price string...
  assert.match(nativeScreen, /selectedPlan\?\.priceString/);
  // ...and the Apple / Google purchase flow is as it was.
  assert.match(nativeScreen, /getSubscriptionSummaries\(\)/);
  assert.match(nativeScreen, /purchaseSubscription\(packages, selectedPackageIdentifier, identity\)/);
  assert.match(nativeScreen, /getRevenueCatTargetProductIds\(\)/);
  assert.match(nativeScreen, /startStripeCheckout\(identity, stripePricing\.pricing\)/);
  assert.match(nativeScreen, /\(paysThroughStripe && !stripePriceReady\)/, "Subscribe stays disabled until the Stripe price is confirmed");
});

test("the store price is never taken from the backend's Stripe price", () => {
  // In the native screen the Stripe price is used only on the paysThroughStripe branch of planPrice.
  const planPrice = nativeScreen.match(/const planPrice: string \| null = ([\s\S]*?);\n/)?.[1] ?? "";
  assert.match(planPrice, /paysThroughStripe\s*\?[\s\S]*formatSubscriptionPrice\(stripePricing\.pricing!\)[\s\S]*:\s*selectedPlan\?\.priceString \|\| null/);
  const modalPrice = modal.match(/const planPrice: string \| null = ([\s\S]*?);\n/)?.[1] ?? "";
  assert.match(modalPrice, /paysThroughStripe\s*\?[\s\S]*formatSubscriptionPrice\(stripePricing\.pricing\)[\s\S]*:\s*storePlanPrice/);
});

test("the upgrade modal shows the backend's price on Stripe platforms and the store's price otherwise", () => {
  assert.match(modal, /const paysThroughStripe = Platform\.OS === "web" \|\| !isNativeStorePurchaseEnabled\(\)/);
  assert.match(modal, /useSubscriptionPricing\(visible && paysThroughStripe\)/);
  assert.match(modal, /if \(!visible \|\| paysThroughStripe\)/, "the store is queried only where the store sells");
  assert.match(modal, /setStorePlanPrice\(preferred\.priceString\)/);
});

test("checkout requests send the shown price for comparison and no price id or amount", () => {
  for (const [name, text] of [["purchase.ts", purchaseNative], ["purchase.web.ts", purchaseWeb]] as const) {
    assert.match(text, /checkoutPriceFields\(shownPrice\)/, name);
    assert.doesNotMatch(text, /priceId|price_data|unit_amount|STRIPE_PRICE/, `${name}: the app must never choose or send what is charged`);
  }
});

test("the price is fetched fresh from the public endpoint and never saved on the device", () => {
  assert.match(fetcher, /"\/pricing\/subscription"/);
  assert.doesNotMatch(fetcher, /accessToken|Authorization/, "public endpoint: no credentials");
  assert.doesNotMatch(hook + fetcher, /AsyncStorage|localStorage|SecureStore|MMKV/, "no persisted price");
});

test("the hook asks again when a screen opens, when the app comes back, and ignores answers that arrive late", () => {
  assert.match(hook, /AppState\.addEventListener\("change"/);
  assert.match(hook, /navigation\.addListener\("focus"/);
  assert.match(hook, /request !== latestRequest\.current/);
  assert.match(hook, /\[active, load\]/, "loads each time it becomes active");
});
