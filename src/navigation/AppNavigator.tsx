import { createStackNavigator } from "@react-navigation/stack";
import React from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import ChangeLanguage from "../screens/ChangesLanguage";
import IntroScreen1 from "../screens/IntroScreen1";
import IntroScreen2 from "../screens/IntroScreen2";
import IntroScreen3 from "../screens/IntroScreen3";
import LanguageScreen from "../screens/LanguageScreen";
import DrawerNavigator from "./DrawerNavigator";
import SignInScreen from "../screens/SignInScreen";
import SignUpScreen from "../screens/SignUpScreen";
import VerifyEmailScreen from "../screens/VerifyEmailScreen";
import ForgotPasswordScreen from "../screens/ForgotPasswordScreen";
import { useAuth } from "../context/authContext";
import i18n from "../components/i18n";
import { applyDirection, LANGUAGE_STORAGE_KEY, useDirection } from "../components/utils/rtl";
import { markOnboardingCompleted, ONBOARDING_COMPLETED_KEY } from "../components/utils/startupPersistence";
import { WEB_BOUNDED_CARD_STYLE } from "../components/utils/layout";
import { useTranslation } from "react-i18next";

export type RootStackParamList = {
  Splash: undefined;
  Language: undefined;
  Intro1: undefined;
  Intro2: undefined;
  Intro3: undefined;
  SignIn: undefined;
  SignUp: undefined;
  ForgotPassword: undefined;
  VerifyEmail: { email?: string } | undefined;
  InitialScreen: undefined;
  ChangeLanguage: undefined;
};

const Stack = createStackNavigator<RootStackParamList, "RootStack">();
type StartupState = {
  status: "loading" | "ready" | "error";
  hasLanguage: boolean;
  onboardingCompleted: boolean;
};

const AppNavigator: React.FC = () => {
  const { t } = useTranslation();
  const { isHydrated, isAuthenticated } = useAuth();
  // Re-renders on language change, so `direction` is always current.
  const { direction } = useDirection();
  const [startupState, setStartupState] = React.useState<StartupState>({
    status: "loading",
    hasLanguage: false,
    onboardingCompleted: false,
  });

  const resolveInitialRoute = React.useCallback(async () => {
    setStartupState((current) => ({ ...current, status: "loading" }));
    try {
      const [language, onboardingCompleted] = await Promise.all([
        AsyncStorage.getItem(LANGUAGE_STORAGE_KEY),
        AsyncStorage.getItem(ONBOARDING_COMPLETED_KEY),
      ]);

      if (language) {
        await i18n.changeLanguage(language);
      }

      // Establish the writing direction before the first screen mounts, so an
      // RTL language renders correctly from a cold start with no reload.
      applyDirection(language);

      setStartupState({
        status: "ready",
        hasLanguage: Boolean(language),
        onboardingCompleted: onboardingCompleted === "true",
      });
    } catch (error) {
      // A storage error is unknown setup state, not evidence of a fresh install.
      // Keep the first-run screens gated until the read can be retried.
      console.error("Failed to resolve initial route:", error);
      setStartupState((current) => ({ ...current, status: "error" }));
    }
  }, []);

  React.useEffect(() => {
    void resolveInitialRoute();
  }, [resolveInitialRoute]);

  React.useEffect(() => {
    if (
      startupState.status !== "ready" ||
      !isHydrated ||
      !isAuthenticated ||
      startupState.onboardingCompleted
    ) {
      return;
    }

    // A restored authenticated session proves this device already completed setup.
    // Record that for the signed-out path too; signing out never clears this marker.
    markOnboardingCompleted()
      .then(() => setStartupState((current) => ({ ...current, onboardingCompleted: true })))
      .catch((error) => console.error("Failed to persist restored setup state:", error));
  }, [isAuthenticated, isHydrated, startupState.onboardingCompleted, startupState.status]);

  if (!isHydrated || startupState.status !== "ready") {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24 }}>
        {startupState.status === "error" ? (
          <>
            <Text style={{ color: "#475569", textAlign: "center" }}>{t("Error")}</Text>
            <TouchableOpacity onPress={() => void resolveInitialRoute()} style={{ marginTop: 16 }}>
              <Text style={{ color: "#0C9FD5", fontWeight: "600" }}>{t("checkAgain")}</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <ActivityIndicator />
            <Text style={{ marginTop: 10, color: "#475569" }}>{t("loading")}</Text>
          </>
        )}
      </View>
    );
  }

  // A stored authenticated session is also proof that a returning user has already
  // passed first-run setup. AuthProvider only sets isHydrated after checking storage.
  const setupCompleted = startupState.onboardingCompleted || isAuthenticated;
  const phase = !startupState.hasLanguage && !setupCompleted
    ? "language"
    : !setupCompleted
      ? "onboarding"
      : "app";

  // Only used when the navigator mounts (React Navigation builds the router once per mount and
  // rehydrates any later remount from the existing state), so it is the first screen of a cold
  // start, never a way to move a running navigator.
  const initialRouteName: keyof RootStackParamList =
    phase === "language"
      ? "Language"
      : phase === "onboarding"
        ? "Intro1"
        : "InitialScreen";

  return (
    <Stack.Navigator
      id="RootStack"
      // Remount the whole tree when the writing direction changes. Views laid out
      // under the previous direction keep their old geometry (forceRTL cannot
      // re-layout a running app), which is what leaves half-open drawers and
      // mirrored-margin artifacts behind after switching languages.
      //
      // The key must NOT depend on the signed-in state (it used to contain `phase`, which flips
      // when the first sign-in of an install/profile completes). That remounted the navigator in
      // the same commit in which SignIn/SignUp/VerifyEmail dispatched `replace("InitialScreen")`,
      // and the remounted navigator's stale initial state overwrote it: the person was signed in
      // but stayed on the form. Signing in or out must leave the navigator mounted.
      key={direction}
      initialRouteName={initialRouteName}
      // cardStyle bounds each card to the window on web/Electron so screen ScrollViews can scroll
      // (see WEB_BOUNDED_CARD_STYLE); it is undefined on native.
      screenOptions={{ headerShown: false, cardStyle: WEB_BOUNDED_CARD_STYLE }}
    >
      <Stack.Screen name="Language" component={LanguageScreen} />
      <Stack.Screen name="Intro1" component={IntroScreen1} />
      <Stack.Screen name="Intro2" component={IntroScreen2} />
      <Stack.Screen name="Intro3" component={IntroScreen3} />
      <Stack.Screen name="SignIn" component={SignInScreen} />
      <Stack.Screen name="SignUp" component={SignUpScreen} />
      <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
      <Stack.Screen name="VerifyEmail" component={VerifyEmailScreen} />
      <Stack.Screen name="InitialScreen" component={DrawerNavigator} />
      <Stack.Screen name="ChangeLanguage" component={ChangeLanguage} />
    </Stack.Navigator>
  );
};

export default AppNavigator;
