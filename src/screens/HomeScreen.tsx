import React, { useCallback } from "react";
import {
  View,
  StyleSheet,
  Image,
  Alert,
  BackHandler,
  TouchableOpacity,
  Text,
  ScrollView,
} from "react-native";
import Font from "../components/CustomisedFont";
import { icons } from "../components/images";
import { LinearGradient } from "expo-linear-gradient";
import Button from "../components/Button";
import { DrawerNavigationProp } from "@react-navigation/drawer";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { useSubscription } from "../context/subScriptionContext";
import {
  FREE_DAILY_TASK_LIMIT,
  getDailyLimitStatus,
} from "../components/utils/usageLimit";
import { useResponsiveLayout } from "../components/utils/layout";
import { confirmDialog, notify } from "../components/utils/notify";

type HomeScreenProps = {
  navigation: DrawerNavigationProp<DrawerParamList, "Main">;
};

const HomeScreen: React.FC<HomeScreenProps> = ({ navigation }) => {
  const [count, setCount] = React.useState<number>(0);
  const { isWideLayout: isWebDesktop } = useResponsiveLayout();
  const { t } = useTranslation();
  const { isSubscribed } = useSubscription();
  const hasPremium = isSubscribed;

  useFocusEffect(
    React.useCallback(() => {
      getReportCount();
    }, [isSubscribed])
  );

  const getReportCount = async () => {
    try {
      const status = await getDailyLimitStatus(Boolean(isSubscribed));
      setCount(status.used);
    } catch (error) {
      console.warn("Failed to load daily report count:", error);
      setCount(0);
    }
  };

  useFocusEffect(
    useCallback(() => {
      const backAction = () => {
        Alert.alert(t("exitApp"), t("appExitConfirmation"), [
          {
            text: t("Hs_Cancel"),
            onPress: () => null,
            style: "cancel",
          },
          {
            text: t("Fs_Close"),
            onPress: () => BackHandler.exitApp(),
          },
        ]);
        return true; // Prevent default behavior (going back)
      };

      const backHandler = BackHandler.addEventListener(
        "hardwareBackPress",
        backAction
      );

      return () => backHandler.remove(); // Cleanup
    }, [])
  );

  const onStartAssessment = async () => {
    if (hasPremium) {
      navigation.navigate("healthAgeTest");
      return;
    }

    // Re-read the count so a stale value (or a failed read) can never grant access.
    const status = await getDailyLimitStatus(false);
    setCount(status.used);

    if (status.allowed) {
      navigation.navigate("healthAgeTest");
      return;
    }

    // notify/confirmDialog instead of Alert.alert: on web/Electron Alert.alert shows nothing, so a
    // free user at the limit pressed "Start" and got no response at all.
    if (status.countUnavailable) {
      notify(t("Error"), t("dailyLimitCheckFailed"));
      return;
    }

    // status.used, not `count`: setCount above has not re-rendered yet, so `count` is stale here.
    const goToPurchase = await confirmDialog({
      title: `${t("dailyLimit")} : ${status.used}/${FREE_DAILY_TASK_LIMIT}`,
      message: t("JoinPro"),
      confirmText: t("purchase"),
      cancelText: t("Hs_Cancel"),
    });
    if (goToPurchase) {
      navigation.navigate("Purchase");
    }
  };

  if (isWebDesktop) {
    // The wide layout is taller than many windows that still qualify as "wide" (the 60px
    // headline, CTA and a 420px hero image need roughly 800px), so it owns its vertical
    // scrolling instead of relying on the surrounding shell. Without this the content below the
    // fold was clipped and unreachable at widths 760-900 (mobile shell, no scroll container) and
    // at heights under ~800 in the desktop shell.
    return (
      <ScrollView
        style={styles.webScroll}
        contentContainerStyle={styles.webScrollContent}
        keyboardShouldPersistTaps="handled"
      >
      <LinearGradient
        colors={[
          "rgba(218,235,246,1)",
          "rgba(255,255,255,1)",
          "rgba(255,255,255,1)",
          "rgba(255,255,255,1)",
          "rgba(194,233,248,1)",
        ]}
        locations={[0, 0.34, 0.56, 0.76, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.webContainer}
      >
        <View style={styles.webHero}>
          {!hasPremium ? (
            <View style={styles.webLimitPillOuter}>
              <View style={styles.webLimitPillInner}>
                <Image source={icons.freeLimit} style={styles.webLimitLogo} />
                <Text style={styles.webLimitText}>
                  {t("dailyLimit")} {count}/{FREE_DAILY_TASK_LIMIT}
                </Text>
              </View>
            </View>
          ) : (
            <View />
          )}

          <Text style={styles.webHeadline}>{t("helpCalculateHealthAge")}</Text>

          <View style={styles.webCtaRow}>
            <TouchableOpacity onPress={onStartAssessment} activeOpacity={0.88} style={styles.webCtaBtn}>
              <LinearGradient
                colors={["#18A9E6", "#2B57A6"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.webCtaGradient}
              >
                <Text style={styles.webCtaText}>{t("startAssessment")}</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>

          <View style={styles.webImageWrap}>
            <Image source={require("../../assets/images/bg-hero.png")} style={styles.webImage} />
          </View>
        </View>
      </LinearGradient>
      </ScrollView>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.mobileScrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <View style={{ width: "100%" }}>
        {!hasPremium && (
          <View
            style={{
              width: "100%",
              flexDirection: "row",
              justifyContent: "flex-end",
            }}
          >
            <LinearGradient
              colors={["#F3E7DA", "#E8D4C4"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                padding: 2, // Border thickness
                borderRadius: 999999,
                marginEnd: 14,
                maxWidth: "92%",
                flexShrink: 1,
              }}
            >
              {/* <Image
                  source={require("../../assets/images/icon.png")}
                  style={{ width: 50, height: 50, borderRadius: 999999 }}
                ></Image> */}
              <View
                style={{
                  borderRadius: 999999,
                  flexDirection: "row",
                  justifyContent: "center",
                  alignItems: "center",
                  padding: 4,
                  gap: 6,
                  paddingHorizontal: 13,
                }}
              >
                <Image
                  source={icons.freeLimit}
                  style={{ width: 46, height: 18 }}
                ></Image>
                <View
                  style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                >
                  <Font
                    text="dailyLimit"
                    style={{
                      fontWeight: "600",
                      fontSize: 12,
                      color: "#955324",
                    }}
                  ></Font>
                  <Font
                    text={` ${count}/${FREE_DAILY_TASK_LIMIT}`}
                    style={{
                      fontWeight: "600",
                      fontSize: 12,
                      color: "#955324",
                    }}
                  ></Font>
                </View>
              </View>
            </LinearGradient>
          </View>
        )}
        <View>
          <Font
            text="helpCalculateHealthAge"
            style={{ fontWeight: "400", fontSize: 24, marginVertical: 10 }}
          ></Font>
          <View
            style={{
              width: "100%",
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <Image source={require("../../assets/images/bg-hero.png")} style={styles.mobileHeroImage} />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            {/* <Image
              source={icons.message}
              style={{ width: 64, height: 64 }}
            ></Image> */}
          </View>
        </View>
      </View>
      </ScrollView>
      <Button
        type="intro"
        style={{
          padding: 10,
          marginTop: 12,
        }}
        title="startAssessment"
        onPress={onStartAssessment}
      ></Button>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    // justifyContent: "center",
    // alignItems: "center",
    backgroundColor: "white",
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  mobileScrollContent: {
    flexGrow: 1,
  },
  welcomeText: {
    fontSize: 24,
    color: "blue",
  },
  subText: {
    fontSize: 18,
    color: "gray",
  },
  webScroll: {
    flex: 1,
  },
  webScrollContent: {
    // Fill the window when the content is shorter, grow (and scroll) when it is taller.
    flexGrow: 1,
  },
  // flexGrow, not flex: 1: inside a scroll content container `flex: 1` would pin the gradient to
  // the viewport (web) or collapse it (native) and the content would overflow it instead of
  // growing the scrollable area.
  webContainer: {
    flexGrow: 1,
    paddingTop: 44,
    paddingBottom: 46,
    paddingHorizontal: 24,
  },
  webHero: {
    flexGrow: 1,
    maxWidth: 1110,
    width: "100%",
    alignSelf: "center",
  },
  webLimitPillOuter: {
    alignSelf: "flex-end",
    borderRadius: 999,
    padding: 1,
    backgroundColor: "#F0D6BA",
    marginBottom: 20,
  },
  webLimitPillInner: {
    borderRadius: 999,
    backgroundColor: "#F9E4D0",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  webLimitLogo: {
    width: 46,
    height: 18,
  },
  webLimitText: {
    color: "#8E562A",
    fontSize: 28 / 2,
    fontWeight: "700",
  },
  webHeadline: {
    color: "#20497F",
    fontSize: 60,
    fontWeight: "700",
    lineHeight: 72,
    maxWidth: 580,
    marginBottom: 18,
  },
  webImageWrap: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: -4,
  },
  webImage: {
    width: "100%",
    maxWidth: 560,
    aspectRatio: 560 / 420,
    resizeMode: "contain",
  },
  webCtaRow: {
    marginTop: 4,
    marginBottom: 18,
    width: "100%",
    alignItems: "flex-start",
    justifyContent: "flex-start",
  },
  webCtaBtn: {
    width: "100%",
    maxWidth: 560,
    borderRadius: 999,
    overflow: "hidden",
  },
  webCtaGradient: {
    borderRadius: 999,
    paddingVertical: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  webCtaText: {
    color: "#FFFFFF",
    fontSize: 36 / 2,
    fontWeight: "600",
  },
  mobileHeroImage: {
    width: "100%",
    maxWidth: 320,
    aspectRatio: 320 / 270,
    resizeMode: "contain",
    marginTop: 8,
  },
});

export default HomeScreen;
