import React, { useState, useEffect } from "react";
import {
    View,
    StyleSheet,
    ActivityIndicator,
    Alert,
    Linking,
    Text,
    TouchableOpacity,
    ScrollView,
    useWindowDimensions,
} from "react-native";
import Button from "../components/Button";
import { useSubscription } from "../context/subScriptionContext";
import { useAuth } from "../context/authContext";
import {
    startStripeCheckout,
    startStripePortal,
    verifySubscriptionStatusBackend,
    type SubscriptionStatus,
} from "../components/utils/purchase";
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from "../components/utils/legal";
import { useTranslation } from "react-i18next";
import { PRO_FEATURE_KEYS } from "../components/proFeatures";
import { usePurchaseGate } from "../components/utils/purchaseGate";
import { isPurchaseAuthRequiredError } from "../components/utils/purchaseAuth";
import { isDesktopBillingAvailable, isExternalBillingOpenError } from "../components/utils/desktopBilling";
import { useIsScreenFocused, useSubscriptionPricing } from "../components/utils/useSubscriptionPricing";
import {
    canStartStripePurchase,
    formatSubscriptionPrice,
    readPriceChangedError,
} from "../components/utils/subscriptionPricingCore";
// This screen only runs on web/Electron, where Alert.alert shows nothing: messages go through
// notify (window.alert) so sign-in prompts and checkout errors are actually seen.
import { notify } from "../components/utils/notify";

const PENDING_STRIPE_CHECKOUT_KEY = "pending_stripe_checkout_started_at";

// The plan price is not kept in the app: it is the Stripe price the backend is currently charging
// (GET /api/v1/pricing/subscription, see useSubscriptionPricing). Web, Windows and macOS all buy through Stripe.

