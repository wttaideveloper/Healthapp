import React, { createContext, useMemo, useState, useContext, useEffect, ReactNode, useCallback } from "react";
import {
    clearCachedSubscriptionStatus,
    initIAP,
    logStoreError,
    syncRevenueCatStatusToBackend,
    syncRevenueCatUser,
    verifySubscriptionStatusRevenueCat,
    verifySubscriptionStatusBackend,
    verifySubscriptionStatusSafe,
    mustUseAppStoreIapForPro,
    type SubscriptionStatus,
} from "../components/utils/purchase";
import { useAuth } from "./authContext";
import { Platform } from "react-native";

interface SubscriptionContextProps {
    isSubscribed: boolean;
    entitlementAccountId: string | null;
    autoRenewing: boolean;
    expiryDate: Date | null;
    subscriptionSource: "none" | "iap" | "workspace" | "stripe" | "mixed";
    providerStatus: string | null;
    workspace: {
        id: string;
        name: string;
        role: "owner" | "admin" | "member";
        memberStatus: "invited" | "active" | "revoked";
        plan: string | null;
        seatLimit: number | null;
        subscriptionStatus: string | null;
    } | null;
    refreshSubscription: (forceLive?: boolean) => Promise<void>;
}


const SubscriptionContext = createContext<SubscriptionContextProps>({
    isSubscribed: false,
    entitlementAccountId: null,
    autoRenewing: false,
    expiryDate: null,
    subscriptionSource: "none",
    providerStatus: null,
    workspace: null,
    refreshSubscription: async () => { },
});

interface ProviderProps {
    children: ReactNode;
}

