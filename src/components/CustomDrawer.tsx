import React from "react";
import {
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { DrawerContentComponentProps } from "@react-navigation/drawer";
import { useTranslation } from "react-i18next";
import { icons } from "./images";
import Font from "./CustomisedFont";
import UpgradeModal from "./upgradeModal";
import { useSubscription } from "../context/subScriptionContext";
import { useAuth } from "../context/authContext";
import { clearCachedSubscriptionStatus } from "./utils/purchase";
import { startEnd } from "./utils/rtl";
import { notify } from "./utils/notify";

export const CustomDrawerContent: React.FC<DrawerContentComponentProps> = (
  props
) => {
  const { t } = useTranslation();
  const { isSubscribed } = useSubscription();
  const { signOut, user, isAuthenticated } = useAuth();
  const hasPremium = isSubscribed;

  const [showModal, setShowModal] = React.useState(false);
  const handleLogout = async () => {
    if (!isAuthenticated) {
      props.navigation.closeDrawer();
      const parent = props.navigation.getParent();
      (parent as any)?.navigate?.("SignIn");
      return;
    }
    try {
      await signOut();
      await clearCachedSubscriptionStatus();
    } catch (error) {
      // Was unhandled: the drawer stayed open with no message.
      console.error("Sign-out failed:", error);
      notify(t("errorTitle"), t("unableToSignOut"));
      return;
    }
    props.navigation.closeDrawer();
    props.navigation.navigate("Main");
  };

  const drawerContent: Array<{
    name: string;
    iconKey: keyof typeof icons;
    navigateLocation?: string;
    subTabs?: Array<{
      name: string;
      helperKey?: string;
      iconKey: keyof typeof icons;
      navigateLocation: string;
      screen?: string;
      pro: boolean;
    }>;
  }> = [
    {
      name: "aboutTheApp",
      iconKey: "book",
      navigateLocation: "AboutAppScreen",
    },
    {
      // Apple Guideline 1.4.1: medical citations must be easy to find. This is a
      // permanent, one-tap entry point to the source list already rendered by
      // AboutAppScreen from medicalSources.ts - no data or citations duplicated.
      name: "Rs_MedicalSources",
      iconKey: "book",
      navigateLocation: "AboutAppScreen",
    },

    {
      name: "reports",
      iconKey: "report",
      // navigateLocation: "profile",
      subTabs: [
        {
          name: "PrintQuestion",
          helperKey: "menuTooltipQuestionnaire",
          iconKey: "print",
          navigateLocation: "PrintScreen",
          screen: "Questionnaire",
          pro: !hasPremium,
        },
        {
          name: "PrintReport",
          helperKey: "menuTooltipPrintReport",
          iconKey: "print",
          navigateLocation: "PrintScreen",
          screen: "Report",
          pro: !hasPremium,
        },
        {
          name: "reportSetting",
          helperKey: "menuTooltipReportSettings",
          iconKey: "report",
          navigateLocation: "ReportSettings",
          pro: !hasPremium,
        },
      ],
    },
    {
      name: "changeLanguage",
      iconKey: "changeLanguage",
      navigateLocation: "ChangeLanguage",
    },
  ];
  return (
    <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
      <View style={styles.drawerHeader}>
        {/* Profile and App Logo */}

        <Image
          source={icons.drawerBg}
          style={{ width: "100%", height: "100%" }}
        ></Image>
        <Image source={icons.drawerLogo} style={[styles.overlayImage, startEnd({ start: 30 })]} />
        <TouchableOpacity style={[styles.headerLogoutBtn, startEnd({ end: 14 })]} onPress={handleLogout}>
          <Text style={styles.headerLogoutText}>{isAuthenticated ? t("signOut") : t("signIn")}</Text>
        </TouchableOpacity>
      </View>

      {/* Drawer Options */}
      <View style={{ padding: 10 }}>
        {drawerContent.map((e, i) => (
          <React.Fragment key={i}>
            <TouchableOpacity
              style={styles.drawerItem}
              onPress={() => {
                if (e.navigateLocation) {
                  props.navigation.navigate(e.navigateLocation);
                }
              }}
            >
              <Image
                source={icons[e.iconKey]}
                style={{ width: 20, height: 20 }}
              ></Image>
              <Font text={e.name} style={styles.drawerText}></Font>
            </TouchableOpacity>
            <View style={styles.separator} />
            {e?.subTabs
              ? e?.subTabs.map((ee, index) => (
                  // `width: "90%"` plus an extra `marginStart: 30` reserved more
                  // horizontal space than the row actually had on narrow drawers
                  // (React Navigation's default drawer width can be as little as
                  // ~264px), pushing content past the right edge. 100% width with
                  // paddingStart keeps the indent inside the available box instead.
                  <View style={{ width: "100%", paddingStart: 30 }} key={index}>
                    <TouchableOpacity
                      style={[
                        styles.drawerItem,
                        { ...{ justifyContent: "space-between" } },
                      ]}
                      onPress={() =>
                        ee.navigateLocation == "PrintScreen"
                          ? hasPremium
                            ? props.navigation.navigate(ee.navigateLocation, {
                                screen: ee.screen,
                              })
                            : setShowModal(true)
                          : ee.navigateLocation == "ReportSettings"
                          ? hasPremium
                            ? props.navigation.navigate(ee.navigateLocation)
                            : setShowModal(true)
                          : props.navigation.navigate(ee.navigateLocation)
                      }
                    >
                      <View
                        style={{
                          flex: 1,
                          minWidth: 0,
                          flexDirection: "row",
                          justifyContent: "flex-start",
                          alignItems: "center",
                        }}
                      >
                        <Image
                          source={icons[ee?.iconKey]}
                          style={{ width: 20, height: 20 }}
                        ></Image>
                        <View style={{ marginStart: 10, flexShrink: 1 }}>
                          <Font text={ee.name} style={styles.drawerSubText}></Font>
                          {ee.pro && ee.helperKey ? (
                            <Text style={styles.subItemHelper}>
                              {t(ee.helperKey)}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                      {ee.pro && (
                        <Image
                          source={icons.proSymbol}
                          style={{
                            width: 44,
                            height: 20,
                            justifyContent: "flex-end",
                          }}
                        ></Image>
                      )}
                    </TouchableOpacity>
                    <View style={styles.separator} />
                    {/* <View style={styles.separator} /> */}
                    {/* <View style={{width:"50%"}}></View> */}
                  </View>
                ))
              : null}
            {/* <View style={styles.separator} /> */}
          </React.Fragment>
        ))}

        <TouchableOpacity style={styles.drawerItem} onPress={handleLogout}>
          <Image source={icons.changeLanguage} style={{ width: 20, height: 20 }} />
          <Text style={styles.logoutInlineText}>{isAuthenticated ? t("signOut") : t("signIn")}</Text>
        </TouchableOpacity>
        <View style={styles.separator} />
      </View>

      {/* You can add more items here */}

      {/* Footer Section intentionally minimal on mobile drawer to keep primary actions visible. */}
      <View style={styles.drawerFooter}>
        <Text style={styles.signedInText}>
          {user ? `Signed in as ${user.email}` : "Not signed in"}
        </Text>
      </View>
      <UpgradeModal
        visible={showModal}
        onClose={() => {
          setShowModal(false);
        }}
        navigationTo={() => {
          setShowModal(false);
          props.navigation.navigate("Purchase");
        }}
      ></UpgradeModal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  text: {
    fontSize: 20,
    fontWeight: "bold",
  },
  drawerHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    height: 185,
    // paddingTop: 50,
    // flex:1,
    // paddingBottom: 20,
    // backgroundColor: "#14517d",
  },
  overlayImage: {
    position: "absolute",
    bottom: 30, // Adjust positioning from bottom
    // Horizontal anchor applied inline via startEnd() so it mirrors in RTL.
    width: 127, // Adjust size as needed
    height: 40,
    resizeMode: "contain",
  },
  headerLogoutBtn: {
    position: "absolute",
    top: 16,
    // Horizontal anchor applied inline via startEnd() so it mirrors in RTL.
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.9)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: "rgba(0,0,0,0.12)",
  },
  headerLogoutText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  profilePic: {
    borderRadius: 40,
    marginBottom: 10,
  },
  logo: {},
  drawerItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 10,
  },
  drawerText: {
    color: "black",
    marginStart: 10,
    fontSize: 16,
    fontWeight: 500,
  },
  drawerSubText: {
    color: "#1F2937",
    fontSize: 14.5,
    fontWeight: 500,
  },
  subItemHelper: {
    color: "#6B7280",
    fontSize: 11,
    marginTop: 2,
    lineHeight: 14,
  },
  separator: {
    borderBottomWidth: 1,
    borderBottomColor: "#ddd",
    marginHorizontal: 10,
  },
  drawerFooter: {
    marginTop: "auto", // Push the footer to the bottom
    padding: 10,
    // backgroundColor: "#14517d", // Set a background color for the footer
  },
  logoutInlineText: {
    color: "#B42318",
    marginStart: 10,
    fontSize: 16,
    fontWeight: "600",
  },
  signedInText: {
    color: "#64748B",
    fontSize: 12,
    paddingHorizontal: 10,
  },
});
