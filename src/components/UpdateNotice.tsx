import React from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { useUpdateCheck } from "../context/updateCheckContext";
import { openAppUpdate } from "./utils/appUpdateActions";
import { useDirection } from "./utils/rtl";
import { isBlockingUpdate, shouldShowUpdateNotice } from "./utils/updateCheckCore";

/**
 * The app update notice. Mounted once (App.tsx), so there is never more than one.
 *
 * A card at the bottom of the window, over whatever screen is open. Not a modal: the rest of the app
 * stays usable around it, and it cannot collide with the app's own dialogs. It appears only when the
 * check found an update, never for "unavailable", "up-to-date" or "no-update-info", and at most once
 * per app session for each version: "Later" (or a successful "Update Now") hides it until the app is
 * started again. A required update that comes only from the backend's configuration is explained more
 * firmly but can be postponed the same way. The one exception is a MANDATORY announcement an
 * administrator published: that is MandatoryUpdateGate's full screen (see isBlockingUpdate), and this
 * notice stays out of its way.
 */
const UpdateNotice: React.FC = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { textAlign } = useDirection();
  const { result, lastAttemptFailed, dismissedNoticeKeys, dismissUpdateNotice } = useUpdateCheck();
  const [opening, setOpening] = React.useState(false);

  if (!shouldShowUpdateNotice(result, dismissedNoticeKeys)) return null;
  // Held by the full-screen "Update required" instead.
  if (isBlockingUpdate(result, lastAttemptFailed)) return null;

  const mandatory = result.mandatoryUpdate;

  const onLater = () => dismissUpdateNotice(result);

  const onUpdateNow = async () => {
    if (opening) return;
    setOpening(true);
    try {
      // Once the store or download page is open, the notice has done its job for this session;
      // if it could not be opened, the notice stays so the person can try again or choose Later.
      if (await openAppUpdate(result, t)) dismissUpdateNotice(result);
    } finally {
      setOpening(false);
    }
  };

  return (
    <View style={[styles.host, { bottom: insets.bottom + 16 }]}>
      <View
        style={[styles.card, mandatory && styles.cardRequired]}
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
      >
        <Text style={[styles.title, textAlign]}>
          {result.title ?? t(mandatory ? "appUpdateRequiredTitle" : "appUpdateAvailableTitle")}
        </Text>
        <Text style={[styles.message, textAlign]}>
          {t(mandatory ? "appUpdateRequiredMessage" : "appUpdateAvailableMessage")}
        </Text>

        <View style={styles.versions}>
          {result.currentVersion ? (
            <Text style={[styles.versionText, textAlign]}>
              {t("appUpdateCurrentVersion", { version: result.currentVersion })}
            </Text>
          ) : null}
          <Text style={[styles.versionText, styles.versionLatest, textAlign]}>
            {t("appUpdateLatestVersion", { version: result.latestVersion })}
          </Text>
        </View>

        {result.releaseNotes ? (
          <View style={styles.notes}>
            <Text style={[styles.notesTitle, textAlign]}>{t("appUpdateReleaseNotes")}</Text>
            <ScrollView style={styles.notesScroll} nestedScrollEnabled>
              <Text style={[styles.notesText, textAlign]}>{result.releaseNotes}</Text>
            </ScrollView>
          </View>
        ) : null}

        <View style={styles.actions}>
          <TouchableOpacity
            onPress={onLater}
            activeOpacity={0.65}
            accessibilityRole="button"
            style={styles.laterBtn}
          >
            <Text style={styles.laterText}>{t("appUpdateLater")}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onUpdateNow}
            disabled={opening}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ busy: opening, disabled: opening }}
            style={styles.updateBtnWrapper}
          >
            <LinearGradient
              colors={["#0F9AD1", "#2D579D"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.updateGradient}
            >
              {opening ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.updateText}>{t("appUpdateNow")}</Text>
              )}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    alignItems: "center",
    zIndex: 1000,
    elevation: 1000,
    // Touches outside the card reach the screen underneath.
    pointerEvents: "box-none",
  },
  card: {
    width: "100%",
    maxWidth: 480,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E6ECF2",
    padding: 18,
    shadowColor: "#0C1627",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 12,
  },
  cardRequired: {
    borderColor: "#F0B44C",
    borderWidth: 1.5,
  },
  title: {
    fontSize: 17,
    fontWeight: "700",
    color: "#182A4E",
  },
  message: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    color: "#556579",
  },
  versions: {
    marginTop: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E6ECF2",
    backgroundColor: "#F9FBFE",
  },
  versionText: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "500",
    color: "#475467",
  },
  versionLatest: {
    fontWeight: "700",
    color: "#1F3860",
  },
  notes: {
    marginTop: 12,
  },
  notesTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1F3860",
  },
  notesScroll: {
    marginTop: 4,
    maxHeight: 96,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#566478",
  },
  actions: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    columnGap: 8,
  },
  laterBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  laterText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#4B5A70",
  },
  updateBtnWrapper: {
    flexShrink: 1,
    borderRadius: 999,
    shadowColor: "#0F9AD1",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 4,
  },
  updateGradient: {
    minHeight: 44,
    minWidth: 140,
    borderRadius: 999,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  updateText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
});

export default UpdateNotice;
