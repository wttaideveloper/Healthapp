import AsyncStorage from "@react-native-async-storage/async-storage";
import { Linking, Platform } from "react-native";
import type { CustomerInfo, PurchasesPackage } from "react-native-purchases";
import { apiRequest, getApiRoot } from "./api";
import { isSubscriptionCacheForAccount } from "./reportSyncPolicy";
import { isMacCatalyst } from "./platform";
import {
  PurchaseAuthRequiredError,
  assertPurchaseIdentity,
  type PurchaseIdentity,
} from "./purchaseAuth";
import { confirmWithBackend, type ConfirmAction, type ConfirmationOutcome } from "./purchaseConfirmation";
import { checkoutPriceFields, type SubscriptionPricing } from "./subscriptionPricingCore";

export type { PurchaseIdentity } from "./purchaseAuth";
export type { ConfirmationOutcome } from "./purchaseConfirmation";

const SUB_STATUS_STORAGE_KEY = "sub_status";
const ENTITLEMENT_STATUS_PATH =
  process.env.EXPO_PUBLIC_ENTITLEMENT_STATUS_PATH ?? "/entitlements/me";
const STRIPE_CHECKOUT_PATH =
  process.env.EXPO_PUBLIC_STRIPE_CHECKOUT_PATH ?? "/stripe/checkout";
const STRIPE_PORTAL_PATH =
  process.env.EXPO_PUBLIC_STRIPE_PORTAL_PATH ?? "/stripe/portal";
const REVENUECAT_SYNC_PATH =
  (
    process.env.EXPO_PUBLIC_ENTITLEMENT_REVENUECAT_SYNC_PATH ??
    process.env.EXPO_PUBLIC_REVENUECAT_SYNC_PATH ??
    "/entitlements/revenuecat/sync"
  ).trim();

const REVENUECAT_IOS_API_KEY =
  (process.env.EXPO_PUBLIC_REVENUECAT_IOS_API_KEY ?? "").trim();
const REVENUECAT_ANDROID_API_KEY =
  (process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY ?? "").trim();
const REVENUECAT_ENTITLEMENT_ID =
  (process.env.EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID ?? "").trim();
const REVENUECAT_OFFERING_ID =
  (process.env.EXPO_PUBLIC_REVENUECAT_OFFERING_ID ?? "").trim();
const REVENUECAT_PACKAGE_ID =
  (process.env.EXPO_PUBLIC_REVENUECAT_PACKAGE_ID ?? "").trim();
const REVENUECAT_PRODUCT_IDS = (process.env.EXPO_PUBLIC_REVENUECAT_PRODUCT_IDS ?? "")
  .split(",")
  .map((value: string) => value.trim())
  .filter(Boolean);
// Mac App Store builds MUST use StoreKit via RevenueCat ("iap").
// Stripe is only for non-store / direct Mac Catalyst distribution when explicitly set.
const MAC_CATALYST_BILLING_MODE = (
  process.env.EXPO_PUBLIC_MAC_CATALYST_BILLING_MODE ?? "iap"
).trim().toLowerCase();
const NATIVE_RETURN_SCHEME = (
  process.env.EXPO_PUBLIC_NATIVE_RETURN_SCHEME ?? "com.wtt.healthAge"
).trim();
const MAC_STRIPE_SUCCESS_URL = (
  process.env.EXPO_PUBLIC_MAC_STRIPE_SUCCESS_URL ?? "https://health-age.vercel.app/success?checkout=success&source=macapp"
).trim();
const MAC_STRIPE_CANCEL_URL = (
  process.env.EXPO_PUBLIC_MAC_STRIPE_CANCEL_URL ?? "https://health-age.vercel.app/cancel?checkout=cancel&source=macapp"
).trim();
const MAC_STRIPE_PORTAL_RETURN_URL = (
  process.env.EXPO_PUBLIC_MAC_STRIPE_PORTAL_RETURN_URL ?? "https://health-age.vercel.app/purchase?portal=return&source=macapp"
).trim();

type RevenueCatRuntimeConfig = {
  iosApiKey: string;
  androidApiKey: string;
  entitlementId: string;
  offeringId: string;
  packageId: string;
  productIds: string[];
  syncPath: string;
};

type RevenueCatSyncAction = "purchase" | "restore" | "status_check";

type PurchasesModule = {
  configure: (args: { apiKey: string }) => void;
  getOfferings: () => Promise<any>;
  getCustomerInfo: () => Promise<CustomerInfo>;
  purchasePackage: (pkg: PurchasesPackage) => Promise<{ customerInfo: CustomerInfo }>;
  restorePurchases: () => Promise<CustomerInfo>;
  logIn?: (appUserId: string) => Promise<{ customerInfo: CustomerInfo; created: boolean }>;
  logOut?: () => Promise<CustomerInfo>;
  isAnonymous?: () => Promise<boolean>;
  getAppUserID?: () => Promise<string>;
};

