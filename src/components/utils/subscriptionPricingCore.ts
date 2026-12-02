// Pure parts of the subscription price the app shows for STRIPE checkout (web, Windows and macOS desktop apps, and the
// non-store Mac build): validating what the backend says, formatting it, and spotting "the price changed" answers.
// No platform, network or React code, so it runs under `node --test`.
// Run with: node --test src/components/utils/subscriptionPricingCore.test.ts
//
// What it is NOT: the price of an Apple or Google in-app purchase. Those are charged at the store's own price and the app
// shows the store's own price string (see getSubscriptionSummaries in purchase.ts). Nothing here touches them.

/** What GET /api/v1/pricing/subscription says, once validated. `displayPrice` is in major units (49, 1, 0.99). */
export type SubscriptionPricing = {
  productId: string;
  billingPeriod: "yearly";
  displayPrice: number;
  currency: string;
  /** True while a temporary price is the one being charged. */
  promotionEnabled: boolean;
};

const MAX_DISPLAY_PRICE = 1_000_000;

/**
 * Validates the body of GET /api/v1/pricing/subscription. Returns null for anything that is not a usable Stripe price
 * (not an object, a missing or non-positive amount, a price that is not yearly, one that belongs to another provider), so
 * the app shows "price unavailable" instead of a made-up number.
 */
export const parseSubscriptionPricing = (payload: unknown): SubscriptionPricing | null => {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const record = payload as Record<string, unknown>;

  const { displayPrice, currency, billingPeriod, billingProvider, promotionEnabled, productId } = record;
  if (typeof displayPrice !== "number" || !Number.isFinite(displayPrice) || displayPrice <= 0 || displayPrice > MAX_DISPLAY_PRICE) {
    return null;
  }
  if (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  if (billingPeriod !== "yearly") return null;
  // Absent means an older backend; anything else than Stripe is not a price this checkout can charge.
  if (billingProvider !== undefined && billingProvider !== "stripe") return null;
  if (promotionEnabled !== undefined && typeof promotionEnabled !== "boolean") return null;

  return {
    productId: typeof productId === "string" && productId.trim() ? productId.trim() : "healthage_pro",
    billingPeriod: "yearly",
    displayPrice,
    currency,
    promotionEnabled: promotionEnabled === true,
  };
};

const SYMBOLS: Record<string, string> = { USD: "$" };

/** "$49", "$1", "$0.99": no decimals for a whole amount, two for anything else. */
export const formatSubscriptionPrice = (pricing: Pick<SubscriptionPricing, "displayPrice" | "currency">): string => {
  const whole = Number.isInteger(pricing.displayPrice);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: pricing.currency,
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(pricing.displayPrice);
  } catch {
    // A runtime without currency formatting.
    const amount = whole ? String(pricing.displayPrice) : pricing.displayPrice.toFixed(2);
    return `${SYMBOLS[pricing.currency] ?? `${pricing.currency} `}${amount}`;
  }
};

/**
 * What the checkout request carries about the price: only the price the person was SHOWN, so the server can tell when it
 * changed since. It never selects what is charged (the server does that), and nothing else about the price is sent.
 */
export const checkoutPriceFields = (pricing: Pick<SubscriptionPricing, "displayPrice"> | null | undefined): { expectedDisplayPrice?: number } =>
  pricing ? { expectedDisplayPrice: pricing.displayPrice } : {};

/**
 * The checkout was refused because the price changed after the screen was drawn (409 PRICE_CHANGED). `updated` is the
 * server's current price when it sent a usable one. null when the error is anything else.
 */
export const readPriceChangedError = (error: unknown): { updated: SubscriptionPricing | null } | null => {
  if (!error || typeof error !== "object") return null;
  const { status, details } = error as { status?: unknown; details?: unknown };
  if (status !== 409 || !details || typeof details !== "object") return null;
  const record = details as Record<string, unknown>;
  if (record.code !== "PRICE_CHANGED") return null;
  return { updated: parseSubscriptionPricing(record.pricing) };
};

/** Why the price is not shown: loading, or unavailable. A price is only ever shown, and a purchase only started, when "ready". */
export type SubscriptionPricingStatus = "idle" | "loading" | "ready" | "error";

/** A purchase at the Stripe price may only start from a price the server has confirmed. */
export const canStartStripePurchase = (status: SubscriptionPricingStatus, pricing: SubscriptionPricing | null): boolean =>
  status === "ready" && pricing !== null;
