import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";
import Button from "./Button";
import Font from "./CustomisedFont";
import { textAlign } from "./utils/rtl";

/**
 * Shown in place of an assessment page or a report that was opened without its data (see utils/assessmentData.ts):
 * nothing is calculated, printed or exported from missing values.
 */
const AssessmentUnavailable: React.FC<{ navigation: any }> = ({ navigation }) => {
  const { t } = useTranslation();
  return (
    <View style={styles.screen}>
      <View style={styles.card}>
        <Text style={[styles.message, textAlign()]}>{t("validation.dataMissing")}</Text>
        <Button type="intro" title="startAssessment" onPress={() => navigation.navigate("healthAgeTest")} />
        <TouchableOpacity style={styles.home} onPress={() => navigation.navigate("Main", undefined, { pop: true })}>
          <Font text="home" style={styles.homeText} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#ffffff", justifyContent: "center", alignItems: "center", padding: 24 },
  card: { width: "100%", maxWidth: 460, gap: 14 },
  message: { fontSize: 16, lineHeight: 24, color: "#262F40", marginBottom: 6 },
  home: { alignItems: "center", paddingVertical: 12 },
  homeText: { color: "#0C9FD5", fontSize: 16 },
});

export default AssessmentUnavailable;