export type SubscriptionStatus = {
  isValid: boolean;
  autoRenewing: boolean;
  expiryDate: Date | null;
  source?: "workspace" | "individual_iap" | "individual_stripe" | null;
  provider?: "workspace" | "revenuecat" | "stripe" | null;
  providerStatus?: string | null;
  workspace?: {
    id: string;
    name: string;
    role: "owner" | "admin" | "member";
    memberStatus: "invited" | "active" | "revoked";
    plan: string | null;
    seatLimit: number | null;
    subscriptionStatus: string | null;
  } | null;
  individual?: Record<string, unknown> | null;
};

export type RevenueCatPackageSummary = {
  identifier: string;
  packageType: string;
  productIdentifier: string;
  title: string;
  description: string;
  priceString: string;
  billingPeriod: string;
};

export const USER_FACING_SUBSCRIPTION_ERROR =
  "Unable to load subscriptions. Please try again.";

export const logStoreError = (context: string, error: unknown): void => {
  const message =
    error instanceof Error ? error.message : String(error ?? "Unknown store error");
  console.warn(`[RevenueCat:${context}]`, message);
};

export const toUserFacingStoreError = (error: unknown): string => {
  logStoreError("ui", error);
  return USER_FACING_SUBSCRIPTION_ERROR;
};

const getRevenueCatConfig = (): RevenueCatRuntimeConfig => ({
  iosApiKey: REVENUECAT_IOS_API_KEY,
  androidApiKey: REVENUECAT_ANDROID_API_KEY,
  entitlementId: REVENUECAT_ENTITLEMENT_ID,
  offeringId: REVENUECAT_OFFERING_ID,
  packageId: REVENUECAT_PACKAGE_ID,
  productIds: REVENUECAT_PRODUCT_IDS,
  syncPath: REVENUECAT_SYNC_PATH,
});

export const getRevenueCatTargetProductIds = (): string[] =>
  getRevenueCatConfig().productIds;

/**
 * Stripe on native is Mac Catalyst only, and only when billing mode is explicitly "stripe".
 * Default / "iap" / any other value uses RevenueCat (StoreKit) — required for Mac App Store.
 */
const shouldUseStripeOnNative = (): boolean =>
  isMacCatalyst() && MAC_CATALYST_BILLING_MODE === "stripe";

/**
 * Mac App Store builds (Catalyst + IAP mode) must gate Pro on StoreKit/RevenueCat.
 * Workspace and Stripe hasAccess must not unlock paid features on that platform.
 * iPhone/iPad, Android, web, and non-store Mac (mode=stripe) are unchanged.
 */
export const mustUseAppStoreIapForPro = (): boolean =>
  isMacCatalyst() && !shouldUseStripeOnNative();

export const isNativeStorePurchaseEnabled = (): boolean =>
  Platform.OS !== "web" && !shouldUseStripeOnNative();

const assertStripeAllowedOnCurrentPlatform = (): void => {
  if (Platform.OS === "web") {
    return;
  }

  if (isNativeStorePurchaseEnabled()) {
    throw new Error(
      "Stripe checkout is not available in App Store builds. Use In-App Purchase via RevenueCat."
    );
  }

  if (!shouldUseStripeOnNative()) {
    throw new Error(
      "Stripe checkout is disabled on this platform. Set EXPO_PUBLIC_MAC_CATALYST_BILLING_MODE=stripe only for non-store Mac builds."
    );
  }
};

const getNativeBillingReturnUrls = (): { successUrl: string; cancelUrl: string; returnUrl: string } => {
  // Only used when shouldUseStripeOnNative() is true (explicit Mac Catalyst stripe mode).
  if (isMacCatalyst() && MAC_CATALYST_BILLING_MODE === "stripe") {
    return {
      successUrl: MAC_STRIPE_SUCCESS_URL,
      cancelUrl: MAC_STRIPE_CANCEL_URL,
      returnUrl: MAC_STRIPE_PORTAL_RETURN_URL,
    };
  }

  const encodedSuccess = encodeURIComponent("success");
  const encodedCancel = encodeURIComponent("cancel");
  return {
    successUrl: `${NATIVE_RETURN_SCHEME}://purchase?checkout=${encodedSuccess}`,
    cancelUrl: `${NATIVE_RETURN_SCHEME}://purchase?checkout=${encodedCancel}`,
    returnUrl: `${NATIVE_RETURN_SCHEME}://purchase?portal=return`,
  };
};

const getApiKeyForPlatform = (config: RevenueCatRuntimeConfig): string => {
  if (Platform.OS === "ios") return config.iosApiKey;
  if (Platform.OS === "android") return config.androidApiKey;
  return "";
};

export const getRevenueCatConfigurationError = (): string | null => {
  if (Platform.OS === "web") {
    return null;
  }

  const config = getRevenueCatConfig();

  if (!config.entitlementId) {
    return "Missing EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID.";
  }
  if (!config.offeringId) {
    return "Missing EXPO_PUBLIC_REVENUECAT_OFFERING_ID.";
  }
  if (!config.packageId) {
    return "Missing EXPO_PUBLIC_REVENUECAT_PACKAGE_ID.";
  }

  const apiKey = getApiKeyForPlatform(config);
  if (!apiKey) {
    const keyName = Platform.OS === "ios"
      ? "EXPO_PUBLIC_REVENUECAT_IOS_API_KEY"
      : "EXPO_PUBLIC_REVENUECAT_ANDROID_API_KEY";
    return `Missing ${keyName}.`;
  }

  return null;
};

