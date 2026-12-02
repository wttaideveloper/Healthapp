// Reads the Stripe subscription price from the backend (GET /api/v1/pricing/subscription). The one place the app learns
// this price: every Stripe purchase screen shows what this returns, and none keeps a price of its own.
//
// Public endpoint: no access token, so a signed-out person sees the same price and a rejected request can never affect a
// session. Never cached on this side: each purchase screen asks when it opens (see useSubscriptionPricing).
import { apiRequest, getApiRoot } from "./api";
import { parseSubscriptionPricing, type SubscriptionPricing } from "./subscriptionPricingCore";

const SUBSCRIPTION_PRICING_PATH =
  process.env.EXPO_PUBLIC_SUBSCRIPTION_PRICING_PATH ?? "/pricing/subscription";

export const fetchSubscriptionPricing = async (): Promise<SubscriptionPricing> => {
  // apiRequest would log an error for a build without an API URL; there is nothing to ask then.
  if (!getApiRoot()) {
    throw new Error("Pricing is unavailable: API base URL is not configured.");
  }

  const payload = await apiRequest<unknown>(SUBSCRIPTION_PRICING_PATH, { method: "GET" });
  const pricing = parseSubscriptionPricing(payload);
  if (!pricing) {
    throw new Error("The pricing response was not understood.");
  }
  return pricing;
};
