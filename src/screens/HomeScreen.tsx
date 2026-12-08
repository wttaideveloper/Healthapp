import React, { useCallback } from "react";
import {
  View,
  StyleSheet,
  Image,
  Alert,
  BackHandler,
  TouchableOpacity,
  Text,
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
  const { width, height, isWideLayout: isWebDesktop } = useResponsiveLayout();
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
    // The desktop shell already bounds this screen to the area below its navbar. Keep the hero
    // inside that slot instead of nesting another scroll view, which previously stretched the
    // flex-growing gradient and pushed the content far below the fold.
    return (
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
          ) : null}

          <View style={styles.webHeroContent}>
            <View style={styles.webCopy}>
              <Text
                style={[
                  styles.webHeadline,
                  width < 900 && styles.webHeadlineCompact,
                ]}
              >
                {t("helpCalculateHealthAge")}
              </Text>

              <View style={styles.webCtaRow}>
                <TouchableOpacity
                  onPress={onStartAssessment}
                  activeOpacity={0.88}
                  style={styles.webCtaBtn}
                  accessibilityRole="button"
                >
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
            </View>

            <View style={styles.webImageWrap}>
              <Image
                source={require("../../assets/images/bg-hero.png")}
                style={[
                  styles.webImage,
                  {
                    maxWidth: Math.min(480, Math.max(250, height - 220)),
                  },
                ]}
              />
            </View>
          </View>
        </View>
      </LinearGradient>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.mobileContent}>
        {!hasPremium && (
          <View style={styles.mobileLimitRow}>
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
        <View style={styles.mobileHeroBody}>
          <Font
            text="helpCalculateHealthAge"
            style={[
              styles.mobileHeadline,
              height < 650 && styles.mobileHeadlineCompact,
            ]}
          ></Font>
          <Image
            source={require("../../assets/images/bg-hero.png")}
            style={[
              styles.mobileHeroImage,
              { maxWidth: Math.min(320, Math.max(90, (height - 220) * 0.75)) },
            ]}
          />
        </View>
      <View style={styles.mobileAboutFooter}>
        <View style={styles.mobileAboutHeadingRow}>
          <Text style={styles.mobileAboutTitle}>{t("aboutTheAppTitle")}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => navigation.navigate("AboutAppScreen")}
            style={styles.mobileAboutLinkButton}
          >
            <Text style={styles.mobileAboutLink}>{t("about")}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.mobileAboutDescription} numberOfLines={2}>
          {t("aboutTheAppDesc")}
        </Text>
      </View>
      </View>
      <Button
        type="intro"
        style={{
          padding: 10,
          marginTop: 8,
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
  mobileContent: {
    flex: 1,
    minHeight: 0,
    justifyContent: "space-between",
  },
  mobileLimitRow: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "flex-end",
    minHeight: 28,
  },
  mobileHeroBody: {
    flex: 1,
    minHeight: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  mobileHeadline: {
    width: "100%",
    fontWeight: "400",
    fontSize: 24,
    lineHeight: 30,
    marginVertical: 6,
  },
  mobileHeadlineCompact: {
    fontSize: 21,
    lineHeight: 26,
  },
  mobileAboutFooter: {
    width: "100%",
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#DCE6F0",
  },
  mobileAboutHeadingRow: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    columnGap: 12,
    rowGap: 4,
    marginBottom: 4,
  },
  mobileAboutTitle: {
    flexShrink: 1,
    color: "#20497F",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "auto",
  },
  mobileAboutLinkButton: {
    minHeight: 36,
    minWidth: 44,
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  mobileAboutLink: {
    color: "#2B57A6",
    fontSize: 13,
    fontWeight: "600",
    textDecorationLine: "underline",
    textAlign: "auto",
  },
  mobileAboutDescription: {
    color: "#566478",
    fontSize: 12,
    lineHeight: 18,
    textAlign: "auto",
  },
  welcomeText: {
    fontSize: 24,
    color: "blue",
  },
  subText: {
    fontSize: 18,
    color: "gray",
  },
  webContainer: {
    flex: 1,
    justifyContent: "center",
    paddingTop: 24,
    paddingBottom: 24,
    paddingHorizontal: 24,
  },
  webHero: {
    flex: 1,
    maxWidth: 1080,
    width: "100%",
    alignSelf: "center",
    justifyContent: "center",
  },
  webLimitPillOuter: {
    alignSelf: "flex-end",
    borderRadius: 999,
    padding: 1,
    backgroundColor: "#F0D6BA",
    marginBottom: 12,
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
    fontSize: 52,
    fontWeight: "700",
    lineHeight: 62,
    maxWidth: 530,
    marginBottom: 16,
  },
  webHeadlineCompact: {
    fontSize: 42,
    lineHeight: 50,
  },
  webHeroContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 28,
  },
  webCopy: {
    flex: 1,
    minWidth: 0,
    maxWidth: 540,
  },
  webImageWrap: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  webImage: {
    width: "100%",
    aspectRatio: 560 / 420,
    resizeMode: "contain",
  },
  webCtaRow: {
    marginTop: 8,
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
    minHeight: 56,
    paddingVertical: 14,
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