const normalizeBackendStatus = (payload: unknown): SubscriptionStatus | null => {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const rawSource = payload as Record<string, unknown>;
  const nested =
    rawSource.data && typeof rawSource.data === "object"
      ? (rawSource.data as Record<string, unknown>)
      : null;
  const target = nested ?? rawSource;

  const isValidRaw =
    target.hasAccess ??
    target.isSubscribed ??
    target.isValid ??
    target.subscribed ??
    target.premium;

  const expiryRaw =
    target.expiresAt ??
    target.expiryDate ??
    target.expirationDate;

  const entitlementSource =
    target.source === "workspace" ||
    target.source === "individual_iap" ||
    target.source === "individual_stripe"
      ? target.source
      : null;
  const workspace =
    target.workspace && typeof target.workspace === "object"
      ? (target.workspace as SubscriptionStatus["workspace"])
      : null;
  const individual =
    target.individual && typeof target.individual === "object"
      ? (target.individual as Record<string, unknown>)
      : null;

  const provider =
    entitlementSource === "workspace"
      ? "workspace"
      : entitlementSource === "individual_iap"
        ? "revenuecat"
        : entitlementSource === "individual_stripe"
          ? "stripe"
          : null;

  return {
    isValid: Boolean(isValidRaw),
    autoRenewing: Boolean(target.autoRenewing ?? target.willRenew ?? false),
    expiryDate: typeof expiryRaw === "string" ? new Date(expiryRaw) : null,
    source: entitlementSource,
    provider,
    providerStatus: typeof target.providerStatus === "string" ? target.providerStatus : null,
    workspace,
    individual,
  };
};

const cacheSubscriptionStatus = async (status: SubscriptionStatus, accountId?: string | null): Promise<void> => {
  await AsyncStorage.setItem(SUB_STATUS_STORAGE_KEY, JSON.stringify({ ...status, accountId: accountId ?? null }));
};

let configuredRevenueCat = false;

const getPurchases = (): PurchasesModule | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require("react-native-purchases");
    return (mod?.default ?? mod) as PurchasesModule;
  } catch {
    return null;
  }
};

const getBillingPeriodLabel = (pkg: PurchasesPackage): string => {
  const storeProduct = (pkg as any)?.storeProduct ?? {};
  const period = storeProduct.subscriptionPeriod;

  if (typeof period === "string" && period) {
    return period;
  }

  if (period && typeof period === "object") {
    const units = Number((period as any).numberOfUnits ?? 1);
    const unitRaw = String((period as any).unit ?? "").toLowerCase();
    const unit = unitRaw || "period";
    return `${units} ${unit}${units > 1 ? "s" : ""}`;
  }

  const packageType = String((pkg as any)?.packageType ?? "").toUpperCase();
  if (packageType === "ANNUAL") return "1 year";
  if (packageType === "MONTHLY") return "1 month";
  if (packageType === "WEEKLY") return "1 week";

  return "";
};

const getPriceString = (storeProduct: any): string => {
  const direct =
    storeProduct?.priceString ??
    storeProduct?.formattedPrice ??
    storeProduct?.priceStringIOS ??
    "";

  if (typeof direct === "string" && direct.trim()) {
    return direct.trim();
  }

  const priceRaw = storeProduct?.price;
  const priceNumber =
    typeof priceRaw === "number"
      ? priceRaw
      : typeof priceRaw === "string"
        ? Number(priceRaw)
        : NaN;
  const currencyCode =
    typeof storeProduct?.currencyCode === "string" && storeProduct.currencyCode.trim()
      ? storeProduct.currencyCode.trim()
      : "";

  if (!Number.isNaN(priceNumber)) {
    return currencyCode ? `${currencyCode} ${priceNumber}` : `${priceNumber}`;
  }

  return "";
};

const getPackageSummary = (pkg: PurchasesPackage): RevenueCatPackageSummary => {
  const storeProduct = (pkg as any)?.storeProduct ?? {};
  return {
    identifier: String((pkg as any)?.identifier ?? ""),
    packageType: String((pkg as any)?.packageType ?? ""),
    productIdentifier: String(storeProduct?.identifier ?? ""),
    title: String(storeProduct?.title ?? ""),
    description: String(storeProduct?.description ?? ""),
    priceString: getPriceString(storeProduct),
    billingPeriod: getBillingPeriodLabel(pkg),
  };
};

const getPackageProductIdentifiers = (pkg: PurchasesPackage): string[] => {
  const storeProduct = (pkg as any)?.storeProduct ?? {};
  return [
    storeProduct?.identifier,
    storeProduct?.productIdentifier,
    storeProduct?.productId,
    (pkg as any)?.productIdentifier,
    (pkg as any)?.productId,
  ]
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
};

