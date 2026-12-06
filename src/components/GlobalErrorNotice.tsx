import React from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useTranslation } from "react-i18next";

import { globalErrors, type GlobalErrorSnapshot } from "./utils/globalErrors";

/** The current state of the app's global error handling (utils/globalErrors.ts). */
export const useGlobalErrors = (): GlobalErrorSnapshot =>
  React.useSyncExternalStore(globalErrors.subscribe, globalErrors.getSnapshot, globalErrors.getSnapshot);

/**
 * A slim bar for an error that nothing caught but that does not stop the app: a request that failed in the
 * background while the person is signed in, or an unexpected error after start-up. It takes its own row at the
 * top of the window (App.tsx puts it in the layout, above the app, as the full-screen error is), so it pushes
 * the app down instead of covering any of it: the header, its Sign Out / Sign In control and the phone's tab
 * bar all stay reachable. It can be dismissed, carries no technical details (those go to the console), and is
 * not shown for what is expected: a request cancelled by signing out, a 401 from an old session, or anything
 * that finishes after the person has signed out.
 *
 * The full-screen "something went wrong" (FatalError) is kept for a failure while the app starts and for an
 * error thrown while React renders (ErrorBoundary).
 */
const GlobalErrorNotice: React.FC = () => {
  const { t } = useTranslation();
  const { notice } = useGlobalErrors();

  if (!notice) return null;

  return (
    <View style={styles.bar} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="global-error-notice">
      <Text style={styles.title}>{t("Error")}</Text>
      <View style={styles.actions}>
        {Platform.OS === "web" ? (
          <TouchableOpacity accessibilityRole="button" onPress={() => window.location.reload()} style={styles.action}>
            <Text style={styles.actionText}>{t("tryAgain")}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("closeDialog")}
          onPress={() => globalErrors.dismissNotice()}
          style={styles.action}
          testID="global-error-notice-dismiss"
        >
          <Text style={styles.actionText}>{"✕"}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  bar: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 4,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#F2C94C",
    backgroundColor: "#FFF8E1",
  },
  title: { flexShrink: 1, fontSize: 14, fontWeight: "600", color: "#262F40" },
  actions: { flexDirection: "row", alignItems: "center" },
  action: { paddingVertical: 6, paddingHorizontal: 10 },
  actionText: { color: "#0C9FD5", fontSize: 15 },
});

export default GlobalErrorNotice;
