import React from "react";
import { createDrawerNavigator, type DrawerNavigationProp } from "@react-navigation/drawer";
import AsyncStorage from "@react-native-async-storage/async-storage";
import BottomTabNavigator from "./BottomTabNavigator";
import ProfileScreen from "../screens/PurchaseScreen";
import HistoryScreen from "../screens/HistoryScreen";
import { CustomDrawerContent } from "../components/CustomDrawer";
import { Image, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { icons } from "../components/images";
import PurchaseScreen from "../screens/PurchaseScreen";
import { LinearGradient } from "expo-linear-gradient";
import Font from "../components/CustomisedFont";
import HealthAgeTest from "../screens/healthAgeTest";
import questions from "../screens/QuestionsScreen";
import QuestionsScreen from "../screens/QuestionsScreen";
import { createStackNavigator } from "@react-navigation/stack";
import BackButton from "../components/BackButton";
import { nextDesktopShell } from "../components/utils/shellBreakpoints";
import { WEB_BOUNDED_CARD_STYLE } from "../components/utils/layout";
import { shouldShowShellBack } from "../components/utils/navigationBack";
import ReportScreen from "../screens/ReportScreen";
import InterestScreen from "../screens/InterestScreen";
import ReportSettings from "../screens/ReportSettings";
import PrintScreen from "../screens/PrintScreen";
import GroupDetailsScreen from "../screens/GroupDetailsScreen";
import FilterScreen from "../screens/FilterScreen";
import { useSubscription } from "../context/subScriptionContext";
import AboutAppScreen from "../screens/AboutAppScreen";
import HomeScreen from "../screens/HomeScreen";
import AccountScreen from "../screens/AccountScreen";
import { Ionicons } from "@expo/vector-icons";
import UpgradeModal from "../components/upgradeModal";
import { useAuth } from "../context/authContext";
import i18n from "../components/i18n";
import CheckoutResultScreen from "../screens/CheckoutResultScreen";
import { clearCachedSubscriptionStatus } from "../components/utils/purchase";
import { useTranslation } from "react-i18next";
import { flipIcon, startEnd, switchLanguage, useDirection } from "../components/utils/rtl";
import { isMacCatalyst } from "../components/utils/platform";
import { SELECTABLE_LANGUAGES } from "../components/utils/languages";
import { CommonActions } from "@react-navigation/native";
import { pruneRouteDrafts } from "../components/utils/screenDraft";
import { usePurchaseGate } from "../components/utils/purchaseGate";
import { clearPurchaseReturn, consumePurchaseReturn } from "../components/utils/purchaseAuth";
import { notify } from "../components/utils/notify";
import {
  desktopStateFromMobile,
  markShellSwitch,
  mobileStateFromDesktop,
  type ShellState,
} from "./shellRoutes";

/**
 * The route params of the assessment's question and interest screens: ONE definition, used by every navigator that hosts them
 * (the drawer, the web stack and the root stack), so the lists cannot drift apart. The root stack used to keep its own copies,
 * which had fallen behind: they lacked the blood-pressure, glucose and unit fields the form really passes, and marked fields
 * required that the screens read as optional.
 */
export type QuestionsScreenParams = {
  /** The assessment form's route, whose drafts hold the answers (screenDraft.ts). Absent for saved reports. */
  assessmentKey?: string;
  name?: string;
  height?: string;
  age?: string;
  gender?: string;
  weight?: string;
  bloodGlucose?: string;
  bloodGlucoseFasting?: string;
  bloodGlucosePostMeal?: string;
  bloodPressure?: string;
  fasting?: boolean;
  selectedHeightUnit: string;
  selectedWeightUnit: string;
  heightValue: string;
  weightValue: string;
  bloodPressureSys: string;
  bloodPressureDia: string;
  bloodGlucose_mg: string;
  bloodGlucose_mmol: string;
  selectedGlucoseUnit: string;
  blood_glucose_mmol_points: string;
  selectedWaistUnit?: string;
  waist_Circumference_In?: string;
  waist_Circumference_In_points?: string;
  waist_Circumference_Cm?: string;
  waist_Circumference_Cm_points?: string;
};

export type InterestScreenParams = {
  /** The assessment form's route, whose drafts hold the answers (screenDraft.ts). Absent for saved reports. */
  assessmentKey?: string;
  totalScore: number;
  answers: { questionId: number; text: string; points: number }[];
  reportData: {
    name?: string;
    height?: string;
    age?: string;
    gender?: string;
    weight?: string;
    heightValue: string;
    weightValue: string;
    bloodGlucose?: string;
    bloodGlucoseFasting?: string;
    bloodGlucosePostMeal?: string;
    bloodPressure?: string;
    fasting?: boolean;
    bloodPressureSys: string;
    bloodPressureDia: string;
    bloodGlucose_mg: string;
    bloodGlucose_mmol: string;
    selectedGlucoseUnit: string;
    blood_glucose_mmol_points: string;
    selectedWeightUnit: string;
    selectedHeightUnit:string;
    selectedWaistUnit?: string;
    waist_Circumference_In?: string;
    waist_Circumference_In_points?: string;
    waist_Circumference_Cm?: string;
    waist_Circumference_Cm_points?: string;
  };
};

export type DrawerParamList = {
  Main: undefined;
  success: undefined;
  cancel: undefined;
  Profile: undefined;
  Settings: undefined;
  Purchase: undefined;
  healthAgeTest:
    | {
        resumeFromQuestions?: boolean;
        resumeStep?: number;
        prefill?: {
          name?: string;
          age?: string;
          gender?: string;
          selectedHeightUnit?: string;
          selectedWeightUnit?: string;
          selectedGlucoseUnit?: string;
          selectedWaistUnit?: string;
          fasting?: boolean;
          heightValue?: string;
          weightValue?: string;
          bloodPressureSys?: string;
          bloodPressureDia?: string;
          bloodGlucose_mg?: string;
          bloodGlucose_mmol?: string;
          blood_glucose_mmol_points?: string;
          bloodGlucoseFasting?: string;
          bloodGlucosePostMeal?: string;
          waist_Circumference_In?: string;
          waist_Circumference_In_points?: string;
          waist_Circumference_Cm?: string;
          waist_Circumference_Cm_points?: string;
        };
      }
    | undefined;
  HistoryScreen: undefined;
  ReportSettings: undefined;
  AboutAppScreen: undefined;
  GroupDetailsScreen: {
    groupName: string;
    groupId: string;
  };
  PrintScreen: {
    screen: string;
  };
  QuestionsScreen: QuestionsScreenParams;
  InterestScreen: InterestScreenParams;
  FilterScreen: undefined;
  /** Desktop shell only: the account (profile) screen; on mobile it is the Account bottom tab. */
  Account: undefined;
  ReportScreen: {
    /** The assessment form's route, whose drafts hold the answers (screenDraft.ts). Absent for saved reports. */
    assessmentKey?: string;
    age: string;
    answers: { questionId: number; text: string; points: number }[];
    reportId?: string;
    /** The saved report's date (YYYY-MM-DD), shown on the PDF. Absent for a report that was just created. */
    reportDate?: string;
    reportData: {
      name?: string;
      height?: string;
      age?: string;
      gender?: string;
      weight?: string;
      heightValue: string;
      weightValue: string;
      bloodGlucose?: string;
      bloodGlucoseFasting?: string;
      bloodGlucosePostMeal?: string;
      bloodPressure?: string;
      fasting?: boolean;
      healthAge?: any;
      potentialAge?: any;
      bloodPressureSys: string;
      bloodPressureDia: string;
      bloodGlucose_mg: string;
      bloodGlucose_mmol: string;
      selectedGlucoseUnit: string;
      blood_glucose_mmol_points: string;
      selectedWeightUnit: string;
      selectedHeightUnit:string;
      selectedWaistUnit?: string;
      waist_Circumference_In?: string;
      waist_Circumference_In_points?: string;
      waist_Circumference_Cm?: string;
      waist_Circumference_Cm_points?: string;
    };
  };
};
export type StackParamList = {
  Drawer: undefined;
  Profile: undefined;
  Settings: undefined;
  AboutAppScreen: undefined;
  Purchase: undefined;
  healthAgeTest:
    | {
        resumeFromQuestions?: boolean;
        resumeStep?: number;
        prefill?: {
          name?: string;
          age?: string;
          gender?: string;
          selectedHeightUnit?: string;
          selectedWeightUnit?: string;
          selectedGlucoseUnit?: string;
          selectedWaistUnit?: string;
          fasting?: boolean;
          heightValue?: string;
          weightValue?: string;
          bloodPressureSys?: string;
          bloodPressureDia?: string;
          bloodGlucose_mg?: string;
          bloodGlucose_mmol?: string;
          blood_glucose_mmol_points?: string;
          bloodGlucoseFasting?: string;
          bloodGlucosePostMeal?: string;
          waist_Circumference_In?: string;
          waist_Circumference_In_points?: string;
          waist_Circumference_Cm?: string;
          waist_Circumference_Cm_points?: string;
        };
      }
    | undefined;
  ReportSettings: undefined;
  HistoryScreen: undefined;
  PrintScreen: {
    screen: string;
  };
  GroupDetailsScreen: {
    groupName: string;
    groupId: string;
  };
  FilterScreen: undefined;
  QuestionsScreen: QuestionsScreenParams;
  InterestScreen: InterestScreenParams;
  ReportScreen: {
    /** The assessment form's route, whose drafts hold the answers (screenDraft.ts). Absent for saved reports. */
    assessmentKey?: string;
    age: string;
    answers: { questionId: number; text: string; points: number }[];
    reportId?: string;
    /** The saved report's date (YYYY-MM-DD), shown on the PDF. Absent for a report that was just created. */
    reportDate?: string;
    reportData: {
      name: string;
      height: string;
      age: string;
      gender: string;
      weight: string;
      heightValue: string;
      weightValue: string;
      bloodGlucose: string;
      bloodGlucoseFasting?: string;
      bloodGlucosePostMeal?: string;
      bloodPressure: string;
      fasting: boolean;
      healthAge?: any;
      bloodPressureSys: string;
      bloodPressureDia: string;
      bloodGlucose_mg: string;
      bloodGlucose_mmol: string;
      selectedGlucoseUnit: string;
      selectedWeightUnit: string;
      selectedHeightUnit:string;
      blood_glucose_mmol_points: string;
      potentialAge?: any;
      selectedWaistUnit?: string;
      waist_Circumference_In?: string;
      waist_Circumference_In_points?: string;
      waist_Circumference_Cm?: string;
      waist_Circumference_Cm_points?: string;
    };
  };
};
const HeaderRight = ({ navigation }: { navigation: DrawerNavigationProp<DrawerParamList> }) => {
  const { isSubscribed } = useSubscription();
  // A guest tapping Upgrade is taken through sign-in first (Pro belongs to a HealthAge account).
  const { requireAccount } = usePurchaseGate(navigation);

  return isSubscribed ? null : (
    <TouchableOpacity onPress={() => { void requireAccount(() => navigation.navigate("Purchase")); }}>
          <LinearGradient
            colors={["#FDE182", "#F6F3EC", "#CCA02D"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{
              padding: 2, // Border thickness
              borderRadius: 999999,
              marginEnd: 14,
            }}
          >
            {/* <Image
      source={require("../../assets/images/icon.png")}
      style={{ width: 50, height: 50, borderRadius: 999999 }}
    ></Image> */}
            <View
              style={{
                borderRadius: 999999,
                flexDirection: "column",
                justifyContent: "center",
                alignItems: "center",
                backgroundColor: "white",
                padding: 4,
                paddingHorizontal: 13,
              }}
            >
              <Font
                text={"UPGRADE TO"}
                style={{
                  fontSize: 8,
                  color: "#A07400",
                  fontWeight: "600",
                }}
              />
              <Image
                source={icons.proSymbol}
                style={{ width: 40, height: 18 }}
              ></Image>
            </View>
          </LinearGradient>
    </TouchableOpacity>
  );
};
const Stack = createStackNavigator<StackParamList>();
const Drawer = createDrawerNavigator<DrawerParamList>();
const WebStack = createStackNavigator<DrawerParamList>();
// WebShellHeader/WebNavigator render the desktop-style shell (top navbar, Reports
// dropdown, language switcher) for both wide web and Mac Catalyst — see
// isMacDesktop in DrawerNavigator below. They are kept DOM-safe on purpose:
// - the window/keydown listener effect below already no-ops when
//   Platform.OS !== "web", so it never runs on Mac Catalyst;
// - dropdownBackdrop's position and the language list's scrolling were made
//   native-safe (see webStyles.dropdownBackdrop and the language ScrollView)
//   instead of relying on web-only CSS (position: fixed / overflow: auto).
// Nothing here reads Platform.OS === "web" as a router condition, so this does
// not change what wide-web users see.
const WebShellHeader: React.FC<{
  navigation: any;
  hasPremium: boolean;
  onRequireUpgrade: () => void;
}> = ({ navigation, hasPremium, onRequireUpgrade }) => {
  const { t } = useTranslation();
  const { user, signOut, isAuthenticated } = useAuth();
  const { requireAccount } = usePurchaseGate(navigation);
  // Below ~1040px the full-size header needs more than the window offers (the desktop shell starts at
  // 900px), which pushed "Upgrade" past the edge and caused horizontal scrolling. Tighten spacing instead.
  const { width: windowWidth } = useWindowDimensions();
  const compact = windowWidth < COMPACT_HEADER_MAX_WIDTH;
  const initial = (user?.name?.trim()?.[0] ?? user?.email?.trim()?.[0] ?? "A").toUpperCase();
  const [currentLanguage, setCurrentLanguage] = React.useState(
    (i18n.language ?? "en").split("-")[0].toLowerCase()
  );
  const languageCode = currentLanguage;
  // The same endonym the language menu lists (only English and Hindi had one; every other
  // language showed a bare code such as "TA").
  const languageLabel =
    SELECTABLE_LANGUAGES.find((language) => language.code === languageCode)?.name ??
    languageCode.toUpperCase();

  const [reportsOpen, setReportsOpen] = React.useState(false);
  const [languageOpen, setLanguageOpen] = React.useState(false);
  const navState = navigation.getState?.();
  const currentRouteName =
    navState?.routes?.[typeof navState?.index === "number" ? navState.index : 0]?.name ?? "Main";
  const isHomeActive = currentRouteName === "Main";
  const isPurchaseActive = currentRouteName === "Purchase";
  const isHistoryActive = currentRouteName === "HistoryScreen";
  const isAboutActive = currentRouteName === "AboutAppScreen";
  const isReportsActive = currentRouteName === "PrintScreen" || currentRouteName === "ReportSettings";
  const isAccountActive = currentRouteName === "Account";
  const languageOptions = SELECTABLE_LANGUAGES.map(({ code, name }) => ({ code, label: name }));

  const goRoot = (name: string, params?: any) => {
    setReportsOpen(false);
    setLanguageOpen(false);
    // pop: go back to the screen if it is already in the stack (Home always is, at the bottom).
    // React Navigation 7's plain navigate pushes another copy instead, so every navbar click
    // grew the stack (Home > form > Home > Purchase > Home...), kept every copy mounted, and made
    // Back walk through the duplicates.
    navigation.navigate(name, params, { pop: true });
  };

  const goReports = (routeName: "PrintScreen" | "ReportSettings", params?: any) => {
    if (!hasPremium) {
      onRequireUpgrade();
      return;
    }
    goRoot(routeName, params);
  };

  const handleLogout = async () => {
    if (!isAuthenticated) {
      const parent = navigation.getParent?.();
      parent?.navigate?.("SignIn");
      return;
    }
    try {
      await signOut();
      await clearCachedSubscriptionStatus();
      goRoot("Main");
    } catch (error) {
      console.error("Web logout failed:", error);
      // Same message as the Account screen; failing silently looked like a dead button.
      notify(t("errorTitle"), t("unableToSignOut"));
    }
  };

  const handleSelectLanguage = async (code: string) => {
    try {
      setCurrentLanguage(code);
      // Close the menu before any restart prompt so the drawer never restarts
      // while it is still open - that is what left it partially visible before.
      setLanguageOpen(false);
      // Persists language + direction, then prompts for a restart only on an
      // LTR <-> RTL flip.
      await switchLanguage(code);
    } catch (error) {
      console.error("Language change failed:", error);
    }
  };

  React.useEffect(() => {
    if (Platform.OS !== "web" || (!reportsOpen && !languageOpen)) {
      return;
    }

    const closeMenus = () => {
      setReportsOpen(false);
      setLanguageOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeMenus();
      }
    };

    window.addEventListener("blur", closeMenus);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("blur", closeMenus);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [languageOpen, reportsOpen]);

  return (
    <View style={[webStyles.navbar, compact ? webCompact.navbar : null]}>
      {reportsOpen || languageOpen ? (
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => {
            setReportsOpen(false);
            setLanguageOpen(false);
          }}
          style={webStyles.dropdownBackdrop as any}
        />
      ) : null}
      <View style={webStyles.navInner}>
        <TouchableOpacity style={webStyles.brand} onPress={() => goRoot("Main")}>
          <Image source={icons.menuLogo} style={[webStyles.brandLogo, compact ? webCompact.brandLogo : null]} />
        </TouchableOpacity>

        <View style={[webStyles.links, compact ? webCompact.links : null]}>
          <TouchableOpacity
            style={[webStyles.linkBtn, compact ? webCompact.linkBtn : null, isHomeActive ? webStyles.linkBtnActive : null]}
            onPress={() => goRoot("Main")}
          >
            <Text style={[webStyles.linkText, isHomeActive ? webStyles.linkTextActive : null]}>{t("home")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[webStyles.linkBtn, compact ? webCompact.linkBtn : null, isPurchaseActive ? webStyles.linkBtnActive : null]}
            onPress={() => goRoot("Purchase")}
          >
            <Text style={[webStyles.linkText, isPurchaseActive ? webStyles.linkTextActive : null]}>{t("purchase")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[webStyles.linkBtn, compact ? webCompact.linkBtn : null, isHistoryActive ? webStyles.linkBtnActive : null]}
            onPress={() => {
              if (hasPremium) {
                goRoot("HistoryScreen");
              } else {
                onRequireUpgrade();
              }
            }}
          >
            <Text style={[webStyles.linkText, isHistoryActive ? webStyles.linkTextActive : null]}>{t("history")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[webStyles.linkBtn, compact ? webCompact.linkBtn : null, isAboutActive ? webStyles.linkBtnActive : null]}
            onPress={() => goRoot("AboutAppScreen")}
          >
            <Text style={[webStyles.linkText, isAboutActive ? webStyles.linkTextActive : null]}>{t("about")}</Text>
          </TouchableOpacity>

          <View style={webStyles.dropdownWrap as any}>
            <TouchableOpacity
              style={[webStyles.linkBtn, compact ? webCompact.linkBtn : null, isReportsActive ? webStyles.linkBtnActive : null]}
              onPress={() => {
                setLanguageOpen(false);
                setReportsOpen((v) => !v);
              }}
            >
              <Text style={[webStyles.linkText, isReportsActive ? webStyles.linkTextActive : null]}>{t("reports")}</Text>
              <Text style={webStyles.caret}>▼</Text>
            </TouchableOpacity>
            {reportsOpen ? (
              <View style={[webStyles.dropdown as any, webStyles.reportsDropdown, startEnd({ start: 0 })]}>
                <TouchableOpacity
                  style={webStyles.dropdownItemStacked}
                  onPress={() => goReports("PrintScreen", { screen: "Questionnaire" })}
                >
                  <View style={webStyles.dropdownItemHeader}>
                    <Text style={webStyles.dropdownText}>{t("PrintQuestion")}</Text>
                    {!hasPremium ? (
                      <Image source={icons.proSymbol} style={webStyles.proPill} />
                    ) : null}
                  </View>
                  {!hasPremium ? (
                    <Text style={webStyles.dropdownItemHelper}>
                      {t("menuTooltipQuestionnaire")}
                    </Text>
                  ) : null}
                </TouchableOpacity>

                <View style={webStyles.dropdownDivider} />

                <TouchableOpacity
                  style={webStyles.dropdownItemStacked}
                  onPress={() => goReports("PrintScreen", { screen: "Report" })}
                >
                  <View style={webStyles.dropdownItemHeader}>
                    <Text style={webStyles.dropdownText}>{t("printReportLabel")}</Text>
                    {!hasPremium ? (
                      <Image source={icons.proSymbol} style={webStyles.proPill} />
                    ) : null}
                  </View>
                  {!hasPremium ? (
                    <Text style={webStyles.dropdownItemHelper}>
                      {t("menuTooltipPrintReport")}
                    </Text>
                  ) : null}
                </TouchableOpacity>

                <View style={webStyles.dropdownDivider} />

                <TouchableOpacity
                  style={webStyles.dropdownItemStacked}
                  onPress={() => goReports("ReportSettings")}
                >
                  <View style={webStyles.dropdownItemHeader}>
                    <Text style={webStyles.dropdownText}>{t("reportSetting")}</Text>
                    {!hasPremium ? (
                      <Image source={icons.proSymbol} style={webStyles.proPill} />
                    ) : null}
                  </View>
                  {!hasPremium ? (
                    <Text style={webStyles.dropdownItemHelper}>
                      {t("menuTooltipReportSettings")}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

        </View>

        <View style={[webStyles.right, compact ? webCompact.right : null]}>
          <TouchableOpacity style={webStyles.logoutPillBtn} onPress={handleLogout}>
            <Text style={webStyles.logoutPillText}>{isAuthenticated ? t("signOut") : t("signIn")}</Text>
          </TouchableOpacity>
          {/* Profile entry: avatar + "Profile", so it is obvious where the profile is (a bare
              avatar was not). The avatar used to sit inside the language pill and only opened the
              language menu. goRoot's pop returns to an open profile instead of stacking another
              copy. In the compact header (below 1040px) only the avatar fits; if the full header
              is ever too tight (long translations) the label is shortened with "..." rather than
              pushing the header into horizontal scrolling. */}
          <TouchableOpacity
            style={[
              webStyles.accountBtn,
              compact ? webStyles.accountBtnCompact : null,
              isAccountActive ? webStyles.accountBtnActive : null,
            ]}
            onPress={() => goRoot("Account")}
            accessibilityRole="button"
            accessibilityLabel={t("profile")}
            accessibilityState={{ selected: isAccountActive }}
          >
            <View style={webStyles.avatar}>
              {isAuthenticated ? (
                <Text style={webStyles.avatarText} maxFontSizeMultiplier={1.3}>{initial}</Text>
              ) : (
                <Ionicons name="person" size={14} color="#FFFFFF" />
              )}
            </View>
            {compact ? null : (
              <Text
                style={[webStyles.accountText, isAccountActive ? webStyles.accountTextActive : null]}
                numberOfLines={1}
              >
                {t("profile")}
              </Text>
            )}
          </TouchableOpacity>
          <View style={webStyles.dropdownWrap as any}>
            <TouchableOpacity
              style={[webStyles.langPill, compact ? webCompact.langPill : null]}
              onPress={() => {
                setReportsOpen(false);
                setLanguageOpen((v) => !v);
              }}
              accessibilityRole="button"
              accessibilityLabel={t("selectLanguage")}
            >
              <Text style={webStyles.langText} numberOfLines={1}>{languageLabel}</Text>
              <Text style={webStyles.caret}>▼</Text>
            </TouchableOpacity>
            {languageOpen ? (
              // The list is taller than languageDropdown's maxHeight, so it relies on
              // scrolling to reach every language. CSS overflowY only works on web;
              // ScrollView makes it scrollable on native (Mac Catalyst) too, and is a
              // no-op behavioral change on web (renders the same scrollable box there).
              <ScrollView
                style={[webStyles.dropdown as any, webStyles.languageDropdown, startEnd({ end: 0 })]}
              >
                {languageOptions.map((option) => {
                  const active = option.code === languageCode;
                  return (
                    <TouchableOpacity
                      key={option.code}
                      style={webStyles.dropdownItem}
                      onPress={() => handleSelectLanguage(option.code)}
                    >
                      <Text style={[webStyles.dropdownText, active ? webStyles.dropdownTextActive : null]}>
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
          </View>

          {!hasPremium ? (
            <TouchableOpacity
              style={webStyles.upgradeBtn}
              onPress={() => { void requireAccount(() => goRoot("Purchase")); }}
            >
              <Text style={webStyles.upgradeText}>{t("UpgradeTo")}</Text>
              <Image source={icons.proSymbol} style={webStyles.upgradeProIcon} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
};

// The page wrappers and the wrapped screens live at MODULE level on purpose. When they were created
// inside WebNavigator, every render produced brand-new component types, so React Navigation
// unmounted and remounted every screen on each render. DrawerNavigator re-renders on every window
// resize (useWindowDimensions), so resizing the window wiped in-progress state (for example the
// assessment answers). Stable identities keep screens mounted while the window is resized.
const WebPage: React.FC<{ children: React.ReactNode; routeName?: string }> = ({ children, routeName }) => {
  return (
    <View style={webStyles.page}>
      <View style={webStyles.pageInner}>
        {shouldShowShellBack(routeName) ? (
          <View style={webStyles.backRow}>
            <BackButton fallback={{ name: "Main" }} />
          </View>
        ) : null}
        {children}
      </View>
    </View>
  );
};
const WebPageFullBleed: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // HomeScreen (the sole user of this wrapper) owns its vertical scrolling on every platform
  // via its own ScrollView, in both its wide and compact layouts. This wrapper therefore only
  // supplies the bounded, full-width slot: it must NOT add a second scroll container on top
  // (the old native-only ScrollView here would now nest inside Home's, and two scrollers
  // competing for the same gesture is exactly what we avoid). `page`'s web overflowY stays as
  // a harmless fallback: Home's ScrollView is bounded by this slot, so the page never overflows.
  return (
    <View style={[webStyles.page, webStyles.pageNoPadding]}>
      <View style={webStyles.pageInnerFluid}>{children}</View>
    </View>
  );
};

const wrap = <P extends object>(Component: React.ComponentType<P>) => {
  const Wrapped = (props: P) => (
    <WebPage routeName={(props as any)?.route?.name}>
      <Component {...props} />
    </WebPage>
  );
  Wrapped.displayName = `WebPage(${Component.displayName ?? Component.name ?? "Screen"})`;
  return Wrapped;
};
const wrapFullBleed = <P extends object>(Component: React.ComponentType<P>) => {
  const Wrapped = (props: P) => (
    <WebPageFullBleed>
      <Component {...props} />
    </WebPageFullBleed>
  );
  Wrapped.displayName = `WebPageFullBleed(${Component.displayName ?? Component.name ?? "Screen"})`;
  return Wrapped;
};

const WebMainScreen = wrapFullBleed(HomeScreen as any);
const WebCheckoutResultScreen = wrap(CheckoutResultScreen as any);
const WebPurchaseScreen = wrap(PurchaseScreen as any);
const WebHistoryScreen = wrap(HistoryScreen as any);
const WebAboutAppScreen = wrap(AboutAppScreen as any);
const WebReportSettingsScreen = wrap(ReportSettings as any);
const WebPrintScreen = wrap(PrintScreen as any);
const WebHealthAgeTestScreen = wrap(HealthAgeTest as any);
const WebQuestionsScreen = wrap(QuestionsScreen as any);
const WebInterestScreen = wrap(InterestScreen as any);
const WebReportScreen = wrap(ReportScreen as any);
const WebGroupDetailsScreen = wrap(GroupDetailsScreen as any);
const WebFilterScreen = wrap(FilterScreen as any);
const WebAccountScreen = wrap(AccountScreen as any);

/**
 * A guest who was sent to sign in (or create an account) to buy Pro is returned to the Purchase
 * screen once signed in. The sign-in screens replace the whole app shell on success, so this runs
 * when the new shell mounts signed in. It only OPENS the Purchase screen: nothing is purchased
 * automatically, the person reviews the plan and chooses to upgrade. The remembered request is
 * consumed once and expires (purchaseAuth.ts), so an unrelated later sign-in never lands here.
 */
const useResumePurchaseAfterSignIn = (
  navRef: React.MutableRefObject<any>,
  openPurchase: (navigation: any) => void
) => {
  const { isAuthenticated } = useAuth();
  React.useEffect(() => {
    if (isAuthenticated && consumePurchaseReturn() && navRef.current) {
      openPurchase(navRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
};

/**
 * After a shell switch, put the newly mounted shell's stack where the user was (state built by
 * shellRoutes.ts). Mount-only on purpose: each shell's navigator is mounted afresh on every switch.
 * `navRef` holds a navigation object of that stack by then (its screenOptions run while it renders),
 * so the reset is handled by that stack itself. The reset is marked as a shell switch so screens
 * moved by it keep their drafts (screenDraft.ts).
 */
const useRestoreAfterShellSwitch = (
  navRef: React.MutableRefObject<any>,
  restoreState: ShellState | null | undefined
) => {
  React.useEffect(() => {
    const navigation = navRef.current;
    if (!restoreState || !navigation) return;
    const current: ShellState | undefined = navigation.getState?.();
    let shown: ShellState | undefined = current;
    // Already showing exactly that (typically Home -> Home): resetting would only remount it.
    if (!sameTopLevelRoutes(current, restoreState)) {
      shown = withCurrentKeys(current, restoreState);
      navigation.dispatch(markShellSwitch(CommonActions.reset(shown as any)));
    }
    // Screens the switch did not carry over are gone without a navigation action (no beforeRemove
    // fired for them); drop their in-memory drafts so nothing they held lingers.
    pruneRouteDrafts(collectRouteKeys(shown));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
};

/** Every route key in a (possibly nested) navigation state. */
const collectRouteKeys = (state: ShellState | undefined, keys = new Set<string>()): Set<string> => {
  state?.routes?.forEach((route) => {
    if (route.key) keys.add(route.key);
    collectRouteKeys(route.state, keys);
  });
  return keys;
};

/**
 * Reuse the keys of routes the new shell already shows in the same place (usually Home at the
 * bottom), so the reset keeps them mounted instead of creating them a second time.
 */
const withCurrentKeys = (current: ShellState | undefined, target: ShellState): ShellState => ({
  ...target,
  routes: target.routes.map((route, i) => {
    const existing = current?.routes?.[i];
    return route.key === undefined && existing?.name === route.name && existing.key
      ? { ...route, key: existing.key }
      : route;
  }),
});

/** Same top-level route names (and keys, where the target names one) at the same focus. */
const sameTopLevelRoutes = (current: ShellState | undefined, target: ShellState): boolean => {
  if (!current?.routes || current.routes.length !== target.routes.length) return false;
  if ((current.index ?? current.routes.length - 1) !== (target.index ?? target.routes.length - 1)) {
    return false;
  }
  return target.routes.every((route, i) => {
    const existing = current.routes[i];
    return (
      existing.name === route.name &&
      (route.key === undefined || existing.key === route.key) &&
      route.state === undefined
    );
  });
};

const WebNavigator: React.FC<{ restoreState?: ShellState | null }> = ({ restoreState }) => {
  const { isSubscribed } = useSubscription();
  const hasPremium = Boolean(isSubscribed);
  const [showUpgradeModal, setShowUpgradeModal] = React.useState(false);
  const navRef = React.useRef<any>(null);
  useRestoreAfterShellSwitch(navRef, restoreState);
  useResumePurchaseAfterSignIn(navRef, (navigation) =>
    navigation.navigate("Purchase", undefined, { pop: true })
  );

  return (
    <>
      <WebStack.Navigator
        id={undefined}
        initialRouteName="Main"
        screenOptions={({ navigation }) => {
          // Capture a navigation instance so UpgradeModal can route to Purchase.
          navRef.current = navigation;
          return {
            header: () => (
              <WebShellHeader
                navigation={navigation}
                hasPremium={hasPremium}
                onRequireUpgrade={() => setShowUpgradeModal(true)}
              />
            ),
            headerShown: true,
            // Ensure the scene has a constrained height so overflow scrolling works on web.
            contentStyle: { flex: 1, minHeight: 0 } as any,
            cardStyle: { backgroundColor: "#F6FBFF", flex: 1 } as any,
          };
        }}
      >
        <WebStack.Screen name="Main" component={WebMainScreen} />
        <WebStack.Screen name="success" component={WebCheckoutResultScreen} />
        <WebStack.Screen name="cancel" component={WebCheckoutResultScreen} />
        <WebStack.Screen name="Purchase" component={WebPurchaseScreen} />
        <WebStack.Screen name="HistoryScreen" component={WebHistoryScreen} />
        <WebStack.Screen name="AboutAppScreen" component={WebAboutAppScreen} />
        <WebStack.Screen name="ReportSettings" component={WebReportSettingsScreen} />
        <WebStack.Screen
          name="PrintScreen"
          component={WebPrintScreen}
          initialParams={{ screen: "Questionnaire" }}
        />
        <WebStack.Screen name="healthAgeTest" component={WebHealthAgeTestScreen} />
        <WebStack.Screen name="QuestionsScreen" component={WebQuestionsScreen} />
        <WebStack.Screen name="InterestScreen" component={WebInterestScreen} />
        <WebStack.Screen name="ReportScreen" component={WebReportScreen} />
        <WebStack.Screen name="GroupDetailsScreen" component={WebGroupDetailsScreen} />
        <WebStack.Screen name="FilterScreen" component={WebFilterScreen} />
        {/* The account (profile) screen. On mobile it is the Account bottom tab, which the desktop
            shell has no equivalent of, so it was unreachable on Windows/macOS. */}
        <WebStack.Screen name="Account" component={WebAccountScreen} />
      </WebStack.Navigator>

      <UpgradeModal
        visible={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        navigationTo={() => {
          setShowUpgradeModal(false);
          navRef.current?.navigate?.("Purchase", undefined, { pop: true });
        }}
      />
    </>
  );
};

// Hamburger + logo header used by the drawer screens, with a Back button in front of it when the
// drawer has real history to return to (backBehavior="history" below). Main never shows it.
const DrawerMenuHeaderLeft: React.FC<{ navigation: any }> = ({ navigation }) => (
  <View
    style={{
      flexDirection: "row",
      gap: 8,
      justifyContent: "center",
      alignItems: "center",
      marginHorizontal: 20,
    }}
  >
    {navigation.canGoBack?.() ? (
      <BackButton iconOnly fallback={null} onPress={() => navigation.goBack()} />
    ) : null}
    <TouchableOpacity onPress={() => navigation.openDrawer()}>
      <Image source={icons.menu} style={{ width: 32, height: 32 }}></Image>
    </TouchableOpacity>
    <Image source={icons.menuLogo} style={{ width: 111, height: 35 }}></Image>
  </View>
);

const DrawerScreens: React.FC = () => {
  // React Navigation defaults drawerPosition to I18nManager.isRTL, which it reads
  // once when the navigator mounts. Because forceRTL() cannot re-layout a running
  // app, that default goes stale the moment the language changes and the drawer
  // stays on the old side (or half-open). Driving it from the reactive helper
  // keeps the side correct without waiting for a restart.
  const { isRTL: isRtl } = useDirection();

  return (
    <Drawer.Navigator
      id={undefined}
      // "history" makes goBack() / Android back return to the screen the user came from instead of
      // always jumping to the first route (Main).
      backBehavior="history"
      screenOptions={{ drawerPosition: isRtl ? "right" : "left" }}
      drawerContent={(props) => <CustomDrawerContent {...props} />}
      initialRouteName="Main"
    >
      <Drawer.Screen
        name="Main"
        component={BottomTabNavigator}
        options={({ navigation }) => ({
          headerStyle: {
            backgroundColor: "white",
            elevation: 1, // Remove Android shadow
            shadowOpacity: 1, // Remove iOS shadow
            borderBottomWidth: 0,
          },
          headerTitleAlign: "center",
          header: () => (
            <View
              style={{
                flexDirection: "row",
                backgroundColor: "white",
                justifyContent: "space-between",
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  gap: 8,
                  justifyContent: "center",
                  alignItems: "center",
                  marginHorizontal: 20,
                }}
              >
                <TouchableOpacity onPress={() => navigation.openDrawer()}>
                  <Image
                    source={icons.menu}
                    style={{ width: 32, height: 32 }}
                  ></Image>
                </TouchableOpacity>
                <Image
                  source={icons.menuLogo}
                  style={{ width: 111, height: 35 }}
                ></Image>
              </View>

              <HeaderRight navigation={navigation} />
            </View>
          ),
          headerTitle: () => null,
          // headerLeft: () => (
          // <View
          //   style={{
          //     flexDirection: "row",
          //     gap: 8,
          //     justifyContent: "center",
          //     alignItems: "center",
          //     marginHorizontal: 20,
          //   }}
          // >
          //   <TouchableOpacity onPress={() => navigation.openDrawer()}>
          //     <Image
          //       source={icons.menu}
          //       style={{ width: 32, height: 32 }}
          //     ></Image>
          //   </TouchableOpacity>
          //   <Image
          //     source={icons.menuLogo}
          //     style={{ width: 111, height: 35 }}
          //   ></Image>
          // </View>
          // ),
          // headerRight: () => (
          //   <TouchableOpacity onPress={() => navigation.navigate("Purchase")}>
          //     <LinearGradient
          //       colors={["#FDE182", "#F6F3EC", "#CCA02D"]}
          //       start={{ x: 0, y: 0 }}
          //       end={{ x: 1, y: 1 }}
          //       style={{
          //         padding: 2, // Border thickness
          //         borderRadius: 999999,
          //         marginEnd: 14,
          //       }}
          //     >
          //       {/* <Image
          //         source={require("../../assets/images/icon.png")}
          //         style={{ width: 50, height: 50, borderRadius: 999999 }}
          //       ></Image> */}
          //       <View
          //         style={{
          //           borderRadius: 999999,
          //           flexDirection: "column",
          //           justifyContent: "center",
          //           alignItems: "center",
          //           backgroundColor: "white",
          //           padding: 4,
          //           paddingHorizontal: 13,
          //         }}
          //       >
          //         <Font
          //           text={"UPGRADE TO"}
          //           style={{
          //             fontSize: 8,
          //             color: "#A07400",
          //             fontWeight: "600",
          //           }}
          //         />
          //         <Image
          //           source={icons.proSymbol}
          //           style={{ width: 40, height: 18 }}
          //         ></Image>
          //       </View>
          //     </LinearGradient>
          //   </TouchableOpacity>
          // ),
        })}
      />
      <Drawer.Screen
        name="Profile"
        component={ProfileScreen}
        options={({ navigation }) => ({
          headerStyle: {
            backgroundColor: "white",
            elevation: 1, // Remove Android shadow
            shadowOpacity: 1, // Remove iOS shadow
            borderBottomWidth: 0,
          },
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => <DrawerMenuHeaderLeft navigation={navigation} />,
          headerRight: () => <HeaderRight navigation={navigation} />,
        })}
      />
      <Drawer.Screen
        name="Purchase"
        component={PurchaseScreen}
        options={({ navigation }) => ({
          headerStyle: {
            backgroundColor: "white",
            elevation: 1, // Remove Android shadow
            shadowOpacity: 1, // Remove iOS shadow
            borderBottomWidth: 0,
          },
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => <DrawerMenuHeaderLeft navigation={navigation} />,
          headerRight: () => null,
        })}
      />
      <Drawer.Screen
        name="HistoryScreen"
        component={HistoryScreen}
        options={({ navigation }) => ({
          headerStyle: {
            backgroundColor: "white",
            elevation: 1, // Remove Android shadow
            shadowOpacity: 1, // Remove iOS shadow
            borderBottomWidth: 0,
          },
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => <DrawerMenuHeaderLeft navigation={navigation} />,
          headerRight: () => <HeaderRight navigation={navigation} />,
        })}
      />
      <Drawer.Screen
        name="GroupDetailsScreen"
        component={GroupDetailsScreen}
        options={({ navigation }) => ({
          headerStyle: {
            backgroundColor: "white",
            elevation: 1, // Remove Android shadow
            shadowOpacity: 1, // Remove iOS shadow
            borderBottomWidth: 0,
          },
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => <DrawerMenuHeaderLeft navigation={navigation} />,
          headerRight: () => <HeaderRight navigation={navigation} />,
        })}
      />
      <Drawer.Screen
        name="healthAgeTest"
        component={HealthAgeTest}
        options={({ navigation }) => ({
          header: () => null,
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => null,
          headerRight: () => null,
        })}
      />
      <Drawer.Screen
        name="QuestionsScreen"
        component={QuestionsScreen}
        options={({ navigation }) => ({
          header: () => null,
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => null,
          headerRight: () => null,
        })}
      />
      <Drawer.Screen
        name="InterestScreen"
        component={InterestScreen}
        options={({ navigation }) => ({
          header: () => null,
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => null,
          headerRight: () => null,
        })}
      />
      <Drawer.Screen
        name="ReportScreen"
        component={ReportScreen}
        options={({ navigation }) => ({
          header: () => null,
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => null,
          headerRight: () => null,
        })}
      />
      <Drawer.Screen
        name="ReportSettings"
        component={ReportSettings}
        options={({ navigation }) => ({
          header: () => null,
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => null,
          headerRight: () => null,
        })}
      />
      <Drawer.Screen
        name="AboutAppScreen"
        component={AboutAppScreen}
        options={({ navigation }) => ({
          headerStyle: {
            backgroundColor: "white",
            elevation: 1, // Remove Android shadow
            shadowOpacity: 1, // Remove iOS shadow
            borderBottomWidth: 0,
          },
          headerTitleAlign: "center",
          header: () => (
            <View
              style={{
                flexDirection: "row",
                backgroundColor: "white",
                justifyContent: "space-between",
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  gap: 15,
                  justifyContent: "center",
                  alignItems: "center",
                  marginHorizontal: 20,
                }}
              >
                <TouchableOpacity style={{padding:10}} onPress={() => navigation.goBack()}>
                  <Image source={icons.Arrow} style={[{ width: 10, height: 16 }, flipIcon()]}></Image>
                </TouchableOpacity>
                <Font onPress={() => navigation.goBack()} text={"aboutTheAppTitle"} style={{ fontSize: 16 ,fontWeight: 600,padding:10 }} />
              </View>

              <HeaderRight navigation={navigation} />
            </View>
          ),
          headerTitle: () => null,

        })}
      />
      <Drawer.Screen
        name="PrintScreen"
        component={PrintScreen}
        options={({ navigation }) => ({
          header: () => null,
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => null,
          headerRight: () => null,
        })}
      />
      <Drawer.Screen
        name="FilterScreen"
        component={FilterScreen}
        options={({ navigation }) => ({
          header: () => null,
          headerTitleAlign: "center",
          headerTitle: () => null,
          headerLeft: () => null,
          headerRight: () => null,
        })}
      />
    </Drawer.Navigator>
  );
};
type ShellScreenProps = {
  navigation?: {
    getState?: () => ShellState | undefined;
    addListener?: (type: "focus", callback: () => void) => () => void;
  };
  route?: { key?: string };
};

/**
 * The live navigation state of the shell (the navigator nested in this screen's route), read from
 * the navigation container.
 *
 * NOT from the `route` prop: React Navigation hands screens a cached copy of their route with
 * `state` removed (useRouteCache strips it in development builds, which is what `npm run web`
 * runs), so `route.state` was always undefined there. Every shell switch then looked like "the
 * user is on Home": the new shell was reset to Home (/Main) and the screens' drafts were pruned
 * with it. navigation.getState() returns this navigator's own state, nested route states included.
 */
const readShellState = (
  navigation: ShellScreenProps["navigation"],
  routeKey: string | undefined
): ShellState | undefined => {
  const ownState = navigation?.getState?.();
  const self = routeKey ? ownState?.routes?.find((r) => r.key === routeKey) : undefined;
  return self?.state;
};

const DrawerNavigator: React.FC<ShellScreenProps> = ({ navigation, route }) => {
  const { t } = useTranslation();
  // The app shell regaining focus while still signed out means the person left the sign-in screens
  // without signing in: forget that they wanted to buy, so a later sign-in does not open Purchase.
  const { isAuthenticated: shellIsAuthenticated } = useAuth();
  const shellAuthenticatedRef = React.useRef(shellIsAuthenticated);
  shellAuthenticatedRef.current = shellIsAuthenticated;
  React.useEffect(
    () =>
      navigation?.addListener?.("focus", () => {
        if (!shellAuthenticatedRef.current) {
          clearPurchaseReturn();
        }
      }),
    [navigation]
  );
  const { width } = useWindowDimensions();
  // Hysteresis (900 to enter, 860 to leave) so dragging a window edge across the breakpoint does
  // not flip shells back and forth; every flip swaps the navigator and remounts the screens.
  const wasDesktopShell = React.useRef(false);
  const desktopShell = nextDesktopShell(wasDesktopShell.current, width);
  wasDesktopShell.current = desktopShell;

  // Web desktop gets the top navbar layout. Web narrow (mobile-sized) uses the normal drawer UI.
  const isWebDesktop = Platform.OS === "web" && desktopShell;

  // Mac Catalyst reports Platform.OS === "ios" (same as iPhone/iPad), so the check
  // above never matches it: the Mac app fell through to the phone-sized hamburger
  // Drawer + bottom-tab shell below, stretched into a full-size Mac window (the
  // Guideline 4.2 "minimal/mobile-feeling" finding). isMacCatalyst() detects the
  // Mac Catalyst runtime specifically and is never true on iPhone/iPad/Android, so
  // this branch cannot change iOS or Android behavior.
  const isMacDesktop = isMacCatalyst() && desktopShell;

  // Mac gets the same desktop navbar shell as wide web rather than a parallel
  // reimplementation (WebNavigator/WebShellHeader below have been audited and
  // hardened to avoid DOM-only assumptions so they render correctly as native
  // Mac Catalyst views, not just in a browser). iPhone, iPad, Android, and any
  // narrow window (including a resized Mac window) keep the existing mobile shell.
  const showDesktopShell = isWebDesktop || isMacDesktop;

  // On the render that switches shells, the navigation state still describes the shell being
  // replaced: translate where the user is into the other shell (shellRoutes.ts) so the new one
  // reopens it instead of falling back to Home or to a screen cut off from the drawer. Phones
  // never switch.
  const shownShell = React.useRef<boolean | null>(null);
  const restoreState = React.useRef<ShellState | null>(null);
  if (shownShell.current !== showDesktopShell) {
    const switching = shownShell.current !== null;
    const shellState = switching ? readShellState(navigation, route?.key) : undefined;
    // No state yet means nothing was navigated in this shell (the user is on Home), so there is
    // nothing to carry over: let the new shell open normally rather than forcing a reset.
    restoreState.current = shellState
      ? showDesktopShell
        ? desktopStateFromMobile(shellState)
        : mobileStateFromDesktop(shellState)
      : null;
    shownShell.current = showDesktopShell;
  }

  if (showDesktopShell) {
    return <WebNavigator restoreState={restoreState.current} />;
  }

  return <MobileNavigator restoreState={restoreState.current} />;
};

// Mobile shell (narrow web/Electron windows, phones). On web, cardStyle bounds each card to the
// window so the screens' own ScrollViews can scroll (see WEB_BOUNDED_CARD_STYLE); undefined on
// native, so iOS/Android layouts are unchanged. screenOptions is a function only to capture a
// navigation object for useRestoreAfterShellSwitch; the options themselves are unchanged.
const MobileNavigator: React.FC<{ restoreState?: ShellState | null }> = ({ restoreState }) => {
  const navRef = React.useRef<any>(null);
  useRestoreAfterShellSwitch(navRef, restoreState);
  // Inside the drawer, like every other screen the menu opens (not the stack-level copy, which has
  // no menu).
  useResumePurchaseAfterSignIn(navRef, (navigation) =>
    navigation.navigate("Drawer", { screen: "Purchase" })
  );

  return (
    <Stack.Navigator
      id={undefined}
      screenOptions={({ navigation }) => {
        navRef.current = navigation;
        return { headerShown: false, cardStyle: WEB_BOUNDED_CARD_STYLE };
      }}
    >
      <Stack.Screen name="Drawer" component={DrawerScreens} />
      <Stack.Screen name="Profile" component={ProfileScreen} />
      <Stack.Screen name="HistoryScreen" component={HistoryScreen} />
      <Stack.Screen name="Purchase" component={PurchaseScreen} />
      <Stack.Screen name="healthAgeTest" component={HealthAgeTest} />
      <Stack.Screen name="QuestionsScreen" component={QuestionsScreen} />
      <Stack.Screen name="InterestScreen" component={InterestScreen} />
      <Stack.Screen name="ReportScreen" component={ReportScreen} />
      <Stack.Screen name="GroupDetailsScreen" component={GroupDetailsScreen} />
      <Stack.Screen name="PrintScreen" component={PrintScreen} />
      <Stack.Screen name="FilterScreen" component={FilterScreen} />
      <Stack.Screen name="AboutAppScreen" component={AboutAppScreen} />
    </Stack.Navigator>
  );
};

export default DrawerNavigator;

const COMPACT_HEADER_MAX_WIDTH = 1040;

// Spacing overrides applied to the desktop header on narrower windows.
const webCompact = StyleSheet.create({
  navbar: { paddingHorizontal: 12 },
  brandLogo: { width: 118, height: 34 },
  links: { gap: 0 },
  linkBtn: { paddingHorizontal: 7, gap: 4 },
  right: { gap: 6 },
  langPill: { paddingHorizontal: 8, gap: 6 },
});

const webStyles = StyleSheet.create({
  backRow: {
    paddingTop: 12,
    paddingBottom: 4,
    paddingHorizontal: 4,
  },
  navbar: {
    height: 74,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E8EEF5",
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
  },
  dropdownBackdrop: {
    // "fixed" is a valid CSS position on web (viewport-relative) but is not a
    // real React Native position value; on native platforms (Mac Catalyst)
    // fall back to "absolute" so this doesn't get silently dropped.
    position: Platform.OS === "web" ? "fixed" : "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
    backgroundColor: "transparent",
  },
  navInner: {
    width: "100%",
    maxWidth: 1180,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 2,
  },
  brand: { flexDirection: "row", alignItems: "center" },
  brandLogo: { width: 178, height: 50, resizeMode: "contain" },
  links: { flexDirection: "row", alignItems: "center", gap: 14 },
  linkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  linkBtnActive: {
    backgroundColor: "#EAF2FF",
  },
  linkText: { fontSize: 31 / 2, color: "#121826", fontWeight: "500" },
  linkTextActive: { color: "#0E4FAE", fontWeight: "700" },
  caret: { fontSize: 10, color: "#6B7280" },
  // flexShrink/minWidth: lets the profile label shorten instead of the header overflowing.
  right: { flexDirection: "row", alignItems: "center", gap: 12, flexShrink: 1, minWidth: 0 },
  logoutPillBtn: {
    borderWidth: 1,
    borderColor: "#F3C4C0",
    backgroundColor: "#FFF5F4",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  logoutPillText: {
    color: "#B42318",
    fontSize: 13,
    fontWeight: "700",
  },
  logoutLinkText: {
    color: "#B42318",
    fontSize: 31 / 2,
    fontWeight: "600",
  },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#DCE8F4",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
  },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "#1D4ED8",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "white", fontSize: 12, fontWeight: "700" },
  // The profile button: a pill like its neighbours (avatar + "Profile"), highlighted while the
  // profile is open. flexShrink/minWidth let the label give way before the header overflows.
  accountBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 40,
    paddingStart: 6,
    paddingEnd: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#DCE8F4",
    backgroundColor: "#FFFFFF",
    flexShrink: 1,
    minWidth: 0,
  },
  accountBtnCompact: {
    // Avatar only: a 40px circle.
    width: 40,
    paddingStart: 0,
    paddingEnd: 0,
    justifyContent: "center",
  },
  accountBtnActive: {
    borderColor: "#0E4FAE",
    backgroundColor: "#EAF2FF",
  },
  accountText: {
    flexShrink: 1,
    color: "#111827",
    fontSize: 28 / 2,
    fontWeight: "600",
  },
  accountTextActive: {
    color: "#0E4FAE",
  },
  // maxWidth: long endonyms ("Bahasa Indonesia") must not widen the header into horizontal scroll.
  langText: { color: "#111827", fontSize: 28 / 2, fontWeight: "500", maxWidth: 120 },
  upgradeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "#E0B44C",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  upgradeText: { fontSize: 11, color: "#A07400", fontWeight: "700" },
  upgradeProIcon: { width: 48, height: 18, resizeMode: "contain" },
  dropdownWrap: { position: "relative" },
  dropdown: {
    position: "absolute",
    top: 40,
    // Horizontal anchor applied inline via startEnd() so it mirrors in RTL.
    width: 220,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E6EEF6",
    borderRadius: 12,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    zIndex: 9999,
  },
  dropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  reportsDropdown: {
    width: 280,
  },
  dropdownItemStacked: {
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  dropdownItemHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dropdownItemHelper: {
    fontSize: 11,
    color: "#64748B",
    marginTop: 3,
    lineHeight: 14,
  },
  dropdownDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
  },
  dropdownText: { fontSize: 13, color: "#111827", fontWeight: "600" },
  dropdownTextActive: { color: "#0F4FA8", fontWeight: "700" },
  proPill: { width: 44, height: 18, resizeMode: "contain" },
  languageDropdown: {
    width: 190,
    // Anchored to the inline-end edge via startEnd() at the usage site.
    maxHeight: 320,
    overflowY: "auto" as any,
  },
  page: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 18,
    paddingTop: 0,
    // The web "main content" scroll container (header stays fixed above).
    overflowY: "auto" as any,
    overflowX: "hidden" as any,
    minHeight: 0,
    paddingBottom: 0,
  },
  pageInner: {
    flex: 1,
    width: "100%",
    maxWidth: 1180,
    alignSelf: "center",
    minHeight: 0,
  },
  pageNoPadding: {
    paddingHorizontal: 0,
  },
  pageInnerFluid: {
    flex: 1,
    width: "100%",
    maxWidth: "100%",
    alignSelf: "stretch",
    minHeight: 0,
  },
} as any);