const packageMatchesConfiguredProduct = (
  pkg: PurchasesPackage,
  productIds: string[]
): boolean => {
  if (!productIds.length) {
    return false;
  }

  const configured = new Set(productIds.map((value) => value.trim()).filter(Boolean));
  return getPackageProductIdentifiers(pkg).some((identifier) =>
    Array.from(configured).some(
      (productId) => identifier === productId || identifier.startsWith(`${productId}:`)
    )
  );
};

const statusFromCustomerInfo = (
  info: CustomerInfo | null,
  entitlementId: string
): SubscriptionStatus | null => {
  if (!info || !entitlementId) return null;

  const entitlement = (info as any)?.entitlements?.active?.[entitlementId];
  const activeSubscriptions = Array.isArray((info as any)?.activeSubscriptions)
    ? ((info as any).activeSubscriptions as unknown[])
    : [];

  if (!entitlement && activeSubscriptions.length > 0) {
    const entitlementKeys = Object.keys((info as any)?.entitlements?.active ?? {});
    console.warn(
      `RevenueCat active subscriptions found but entitlement '${entitlementId}' is not active. Active entitlements: ${entitlementKeys.join(", ") || "none"}`
    );
  }

  const expiryRaw =
    entitlement?.expirationDate ??
    entitlement?.expiresDate ??
    entitlement?.expiresDateMillis ??
    (info as any)?.latestExpirationDate ??
    null;

  const expiryDate =
    typeof expiryRaw === "string"
      ? new Date(expiryRaw)
      : typeof expiryRaw === "number"
        ? new Date(expiryRaw)
        : null;
  const autoRenewing = Boolean(entitlement?.willRenew ?? entitlement?.isActive ?? activeSubscriptions.length > 0);

  return {
    isValid: Boolean(entitlement) || activeSubscriptions.length > 0,
    autoRenewing,
    expiryDate,
    source: "individual_iap",
    provider: "revenuecat",
    providerStatus: Boolean(entitlement) || activeSubscriptions.length > 0 ? "active" : null,
    workspace: null,
    individual: null,
  };
};

export const isPurchaseCancelledError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { userCancelled?: boolean; code?: string };
  return (
    candidate.userCancelled === true ||
    candidate.code === "PURCHASE_CANCELLED" ||
    candidate.code === "1"
  );
};

const purchaseErrorCodes = (error: unknown): { code: string; readable: string } => {
  const candidate = (error ?? {}) as { code?: unknown; userInfo?: { readableErrorCode?: unknown } };
  return {
    code: String(candidate.code ?? ""),
    readable: String(candidate.userInfo?.readableErrorCode ?? ""),
  };
};

/**
 * The store accepted the order but payment is not final yet (Ask to Buy approval, a bank or carrier that settles later).
 * The person has not been refused: nothing has failed, and access follows once the store completes it.
 */
export const isPurchasePendingError = (error: unknown): boolean => {
  const { code, readable } = purchaseErrorCodes(error);
  return code === "20" || readable === "PAYMENT_PENDING_ERROR" || code === "PAYMENT_PENDING_ERROR";
};

/** This store account already owns the subscription. Buying again would charge twice; confirming it is the right move. */
export const isPurchaseAlreadyOwnedError = (error: unknown): boolean => {
  const { code, readable } = purchaseErrorCodes(error);
  return code === "6" || readable === "PRODUCT_ALREADY_PURCHASED_ERROR" || code === "PRODUCT_ALREADY_PURCHASED_ERROR";
};

export const initIAP = async (): Promise<void> => {
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) {
    return;
  }

  const Purchases = getPurchases();
  if (!Purchases) {
    logStoreError("init", "RevenueCat native module is unavailable in this build.");
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  const configError = getRevenueCatConfigurationError();
  if (configError) {
    logStoreError("init", configError);
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  if (configuredRevenueCat) {
    return;
  }

  const config = getRevenueCatConfig();
  const apiKey = getApiKeyForPlatform(config);

  try {
    Purchases.configure({ apiKey });
    configuredRevenueCat = true;
  } catch (error) {
    logStoreError("configure", error);
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }
};

export const verifySubscriptionStatusRevenueCat = async (): Promise<SubscriptionStatus | null> => {
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) return null;

  const configError = getRevenueCatConfigurationError();
  if (configError) {
    console.warn(`RevenueCat status check skipped: ${configError}`);
    return null;
  }

  await initIAP();
  const Purchases = getPurchases();
  if (!Purchases) return null;

  try {
    const info = await Purchases.getCustomerInfo();
    const config = getRevenueCatConfig();
    return statusFromCustomerInfo(info, config.entitlementId);
  } catch (error) {
    console.warn("RevenueCat status check failed:", error);
    return null;
  }
};

