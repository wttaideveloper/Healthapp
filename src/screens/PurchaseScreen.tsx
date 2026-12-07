import React, { useState } from "react";
import {
  View,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Text,
  TouchableOpacity,
  ScrollView,
} from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Button from "../components/Button";
import Font from "../components/CustomisedFont";
import { useSubscription } from "../context/subScriptionContext";
import { useAuth } from "../context/authContext";
import {
  cancelSubscription,
  ensureRevenueCatCustomer,
  getRevenueCatConfigurationError,
  getRevenueCatTargetProductIds,
  getSubscriptions,
  getSubscriptionSummaries,
  initIAP,
  confirmSubscriptionWithBackend,
  isNativeStorePurchaseEnabled,
  isPurchaseAlreadyOwnedError,
  isPurchaseCancelledError,
  isPurchasePendingError,
  purchaseSubscription,
  restorePurchases,
  startStripeCheckout,
  startStripePortal,
  verifySubscriptionStatusRevenueCat,
  ACCOUNT_VERIFICATION_ERROR,
  USER_FACING_SUBSCRIPTION_ERROR,
  logStoreError,
  type RevenueCatPackageSummary,
} from "../components/utils/purchase";
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from "../components/utils/legal";
import { useTranslation } from "react-i18next";
import { PRO_FEATURE_KEYS } from "../components/proFeatures";
import { usePurchaseGate } from "../components/utils/purchaseGate";
import { isPurchaseAuthRequiredError } from "../components/utils/purchaseAuth";
import { messageKeysFor, type ConfirmAction } from "../components/utils/purchaseConfirmation";
import { useIsScreenFocused, useSubscriptionPricing } from "../components/utils/useSubscriptionPricing";
import {
  canStartStripePurchase,
  formatSubscriptionPrice,
  readPriceChangedError,
} from "../components/utils/subscriptionPricingCore";

// No price lives in this file. Where the person pays through Apple or Google, the price is the store's own (the
// RevenueCat package's priceString). Where they pay through Stripe, it is the price the backend is currently charging
// (see useSubscriptionPricing). If neither is known, no price is shown: never a guessed one.
const FALLBACK_PLAN_DESCRIPTION = "Annual Pro subscription";


