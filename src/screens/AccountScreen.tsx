import React from "react";
import {
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { Crown, LogOut, RefreshCw, User, Users } from "lucide-react-native";

import { useAuth } from "../context/authContext";
import { useSubscription } from "../context/subScriptionContext";
import { useTranslation } from "react-i18next";
import { notify } from "../components/utils/notify";

/**
 * The account ("profile") screen. Mobile: the Account bottom tab. Desktop (Windows/macOS/wide web):
 * the "Account" screen opened from the avatar in the top navbar (DrawerNavigator.tsx).
 *
 * Everything shown comes from the existing auth and subscription contexts - the same source of
 * truth as the rest of the app. There is no profile editing here: the backend has no endpoint to
 * update a profile or to change a password while signed in (only sign-up, sign-in, /auth/me and
 * the signed-out password reset), so nothing on this screen writes account data.
 */

/** From this width the content uses two columns (identity left, membership right). */
const TWO_COLUMN_MIN_WIDTH = 900;

const AccountScreen: React.FC = () => {
  const { t } = useTranslation();
  const navigation = useNavigation<any>();
  const { width } = useWindowDimensions();
  const twoColumns = width >= TWO_COLUMN_MIN_WIDTH;

  const { isAuthenticated, user, signOut, authStatus, authCheckFailure, retryAuthValidation } = useAuth();

  const {
    isSubscribed,
    subscriptionSource,
    workspace,
    providerStatus,
    refreshSubscription,
  } = useSubscription();
  const [isRefreshingAccess, setIsRefreshingAccess] = React.useState(false);
  const [isSigningOut, setIsSigningOut] = React.useState(false);
  // Refs block a second click before the busy state has re-rendered the button as disabled.
  const refreshLockRef = React.useRef(false);
  const signOutLockRef = React.useRef(false);

  const navigateToRoot = (name: "SignIn" | "SignUp") => {
    let rootNavigation: any = navigation;
    while (rootNavigation?.getParent?.()) {
      rootNavigation = rootNavigation.getParent();
    }
    rootNavigation?.navigate?.(name);
  };

  const handleLogout = async () => {
    if (signOutLockRef.current) return;
    signOutLockRef.current = true;
    setIsSigningOut(true);
    try {
      await signOut();

      // notify, not Alert.alert: the latter shows nothing on web/Electron, where narrow
      // windows show this tab.
      notify(t("signedOut"), t("signedOutDesc"));
    } catch (error) {
      notify(t("errorTitle"), t("unableToSignOut"));
    } finally {
      signOutLockRef.current = false;
      setIsSigningOut(false);
    }
  };

  const handleRefreshAccess = async () => {
    if (refreshLockRef.current) return;
    refreshLockRef.current = true;
    try {
      setIsRefreshingAccess(true);
      await refreshSubscription(true);
      notify(t("accessRefreshed"), t("accessRefreshedDesc"));
    } catch (error) {
      const message = error instanceof Error ? error.message : t("actionFailed");
      notify(t("refreshFailed"), message);
    } finally {
      refreshLockRef.current = false;
      setIsRefreshingAccess(false);
    }
  };

  const renderSubscriptionText = () => {
    // Translated: these lines were English in every language.
    if (subscriptionSource === "workspace" && workspace) {
      return t("workspaceAccessVia", { name: workspace.name });
    }

    if (subscriptionSource === "iap") {
      return t("managedByAppStores");
    }

    if (subscriptionSource === "stripe") {
      return Platform.OS === "web"
        ? t("managedByStripe")
        : t("premiumIndividualAccess");
    }

    return t("noActiveSubscription");
  };

  // The account's own name (it was showing the part of the email before "@" instead), falling back
  // to that only when no name is stored.
  const displayName = isAuthenticated
    ? user?.name?.trim() || user?.email?.split("@")[0] || t("account")
    : t("guestUser");
  const initial = isAuthenticated ? displayName.trim().charAt(0).toUpperCase() : "";

  const badge = isSubscribed ? (
    <View style={styles.proBadge}>
      <Crown size={14} color="#FFFFFF" />
      <Text style={styles.proBadgeText}>PRO</Text>
    </View>
  ) : (
    <View style={styles.freeBadge}>
      <Text style={styles.freeBadgeText}>{t("freeTier")}</Text>
    </View>
  );

  // SIGN-IN STATUS: shown when the stored sign-in could not be confirmed with the server. The person
  // stays signed in on this device (nothing is erased because a check failed); only the server
  // rejecting the sign-in ends it.
  const authNotice =
    isAuthenticated && (authStatus === "unverified" || authStatus === "checking") ? (
      <View style={styles.authNotice}>
        <Text style={styles.authNoticeText}>
          {authStatus === "checking"
            ? t("authChecking", { defaultValue: "Checking your sign-in…" })
            : t("authUnverifiedNotice", {
                reason:
                  authCheckFailure === "offline"
                    ? t("authReasonOffline", { defaultValue: "no connection to the server" })
                    : authCheckFailure === "server"
                    ? t("authReasonServer", { defaultValue: "the server is busy or unavailable" })
                    : authCheckFailure === "expired"
                    ? t("authReasonExpired", { defaultValue: "your sign-in may have expired" })
                    : t("authReasonUnexpected", { defaultValue: "an unexpected response" }),
                defaultValue:
                  "We couldn't confirm your sign-in with the server right now ({{reason}}). You are still signed in on this device and nothing has been deleted, but features that need your account may not work until it is confirmed.",
              })}
        </Text>
        <TouchableOpacity
          onPress={() => {
            void retryAuthValidation();
          }}
          disabled={authStatus === "checking"}
          accessibilityRole="button"
          accessibilityState={{ disabled: authStatus === "checking" }}
          style={[styles.textButton, authStatus === "checking" ? styles.disabled : null]}
        >
          <RefreshCw size={14} color="#0B79B5" />
          <Text style={styles.textButtonLabel}>
            {t("authTryAgain", { defaultValue: "Try again" })}
          </Text>
        </TouchableOpacity>
      </View>
    ) : null;

  // Who is signed in: avatar, name, email and the plan badge.
  const identityCard = (
    <View style={styles.card}>
      <View style={styles.identityRow}>
        <View style={styles.avatar} accessible={false}>
          {initial ? (
            <Text style={styles.avatarInitial} maxFontSizeMultiplier={1.4}>
              {initial}
            </Text>
          ) : (
            <User size={28} color="#FFFFFF" />
          )}
        </View>
        <View style={styles.identityText}>
          <Text style={styles.nameText} numberOfLines={2}>
            {displayName}
          </Text>
          <Text style={styles.emailText} numberOfLines={2}>
            {isAuthenticated ? user?.email : t("signInToSync")}
          </Text>
        </View>
      </View>
      <View style={styles.badgeRow}>{badge}</View>
    </View>
  );

  // The stored account fields, label beside value. Only what the account already has (name and
  // email); nothing technical (no ids) is shown.
  const detailsCard = isAuthenticated ? (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">
        {t("accountDetails")}
      </Text>
      <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{t("Is_Name")}</Text>
        <Text style={styles.detailValue} selectable>
          {user?.name?.trim() || "—"}
        </Text>
      </View>
      <View style={[styles.detailRow, styles.detailRowLast]}>
        <Text style={styles.detailLabel}>{t("Is_Email")}</Text>
        <Text style={styles.detailValue} selectable>
          {user?.email || "—"}
        </Text>
      </View>
    </View>
  ) : (
    // Guests: the account actions are the point of this screen.
    <View style={styles.card}>
      <Text style={styles.cardText}>{t("signInToSync")}</Text>
      <TouchableOpacity
        style={styles.primaryButton}
        onPress={() => navigateToRoot("SignIn")}
        accessibilityRole="button"
      >
        <Text style={styles.primaryButtonText}>{t("signIn")}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={() => navigateToRoot("SignUp")}
        accessibilityRole="button"
      >
        <Text style={styles.secondaryButtonText}>{t("createAccount")}</Text>
      </TouchableOpacity>
    </View>
  );

  const subscriptionCard = (
    <View style={styles.card}>
      <View style={styles.subscriptionTop}>
        <View style={styles.subscriptionIcon}>
          <Crown size={20} color="#0B9FD4" />
        </View>

        <View style={{ flex: 1 }}>
          <Text style={styles.subscriptionTitle}>
            {isSubscribed ? t("premiumActive") : t("freePlan")}
          </Text>

          <Text style={styles.subscriptionSubtitle}>{renderSubscriptionText()}</Text>
        </View>
      </View>

      {workspace ? (
        <View style={styles.workspaceBox}>
          <View style={styles.workspaceRow}>
            <Users size={16} color="#1F4F92" />
            <Text style={styles.workspaceText}>{workspace.name}</Text>
          </View>

          <Text style={styles.workspaceMeta}>
            {t("roleLabel")}: {workspace.role} • {t("statusLabel")}:{" "}
            {workspace.memberStatus}
          </Text>
        </View>
      ) : null}

      {providerStatus ? (
        <Text style={styles.providerStatus}>
          {t("providerStatusLabel")}: {providerStatus}
        </Text>
      ) : null}

      <TouchableOpacity
        style={[styles.textButton, styles.refreshButton, isRefreshingAccess ? styles.disabled : null]}
        onPress={handleRefreshAccess}
        disabled={isRefreshingAccess}
        accessibilityRole="button"
        accessibilityState={{ disabled: isRefreshingAccess, busy: isRefreshingAccess }}
      >
        <RefreshCw size={16} color="#0B79B5" />
        <Text style={styles.textButtonLabel}>
          {isRefreshingAccess ? t("refreshing") : t("refreshAccess")}
        </Text>
      </TouchableOpacity>
    </View>
  );

  const signOutButton = isAuthenticated ? (
    <TouchableOpacity
      style={[styles.logoutButton, isSigningOut ? styles.disabled : null]}
      onPress={handleLogout}
      disabled={isSigningOut}
      accessibilityRole="button"
      accessibilityState={{ disabled: isSigningOut, busy: isSigningOut }}
    >
      <LogOut size={18} color="#DC2626" />
      <Text style={styles.logoutText}>{t("signOut")}</Text>
    </TouchableOpacity>
  ) : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Centred, width-capped content: on desktop the cards must not stretch across the window. */}
        <View style={[styles.page, twoColumns ? styles.pageWide : null]}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            {t("profile")}
          </Text>

          {authNotice}

          {twoColumns ? (
            <View style={styles.columns}>
              <View style={styles.column}>
                {identityCard}
                {detailsCard}
              </View>
              <View style={styles.column}>
                {subscriptionCard}
                {signOutButton}
              </View>
            </View>
          ) : (
            <>
              {identityCard}
              {detailsCard}
              {subscriptionCard}
              {signOutButton}
            </>
          )}

          <Text style={styles.footer}>HealthAge</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default AccountScreen;

const CARD_BORDER = "#E3ECF5";

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    // A light page tint so the white cards read as cards (they were white on white).
    backgroundColor: "#F6F9FC",
  },

  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 40,
  },

  page: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },

  pageWide: {
    maxWidth: 960,
  },

  columns: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 20,
  },

  column: {
    flex: 1,
    minWidth: 0,
  },

  headerTitle: {
    fontSize: 28,
    fontWeight: "700",
    color: "#1f2a44",
    marginBottom: 16,
  },

  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    padding: 18,
    marginBottom: 16,
  },

  cardTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1f2a44",
    marginBottom: 6,
  },

  cardText: {
    fontSize: 14,
    lineHeight: 20,
    color: "#475569",
    marginBottom: 14,
  },

  identityRow: {
    flexDirection: "row",
    alignItems: "center",
  },

  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: "#0B9FD4",
    alignItems: "center",
    justifyContent: "center",
  },

  avatarInitial: {
    color: "#FFFFFF",
    fontSize: 26,
    fontWeight: "700",
  },

  identityText: {
    flex: 1,
    marginStart: 14,
    minWidth: 0,
  },

  nameText: {
    fontSize: 19,
    fontWeight: "700",
    color: "#1f2a44",
  },

  emailText: {
    marginTop: 4,
    fontSize: 14,
    color: "#64748B",
  },

  badgeRow: {
    flexDirection: "row",
    marginTop: 14,
  },

  proBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0B9FD4",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 4,
  },

  proBadgeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },

  freeBadge: {
    backgroundColor: "#E2E8F0",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },

  freeBadgeText: {
    color: "#475569",
    fontSize: 12,
    fontWeight: "700",
  },

  // Label beside value; wraps under on narrow widths or large text instead of clipping.
  detailRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "baseline",
    columnGap: 12,
    rowGap: 2,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#EEF3F8",
  },

  detailRowLast: {
    borderBottomWidth: 0,
    paddingBottom: 0,
  },

  detailLabel: {
    minWidth: 96,
    fontSize: 13,
    color: "#64748B",
    fontWeight: "600",
  },

  detailValue: {
    flexShrink: 1,
    fontSize: 15,
    color: "#1f2a44",
  },

  authNotice: {
    backgroundColor: "#FFF8E5",
    borderWidth: 1,
    borderColor: "#F0D6BA",
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    gap: 4,
  },

  authNoticeText: {
    color: "#6B4E00",
    fontSize: 13,
    lineHeight: 18,
  },

  // Text-style action with a full-size touch target (was icon + text with no padding).
  textButton: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 8,
    minHeight: 44,
    paddingVertical: 8,
    paddingEnd: 8,
  },

  textButtonLabel: {
    color: "#0B79B5",
    fontWeight: "700",
    fontSize: 14,
  },

  refreshButton: {
    marginTop: 8,
  },

  disabled: {
    opacity: 0.55,
  },

  subscriptionTop: {
    flexDirection: "row",
    alignItems: "center",
  },

  subscriptionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#E8F7FD",
    alignItems: "center",
    justifyContent: "center",
    marginEnd: 14,
  },

  subscriptionTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1f2a44",
  },

  subscriptionSubtitle: {
    marginTop: 4,
    color: "#64748B",
    fontSize: 13,
    lineHeight: 18,
  },

  workspaceBox: {
    marginTop: 16,
    backgroundColor: "#F8FBFE",
    borderRadius: 14,
    padding: 14,
  },

  workspaceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  workspaceText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "700",
    color: "#1F4F92",
  },

  workspaceMeta: {
    marginTop: 6,
    color: "#53627d",
    fontSize: 12,
  },

  providerStatus: {
    marginTop: 14,
    fontSize: 12,
    color: "#64748B",
  },

  // minHeight + padding instead of fixed heights: labels grow with large accessibility text.
  primaryButton: {
    backgroundColor: "#0B9FD4",
    minHeight: 50,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },

  primaryButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },

  secondaryButton: {
    minHeight: 50,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#D5E3F0",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },

  secondaryButtonText: {
    color: "#1F4F92",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },

  logoutButton: {
    minHeight: 50,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#F5C7C7",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },

  logoutText: {
    color: "#DC2626",
    fontSize: 15,
    fontWeight: "700",
  },

  footer: {
    marginTop: 24,
    textAlign: "center",
    color: "#94A3B8",
    fontSize: 12,
  },
});