export const syncRevenueCatUser = async (appUserId?: string | null): Promise<void> => {
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) return;

  const configError = getRevenueCatConfigurationError();
  if (configError) {
    return;
  }

  await initIAP();
  const Purchases = getPurchases();
  if (!Purchases) return;

  try {
    if (appUserId?.trim()) {
      await Purchases.logIn?.(appUserId.trim());
      return;
    }

    // Signing out of an already-anonymous RevenueCat user is a no-op that the
    // SDK logs as "Called logOut but the current user is anonymous." Skip it so
    // the warning does not appear on every sign-out or anonymous app start.
    const alreadyAnonymous = await Purchases.isAnonymous?.();
    if (alreadyAnonymous === true) {
      return;
    }

    await Purchases.logOut?.();
  } catch (error) {
    console.warn("RevenueCat user sync failed:", error);
  }
};

/** Shown when the store identity could not be tied to the signed-in account, so nothing was started. */
export const ACCOUNT_VERIFICATION_ERROR =
  "We couldn't confirm your account with the store, so nothing was started. Please check your connection and try again.";

/**
 * Makes RevenueCat's customer THE signed-in HealthAge user, or throws. Called before every store
 * purchase and restore.
 *
 * RevenueCat starts every session as an anonymous customer ($RCAnonymousID) and only becomes the
 * HealthAge user after logIn, which the subscription context performs in the background and whose
 * failures it swallows. A purchase made while still anonymous (or while still attached to the
 * previous user after a sign-out / account switch) is not linked to the HealthAge account, which is
 * how people paid and received nothing. This does not rely on that background step: it reads the
 * current customer, logs in when it differs, and re-checks before allowing the store to open.
 */
const ensureRevenueCatIdentity = async (userId: string): Promise<void> => {
  const Purchases = getPurchases();
  if (!Purchases || !Purchases.getAppUserID || !Purchases.logIn) {
    logStoreError("identity", "RevenueCat identity APIs are unavailable.");
    throw new Error(ACCOUNT_VERIFICATION_ERROR);
  }

  try {
    if ((await Purchases.getAppUserID()) !== userId) {
      await Purchases.logIn(userId);
    }

    const confirmedAppUserId = await Purchases.getAppUserID();
    const anonymous = await Purchases.isAnonymous?.();
    if (confirmedAppUserId !== userId || anonymous === true) {
      logStoreError("identity", "RevenueCat customer does not match the signed-in user after logIn.");
      throw new Error(ACCOUNT_VERIFICATION_ERROR);
    }
  } catch (error) {
    if (error instanceof Error && error.message === ACCOUNT_VERIFICATION_ERROR) {
      throw error;
    }
    logStoreError("identity", error);
    throw new Error(ACCOUNT_VERIFICATION_ERROR);
  }
};

/**
 * Public form of the identity step, for screens that read the store customer before purchasing
 * (the "already subscribed on this Apple ID" check): they must read the SIGNED-IN user's RevenueCat
 * customer, not an anonymous one or the previous user's. No-op where store purchases are not used.
 */
export const ensureRevenueCatCustomer = async (identity: PurchaseIdentity): Promise<void> => {
  const { userId } = assertPurchaseIdentity(identity);
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) {
    return;
  }
  await initIAP();
  await ensureRevenueCatIdentity(userId);
};

export const verifySubscriptionStatusSafe = async (accountId?: string | null): Promise<SubscriptionStatus> => {
  try {
    const cached = await AsyncStorage.getItem(SUB_STATUS_STORAGE_KEY);
    if (!cached) {
      return { isValid: false, autoRenewing: false, expiryDate: null };
    }

    const parsed = JSON.parse(cached) as {
      isValid?: boolean;
      autoRenewing?: boolean;
      expiryDate?: string | null;
      source?: SubscriptionStatus["source"];
      provider?: SubscriptionStatus["provider"];
      providerStatus?: string | null;
      workspace?: SubscriptionStatus["workspace"];
      individual?: SubscriptionStatus["individual"];
      accountId?: string | null;
    };

    // Signed-in callers must never reuse an entitlement cache written for another account
    // (or by an older app version that did not associate the cache with an account).
    if (accountId !== undefined && !isSubscriptionCacheForAccount(parsed.accountId, accountId)) {
      return { isValid: false, autoRenewing: false, expiryDate: null };
    }

    const cachedExpiry = parsed.expiryDate ? new Date(parsed.expiryDate) : null;
    // A remembered "Pro" is only good until the end date the backend gave with it: offline, it must never
    // keep Pro forever, and it must not be dropped before that date just because the server is unreachable.
    const cachedStillValid =
      Boolean(parsed.isValid) && (!cachedExpiry || Number.isNaN(cachedExpiry.getTime()) || cachedExpiry.getTime() > Date.now());

    return {
      isValid: cachedStillValid,
      autoRenewing: Boolean(parsed.autoRenewing),
      expiryDate: cachedExpiry,
      source: parsed.source ?? null,
      provider: parsed.provider ?? null,
      providerStatus: parsed.providerStatus ?? null,
      workspace: parsed.workspace ?? null,
      individual: parsed.individual ?? null,
    };
  } catch {
    return { isValid: false, autoRenewing: false, expiryDate: null };
  }
};