const formatDate = (value: Date | null): string | null => {
  if (!value) return null;
  return value.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const PurchaseScreen: React.FC = () => {
  const { t } = useTranslation();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const {
    isSubscribed,
    autoRenewing,
    expiryDate,
    subscriptionSource,
    providerStatus,
    workspace,
    refreshSubscription,
  } = useSubscription();
  const { accessToken, user } = useAuth();
  // Pro is bought by a signed-in HealthAge account only. canPurchase/identity come from authContext;
  // goToSignIn opens the existing sign-in screens and remembers to come back to this screen.
  const { canPurchase, identity, goToSignIn } = usePurchaseGate();

  // Stripe is used on the web and on the non-store Mac build. Everything else buys through the store, whose own price is
  // charged and shown: the backend's Stripe price does not apply there and is not even asked for.
  const paysThroughStripe = Platform.OS === "web" || !isNativeStorePurchaseEnabled();
  const screenFocused = useIsScreenFocused();
  const stripePricing = useSubscriptionPricing(paysThroughStripe && canPurchase && screenFocused);

  const [isLoading, setIsLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [availablePlans, setAvailablePlans] = useState<RevenueCatPackageSummary[]>([]);
  const [selectedPackageIdentifier, setSelectedPackageIdentifier] = useState<string | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [webNotice, setWebNotice] = useState<string | null>(null);
  // What to tell the person about a purchase the store has taken that the backend has not confirmed (yet).
  const [confirmNotice, setConfirmNotice] = useState<
    null | "confirming" | "pending" | "claim_required" | "owned_by_another" | "store_pending"
  >(null);

  const openExternalUrl = React.useCallback(async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t("unableToOpenLink"), url);
    }
  }, []);

  const isInitialMount = React.useRef(true);
  const refreshInFlight = React.useRef(false);
  const refreshSubscriptionRef = React.useRef(refreshSubscription);

  React.useEffect(() => {
    refreshSubscriptionRef.current = refreshSubscription;
  }, [refreshSubscription]);

  React.useEffect(() => {
    if (Platform.OS === "web" || isNativeStorePurchaseEnabled()) {
      return;
    }

    const handleNativeBillingReturn = async (urlValue: string) => {
      if (!urlValue) return;

      try {
        const parsed = new URL(urlValue);
        const path = parsed.pathname.toLowerCase();
        if (!path.includes("purchase")) {
          return;
        }

        const checkout = (parsed.searchParams.get("checkout") ?? "").toLowerCase();
        const portal = (parsed.searchParams.get("portal") ?? "").toLowerCase();

        if (checkout === "success" || portal === "return") {
          setWebNotice("Checkout completed. Verifying your subscription status...");
          await refreshSubscriptionRef.current(true);
          return;
        }

        if (checkout === "cancel") {
          setWebNotice("Checkout was canceled. You can try again any time.");
        }
      } catch {
        // Ignore malformed callback URLs.
      }
    };

    Linking.getInitialURL()
      .then((value) => {
        if (value) {
          handleNativeBillingReturn(value).catch(() => undefined);
        }
      })
      .catch(() => undefined);

    const sub = Linking.addEventListener("url", ({ url }) => {
      handleNativeBillingReturn(url).catch(() => undefined);
    });

    return () => {
      sub.remove();
    };
  }, []);

  React.useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const checkoutSignal =
      params.get("checkout") ??
      params.get("checkout_status") ??
      params.get("session_status") ??
      params.get("stripe");

    const pathSignal = window.location.pathname.toLowerCase();
    const normalized = (checkoutSignal ?? "").toLowerCase();
    const isSuccessPath = pathSignal.includes("/success");
    const isCancelPath = pathSignal.includes("/cancel");

    if (!checkoutSignal && !isSuccessPath && !isCancelPath) {
      return;
    }

    if (normalized.includes("success") || normalized === "paid" || normalized === "complete") {
      setWebNotice("Checkout completed. Verifying your subscription status...");
      refreshSubscription(true).catch(() => undefined);
      return;
    }

    if (normalized.includes("cancel")) {
      setWebNotice("Checkout was canceled. You can try again any time.");
      return;
    }

    if (isSuccessPath) {
      setWebNotice("Checkout/portal update received. Verifying your subscription status...");
      refreshSubscription(true).catch(() => undefined);
      return;
    }

    if (isCancelPath) {
      setWebNotice("Action canceled. Your current subscription status is unchanged.");
    }
  }, [refreshSubscription]);

  const selectedPlan = React.useMemo(() => {
    if (!availablePlans.length) return null;
    const targetProductIds = getRevenueCatTargetProductIds();
    return (
      availablePlans.find((item) => targetProductIds.includes(item.productIdentifier)) ??
      availablePlans.find((item) => item.identifier === selectedPackageIdentifier) ??
      availablePlans.find((item) => item.packageType.toUpperCase() === "ANNUAL") ??
      availablePlans[0]
    );
  }, [availablePlans, selectedPackageIdentifier]);

  const loadNativePlanOptions = React.useCallback(async () => {
    // A guest is not offered a plan, so the store is not even queried for one.
    if (Platform.OS === "web" || !isNativeStorePurchaseEnabled() || !canPurchase) {
      setStoreError(null);
      setAvailablePlans([]);
      setSelectedPackageIdentifier(null);
      return;
    }

    const configError = getRevenueCatConfigurationError();
    if (configError) {
      logStoreError("screen-config", configError);
      setStoreError(USER_FACING_SUBSCRIPTION_ERROR);
      setAvailablePlans([]);
      setSelectedPackageIdentifier(null);
      return;
    }

    try {
      await initIAP();
      const summaries = await getSubscriptionSummaries();
      if (!summaries.length) {
        logStoreError("screen-load", "No subscription summaries returned from store.");
        setStoreError(USER_FACING_SUBSCRIPTION_ERROR);
        setAvailablePlans([]);
        setSelectedPackageIdentifier(null);
        return;
      }

      setStoreError(null);
      setAvailablePlans(summaries);
      setSelectedPackageIdentifier((prev) => {
        const targetProductIds = getRevenueCatTargetProductIds();
        const configuredProduct = summaries.find((item) =>
          targetProductIds.includes(item.productIdentifier)
        );
        if (configuredProduct) {
          return configuredProduct.identifier;
        }

        if (prev && summaries.some((item) => item.identifier === prev)) {
          return prev;
        }

        const annual = summaries.find((item) => item.packageType.toUpperCase() === "ANNUAL");
        return annual?.identifier ?? summaries[0]?.identifier ?? null;
      });
    } catch (error) {
      logStoreError("screen-load", error);
      setStoreError(USER_FACING_SUBSCRIPTION_ERROR);
      setAvailablePlans([]);
      setSelectedPackageIdentifier(null);
    }
  }, [canPurchase]);

  useFocusEffect(
    React.useCallback(() => {
      let isActive = true;

      const refresh = async () => {
        if (refreshInFlight.current) {
          return;
        }
        refreshInFlight.current = true;

        if (isInitialMount.current) {
          setIsLoading(true);
        }

        try {
          if (!isActive) return;
          await refreshSubscriptionRef.current(true);
          if (Platform.OS !== "web") {
            await loadNativePlanOptions();
          }
        } finally {
          if (isActive) {
            setIsLoading(false);
            isInitialMount.current = false;
          }
          refreshInFlight.current = false;
        }
      };

      refresh().catch((error) => {
        console.warn("Failed to refresh purchase screen:", error);
      });

      return () => {
        isActive = false;
      };
    }, [loadNativePlanOptions])
  );

  // Buying, Restore Purchases, Check again and Refresh status all end here. The backend verifies the purchase with
  // RevenueCat and answers; Pro is shown only when it confirms (refreshSubscription then reads the backend's access).
  // A purchase the store has already charged is never reported as failed: while the backend catches up the person sees
  // "confirming", and if it takes longer, "your payment went through, you do not need to pay again".
  const runBackendConfirmation = async (action: ConfirmAction) => {
    setConfirmNotice(action === "purchase" ? "confirming" : null);
    try {
      const { outcome } = await confirmSubscriptionWithBackend(
        identity.accessToken as string,
        action,
        () => setConfirmNotice("confirming"),
        identity.userId
      );
      await refreshSubscription(true).catch((refreshError) => logStoreError("confirm-refresh", refreshError));

      setConfirmNotice(
        outcome.kind === "pending"
          ? "pending"
          : outcome.kind === "claim_required"
            ? "claim_required"
            : outcome.kind === "owned_by_another"
              ? "owned_by_another"
              : null
      );
      const keys = messageKeysFor(outcome.kind, action);
      Alert.alert(t(keys.title), t(keys.body));
      return outcome;
    } catch (error) {
      setConfirmNotice(action === "purchase" ? "pending" : null);
      throw error;
    }
  };

  // The person already paid and is asking us to look again: they must not be sent back to the store.
  const handleCheckAgain = async () => {
    if (actionLoading || !canPurchase) return;
    setActionLoading(true);
    try {
      await runBackendConfirmation("restore");
    } catch (error) {
      if (isPurchaseAuthRequiredError(error)) {
        goToSignIn();
        return;
      }
      logStoreError("check-again", error);
      Alert.alert(t("refreshFailed"), t("subscriptionStatusUnreadable"));
    } finally {
      setActionLoading(false);
    }
  };

  // Someone who bought while signed out, and has since signed in, still has that subscription in the store. The backend
  // does not hand a purchase to whichever account signs in next, so Pro is not on yet: point them at Restore Purchases.
  React.useEffect(() => {
    if (!canPurchase || isSubscribed || Platform.OS === "web" || !isNativeStorePurchaseEnabled()) return;
    let cancelled = false;
    verifySubscriptionStatusRevenueCat()
      .then((status) => {
        if (!cancelled && status?.isValid) {
          setConfirmNotice((current) => current ?? "claim_required");
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canPurchase, isSubscribed]);

  const handleSubscribe = async () => {
    if (actionLoading) return;

    // A Pro purchase must belong to a signed-in HealthAge account on every platform. Purchases used
    // to run anonymously through RevenueCat: the store charged the person, the backend never heard
    // about it, and the account got no Pro access. A guest is sent to sign in instead; the purchase
    // services refuse a guest as well.
    if (!canPurchase) {
      goToSignIn();
      return;
    }

    if (Platform.OS !== "web" && isNativeStorePurchaseEnabled() && storeError) {
      Alert.alert(t("subscriptionsUnavailable"), storeError);
      return;
    }

    // Stripe checkout starts only from a price the backend has confirmed: never from nothing, and never from a guess.
    if (paysThroughStripe && !canStartStripePurchase(stripePricing.status, stripePricing.pricing)) {
      stripePricing.refresh().catch(() => undefined);
      Alert.alert(t("subscriptionsUnavailable"), t("pricingUnavailable"));
      return;
    }

    let charged = false;
    setActionLoading(true);
    try {
      if (paysThroughStripe) {
        // The price shown goes along only so the server can tell if it changed; the server selects what is charged.
        await startStripeCheckout(identity, stripePricing.pricing);
        return;
      }

      await initIAP();
      // Read the SIGNED-IN user's store customer (not an anonymous or previous user's).
      await ensureRevenueCatCustomer(identity);
      const existingStoreStatus = await verifySubscriptionStatusRevenueCat();
      if (existingStoreStatus?.isValid) {
        // This store account already has an active subscription. Never charge again: ask the backend about it. As an
        // explicit restore, because the person is asking for this subscription to be theirs.
        await runBackendConfirmation("restore");
        return;
      }
      const packages = await getSubscriptions();
      // purchaseSubscription logs RevenueCat in as this account before the store sheet opens, and
      // refuses to continue if it cannot.
      await purchaseSubscription(packages, selectedPackageIdentifier, identity);
      // From here the store HAS charged the person. Nothing below may be presented as a failed purchase.
      charged = true;
      await runBackendConfirmation("purchase");
    } catch (error) {
      if (isPurchaseCancelledError(error)) {
        return;
      }
      if (isPurchaseAuthRequiredError(error)) {
        // Signed out meanwhile (or the guard was bypassed): nothing was charged; sign in first.
        goToSignIn();
        return;
      }
      const priceChange = readPriceChangedError(error);
      if (priceChange) {
        // The Stripe price changed since this screen showed it. Show the new one; nothing was charged.
        if (priceChange.updated) stripePricing.applyPricing(priceChange.updated);
        else stripePricing.refresh().catch(() => undefined);
        Alert.alert(t("subscriptionFailed"), t("priceChangedNotice"));
        return;
      }
      if (isPurchasePendingError(error)) {
        // The store is still settling the payment (for example Ask to Buy). Not refused, not failed.
        setConfirmNotice("store_pending");
        Alert.alert(t("purchasePending"), t("purchaseStorePendingDesc"));
        return;
      }
      if (isPurchaseAlreadyOwnedError(error)) {
        // This store account already owns the subscription: confirm it instead of charging again.
        try {
          await runBackendConfirmation("restore");
        } catch (confirmError) {
          logStoreError("subscribe-owned", confirmError);
          Alert.alert(t("refreshFailed"), t("subscriptionStatusUnreadable"));
        }
        return;
      }
      if (charged) {
        // The store took the payment; only the confirmation hit a problem. Say so, and that nothing more is owed.
        logStoreError("subscribe-confirm", error);
        setConfirmNotice("pending");
        const keys = messageKeysFor("pending", "purchase");
        Alert.alert(t(keys.title), t(keys.body));
        return;
      }
      logStoreError("subscribe", error);
      const message =
        error instanceof Error && error.message === ACCOUNT_VERIFICATION_ERROR
          ? t("purchaseAccountCheckFailed")
          : USER_FACING_SUBSCRIPTION_ERROR;
      Alert.alert(t("subscriptionFailed"), message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRestorePurchases = async () => {
    if (actionLoading) return;

    // Restore re-attaches store purchases and lets the backend claim them for the signed-in
    // account, so a guest must not run it (it would tie a purchase to whichever account signs in
    // next, or to none).
    if (Platform.OS === "web" || !isNativeStorePurchaseEnabled()) {
      Alert.alert(
        t("restoreUnavailable"),
        t("restoreUnavailableDesc")
      );
      return;
    }

    if (!canPurchase) {
      goToSignIn();
      return;
    }

    if (storeError) {
      Alert.alert(t("subscriptionsUnavailable"), storeError);
      return;
    }

    setActionLoading(true);
    try {
      await initIAP();
      // Re-attach the store's purchases to this account's RevenueCat customer, then let the backend verify. What this
      // device reports is not trusted either way: the backend's answer decides, whether or not the SDK saw anything.
      await restorePurchases(identity);
      await runBackendConfirmation("restore");
    } catch (error) {
      if (isPurchaseAuthRequiredError(error)) {
        goToSignIn();
        return;
      }
      logStoreError("restore", error);
      Alert.alert(
        t("restoreFailed"),
        error instanceof Error && error.message === ACCOUNT_VERIFICATION_ERROR
          ? t("purchaseAccountCheckFailed")
          : USER_FACING_SUBSCRIPTION_ERROR
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleManageSubscription = async () => {
    // Native store subscriptions are managed in the Apple/Google account
    // settings, which needs no app account. Only the Stripe billing portal does,
    // because the backend builds the portal session from a user record.
    if (!usesNativeStorePurchase && !canPurchase) {
      goToSignIn();
      return;
    }
    try {
      if (Platform.OS === "web") {
        await startStripePortal(identity);
        return;
      }

      if (!isNativeStorePurchaseEnabled()) {
        await startStripePortal(identity);
        return;
      }
      await cancelSubscription();
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : Platform.OS === "web"
          ? "Unable to open billing portal"
          : "Unable to open subscription management";
      Alert.alert(t("actionFailed"), message);
    }
  };

  const handleManualStatusRefresh = async () => {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      if (Platform.OS !== "web" && isNativeStorePurchaseEnabled() && canPurchase) {
        // Same authoritative path as buying and restoring; it only reports, it does not claim anything.
        await runBackendConfirmation("status_check");
      } else {
        await refreshSubscription(true);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to refresh status";
      Alert.alert(t("refreshFailed"), message);
    } finally {
      setActionLoading(false);
    }
  };

  const expiryLabel = formatDate(expiryDate);
  const scrollContentStyle = React.useMemo(
    () => [
      styles.scrollContent,
      Platform.OS !== "web"
        ? {
          paddingBottom: 36 + insets.bottom,
        }
        : null,
    ],
    [insets.bottom]
  );

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#0B9FD4" />
      </View>
    );
  }

  // True when this build buys through the native store (RevenueCat/StoreKit or Play Billing).
  const usesNativeStorePurchase = Platform.OS !== "web" && isNativeStorePurchaseEnabled();

  // A guest cannot buy, restore or manage a Pro purchase here: Pro belongs to a HealthAge account
  // (it used to be possible to buy anonymously, which left paid purchases with no account). These
  // buttons open the existing Sign in / Create account screens and return to this screen after.
  const accountRequiredButtons = (
    <View style={styles.accountPromptRow}>
      <TouchableOpacity
        style={styles.accountPromptBtn}
        onPress={() => goToSignIn("SignIn")}
        accessibilityRole="button"
      >
        <Text style={styles.accountPromptBtnText}>{t("signIn")}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.accountPromptBtn}
        onPress={() => goToSignIn("SignUp")}
        accessibilityRole="button"
      >
        <Text style={styles.accountPromptBtnText}>{t("createAccount")}</Text>
      </TouchableOpacity>
    </View>
  );

  // Store purchases show the store's own price string; Stripe shows the backend's current Stripe price; otherwise none.
  const stripePriceReady = stripePricing.status === "ready" && stripePricing.pricing !== null;
  const planPrice: string | null = paysThroughStripe
    ? stripePriceReady
      ? `${formatSubscriptionPrice(stripePricing.pricing!)}${t("perYear")}`
      : null
    : selectedPlan?.priceString || null;
  const planTitle = selectedPlan?.title || selectedPlan?.description || FALLBACK_PLAN_DESCRIPTION;
  // Guideline 3.1.2(c): always disclose a duration, even before the store
  // returns plan data (or on web/Stripe, which has no RevenueCat billingPeriod).
  // healthage_pro_annual is a fixed 1-year subscription, so that's the safe fallback.
  const planPeriod = selectedPlan?.billingPeriod
    ? `Billing period: ${selectedPlan.billingPeriod}`
    : "Billing period: 1 year";
  const sourceLabel =
    subscriptionSource === "iap"
      ? "In-app purchase"
      : subscriptionSource === "stripe"
        ? Platform.OS === "web"
          ? "Stripe subscription"
          : "Individual account access"
        : subscriptionSource === "workspace"
          ? "Workspace access"
          : subscriptionSource === "mixed"
            ? "Store purchase + backend entitlement sync"
            : "Not active";
  const canOpenStripeBilling =
    Platform.OS === "web" &&
    isSubscribed &&
    subscriptionSource === "stripe";
  const showNativeStripeRefresh =
    Platform.OS !== "web" &&
    !isNativeStorePurchaseEnabled();
  const stripeCancelAtPeriodEnd =
    subscriptionSource === "stripe" &&
    isSubscribed &&
    !autoRenewing &&
    Boolean(expiryLabel);
  const isWorkspaceAccess = subscriptionSource === "workspace";
  const isStoreManagedAccess = subscriptionSource === "iap" || subscriptionSource === "mixed";
  const statusMessage = stripeCancelAtPeriodEnd
    ? `Your subscription is scheduled to end on ${expiryLabel}.`
    : isWorkspaceAccess
      ? `${workspace?.name ?? "Your workspace"} provides your Pro access.`
      : autoRenewing
        ? `Subscription is active${expiryLabel ? ` until ${expiryLabel}` : ""}.`
        : `Premium access is active${expiryLabel ? ` until ${expiryLabel}` : ""}.`;

  const webContentWidthStyle = Platform.OS === "web" ? styles.webContentWidth : null;
  const isNativeMobile = Platform.OS !== "web";
  return (
    <View style={{ flex: 1, backgroundColor: "white" }}>
      <ScrollView style={styles.container} contentContainerStyle={scrollContentStyle}>
        {isSubscribed ? (
          <View
            style={[
              styles.proBadgeCard,
              webContentWidthStyle,
              isNativeMobile ? styles.proBadgeCardMobile : null,
            ]}
          >
            <Text style={styles.proTag}>PRO</Text>
            <Font text="NowAProMember" style={styles.proBadgeTitle} />
            <Text style={styles.proBadgeSub}>
              {statusMessage}
            </Text>
            <Text style={styles.sourceMetaLine} numberOfLines={1} ellipsizeMode="tail">
              Access source: {sourceLabel}
              {providerStatus ? `   |   Provider status: ${providerStatus}` : ""}
            </Text>
            {workspace ? (
              <Text style={styles.workspaceMetaText}>
                Workspace: {workspace.name} ({workspace.role}, {workspace.memberStatus})
              </Text>
            ) : null}
            {Platform.OS !== "web" && isStoreManagedAccess ? (
              <>
                <Button
                  type="intro"
                  style={{ padding: 10, marginTop: 12 }}
                  title="manageSubscription"
                  onPress={handleManageSubscription}
                  disabled={actionLoading}
                />
              </>
            ) : canOpenStripeBilling ? (
              <Button
                style={styles.actionButton}
                title="manageBilling"
                onPress={handleManageSubscription}
                disabled={actionLoading}
              />
            ) : null}
            {showNativeStripeRefresh ? (
              <Button
                style={styles.actionButtonSecondary}
                title="refreshStatus"
                onPress={handleManualStatusRefresh}
                disabled={actionLoading}
              />
            ) : null}
          </View>
        ) : !canPurchase ? (
          // Guest: no plan, price, Upgrade or Restore - only the way to sign in.
          <View
            style={[
              styles.accessCard,
              webContentWidthStyle,
              isNativeMobile ? styles.accessCardMobile : null,
            ]}
          >
            <Text style={styles.accessTitle}>Health Age Pro</Text>
            <Text style={styles.accessSubtitle}>{t("signInRequired")}</Text>
            <Text style={styles.accountPromptText}>{t("purchaseRequiresAccountDesc")}</Text>
            {accountRequiredButtons}
          </View>
        ) : (
          <View
            style={[
              styles.accessCard,
              webContentWidthStyle,
              isNativeMobile ? styles.accessCardMobile : null,
            ]}
          >
            {webNotice ? (
              <View style={styles.noticeCard}>
                <Text style={styles.noticeText}>{webNotice}</Text>
              </View>
            ) : null}
            <Text style={styles.accessTitle}>Health Age Pro</Text>
            <Text style={styles.accessSubtitle}>{t("subscribeYearlyDesc")}</Text>

            <View style={styles.featureList}>
              <Text style={styles.featureListTitle}>{t("proIncludesTitle")}</Text>
              {PRO_FEATURE_KEYS.map((key) => (
                <View key={key} style={styles.featureListItem}>
                  <Text style={styles.featureBullet}>•</Text>
                  <Text style={styles.featureText}>{t(key)}</Text>
                </View>
              ))}
            </View>

            {Platform.OS !== "web" && storeError ? (
              <View style={styles.errorCard}>
                <Text style={styles.errorTitle}>{t("subscriptionsUnavailable")}</Text>
                <Text style={styles.errorBody}>{storeError}</Text>
                <Button
                  style={styles.actionButton}
                  title="retryLabel"
                  onPress={loadNativePlanOptions}
                  disabled={actionLoading}
                />
              </View>
            ) : null}

            {confirmNotice ? (
              <View style={[styles.accountPromptCard, webContentWidthStyle ?? undefined]}>
                {confirmNotice === "confirming" ? (
                  <ActivityIndicator size="small" color="#0B9FD4" style={{ marginBottom: 8 }} />
                ) : null}
                <Text style={styles.accountPromptText}>
                  {t(
                    confirmNotice === "confirming"
                      ? "purchaseConfirmingDesc"
                      : confirmNotice === "pending"
                        ? "purchaseConfirmPendingDesc"
                        : confirmNotice === "store_pending"
                          ? "purchaseStorePendingDesc"
                          : confirmNotice === "claim_required"
                            ? "subscriptionClaimRequiredDesc"
                            : "subscriptionOwnedByAnotherDesc"
                  )}
                </Text>
                {confirmNotice === "pending" || confirmNotice === "claim_required" ? (
                  <View style={styles.accountPromptRow}>
                    <TouchableOpacity
                      style={styles.accountPromptBtn}
                      onPress={handleCheckAgain}
                      disabled={actionLoading}
                      accessibilityRole="button"
                    >
                      <Text style={styles.accountPromptBtnText}>
                        {confirmNotice === "claim_required" ? t("restorePurchases") : t("checkAgain")}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : null}
              </View>
            ) : null}

            <View style={styles.planCard}>
              {planPrice ? (
                <Text style={styles.planPrice}>{planPrice}</Text>
              ) : paysThroughStripe && stripePricing.status === "error" ? (
                <>
                  <Text style={styles.errorBody}>{t("pricingUnavailable")}</Text>
                  <TouchableOpacity onPress={() => stripePricing.refresh()} accessibilityRole="button">
                    <Text style={styles.refreshText}>{t("retryLabel")}</Text>
                  </TouchableOpacity>
                </>
              ) : paysThroughStripe ? (
                <ActivityIndicator size="small" color="#0B9FD4" />
              ) : null}
              <Text style={styles.planName}>{planTitle}</Text>
              <Text style={styles.planMeta}>{t("recurringAnnualNote")}</Text>
              {planPeriod ? <Text style={styles.planMeta}>{planPeriod}</Text> : null}
            </View>


            <Button
              type="intro"
              style={styles.actionButton}
              title="upgrade"
              onPress={handleSubscribe}
              disabled={
                actionLoading ||
                (paysThroughStripe && !stripePriceReady) ||
                (Platform.OS !== "web" &&
                  isNativeStorePurchaseEnabled() &&
                  Boolean(storeError))
              }
            />

            {Platform.OS !== "web" && isNativeStorePurchaseEnabled() ? (
              <TouchableOpacity
                style={{ marginTop: 10, alignItems: "center" }}
                onPress={handleRestorePurchases}
                disabled={actionLoading || Boolean(storeError)}
              >
                <Text style={styles.refreshText}>{t("restorePurchases")}</Text>
              </TouchableOpacity>
            ) : null}

            {Platform.OS !== "web" && isNativeStorePurchaseEnabled() && canPurchase ? (
              <TouchableOpacity
                style={{ marginTop: 10, alignItems: "center" }}
                onPress={handleManualStatusRefresh}
                disabled={actionLoading}
              >
                <Text style={styles.refreshText}>{t("refreshStatus")}</Text>
              </TouchableOpacity>
            ) : null}

            {Platform.OS !== "web" ? (
              <>
                <TouchableOpacity
                  style={{ marginTop: 10, alignItems: "center" }}
                  onPress={handleManageSubscription}
                  disabled={actionLoading}
                >
                  <Text style={styles.refreshText}>{t("manageExistingSubscription")}</Text>
                </TouchableOpacity>
                {showNativeStripeRefresh ? (
                  <TouchableOpacity
                    style={{ marginTop: 10, alignItems: "center" }}
                    onPress={handleManualStatusRefresh}
                    disabled={actionLoading}
                  >
                    <Text style={styles.refreshText}>{t("refreshStatusInApp")}</Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : canOpenStripeBilling ? (
              <TouchableOpacity
                style={{ marginTop: 10, alignItems: "center" }}
                onPress={handleManageSubscription}
                disabled={actionLoading}
              >
                <Text style={styles.refreshText}>{t("openBillingPortal")}</Text>
              </TouchableOpacity>
            ) : null}

          </View>
        )}

        {/*
          A guest who already holds Pro from an earlier anonymous purchase keeps seeing it above, and
          is asked to sign in so it can be linked to an account (Restore Purchases, signed in).
        */}
        {isSubscribed && !canPurchase ? (
          <View style={[styles.accountPromptCard, webContentWidthStyle ?? undefined]}>
            <Text style={styles.accountPromptText}>{t("purchaseRequiresAccountDesc")}</Text>
            {accountRequiredButtons}
          </View>
        ) : null}

        <View style={styles.legalSection}>
          <Text style={styles.disclosureText}>
            {Platform.OS === "web"
              ? "Health Age Pro web subscriptions are processed by Stripe Checkout and can be managed from the billing portal."
              : `Health Age Pro is an auto-renewable annual subscription. Payment is charged through your ${Platform.OS === "ios" ? "Apple App Store" : "Google Play"} account.`}
          </Text>
          {Platform.OS !== "web" ? (
            <Text style={styles.disclosureText}>{t("autoRenewNote")}</Text>
          ) : null}
          <View style={styles.legalLinkRow}>
            <TouchableOpacity onPress={() => openExternalUrl(TERMS_OF_USE_URL)}>
              <Text style={styles.legalLink}>{t("termsOfUse")}</Text>
            </TouchableOpacity>
            <Text style={styles.legalDivider}> • </Text>
            <TouchableOpacity onPress={() => openExternalUrl(PRIVACY_POLICY_URL)}>
              <Text style={styles.legalLink}>{t("privacyPolicy")}</Text>
            </TouchableOpacity>
          </View>
        </View>

      </ScrollView>

      {!isSubscribed && actionLoading ? (
        <View style={styles.bottomLoaderContainer}>
          <ActivityIndicator />
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 10 },
  scrollContent: { paddingBottom: 120, alignItems: "center" },
  loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center" },
  webContentWidth: {
    width: "100%",
    maxWidth: 900,
  },
  actionButton: {
    marginTop: 10,
    paddingVertical: 12,
    paddingHorizontal: 24,
    minWidth: 180,
    alignSelf: "center",
  },
  actionButtonSecondary: {
    marginTop: 6,
  },
  // Optional account-sync prompt (Apple Guideline 5.1.1(v)).
  accountPromptCard: {
    width: "100%",
    marginTop: 18,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#DCE7F5",
    backgroundColor: "#F6FAFF",
  },
  accountPromptText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#33415C",
    textAlign: "center",
  },
  accountPromptRow: {
    marginTop: 12,
    flexDirection: "row",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 10,
  },
  accountPromptBtn: {
    paddingVertical: 9,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#0F9AD1",
    minWidth: 120,
    alignItems: "center",
  },
  accountPromptBtnText: {
    color: "#0F4FA8",
    fontWeight: "600",
    fontSize: 13,
  },
  accountPromptHint: {
    marginTop: 10,
    fontSize: 12,
    color: "#6B7A90",
    textAlign: "center",
  },
  webActionRow: {
    marginTop: 12,
    width: "100%",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  webActionItem: {
    width: 220,
    maxWidth: "48%",
  },
  webActionButton: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  accessCard: {
    backgroundColor: "#F8FAFB",
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: "#EAECF1",
    marginTop: 8,
  },
  accessCardMobile: {
    backgroundColor: "transparent",
    borderWidth: 0,
    borderColor: "transparent",
    borderRadius: 0,
    paddingHorizontal: 0,
    paddingVertical: 10,
    marginTop: 0,
  },
  accessTitle: { color: "#274273", fontWeight: "700", fontSize: 20 },
  accessSubtitle: { color: "#274273", fontSize: 14, marginTop: 8, marginBottom: 12 },
  featureList: {
    width: "100%",
    marginBottom: 14,
  },
  featureListTitle: {
    color: "#274273",
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 8,
  },
  featureListItem: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 4,
  },
  featureBullet: {
    color: "#0B9FD4",
    fontSize: 14,
    lineHeight: 19,
    marginRight: 8,
  },
  featureText: {
    flex: 1,
    color: "#33415C",
    fontSize: 13,
    lineHeight: 19,
  },
  planCard: {
    borderWidth: 1,
    borderColor: "#E5DCC7",
    borderRadius: 14,
    padding: 14,
    backgroundColor: "#FFF9EE",
    marginBottom: 14,
  },
  errorCard: {
    borderWidth: 1,
    borderColor: "#F1C5C5",
    borderRadius: 12,
    padding: 12,
    backgroundColor: "#FFF2F2",
    marginBottom: 12,
  },
  errorTitle: {
    color: "#8A1717",
    fontSize: 14,
    fontWeight: "700",
  },
  errorBody: {
    color: "#9C2A2A",
    fontSize: 13,
    marginTop: 4,
    lineHeight: 18,
  },
  planPrice: {
    color: "#8A5B00",
    fontSize: 26,
    fontWeight: "700",
  },
  planName: {
    color: "#274273",
    fontSize: 14,
    fontWeight: "600",
    marginTop: 4,
  },
  planMeta: {
    color: "#7D8699",
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
  },
  organizationAccessBox: {
    marginTop: 18,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: "#E6ECF2",
  },
  organizationAccessQuestion: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
  },
  organizationAccessQuestionText: {
    color: "#274273",
    fontSize: 14,
    fontWeight: "700",
  },
  organizationAccessChevron: {
    color: "#64748B",
    fontSize: 12,
    fontWeight: "700",
  },
  organizationAccessPanel: {
    paddingTop: 2,
  },
  organizationAccessText: {
    color: "#64748B",
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  noticeCard: {
    borderWidth: 1,
    borderColor: "#C9E3FF",
    borderRadius: 10,
    padding: 10,
    backgroundColor: "#EEF7FF",
    marginBottom: 12,
  },
  noticeText: {
    color: "#214F87",
    fontSize: 13,
    fontWeight: "600",
    lineHeight: 18,
  },
  refreshText: {
    color: "#1663d6",
    textDecorationLine: "underline",
    fontSize: 13,
    fontWeight: "500",
  },
  orText: {
    marginTop: 10,
    textAlign: "center",
    color: "#7D8699",
    fontSize: 12,
    fontWeight: "600",
  },
  legalSection: {
    marginTop: 20,
    paddingTop: 15,
    borderTopWidth: 1,
    borderTopColor: "#E6ECF2",
    width: "100%",
    maxWidth: 900,
  },
  disclosureText: {
    color: "#7D8699",
    fontSize: 11,
    lineHeight: 16,
  },
  legalLinkRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  legalLink: {
    color: "#1663d6",
    fontSize: 12,
    fontWeight: "600",
    textDecorationLine: "underline",
  },
  legalDivider: {
    color: "#7D8699",
    marginHorizontal: 6,
  },
  proBadgeCard: {
    borderRadius: 20,
    backgroundColor: "#EEF7FF",
    padding: 25,
    marginTop: 20,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#C9E3FF",
  },
  proBadgeCardMobile: {
    backgroundColor: "transparent",
    borderWidth: 0,
    borderColor: "transparent",
    borderRadius: 0,
    paddingHorizontal: 0,
    paddingVertical: 0,
    marginTop: 8,
    alignItems: "flex-start",
  },
  proTag: {
    backgroundColor: "#0C64D8",
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
    marginBottom: 8,
  },
  proBadgeTitle: { color: "#274273", fontWeight: "700", fontSize: 20 },
  proBadgeSub: { color: "#0B9FD4", fontWeight: "600", fontSize: 14, marginTop: 5, textAlign: "center" },
  sourceMetaLine: {
    marginTop: 10,
    color: "#315E99",
    fontWeight: "600",
    fontSize: 12,
    textAlign: "auto",
    width: "100%",
  },
  workspaceMetaText: {
    marginTop: 8,
    color: "#315E99",
    fontSize: 12,
    fontWeight: "600",
    textAlign: "auto",
    width: "100%",
  },
  bottomLoaderContainer: { position: "absolute", bottom: 30, left: 20, right: 20 },
});

export default PurchaseScreen;
