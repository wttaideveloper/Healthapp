/**
 * Authentication rules for anything that can start or claim a Pro purchase.
 *
 * Why this exists: Pro is stored against a HealthAge account in the backend, and the backend learns
 * about a store purchase ONLY from an authenticated client call (/entitlements/revenuecat/sync;
 * there is no RevenueCat webhook). Purchases used to be allowed without signing in, through an
 * anonymous RevenueCat user: the store charged the person, but nothing was ever sent to the backend,
 * so after they signed in their account had no Pro access. A purchase now needs a signed-in account
 * BEFORE the store (or Stripe) is opened, and this check is repeated inside the purchase services
 * themselves so a screen that forgets the check still cannot start one.
 *
 * Pure TypeScript (no React / React Native imports) so it can be unit tested with `node --test`.
 * The signed-in identity itself still comes from authContext - this module only validates what it is given.
 */

export const PURCHASE_AUTH_REQUIRED = "PURCHASE_AUTH_REQUIRED";

/** Thrown when a purchase, restore or checkout is attempted without a signed-in HealthAge account. */
export class PurchaseAuthRequiredError extends Error {
  readonly code = PURCHASE_AUTH_REQUIRED;

  constructor(message = "Sign in to your HealthAge account before purchasing or restoring Pro.") {
    super(message);
    this.name = "PurchaseAuthRequiredError";
  }
}

export const isPurchaseAuthRequiredError = (error: unknown): error is PurchaseAuthRequiredError =>
  error instanceof PurchaseAuthRequiredError ||
  (typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === PURCHASE_AUTH_REQUIRED);

/** The signed-in account, as authContext exposes it (accessToken + user.id). */
export type PurchaseIdentity = {
  accessToken?: string | null;
  userId?: string | null;
};

export type VerifiedPurchaseIdentity = { accessToken: string; userId: string };

const clean = (value: string | null | undefined): string => (typeof value === "string" ? value.trim() : "");

export const hasPurchaseIdentity = (identity: PurchaseIdentity | null | undefined): boolean =>
  clean(identity?.accessToken).length > 0 && clean(identity?.userId).length > 0;

/**
 * Returns the identity, trimmed, or throws PurchaseAuthRequiredError. Every purchase service calls
 * this first; a missing identity argument is rejected the same way as a signed-out one.
 */
export const assertPurchaseIdentity = (
  identity: PurchaseIdentity | null | undefined
): VerifiedPurchaseIdentity => {
  if (!hasPurchaseIdentity(identity)) {
    throw new PurchaseAuthRequiredError();
  }
  return { accessToken: clean(identity?.accessToken), userId: clean(identity?.userId) };
};

/**
 * Where to go back to after a guest signs in or creates an account to buy Pro. The sign-in screens
 * replace the whole app shell on success, so the app shell consumes this once when it mounts
 * signed-in (DrawerNavigator.tsx). It only returns the user to the Purchase screen: nothing starts
 * a purchase automatically. In memory only, and it expires, so a sign-in started long afterwards
 * for another reason never ends up on the Purchase screen unexpectedly.
 */
export const PURCHASE_RETURN_TTL_MS = 15 * 60 * 1000;

let purchaseReturnRequestedAt: number | null = null;

export const rememberPurchaseReturn = (now: number = Date.now()): void => {
  purchaseReturnRequestedAt = now;
};

export const clearPurchaseReturn = (): void => {
  purchaseReturnRequestedAt = null;
};

/** True once, if a return to the Purchase screen was requested recently; always clears it. */
export const consumePurchaseReturn = (now: number = Date.now()): boolean => {
  const requestedAt = purchaseReturnRequestedAt;
  purchaseReturnRequestedAt = null;
  return requestedAt !== null && now - requestedAt >= 0 && now - requestedAt <= PURCHASE_RETURN_TTL_MS;
};