export const verifySubscriptionStatusBackend = async (
  accessToken: string,
  accountId?: string | null,
  shouldCacheStatus: () => boolean = () => true
): Promise<SubscriptionStatus | null> => {
  try {
    if (!getApiRoot() || !accessToken) {
      return null;
    }

    const payload = await apiRequest<unknown>(
      ENTITLEMENT_STATUS_PATH,
      { method: "GET" },
      accessToken
    );

    const status = normalizeBackendStatus(payload);
    if (!status) {
      return null;
    }

    if (shouldCacheStatus()) await cacheSubscriptionStatus(status, accountId);
    return status;
  } catch (error) {
    console.error("Backend entitlement status fetch failed:", error);
    return null;
  }
};

export const clearCachedSubscriptionStatus = async (): Promise<void> => {
  await AsyncStorage.removeItem(SUB_STATUS_STORAGE_KEY);
};

// Compatibility helper used in older screens (e.g. HistoryScreen).
// Returns a merged view: backend cached status plus RevenueCat (when available).
export const verifySubscriptionStatus = async (): Promise<SubscriptionStatus> => {
  if (mustUseAppStoreIapForPro()) {
    return (
      (await verifySubscriptionStatusRevenueCat()) ?? {
        isValid: false,
        autoRenewing: false,
        expiryDate: null,
      }
    );
  }

  const backend = await verifySubscriptionStatusSafe();
  const rc = await verifySubscriptionStatusRevenueCat();
  if (!rc) return backend;

  const expiryDate =
    backend.expiryDate && rc.expiryDate
      ? backend.expiryDate > rc.expiryDate
        ? backend.expiryDate
        : rc.expiryDate
      : backend.expiryDate ?? rc.expiryDate ?? null;

  return {
    isValid: backend.isValid || rc.isValid,
    autoRenewing: backend.autoRenewing || rc.autoRenewing,
    expiryDate,
    source: backend.source ?? rc.source ?? null,
    provider: backend.provider ?? rc.provider ?? null,
    providerStatus: backend.providerStatus ?? rc.providerStatus ?? null,
    workspace: backend.workspace ?? rc.workspace ?? null,
    individual: backend.individual ?? rc.individual ?? null,
  };
};