const PurchaseScreenWeb: React.FC = () => {
  const { t } = useTranslation();
    const { width } = useWindowDimensions();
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
    // Stripe checkout is created for, and the subscription tied to, the signed-in account. A guest
    // gets the way to sign in instead (and the service refuses a guest too).
    const { canPurchase, identity, goToSignIn } = usePurchaseGate();
    // Asked for when this screen opens (and again each time it is shown or the app returns to the foreground). A guest has
    // no price shown, so nothing is asked for them.
    const screenFocused = useIsScreenFocused();
    const stripePricing = useSubscriptionPricing(canPurchase && screenFocused);
    const canSubscribe = canStartStripePurchase(stripePricing.status, stripePricing.pricing);

    const [actionLoading, setActionLoading] = useState(false);
    const [isLoading, setIsLoading] = useState(true);
    const [notice, setNotice] = useState<string | null>(null);
    const [isPollingStripe, setIsPollingStripe] = useState(false);

    const isDesktop = width > 900;
    const isNarrow = width < 600;
    const openExternalUrl = async (url: string) => {
        try {
            await Linking.openURL(url);
        } catch {
            notify(t("unableToOpenLink"), url);
        }
    };

    // Status messages come from the translation bundles (they were English in every language).
    const describeEntitlement = React.useCallback((status: SubscriptionStatus | null): string => {
        if (!accessToken) return t("signInRequired");
        if (!status) return t("subscriptionStatusUnreadable");
        if (status.isValid) {
            return status.source === "workspace"
                ? t("workspaceAccessActive")
                : t("subscriptionActiveUnlocked");
        }

        // The provider's own status (a technical value) is kept, untranslated, in brackets.
        return status.providerStatus
            ? `${t("noAccessYet")} (${status.providerStatus})`
            : t("noAccessYet");
    }, [accessToken, t]);

    const refreshAccessStatus = React.useCallback(async (): Promise<SubscriptionStatus | null> => {
        if (!accessToken) {
            await refreshSubscription(true);
            return null;
        }

        const status = await verifySubscriptionStatusBackend(accessToken, user?.id ?? null);
        await refreshSubscription(true);
        return status;
    }, [accessToken, refreshSubscription, user?.id]);

    const pollStripeEntitlement = React.useCallback(async () => {
        if (!accessToken || typeof window === "undefined") return;

        const maxAttempts = 20;
        const delayMs = 3000;
        setIsPollingStripe(true);

        try {
            for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
                const status = await refreshAccessStatus();
                if (status?.isValid) {
                    window.localStorage.removeItem(PENDING_STRIPE_CHECKOUT_KEY);
                    setNotice(describeEntitlement(status));
                    return;
                }

                setNotice(
                    attempt === 0
                        ? t("waitingForStripe")
                        : `${t("waitingForStripe")} (${attempt + 1}/${maxAttempts})`
                );
                await new Promise((resolve) => setTimeout(resolve, delayMs));
            }

            const finalStatus = await refreshAccessStatus();
            setNotice(describeEntitlement(finalStatus));
        } finally {
            setIsPollingStripe(false);
        }
    }, [accessToken, describeEntitlement, refreshAccessStatus, t]);

    useEffect(() => {
        const init = async () => {
            try {
                const status = await refreshAccessStatus();
                if (status?.isValid && typeof window !== "undefined") {
                    window.localStorage.removeItem(PENDING_STRIPE_CHECKOUT_KEY);
                }
            } catch (e) {
                // Offline or backend unavailable: show the page (its Refresh access button can retry)
                // instead of a spinner that never ends.
                console.warn("Could not load subscription status:", e);
                setNotice(describeEntitlement(null));
            } finally {
                setIsLoading(false);
            }
        };
        init();
    }, [refreshAccessStatus, describeEntitlement]);

    useEffect(() => {
        if (typeof window === "undefined") return;

        const params = new URLSearchParams(window.location.search);
        const path = window.location.pathname.toLowerCase();
        const checkout = (params.get("checkout") ?? params.get("stripe") ?? "").toLowerCase();
        const portal = (params.get("portal") ?? "").toLowerCase();

        const didReturnFromStripe =
            checkout.includes("success") ||
            checkout.includes("complete") ||
            portal === "return" ||
            path.includes("/success");
        const didCancel =
            checkout.includes("cancel") ||
            path.includes("/cancel");

        const pendingStartedAt = Number(window.localStorage.getItem(PENDING_STRIPE_CHECKOUT_KEY) ?? 0);
        const hasRecentPendingCheckout =
            Number.isFinite(pendingStartedAt) &&
            pendingStartedAt > 0 &&
            Date.now() - pendingStartedAt < 10 * 60 * 1000;

        if (didReturnFromStripe || hasRecentPendingCheckout) {
            setNotice(t("verifyingBillingStatus"));
            pollStripeEntitlement().catch(() => {
                setNotice(t("billingStatusUnverified"));
            });
            return;
        }

        if (didCancel) {
            setNotice(t("checkoutCanceled"));
        }
    }, [pollStripeEntitlement]);

    // Desktop app (Windows / macOS): Stripe opens in the user's browser, so the app never sees the
    // payment finish (the success page loads in that browser, not here). When the person comes back
    // to the app within 10 minutes of starting a checkout, read their access status once so a
    // completed payment shows up without a manual refresh.
    const returnRefreshRunningRef = React.useRef(false);
    useEffect(() => {
        if (typeof window === "undefined" || !isDesktopBillingAvailable()) return;

        const onWindowFocus = () => {
            const startedAt = Number(window.localStorage.getItem(PENDING_STRIPE_CHECKOUT_KEY) ?? 0);
            const recent = Number.isFinite(startedAt) && startedAt > 0 && Date.now() - startedAt < 10 * 60 * 1000;
            if (!recent || returnRefreshRunningRef.current) return;

            returnRefreshRunningRef.current = true;
            refreshAccessStatus()
                .then((status) => {
                    if (status?.isValid) {
                        window.localStorage.removeItem(PENDING_STRIPE_CHECKOUT_KEY);
                    }
                    setNotice(describeEntitlement(status));
                })
                .catch(() => undefined)
                .finally(() => {
                    returnRefreshRunningRef.current = false;
                });
        };

        window.addEventListener("focus", onWindowFocus);
        return () => window.removeEventListener("focus", onWindowFocus);
    }, [refreshAccessStatus, describeEntitlement]);

    // One action at a time. `actionLoading` only disables the buttons after a re-render; the ref
    // changes synchronously, so a fast double click cannot start two checkout or billing-portal
    // sessions in the meantime.
    const actionLockRef = React.useRef(false);
    const runExclusive = async (action: () => Promise<void>) => {
        if (actionLockRef.current) return;
        actionLockRef.current = true;
        setActionLoading(true);
        try {
            await action();
        } finally {
            actionLockRef.current = false;
            setActionLoading(false);
        }
    };

    const handleStripeSubscribe = async () => {
        if (!canPurchase) return goToSignIn();
        // Checkout starts only from a price the backend has confirmed: never from nothing, and never from a guess.
        if (!canSubscribe) {
            stripePricing.refresh().catch(() => undefined);
            notify(t("errorTitle"), t("pricingUnavailable"));
            return;
        }
        await runExclusive(async () => {
            try {
                // The price shown goes along only so the server can tell if it changed; the server selects what is charged.
                await startStripeCheckout(identity, stripePricing.pricing);
            } catch (e) {
                if (isPurchaseAuthRequiredError(e)) {
                    goToSignIn();
                    return;
                }
                const priceChange = readPriceChangedError(e);
                if (priceChange) {
                    // The price changed since this screen showed it. Show the new one; nothing was charged.
                    if (priceChange.updated) stripePricing.applyPricing(priceChange.updated);
                    else stripePricing.refresh().catch(() => undefined);
                    notify(t("errorTitle"), t("priceChangedNotice"));
                    return;
                }
                const message = isExternalBillingOpenError(e)
                    ? t("billingOpenFailed")
                    : e instanceof Error ? e.message : t("actionFailed");
                notify(t("errorTitle"), message);
            }
        });
    };

    const handleManageBilling = async () => {
        if (!canPurchase) return goToSignIn();
        await runExclusive(async () => {
            try {
                if (subscriptionSource === "workspace") {
                    await refreshSubscription(true);
                    return;
                }

                await startStripePortal(identity);
            } catch (e) {
                if (isPurchaseAuthRequiredError(e)) {
                    goToSignIn();
                    return;
                }
                const message = isExternalBillingOpenError(e)
                    ? t("billingOpenFailed")
                    : e instanceof Error ? e.message : t("actionFailed");
                notify(t("errorTitle"), message);
            }
        });
    };

    const handleRefreshAccess = async () => {
        await runExclusive(async () => {
            try {
                const status = await refreshAccessStatus();
                setNotice(describeEntitlement(status));
            } catch (e) {
                const message = e instanceof Error ? e.message : t("actionFailed");
                notify(t("errorTitle"), message);
            }
        });
    };

    if (isLoading) {
        return (
            <View style={styles.center}>
                <ActivityIndicator size="large" color="#007AFF" />
            </View>
        );
    }

    return (
        <ScrollView style={styles.container} contentContainerStyle={styles.content}>
            {/* Header Section */}
            <View style={styles.header}>
                <Text style={styles.preHeading}>{t("upgradeYourExperience")}</Text>
                <Text style={[styles.mainHeading, isNarrow ? styles.mainHeadingNarrow : null]}>Health Age <Text style={styles.blue}>Pro</Text></Text>
                <Text style={styles.subHeading}>{t("premiumSubtitle")}</Text>
            </View>

            <View style={[styles.grid, isDesktop ? styles.row : styles.column, isNarrow ? styles.gridNarrow : null]}>

                {/* Left Column: Benefits (The "Why") */}
                <View style={[styles.card, isNarrow ? styles.cardNarrow : null]}>
                    <Text style={styles.cardTitle}>{t("proFeatures")}</Text>
                    {PRO_FEATURE_KEYS.map((key) => (
                        <View key={key} style={styles.featureRow}>
                            <Text style={styles.check}>✓</Text>
                            <Text style={styles.featureText}>{t(key)}</Text>
                        </View>
                    ))}
                </View>

                {/* Middle Column: Subscription (The "Action") */}
                <View style={[styles.card, styles.highlightCard, isNarrow ? styles.cardNarrow : null]}>
                    <Text style={styles.cardTitle}>{t("annualPlan")}</Text>
                    {canPurchase ? (
                        stripePricing.status === "ready" && stripePricing.pricing ? (
                            <Text style={styles.price}>{formatSubscriptionPrice(stripePricing.pricing)}<Text style={styles.period}>{t("perYear")}</Text></Text>
                        ) : stripePricing.status === "error" ? (
                            <View style={styles.priceUnavailable}>
                                <Text style={styles.priceUnavailableText}>{t("pricingUnavailable")}</Text>
                                <TouchableOpacity onPress={() => stripePricing.refresh()} accessibilityRole="button">
                                    <Text style={styles.refreshLink}>{t("retryLabel")}</Text>
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <ActivityIndicator size="small" color="#3B82F6" style={styles.priceLoading} />
                        )
                    ) : null}
                    {notice ? (
                        <View style={styles.noticeBox}>
                            <Text style={styles.noticeText}>{notice}</Text>
                        </View>
                    ) : null}

                    {!canPurchase ? (
                        // Guest: no price, Subscribe or refresh - only the way to sign in. Pro is
                        // bought by, and belongs to, a HealthAge account.
                        <View style={styles.guestContainer}>
                            <Text style={styles.guestTitle}>{t("signInRequired")}</Text>
                            <Text style={styles.guestDesc}>{t("purchaseRequiresAccountDesc")}</Text>
                            <TouchableOpacity
                                style={styles.subscribeBtn}
                                onPress={() => goToSignIn("SignIn")}
                                accessibilityRole="button"
                            >
                                <Text style={styles.subscribeBtnText} numberOfLines={1}>{t("signIn")}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.createAccountButton}
                                onPress={() => goToSignIn("SignUp")}
                                accessibilityRole="button"
                            >
                                <Text style={styles.createAccountLink}>{t("createAccount")}</Text>
                            </TouchableOpacity>
                        </View>
                    ) : isSubscribed ? (
                        <View style={styles.activeContainer}>
                            <Text style={styles.activeText}>
                                {subscriptionSource === "workspace"
                                    ? t("workspaceAccessActive")
                                    : t("subscriptionActive")}
                            </Text>
                            <Text style={styles.statusText}>
                                {t("Rs_Source")}: {subscriptionSource}
                                {providerStatus ? ` • ${t("statusLabel")}: ${providerStatus}` : ""}
                                {expiryDate ? ` • ${t("activeUntil", { date: expiryDate.toLocaleDateString() })}` : ""}
                                {!autoRenewing && expiryDate ? ` • ${t("endsThisPeriod")}` : ""}
                            </Text>
                            {workspace ? (
                                <Text style={styles.workspaceText}>
                                    {workspace.name} • {workspace.role} • {workspace.memberStatus}
                                </Text>
                            ) : null}
                            <Button
                                title={subscriptionSource === "workspace" ? "refreshAccess" : "manageBilling"}
                                onPress={handleManageBilling}
                                style={styles.manageBtn}
                                disabled={actionLoading}
                            />
                        </View>
                    ) : isPollingStripe ? (
                        <View style={styles.pendingContainer}>
                            <ActivityIndicator size="small" color="#3B82F6" />
                            <Text style={styles.pendingText}>{t("confirmingPaymentStripe")}</Text>
                        </View>
                    ) : (
                        <>
                            <TouchableOpacity
                                style={[styles.subscribeBtn, actionLoading || !canSubscribe ? styles.disabledBtn : null]}
                                onPress={handleStripeSubscribe}
                                disabled={actionLoading || !canSubscribe}
                            >
                                <Text style={styles.subscribeBtnText}>
                                    {actionLoading ? t("processing") : t("subscribeWithStripe")}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.refreshButton}
                                onPress={handleRefreshAccess}
                                disabled={actionLoading}
                            >
                                <Text style={styles.refreshLink}>{t("refreshAccess")}</Text>
                            </TouchableOpacity>
                        </>
                    )}
                    {subscriptionSource === "workspace" ? (
                        <Text style={styles.secureText}>{t("noIndividualCheckoutNeeded")}</Text>
                    ) : (
                        <Text style={styles.secureText}>{t("secureCheckoutStripe")}</Text>
                    )}
                </View>

            </View>

            {/* Footer Legal */}
            <View style={styles.footer}>
                <Text style={styles.footerText}>{t("webSubscriptionsNote")}</Text>
                <View style={styles.footerLinks}>
                    <TouchableOpacity onPress={() => openExternalUrl(TERMS_OF_USE_URL)}>
                        <Text style={styles.footerLink}>{t("termsOfUse")}</Text>
                    </TouchableOpacity>
                    <Text style={styles.footerText}> • </Text>
                    <TouchableOpacity onPress={() => openExternalUrl(PRIVACY_POLICY_URL)}>
                        <Text style={styles.footerLink}>{t("privacyPolicy")}</Text>
                    </TouchableOpacity>
                </View>
            </View>
        </ScrollView>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1 },
    content: { paddingVertical: 40, alignItems: "center", paddingHorizontal: 20 },
    center: { flex: 1, justifyContent: "center", alignItems: "center" },
    header: { alignItems: "center", marginBottom: 32 },
    preHeading: { color: "#3B82F6", fontWeight: "800", fontSize: 12, letterSpacing: 1.5 },
    mainHeading: { fontSize: 42, fontWeight: "900", color: "#0F172A", marginTop: 8 },
    mainHeadingNarrow: { fontSize: 32 },
    blue: { color: "#3B82F6" },
    subHeading: { color: "#64748B", fontSize: 17, lineHeight: 26, marginTop: 10, textAlign: "center", maxWidth: 600 },

    grid: { width: "100%", maxWidth: 1100, gap: 24 },
    gridNarrow: { gap: 16 },
    row: { flexDirection: "row", alignItems: "stretch" },
    column: { flexDirection: "column" },

    card: {
        flex: 1,
        backgroundColor: "#FFFFFF",
        borderRadius: 24,
        padding: 28,
        minWidth: 0,
        borderWidth: 1,
        borderColor: "#E2E8F0",
        shadowColor: "#000",
        shadowOpacity: 0.03,
        shadowRadius: 10,
        elevation: 2,
    },
    highlightCard: {
        // No scale transform: it made this card larger than its neighbour, misaligned the pair and pushed the page
        // wider than the viewport. The blue border carries the emphasis.
        borderColor: "#3B82F6",
        borderWidth: 2,
    },
    cardNarrow: { padding: 20 },
    organizationQuestion: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    organizationChevron: { color: "#64748B", fontSize: 12, fontWeight: "800", marginStart: 10 },
    cardTitle: { fontSize: 20, fontWeight: "700", color: "#0F172A", marginBottom: 16 },
    cardSub: { color: "#64748B", fontSize: 14, marginBottom: 15 },

    featureRow: { flexDirection: "row", marginBottom: 14, alignItems: "flex-start" },
    check: { color: "#10B981", fontWeight: "900", marginEnd: 12, lineHeight: 22 },
    featureText: { color: "#475569", fontSize: 15, lineHeight: 22, flex: 1 },

    price: { fontSize: 48, fontWeight: "800", color: "#0F172A" },
    period: { fontSize: 16, color: "#64748B", fontWeight: "400" },
    // Shown in place of the price while it loads, or when it could not be loaded (never a guessed amount).
    priceLoading: { height: 58, alignSelf: "flex-start" },
    priceUnavailable: { marginBottom: 8 },
    priceUnavailableText: { color: "#B45309", fontSize: 14, lineHeight: 20 },

    bestValueTag: {
        position: "absolute",
        top: -12,
        alignSelf: "center",
        backgroundColor: "#3B82F6",
        paddingHorizontal: 12,
        paddingVertical: 4,
        borderRadius: 12,
    },
    tagText: { color: "#FFF", fontSize: 10, fontWeight: "900" },

    // Full width of its container, never narrower than its label: the same button is used for Sign In and for Subscribe.
    subscribeBtn: {
        backgroundColor: "#3B82F6",
        minHeight: 48,
        minWidth: 160,
        paddingVertical: 12,
        paddingHorizontal: 24,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        alignSelf: "stretch",
        flexShrink: 0,
        marginTop: 20,
    },
    disabledBtn: { opacity: 0.7 },
    subscribeBtnText: { color: "#FFF", fontWeight: "700", fontSize: 16, textAlign: "center" },
    noticeBox: {
        backgroundColor: "#EFF6FF",
        borderColor: "#BFDBFE",
        borderWidth: 1,
        borderRadius: 8,
        padding: 10,
        marginTop: 18,
    },
    noticeText: { color: "#1D4ED8", fontSize: 13, fontWeight: "600", textAlign: "center" },

    input: {
        backgroundColor: "#F1F5F9",
        borderRadius: 12,
        padding: 14,
        fontSize: 14,
        color: "#0F172A",
        borderWidth: 1,
        borderColor: "#E2E8F0",
        marginBottom: 16,
    },
    activateBtn: {
        borderWidth: 1,
        borderColor: "#CBD5E1",
        paddingVertical: 14,
        borderRadius: 12,
        alignItems: "center",
    },
    activateBtnText: { color: "#0F172A", fontWeight: "600" },

    // Signed-out plan card: left-aligned like the card title, with controls that fill the card instead of shrinking to their text.
    guestContainer: { alignSelf: "stretch", marginTop: 4 },
    guestTitle: { fontSize: 18, fontWeight: "700", color: "#0F172A" },
    guestDesc: { fontSize: 14, lineHeight: 21, color: "#64748B", marginTop: 6 },
    createAccountButton: { alignSelf: "center", paddingVertical: 10, paddingHorizontal: 8, marginTop: 8 },
    createAccountLink: { color: "#3B82F6", fontSize: 14, fontWeight: "600", textAlign: "center", textDecorationLine: "underline" },

    manageBtn: {
        marginTop: 20,
        marginBottom: 8,
        paddingVertical: 12,
        paddingHorizontal: 24,
        minWidth: 180,
        alignSelf: "center",
    },
    activeContainer: { marginTop: 20, alignItems: "center" },
    activeText: { color: "#10B981", fontWeight: "700", fontSize: 14 },
    statusText: { color: "#64748B", fontSize: 12, marginTop: 8, textAlign: "center" },
    workspaceText: { color: "#475569", fontSize: 13, marginTop: 8, textAlign: "center" },
    pendingContainer: {
        alignItems: "center",
        justifyContent: "center",
        gap: 10,
        marginTop: 24,
        minHeight: 86,
    },
    pendingText: { color: "#3B82F6", fontSize: 14, fontWeight: "700" },

    // Sits at the bottom of the plan card when the card is stretched to match its neighbour, instead of leaving a gap beneath the button.
    secureText: { fontSize: 12, color: "#94A3B8", textAlign: "center", marginTop: "auto", paddingTop: 16 },
    refreshButton: { alignItems: "center" },
    refreshLink: { color: "#3B82F6", fontSize: 13, textAlign: "center", marginTop: 20, textDecorationLine: "underline" },

    footer: { marginTop: 40, width: "100%", maxWidth: 800 },
    footerText: { textAlign: "center", color: "#94A3B8", fontSize: 12, lineHeight: 18 },
    footerLinks: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: 8 },
    footerLink: { color: "#3B82F6", fontSize: 13, fontWeight: "700", textDecorationLine: "underline" },
});

export default PurchaseScreenWeb;
