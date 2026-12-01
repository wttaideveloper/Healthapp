import React from "react";
import { NavigationContext } from "@react-navigation/native";
import { useTranslation } from "react-i18next";

import { useAuth } from "../../context/authContext";
import { confirmDialog } from "./notify";
import {
  hasPurchaseIdentity,
  rememberPurchaseReturn,
  type PurchaseIdentity,
} from "./purchaseAuth";

/**
 * The UI side of the "sign in before buying Pro" rule (the services enforce it again themselves,
 * see purchaseAuth.ts). The identity comes straight from authContext - the app's one source of
 * truth for who is signed in - and a signed-in FREE user can purchase: "not subscribed" is never
 * treated as "not signed in".
 *
 * - canPurchase / identity: whether the person is signed in, and the identity to hand to the
 *   purchase services.
 * - goToSignIn: opens the existing Sign in / Create account screens and remembers that the person
 *   was trying to buy, so the app returns them to the Purchase screen (not into a purchase) once
 *   they are signed in.
 * - requireAccount: runs `proceed` for a signed-in user; for a guest it explains why an account is
 *   needed and, if they agree, sends them to sign in. Nothing purchase-related starts for a guest.
 *
 * `navigationOverride` is for components that already hold a navigation object (screen headers);
 * otherwise the nearest navigation context is used. The lookup never throws, so using this in a
 * header or drawer cannot crash a screen that happens to render outside a navigation context.
 */
export function usePurchaseGate(navigationOverride?: any) {
  const { accessToken, user, isAuthenticated } = useAuth();
  const contextNavigation = React.useContext(NavigationContext);
  const navigation: any = navigationOverride ?? contextNavigation;
  const { t } = useTranslation();

  const identity = React.useMemo<PurchaseIdentity>(
    () => ({ accessToken, userId: user?.id ?? null }),
    [accessToken, user?.id]
  );
  const canPurchase = isAuthenticated && hasPurchaseIdentity(identity);

  const goToSignIn = React.useCallback(
    (screen: "SignIn" | "SignUp" = "SignIn") => {
      rememberPurchaseReturn();
      // The auth screens live at the root of the app, above the app shell.
      let rootNavigation: any = navigation;
      while (rootNavigation?.getParent?.()) {
        rootNavigation = rootNavigation.getParent();
      }
      rootNavigation?.navigate?.(screen);
    },
    [navigation]
  );

  const requireAccount = React.useCallback(
    async (proceed: () => void): Promise<boolean> => {
      if (canPurchase) {
        proceed();
        return true;
      }
      const signIn = await confirmDialog({
        title: t("signInRequired"),
        message: t("purchaseRequiresAccountDesc"),
        confirmText: t("signIn"),
        cancelText: t("Hs_Cancel"),
      });
      if (signIn) {
        goToSignIn("SignIn");
      }
      return false;
    },
    [canPurchase, goToSignIn, t]
  );

  return { canPurchase, identity, goToSignIn, requireAccount };
}
