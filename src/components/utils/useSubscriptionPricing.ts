import React from "react";
import { AppState } from "react-native";
import { NavigationContext } from "@react-navigation/native";

import { fetchSubscriptionPricing } from "./subscriptionPricing";
import type { SubscriptionPricing, SubscriptionPricingStatus } from "./subscriptionPricingCore";

export type UseSubscriptionPricing = {
  status: SubscriptionPricingStatus;
  /** The server's current Stripe price. Only set while `status` is "ready". */
  pricing: SubscriptionPricing | null;
  /** Ask the backend again (the "Retry" button). Shows the loading state. */
  refresh: () => Promise<void>;
  /** Use a price the backend just sent with a "price changed" answer, without asking again. */
  applyPricing: (pricing: SubscriptionPricing) => void;
};

/**
 * The Stripe subscription price for a screen that shows it.
 *
 * While `active` is true it asks the backend: when it becomes active (the screen or modal opens, or the person signs in)
 * and whenever the app comes back to the foreground. A price already on screen stays while that is refreshed, so it does
 * not flicker; the first load, and any retry after a failure, show the loading state instead.
 *
 * Nothing is saved between runs. A purchase starts only from "ready", and the checkout request carries the price shown, so
 * the server refuses (and the screen redraws) if it is no longer the one being charged.
 */
export function useSubscriptionPricing(active: boolean): UseSubscriptionPricing {
  const [state, setState] = React.useState<{ status: SubscriptionPricingStatus; pricing: SubscriptionPricing | null }>({
    status: "idle",
    pricing: null,
  });
  // Only the newest request may change the state: an older answer arriving late is ignored.
  const latestRequest = React.useRef(0);
  const mounted = React.useRef(true);
  const hasPricing = React.useRef(false);

  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  React.useEffect(() => {
    hasPricing.current = state.pricing !== null;
  }, [state.pricing]);

  const load = React.useCallback(async (quiet: boolean) => {
    const request = ++latestRequest.current;
    if (!quiet) setState({ status: "loading", pricing: null });
    try {
      const pricing = await fetchSubscriptionPricing();
      if (!mounted.current || request !== latestRequest.current) return;
      setState({ status: "ready", pricing });
    } catch (error) {
      if (!mounted.current || request !== latestRequest.current) return;
      console.warn("[Pricing] could not load the subscription price:", error instanceof Error ? error.message : String(error));
      // A quiet refresh that fails keeps what is on screen: the server still checks the price at checkout.
      setState((current) => (quiet && current.pricing ? current : { status: "error", pricing: null }));
    }
  }, []);

  React.useEffect(() => {
    if (!active) {
      latestRequest.current += 1; // whatever is still in flight no longer matters
      return;
    }
    load(hasPricing.current).catch(() => undefined);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") load(true).catch(() => undefined);
    });
    return () => subscription.remove();
  }, [active, load]);

  const refresh = React.useCallback(() => load(false), [load]);
  const applyPricing = React.useCallback((pricing: SubscriptionPricing) => {
    latestRequest.current += 1;
    setState({ status: "ready", pricing });
  }, []);

  return { status: state.status, pricing: state.pricing, refresh, applyPricing };
}

/**
 * Whether the screen this is used in is the one showing, so its price is asked for again each time it is opened. Outside
 * a navigator (a modal, for instance) it is always true; callers combine it with their own "visible".
 */
export function useIsScreenFocused(): boolean {
  const navigation: any = React.useContext(NavigationContext);
  const [focused, setFocused] = React.useState<boolean>(() => (navigation ? navigation.isFocused() : true));

  React.useEffect(() => {
    if (!navigation) return;
    setFocused(navigation.isFocused());
    const removeFocus = navigation.addListener("focus", () => setFocused(true));
    const removeBlur = navigation.addListener("blur", () => setFocused(false));
    return () => {
      removeFocus();
      removeBlur();
    };
  }, [navigation]);

  return focused;
}