export const getSubscriptions = async (): Promise<PurchasesPackage[]> => {
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) return [];

  const configError = getRevenueCatConfigurationError();
  if (configError) {
    logStoreError("offerings", configError);
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  await initIAP();
  const Purchases = getPurchases();
  if (!Purchases) {
    logStoreError("offerings", "RevenueCat module is unavailable.");
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  try {
    const config = getRevenueCatConfig();
    const offerings = await Purchases.getOfferings();
    const namedOffering = offerings?.all?.[config.offeringId] ?? null;
    const currentOffering = offerings?.current ?? null;
    const selectedOffering = namedOffering ?? currentOffering;

    if (!selectedOffering) {
      logStoreError(
        "offerings",
        `No offering available. Expected offering '${config.offeringId}'.`
      );
      throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
    }

    const availablePackages = Array.isArray(selectedOffering?.availablePackages)
      ? (selectedOffering.availablePackages as PurchasesPackage[])
      : [];

    if (availablePackages.length === 0) {
      logStoreError(
        "offerings",
        `Offering '${selectedOffering?.identifier ?? config.offeringId}' has no packages.`
      );
      throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
    }

    return availablePackages;
  } catch (error) {
    if (error instanceof Error && error.message === USER_FACING_SUBSCRIPTION_ERROR) {
      throw error;
    }
    logStoreError("offerings", error);
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }
};

export const getSubscriptionSummaries = async (): Promise<RevenueCatPackageSummary[]> => {
  try {
    const packages = await getSubscriptions();
    return packages.map(getPackageSummary);
  } catch (error) {
    logStoreError("summaries", error);
    return [];
  }
};

export const resolvePreferredPackage = (
  packages: PurchasesPackage[],
  selectedPackageIdentifier?: string | null
): PurchasesPackage | null => {
  if (!Array.isArray(packages) || packages.length === 0) {
    return null;
  }

  const config = getRevenueCatConfig();

  const byProductId = packages.find((pkg) =>
    packageMatchesConfiguredProduct(pkg, config.productIds)
  );
  if (byProductId) {
    return byProductId;
  }

  if (selectedPackageIdentifier?.trim()) {
    const selected = packages.find(
      (pkg) => String((pkg as any)?.identifier ?? "") === selectedPackageIdentifier.trim()
    );
    if (selected) {
      return selected;
    }
  }

  const configured = packages.find(
    (pkg) => String((pkg as any)?.identifier ?? "") === config.packageId
  );
  if (configured) {
    return configured;
  }

  const annual = packages.find(
    (pkg) => String((pkg as any)?.packageType ?? "").toUpperCase() === "ANNUAL"
  );
  if (annual) {
    return annual;
  }

  return packages[0] ?? null;
};

export const purchaseSubscription = async (
  packages: PurchasesPackage[],
  selectedPackageIdentifier: string | null | undefined,
  identity: PurchaseIdentity
): Promise<SubscriptionStatus> => {
  // First, before anything else: no signed-in account, no purchase - even if a screen or callback
  // forgot to check. The identity argument is required, so a caller that omits it is rejected too.
  const { userId } = assertPurchaseIdentity(identity);

  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) {
    throw new Error("Purchases are not supported on web.");
  }

  const configError = getRevenueCatConfigurationError();
  if (configError) {
    logStoreError("purchase", configError);
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  await initIAP();
  const Purchases = getPurchases();
  if (!Purchases) {
    logStoreError("purchase", "RevenueCat is not available.");
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  const pkg = resolvePreferredPackage(packages, selectedPackageIdentifier);
  if (!pkg) {
    logStoreError("purchase", "No subscription packages available to purchase.");
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  // The store sheet must never open for an anonymous or wrong RevenueCat customer.
  await ensureRevenueCatIdentity(userId);

  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    // From here the store HAS charged the customer. Whatever the SDK's answer looks like, this must not throw: a
    // "purchase failed" message for a payment that went through is how people end up paying twice. What the SDK reports
    // is only a hint; whether Pro is on is decided by the backend (confirmSubscriptionWithBackend).
    const status = statusFromCustomerInfo(customerInfo, getRevenueCatConfig().entitlementId);
    if (!status) {
      logStoreError("purchase", "Purchase completed but the store status could not be read; the backend will confirm it.");
    }

    return status ?? { isValid: false, autoRenewing: false, expiryDate: null };
  } catch (error) {
    // Not failures: the person backed out, the store is still settling the payment, or they already own it.
    if (isPurchaseCancelledError(error) || isPurchasePendingError(error) || isPurchaseAlreadyOwnedError(error)) {
      throw error;
    }

    logStoreError("purchase", error);
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }
};

export const restorePurchases = async (
  identity: PurchaseIdentity
): Promise<SubscriptionStatus | null> => {
  // Restoring re-attaches store purchases to the current RevenueCat customer, and the follow-up sync
  // lets the backend claim them for the signed-in account. A guest must never do either.
  const { userId } = assertPurchaseIdentity(identity);

  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) return null;

  const configError = getRevenueCatConfigurationError();
  if (configError) {
    logStoreError("restore", configError);
    throw new Error(USER_FACING_SUBSCRIPTION_ERROR);
  }

  await initIAP();
  const Purchases = getPurchases();
  if (!Purchases) return null;

  await ensureRevenueCatIdentity(userId);

  try {
    const info = await Purchases.restorePurchases();
    return statusFromCustomerInfo(info, getRevenueCatConfig().entitlementId);
  } catch (error) {
    console.warn("Restore purchases failed:", error);
    return null;
  }
};

/**
 * Asks the backend to verify the signed-in account's store subscription with RevenueCat and returns the raw answer.
 *
 * Only the ACTION is sent: what the person just did (bought / restored / the app is checking). Identity is the access
 * token. What this device believes about the purchase (active?, expiry?, transaction ids, a user id) is deliberately not
 * sent, so there is nothing for a modified app to forge, and nothing here that can fail because the SDK did not hand
 * over a transaction id.
 */
const postBackendSync = async (accessToken: string, action: ConfirmAction): Promise<unknown> => {
  const config = getRevenueCatConfig();
  return apiRequest<unknown>(
    config.syncPath,
    {
      method: "POST",
      body: JSON.stringify({ action, platform: Platform.OS }),
    },
    accessToken
  );
};

/** Why a store-subscription sync cannot run here at all (web, no store billing, no API, no sync path). */
const syncUnavailableReason = (): string | null => {
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) return "not a native store build";
  if (!getApiRoot()) return "API base URL is not configured";
  const configError = getRevenueCatConfigurationError();
  if (configError) return configError;
  if (!getRevenueCatConfig().syncPath) return "EXPO_PUBLIC_ENTITLEMENT_REVENUECAT_SYNC_PATH is not configured";
  return null;
};

export const syncRevenueCatStatusToBackend = async (
  accessToken: string,
  appUserId?: string | null,
  action: RevenueCatSyncAction = "status_check",
  shouldCacheStatus: () => boolean = () => true
): Promise<SubscriptionStatus | null> => {
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) {
    return null;
  }

  if (!accessToken) {
    // A status check for a signed-out user has nothing to sync. A purchase or restore without an
    // account must never be skipped quietly: that silence is what left paid purchases unassociated.
    if (action !== "status_check") {
      throw new PurchaseAuthRequiredError();
    }
    return null;
  }

  const unavailable = syncUnavailableReason();
  if (unavailable) {
    console.warn(`Skipping RevenueCat backend sync: ${unavailable}`);
    return null;
  }

  try {
    const response = await postBackendSync(accessToken, action);
    const backendStatus = normalizeBackendStatus(response);
    if (backendStatus) {
      if (shouldCacheStatus()) await cacheSubscriptionStatus(backendStatus, appUserId);
    }
    return backendStatus;
  } catch (error) {
    console.warn("RevenueCat backend sync failed:", error);
    throw error;
  }
};

