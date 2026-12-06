import React from "react";
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import i18n from "./i18n";

/**
 * What is shown when the app cannot carry on. The technical details - which can contain whatever was being worked on -
 * are shown to developers only; a person using a release build gets a plain message and a way to start the page again.
 */
const FatalError: React.FC<{ details: string }> = ({ details }) => (
  <View style={styles.screen}>
    <Text style={styles.title}>{i18n.t("Error")}</Text>
    {__DEV__ ? (
      <ScrollView>
        <Text selectable style={styles.details}>
          {details}
        </Text>
      </ScrollView>
    ) : null}
    {Platform.OS === "web" ? (
      <TouchableOpacity accessibilityRole="button" onPress={() => window.location.reload()} style={styles.retry}>
        <Text style={styles.retryText}>{i18n.t("tryAgain")}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 16, backgroundColor: "#ffffff" },
  title: { fontSize: 18, fontWeight: "700", marginBottom: 12, color: "#262F40" },
  details: { fontSize: 12 },
  retry: { alignSelf: "flex-start", paddingVertical: 10 },
  retryText: { color: "#0C9FD5", fontSize: 16 },
});

export default FatalError;
