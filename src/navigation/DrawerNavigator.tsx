import React from "react";
import { createDrawerNavigator } from "@react-navigation/drawer";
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
import UpgradeModal from "../components/upgradeModal";
import { useAuth } from "../context/authContext";
import i18n from "../components/i18n";
import CheckoutResultScreen from "../screens/CheckoutResultScreen";
import { clearCachedSubscriptionStatus } from "../components/utils/purchase";
import { useTranslation } from "react-i18next";
import { flipIcon, startEnd, switchLanguage, useDirection } from "../components/utils/rtl";
import { isMacCatalyst } from "../components/utils/platform";
import { SELECTABLE_LANGUAGES } from "../components/utils/languages";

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
          fasting?: boolean;
          heightValue?: string;
          weightValue?: string;
          bloodPressureSys?: string;
          bloodPressureDia?: string;
          bloodGlucose_mg?: string;
          bloodGlucose_mmol?: string;
          blood_glucose_mmol_points?: string;
        };
      }
    | undefined;
  HistoryScreen: undefined;
  ReportSettings: undefined;
  AboutAppScreen: undefined;
  GroupDetailsScreen: {
    groupName: string;
    groupId: number;
  };
  PrintScreen: {
    screen: string;
  };
  QuestionsScreen: {
    name?: string;
    height?: string;
    age?: string;
    gender?: string;
    weight?: string;
    bloodGlucose?: string;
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

  };
  InterestScreen: {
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
    };
  };
  FilterScreen: undefined;
  ReportScreen: {
    age: string;
    answers: { questionId: number; text: string; points: number }[];
    reportId?: string;
    reportData: {
      name?: string;
      height?: string;
      age?: string;
      gender?: string;
      weight?: string;
      heightValue: string;
      weightValue: string;
      bloodGlucose?: string;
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
          fasting?: boolean;
          heightValue?: string;
          weightValue?: string;
          bloodPressureSys?: string;
          bloodPressureDia?: string;
          bloodGlucose_mg?: string;
          bloodGlucose_mmol?: string;
          blood_glucose_mmol_points?: string;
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
    groupId: number;
  };
  FilterScreen: undefined;
  QuestionsScreen: {
    name?: string;
    height?: string;
    age?: string;
    gender?: string;
    weight?: string;
    bloodGlucose?: string;
    bloodPressure?: string;
    fasting?: boolean;
    selectedHeightUnit: string;
    selectedWeightUnit: string;
    heightValue: string;
    weightValue: string;
  };
  InterestScreen: {
    totalScore: number;
    answers: { questionId: number; text: string; points: number }[];
    reportData: {
      name: string;
      height: string;
      age: string;
      heightValue: string;
      weightValue: string;
      gender: string;
      weight: string;
      bloodGlucose: string;
      bloodPressure: string;
      fasting: boolean;
    };
  };
  ReportScreen: {
    age: string;
    answers: { questionId: number; text: string; points: number }[];
    reportId?: string;
    reportData: {
      name: string;
      height: string;
      age: string;
      gender: string;
      weight: string;
      heightValue: string;
      weightValue: string;
      bloodGlucose: string;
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
    };
  };
};
const HeaderRight = ({ navigation }) => {
  const { isSubscribed } = useSubscription();

  return isSubscribed ? null : (
    <TouchableOpacity onPress={() => navigation.navigate("Purchase")}>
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
  // Below ~1040px the full-size header needs more than the window offers (the desktop shell starts at
  // 900px), which pushed "Upgrade" past the edge and caused horizontal scrolling. Tighten spacing instead.
  const { width: windowWidth } = useWindowDimensions();
  const compact = windowWidth < COMPACT_HEADER_MAX_WIDTH;
  const initial = (user?.name?.trim()?.[0] ?? user?.email?.trim()?.[0] ?? "A").toUpperCase();
  const [currentLanguage, setCurrentLanguage] = React.useState(
    (i18n.language ?? "en").split("-")[0].toLowerCase()
  );
  const languageCode = currentLanguage;
  const languageLabel =
    languageCode === "en"
      ? "English"
      : languageCode === "hi"
      ? "हिन्दी"
      : languageCode.toUpperCase();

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
  const languageOptions = SELECTABLE_LANGUAGES.map(({ code, name }) => ({ code, label: name }));

  const goRoot = (name: string, params?: any) => {
    setReportsOpen(false);
    setLanguageOpen(false);
    navigation.navigate(name, params);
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
            <Text style={webStyles.logoutPillText}>{isAuthenticated ? "Logout" : "Login"}</Text>
          </TouchableOpacity>
          <View style={webStyles.dropdownWrap as any}>
            <TouchableOpacity
              style={[webStyles.langPill, compact ? webCompact.langPill : null]}
              onPress={() => {
                setReportsOpen(false);
                setLanguageOpen((v) => !v);
              }}
            >
              <View style={webStyles.avatar}>
                <Text style={webStyles.avatarText}>{initial}</Text>
              </View>
              <Text style={webStyles.langText}>{languageLabel}</Text>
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
            <TouchableOpacity style={webStyles.upgradeBtn} onPress={() => goRoot("Purchase")}>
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

// Minimal view of the nested navigation state that DrawerNavigator receives on route.state.
type NestedNavigationState = {
  index?: number;
  routes: { name: string; key?: string; params?: object; state?: NestedNavigationState }[];
};

/** The assessment form (healthAgeTest) route to reopen in the desktop shell. */
type AssessmentRouteToReopen = { key: string; params?: object };

/**
 * The assessment form, when it is the screen open inside the mobile shell's drawer.
 *
 * When the window grows from the mobile shell into the desktop shell, the desktop stack takes over
 * the mobile Stack's state but keeps only the routes it also has. The drawer lives inside the
 * mobile Stack's "Drawer" route, which the desktop stack does not have, so a form opened there was
 * dropped and the user landed on Home. Returning the form's route key and params lets the desktop
 * shell reopen that same form, and the same key lets the form find its in-progress answers again
 * (utils/assessmentDraft.ts). The opposite direction needs no help: the mobile Stack also has a
 * healthAgeTest route, so it keeps the desktop form's route (same key) by itself.
 */
const findAssessmentInDrawer = (
  state: NestedNavigationState | undefined
): AssessmentRouteToReopen | null => {
  if (!state?.routes?.length) return null;
  // A stack's focused route is its last one when the state has no index yet.
  const focused = state.routes[state.index ?? state.routes.length - 1];
  if (focused?.name !== "Drawer") return null;

  const drawer = focused.state;
  if (!drawer || typeof drawer.index !== "number") return null;

  const form = drawer.routes[drawer.index];
  return form?.name === "healthAgeTest" && form.key
    ? { key: form.key, params: form.params }
    : null;
};

const WebNavigator: React.FC<{ reopenAssessment?: AssessmentRouteToReopen | null }> = ({
  reopenAssessment,
}) => {
  const { isSubscribed } = useSubscription();
  const hasPremium = Boolean(isSubscribed);
  const [showUpgradeModal, setShowUpgradeModal] = React.useState(false);
  const navRef = React.useRef<any>(null);

  // Reopen the assessment form that was open in the mobile shell when the window grew into this
  // shell (see findAssessmentInDrawer). Mount-only on purpose: this navigator is mounted afresh on
  // every switch into the desktop shell. navRef holds a navigation object of this stack by now
  // (screenOptions runs while the stack renders), so the reset is handled by this stack itself.
  React.useEffect(() => {
    if (!reopenAssessment) return;
    navRef.current?.reset({
      index: 1,
      routes: [
        { name: "Main" },
        { name: "healthAgeTest", key: reopenAssessment.key, params: reopenAssessment.params },
      ],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        <WebStack.Screen name="PrintScreen" component={WebPrintScreen} />
        <WebStack.Screen name="healthAgeTest" component={WebHealthAgeTestScreen} />
        <WebStack.Screen name="QuestionsScreen" component={WebQuestionsScreen} />
        <WebStack.Screen name="InterestScreen" component={WebInterestScreen} />
        <WebStack.Screen name="ReportScreen" component={WebReportScreen} />
        <WebStack.Screen name="GroupDetailsScreen" component={WebGroupDetailsScreen} />
        <WebStack.Screen name="FilterScreen" component={WebFilterScreen} />
      </WebStack.Navigator>

      <UpgradeModal
        visible={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        navigationTo={() => {
          setShowUpgradeModal(false);
          navRef.current?.navigate?.("Purchase");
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
const DrawerNavigator: React.FC<{ route?: { state?: NestedNavigationState } }> = ({ route }) => {
  const { t } = useTranslation();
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

  // Captured on the render that switches from the mobile shell to the desktop shell: route.state
  // still describes the mobile shell at that point, and that shell is about to be unmounted.
  const shownShell = React.useRef<boolean | null>(null);
  const assessmentToReopen = React.useRef<AssessmentRouteToReopen | null>(null);
  if (shownShell.current !== showDesktopShell) {
    assessmentToReopen.current =
      shownShell.current === false && showDesktopShell
        ? findAssessmentInDrawer(route?.state)
        : null;
    shownShell.current = showDesktopShell;
  }

  if (showDesktopShell) {
    return <WebNavigator reopenAssessment={assessmentToReopen.current} />;
  }

  return (
    // Mobile shell (narrow web/Electron windows, phones). On web, cardStyle bounds each card to the
    // window so the screens' own ScrollViews can scroll (see WEB_BOUNDED_CARD_STYLE); undefined on
    // native, so iOS/Android layouts are unchanged.
    <Stack.Navigator
      id={undefined}
      screenOptions={{ headerShown: false, cardStyle: WEB_BOUNDED_CARD_STYLE }}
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
  right: { flexDirection: "row", alignItems: "center", gap: 12 },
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
  langText: { color: "#111827", fontSize: 28 / 2, fontWeight: "500" },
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