export type SubscriptionConfirmation = {
  outcome: ConfirmationOutcome;
  /** The access state the backend returned (only when it confirmed). */
  status: SubscriptionStatus | null;
};

/**
 * The ONE path by which this app learns that a store purchase gives Pro. Buying, Restore Purchases and Refresh status all
 * call it (with different actions), so they cannot disagree. It waits for the backend's verification when a purchase has
 * just been made, and never reports "failed" for a purchase the store has already charged: the answer is confirmed,
 * pending (keep checking; do not pay again), claim_required, owned_by_another or no_purchase.
 *
 * Throws PurchaseAuthRequiredError when there is no signed-in account (a purchase or restore must never go unreported),
 * and an ApiError for a rejected session.
 */
export const confirmSubscriptionWithBackend = async (
  accessToken: string,
  action: ConfirmAction,
  onWaiting?: () => void,
  accountId?: string | null
): Promise<SubscriptionConfirmation> => {
  if (!accessToken) {
    throw new PurchaseAuthRequiredError();
  }
  if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) {
    return { outcome: { kind: "no_purchase" }, status: null };
  }

  const unavailable = syncUnavailableReason();
  if (unavailable) {
    console.warn(`Cannot confirm with the backend: ${unavailable}`);
    return { outcome: { kind: "pending" }, status: null };
  }

  const outcome = await confirmWithBackend({
    action,
    sync: () => postBackendSync(accessToken, action),
    onWaiting,
  });

  const status =
    outcome.kind === "confirmed" || outcome.kind === "claim_required"
      ? normalizeBackendStatus(outcome.payload)
      : null;
  if (outcome.kind === "confirmed" && status) {
    await cacheSubscriptionStatus(status, accountId);
  }
  return { outcome, status: outcome.kind === "confirmed" ? status : null };
};

export const cancelSubscription = async (): Promise<void> => {
  if (shouldUseStripeOnNative()) {
    throw new Error("Use billing portal for direct macOS distribution.");
  }
  // Mac Catalyst (IAP) and iPhone/iPad share Platform.OS === "ios" → Apple subscription settings.
  const url =
    Platform.OS === "ios"
      ? "https://apps.apple.com/account/subscriptions"
      : "https://play.google.com/store/account/subscriptions";
  await Linking.openURL(url);
};

// `shownPrice` is the Stripe price the person was shown (from the backend's pricing endpoint). It is sent only so the
// server can tell when that price is no longer the one being charged; the server alone selects the Stripe Price and amount.
export const startStripeCheckout = async (
  identity: PurchaseIdentity,
  shownPrice?: Pick<SubscriptionPricing, "displayPrice"> | null
): Promise<void> => {
  // No checkout session for a guest: the backend builds it from the signed-in user, and the
  // subscription that follows is tied to that user.
  const { accessToken } = assertPurchaseIdentity(identity);

  // Hard block: never open Stripe/web checkout from App Store native builds (incl. Mac Catalyst IAP).
  assertStripeAllowedOnCurrentPlatform();

  if (!getApiRoot()) {
    throw new Error("Billing is unavailable: API base URL is not configured.");
  }

  const body = {
    ...(shouldUseStripeOnNative()
      ? (() => {
          const urls = getNativeBillingReturnUrls();
          return {
            ...urls,
            // Compatibility for backends expecting snake_case fields.
            success_url: urls.successUrl,
            cancel_url: urls.cancelUrl,
            return_url: urls.returnUrl,
          };
        })()
      : {}),
    ...checkoutPriceFields(shownPrice),
  };

  const payload = await apiRequest<unknown>(
    STRIPE_CHECKOUT_PATH,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    accessToken
  );

  const url =
    payload && typeof payload === "object" && "url" in payload && typeof (payload as any).url === "string"
      ? (payload as any).url
      : null;

  if (!url) {
    throw new Error("Checkout URL missing from response");
  }

  await Linking.openURL(url);
};

export const startStripePortal = async (identity: PurchaseIdentity): Promise<void> => {
  const { accessToken } = assertPurchaseIdentity(identity);

  // Hard block: never open Stripe portal from App Store native builds (incl. Mac Catalyst IAP).
  assertStripeAllowedOnCurrentPlatform();

  if (!getApiRoot()) {
    throw new Error("Billing portal is unavailable: API base URL is not configured.");
  }

  const body = shouldUseStripeOnNative()
    ? (() => {
        const returnUrl = getNativeBillingReturnUrls().returnUrl;
        return {
          returnUrl,
          return_url: returnUrl,
        };
      })()
    : {};

  const payload = await apiRequest<unknown>(
    STRIPE_PORTAL_PATH,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
    accessToken
  );

  const url =
    payload && typeof payload === "object" && "url" in payload && typeof (payload as any).url === "string"
      ? (payload as any).url
      : null;

  if (!url) {
    throw new Error("Billing portal URL missing from response");
  }

  await Linking.openURL(url);
};
