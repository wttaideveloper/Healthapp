import React from "react";
import {
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTranslation } from "react-i18next";

import AppUpdateSection from "../components/AppUpdateSection";
import { CORE_MEDICAL_SOURCES, getLocalizedSource } from "../components/utils/medicalSources";
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from "../components/utils/legal";
import { useDirection } from "../components/utils/rtl";
import { notify } from "../components/utils/notify";

const AboutAppScreen: React.FC = () => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const { row, textAlign } = useDirection();
  const pagePadding = width >= 900 ? 32 : width >= 600 ? 24 : 16;
  const compact = width < 380;

  const openSource = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      notify(t("errorTitle"), t("unableToOpenSourceLink"));
    }
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={[styles.scrollContainer, { paddingHorizontal: pagePadding }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentColumn}>
          <View style={[styles.hero, compact && styles.heroCompact]}>
            <View style={[styles.heroIcon, compact && styles.heroIconCompact]}>
              <Ionicons name="heart" size={compact ? 25 : 30} color="#FFFFFF" />
              <View style={styles.heroPulse} />
            </View>
            <Text style={[styles.heroTitle, textAlign, compact && styles.heroTitleCompact]}>
              {t("aboutTheAppTitle")}
            </Text>
            <Text style={[styles.heroDescription, textAlign]}>{t("aboutTheAppDesc")}</Text>
          </View>

          <View style={styles.disclaimerCard}>
            <View style={[styles.sectionHeading, row]}>
              <View style={styles.disclaimerIcon}>
                <Ionicons name="shield-checkmark-outline" size={19} color="#A9473D" />
              </View>
              <Text style={[styles.disclaimerTitle, textAlign]}>
                {t("Rs_MedicalDisclaimerTitle")}
              </Text>
            </View>
            <Text style={[styles.disclaimerText, textAlign]}>
              {t("Rs_MedicalDisclaimerText")}
            </Text>
          </View>

          <View style={styles.legalCard}>
            <View style={[styles.sectionHeading, row]}>
              <View style={styles.sectionIcon}>
                <Ionicons name="document-text-outline" size={18} color="#315A92" />
              </View>
              <Text style={[styles.sectionTitle, textAlign]}>{t("legal")}</Text>
            </View>
            <View style={styles.legalLinksRow}>
              <TouchableOpacity
                accessibilityRole="link"
                onPress={() => openSource(TERMS_OF_USE_URL)}
                style={styles.legalLinkButton}
                activeOpacity={0.75}
              >
                <Text style={styles.legalLink}>{t("termsOfUse")}</Text>
                <Ionicons name="open-outline" size={14} color="#275DA8" />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="link"
                onPress={() => openSource(PRIVACY_POLICY_URL)}
                style={styles.legalLinkButton}
                activeOpacity={0.75}
              >
                <Text style={styles.legalLink}>{t("privacyPolicy")}</Text>
                <Ionicons name="open-outline" size={14} color="#275DA8" />
              </TouchableOpacity>
            </View>
          </View>

          <AppUpdateSection />

          <View style={styles.sourcesCard}>
            <View style={[styles.sectionHeading, row]}>
              <View style={styles.sourcesIcon}>
                <Ionicons name="library-outline" size={19} color="#176B73" />
              </View>
              <Text style={[styles.sectionTitle, styles.sourcesHeading, textAlign]}>
                {t("Rs_MedicalSources")}
              </Text>
            </View>
            {CORE_MEDICAL_SOURCES.map((rawSource) => {
              const source = getLocalizedSource(rawSource, t);
              return (
                <TouchableOpacity
                  key={source.url}
                  style={styles.sourceItem}
                  onPress={() => openSource(source.url)}
                  activeOpacity={0.75}
                  accessibilityRole="link"
                >
                  <View style={[styles.sourceTitleRow, row]}>
                    <Text style={[styles.sourceTitle, textAlign]}>{source.title}</Text>
                    <Ionicons name="open-outline" size={15} color="#27818A" />
                  </View>
                  <Text style={[styles.sourceDescription, textAlign]}>{source.description}</Text>
                  <Text style={[styles.sourceUrl, textAlign]}>{source.url}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F3F6FB",
  },
  scrollContainer: {
    flexGrow: 1,
    alignItems: "center",
    paddingTop: 20,
    paddingBottom: 32,
  },
  contentColumn: {
    width: "100%",
    maxWidth: 920,
    gap: 16,
  },
  hero: {
    overflow: "hidden",
    width: "100%",
    borderRadius: 22,
    padding: 26,
    backgroundColor: "#244D80",
    shadowColor: "#17385F",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.14,
    shadowRadius: 16,
    elevation: 4,
  },
  heroCompact: {
    padding: 19,
    borderRadius: 18,
  },
  heroIcon: {
    width: 52,
    height: 52,
    marginBottom: 16,
    borderRadius: 17,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroIconCompact: {
    width: 46,
    height: 46,
    marginBottom: 12,
  },
  heroPulse: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#B7E6D5",
  },
  heroTitle: {
    color: "#FFFFFF",
    fontSize: 27,
    lineHeight: 34,
    fontWeight: "800",
    letterSpacing: 0.1,
  },
  heroTitleCompact: {
    fontSize: 23,
    lineHeight: 29,
  },
  heroDescription: {
    marginTop: 8,
    color: "#E5EEF9",
    fontSize: 15,
    lineHeight: 23,
  },
  disclaimerCard: {
    width: "100%",
    padding: 20,
    borderRadius: 18,
    backgroundColor: "#FFF9F7",
    borderWidth: 1,
    borderColor: "#F3D8D2",
  },
  sectionHeading: {
    alignItems: "center",
    gap: 10,
  },
  disclaimerIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "#FCE9E5",
    alignItems: "center",
    justifyContent: "center",
  },
  disclaimerTitle: {
    flex: 1,
    color: "#963E35",
    fontSize: 17,
    lineHeight: 23,
    fontWeight: "700",
  },
  disclaimerText: {
    marginTop: 12,
    color: "#5F4C49",
    fontSize: 14,
    lineHeight: 21,
  },
  legalCard: {
    width: "100%",
    padding: 18,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E3EAF3",
  },
  sectionIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: "#EEF4FC",
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: {
    flex: 1,
    color: "#223B60",
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "700",
  },
  legalLinksRow: {
    marginTop: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  legalLinkButton: {
    minHeight: 42,
    flexGrow: 1,
    flexBasis: 140,
    paddingHorizontal: 13,
    borderRadius: 12,
    backgroundColor: "#F4F7FC",
    borderWidth: 1,
    borderColor: "#E5ECF5",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  legalLink: {
    color: "#275DA8",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "600",
    textAlign: "center",
  },
  sourcesCard: {
    width: "100%",
    padding: 18,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D8E9E9",
  },
  sourcesIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "#E9F6F5",
    alignItems: "center",
    justifyContent: "center",
  },
  sourcesHeading: {
    color: "#175E64",
  },
  sourceItem: {
    marginTop: 12,
    padding: 14,
    borderRadius: 14,
    backgroundColor: "#F6FAFA",
    borderWidth: 1,
    borderColor: "#E4F0EF",
  },
  sourceTitleRow: {
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  sourceTitle: {
    flex: 1,
    color: "#194F55",
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  sourceDescription: {
    marginTop: 5,
    color: "#4D6265",
    fontSize: 13,
    lineHeight: 19,
  },
  sourceUrl: {
    marginTop: 8,
    color: "#087D91",
    fontSize: 12,
    lineHeight: 18,
    textDecorationLine: "underline",
  },
});

export default AboutAppScreen;