export const SubscriptionProvider: React.FC<ProviderProps> = ({ children }) => {
    const { accessToken, user, isHydrated: isAuthHydrated, authStatus } = useAuth();
    const currentIdentityRef = React.useRef({ userId: user?.id ?? null, accessToken });
    currentIdentityRef.current = { userId: user?.id ?? null, accessToken };
    const lastUserIdRef = React.useRef<string | null>(null);
    const [isSubscribed, setIsSubscribed] = useState(false);
    const [entitlementAccountId, setEntitlementAccountId] = useState<string | null>(null);
    const [autoRenewing, setAutoRenewing] = useState(false);
    const [expiryDate, setExpiryDate] = useState<Date | null>(null);
    const [subscriptionSource, setSubscriptionSource] = useState<"none" | "iap" | "workspace" | "stripe" | "mixed">("none");
    const [providerStatus, setProviderStatus] = useState<string | null>(null);
    const [workspace, setWorkspace] = useState<SubscriptionContextProps["workspace"]>(null);

    const refreshSubscription = useCallback(async (forceLive = false) => {
        const requestedIdentity = { userId: user?.id ?? null, accessToken };
        const isRequestedIdentityCurrent = () =>
            currentIdentityRef.current.userId === requestedIdentity.userId &&
            currentIdentityRef.current.accessToken === requestedIdentity.accessToken;
        // Backend entitlement is the gate. Cached-first keeps the UI responsive.
        let result = await verifySubscriptionStatusSafe(user?.id ?? null);
        // false when a signed-in account's access could not be read from the backend this time (offline, server down).
        let backendReachable = true;
        if (forceLive) {
            if (!accessToken) {
                await clearCachedSubscriptionStatus();
                result = { isValid: false, autoRenewing: false, expiryDate: null };
                backendReachable = true;
            } else {
                if (Platform.OS !== "web") {
                    try {
                        await initIAP();
                        await syncRevenueCatUser(user?.id ?? null);
                        await syncRevenueCatStatusToBackend(
                            accessToken,
                            user?.id ?? null,
                            "status_check",
                            isRequestedIdentityCurrent
                        );
                    } catch (error) {
                        logStoreError("subscription-refresh", error);
                    }
                }

                const backendResult = await verifySubscriptionStatusBackend(
                    accessToken,
                    user?.id ?? null,
                    isRequestedIdentityCurrent
                );
                backendReachable = backendResult !== null;
                // Not being able to ask is not an answer. Keep what the backend last confirmed (it stops at its own end
                // date, see verifySubscriptionStatusSafe) instead of switching a paying customer to the free tier.
                result = backendResult ?? result;
            }
        }

        // Direct RevenueCat fallback is only for signed-out users on iOS/Android. It can no longer be
        // created by a new purchase (buying, restoring and checkout all require a signed-in account,
        // see purchaseAuth.ts); it only reads an entitlement that a guest already holds from an
        // earlier anonymous purchase, so that someone who paid keeps what they paid for. Signed-in
        // users on those platforms unlock from backend ownership to avoid sharing Apple-ID
        // purchases across accounts. Mac App Store must instead gate Pro on the
        // StoreKit/RevenueCat `pro` entitlement, including for signed-in users.
        const storeIapRequired = mustUseAppStoreIapForPro();
        let revenueCat: SubscriptionStatus | null = null;
        if (Platform.OS !== "web") {
            try {
                const hasAuthenticatedUser = Boolean(accessToken && user?.id);
                if (!hasAuthenticatedUser || storeIapRequired) {
                    await initIAP();
                    await syncRevenueCatUser(storeIapRequired ? user?.id ?? null : null);
                    revenueCat = await verifySubscriptionStatusRevenueCat();
                }
            } catch (error) {
                logStoreError("subscription-refresh-direct", error);
                revenueCat = null;
            }
        }

        const hasAuthenticatedUser = Boolean(accessToken && user?.id);
        const allowDirectRevenueCatEntitlement = !hasAuthenticatedUser;

        // Pro for a signed-in account is whatever the backend confirms. The Mac App Store build used to take the
        // StoreKit entitlement alone, which would show Pro for a purchase the backend refused (it belongs to another
        // account) or never verified. It now follows the backend too, and falls back to StoreKit only while the backend
        // cannot be reached at all, so a paying customer is not locked out by a network problem.
        const storeIapGatesPro = storeIapRequired && (!hasAuthenticatedUser || !backendReachable);

        const mergedIsValid = storeIapGatesPro
            ? Boolean(revenueCat?.isValid)
            : Boolean(result.isValid) ||
              (allowDirectRevenueCatEntitlement && Boolean(revenueCat?.isValid));
        const mergedAutoRenewing = storeIapGatesPro
            ? Boolean(revenueCat?.autoRenewing)
            : Boolean(result.autoRenewing) ||
              (allowDirectRevenueCatEntitlement && Boolean(revenueCat?.autoRenewing));
        const mergedExpiry = storeIapGatesPro
            ? revenueCat?.expiryDate ?? null
            : result.expiryDate && allowDirectRevenueCatEntitlement && revenueCat?.expiryDate
                ? result.expiryDate > revenueCat.expiryDate
                    ? result.expiryDate
                    : revenueCat.expiryDate
                : result.expiryDate ??
                  (allowDirectRevenueCatEntitlement ? revenueCat?.expiryDate : null) ??
                  null;

        const source: "none" | "iap" | "workspace" | "stripe" | "mixed" =
            !mergedIsValid
                ? "none"
                : storeIapGatesPro
                    ? "iap"
                    : allowDirectRevenueCatEntitlement && revenueCat?.isValid && result.isValid
                    ? "mixed"
                    : result.provider === "stripe"
                        ? "stripe"
                        : result.provider === "workspace"
                            ? "workspace"
                        : result.source === "individual_iap"
                            ? "iap"
                            : allowDirectRevenueCatEntitlement && revenueCat?.isValid
                                ? "iap"
                                : "none";

        // A late response from the prior signed-in account must not replace the current
        // account's entitlement state, even if its backend request completed last.
        if (
            !isRequestedIdentityCurrent()
        ) {
            return;
        }

        setIsSubscribed((prev) => (prev === mergedIsValid ? prev : mergedIsValid));
        setAutoRenewing((prev) => (prev === mergedAutoRenewing ? prev : mergedAutoRenewing));
        setSubscriptionSource((prev) => (prev === source ? prev : source));
        const nextProviderStatus = result.providerStatus ?? revenueCat?.providerStatus ?? null;
        setProviderStatus((prev) => (prev === nextProviderStatus ? prev : nextProviderStatus));
        setWorkspace((prev) => {
            const nextWorkspace = result.workspace ?? null;
            return JSON.stringify(prev) === JSON.stringify(nextWorkspace) ? prev : nextWorkspace;
        });
        setExpiryDate((prev) => {
            const prevTime = prev ? prev.getTime() : null;
            const nextTime = mergedExpiry ? mergedExpiry.getTime() : null;
            if (prevTime === nextTime) {
                return prev;
            }
            return mergedExpiry;
        });
        // Only a live refresh associates the cached/backend result with this identity.
        // This prevents the prior account's entitlement from authorizing sync during a switch.
        if (forceLive) setEntitlementAccountId(user?.id ?? null);
    }, [accessToken, user?.id]);

    useEffect(() => {
        const bootstrapSubscription = async () => {
            // Show cached status first for immediate UI, then refresh from backend.
            await refreshSubscription(false);
            await refreshSubscription(true);
        };

        bootstrapSubscription().catch((error) => {
            console.error("Failed to bootstrap subscription state:", error);
        });
    }, [refreshSubscription]);

    useEffect(() => {
        if (!isAuthHydrated) {
            return;
        }

        const refreshOnAuthChange = async () => {
            const currentUserId = user?.id ?? null;
            if (lastUserIdRef.current !== currentUserId) {
                // Reset cached/backed values when switching accounts to avoid cross-user stale premium UI.
                await clearCachedSubscriptionStatus();
                if (currentIdentityRef.current.userId !== currentUserId) return;
                setIsSubscribed(false);
                setEntitlementAccountId(null);
                setAutoRenewing(false);
                setExpiryDate(null);
                setSubscriptionSource("none");
                setProviderStatus(null);
                setWorkspace(null);
                lastUserIdRef.current = currentUserId;
            }
            await refreshSubscription(true);
        };

        refreshOnAuthChange().catch((error) => {
            console.error("Failed to refresh subscription state:", error);
        });
    }, [accessToken, isAuthHydrated, refreshSubscription, user?.id]);

    // When the stored session goes from "could not be confirmed" back to "confirmed" (the server was
    // unreachable at launch, or answered oddly, and has now answered), entitlement is fetched again.
    // Without this a paying user who started offline stayed on the free tier until the next restart,
    // because nothing about the account itself had changed. Only that recovery triggers it: a
    // verified session turning unverified does not refresh, so a passing network blip cannot take
    // Pro away mid-session. "checking" is transient and skipped so unverified -> checking -> verified
    // still counts as a recovery.
    const lastSettledAuthStatusRef = React.useRef(authStatus);
    useEffect(() => {
        if (authStatus === "checking") {
            return;
        }
        const previous = lastSettledAuthStatusRef.current;
        lastSettledAuthStatusRef.current = authStatus;
        if (!isAuthHydrated || previous !== "unverified" || authStatus !== "verified") {
            return;
        }
        refreshSubscription(true).catch((error) => {
            console.error("Failed to refresh subscription state after the session was verified:", error);
        });
    }, [authStatus, isAuthHydrated, refreshSubscription]);

    const contextValue = useMemo(
        () => ({
            isSubscribed,
            entitlementAccountId,
            autoRenewing,
            expiryDate,
            subscriptionSource,
            providerStatus,
            workspace,
            refreshSubscription,
        }),
        [
            isSubscribed,
            entitlementAccountId,
            autoRenewing,
            expiryDate,
            subscriptionSource,
            providerStatus,
            workspace,
            refreshSubscription,
        ]
    );

    return (
        <SubscriptionContext.Provider
            value={contextValue}
        >
            {children}
        </SubscriptionContext.Provider>
    );
};

export const useSubscription = () => {
    const context = useContext(SubscriptionContext);
    if (context === undefined) {
        throw new Error("useSubscription must be used within a SubscriptionProvider");
    }
    return context;
};
