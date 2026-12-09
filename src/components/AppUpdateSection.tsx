import React from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";

import { useUpdateCheck } from "../context/updateCheckContext";
import { openAppUpdate, openLatestMacVersionDownloadPage } from "./utils/appUpdateActions";
import { useDirection } from "./utils/rtl";
import { getUpdateNoticeKey } from "./utils/updateCheckCore";

type ManualCheckState = "idle" | "checking" | "up-to-date" | "info-unavailable" | "failed";

/**
 * "App version" section of the About screen: the installed version, "Check for Updates" (the same
 * update check, run now), and what it found. When an update is known (from this button or from the
 * automatic check) it is shown here with "Update Now", so it can still be found after "Later".
 */
const AppUpdateSection: React.FC = () => {
  const { t } = useTranslation();
  const { textAlign } = useDirection();
  const { result, checkNow, dismissUpdateNotice } = useUpdateCheck();
  const [manualState, setManualState] = React.useState<ManualCheckState>("idle");
  const [opening, setOpening] = React.useState(false);
  const [openingDownloadPage, setOpeningDownloadPage] = React.useState(false);

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const onCheck = async () => {
    if (manualState === "checking") return;
    setManualState("checking");
    const snapshot = await checkNow(); // never rejects
    if (!mountedRef.current) return;

    const checked = snapshot.result;
    if (snapshot.lastAttemptFailed || !checked || checked.status === "unavailable") {
      setManualState("failed");
      return;
    }
    if (checked.status === "up-to-date") {
      setManualState("up-to-date");
    } else if (checked.status === "no-update-info") {
      setManualState("info-unavailable");
    } else {
      // Updates are displayed from the shared result; unavailable is handled above.
      setManualState("idle");
    }
  };

  const onUpdateNow = async () => {
    if (opening) return;
    setOpening(true);
    try {
      await openAppUpdate(result, t);
    } finally {
      if (mountedRef.current) setOpening(false);
    }
  };

  const onDownloadLatest = async () => {
    if (openingDownloadPage) return;
    setOpeningDownloadPage(true);
    try {
      await openLatestMacVersionDownloadPage(t);
    } finally {
      if (mountedRef.current) setOpeningDownloadPage(false);
    }
  };

  const updateKey = manualState !== "failed" ? getUpdateNoticeKey(result) : null;
  const update = updateKey ? result : null;
  const checking = manualState === "checking";

  // The update is shown in this section, so the floating notice does not repeat it on top (and,
  // having been seen here, it is not shown again this session).
  React.useEffect(() => {
    if (updateKey) dismissUpdateNotice(result);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateKey, dismissUpdateNotice]);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t("appUpdateSectionTitle")}</Text>
      {result?.currentVersion ? (
        <Text style={styles.version}>{t("appUpdateCurrentVersion", { version: result.currentVersion })}</Text>
      ) : null}

      {update ? (
        <View style={[styles.updateBox, update.mandatoryUpdate && styles.updateBoxRequired]}>
          <Text style={[styles.updateTitle, textAlign]}>
            {t(update.mandatoryUpdate ? "appUpdateRequiredTitle" : "appUpdateAvailableTitle")}
          </Text>
          <Text style={[styles.updateText, textAlign]}>
            {t(update.mandatoryUpdate ? "appUpdateRequiredMessage" : "appUpdateAvailableMessage")}
          </Text>
          <Text style={[styles.updateLatest, textAlign]}>
            {t("appUpdateLatestVersion", { version: update.latestVersion })}
          </Text>
          {update.releaseNotes ? (
            <>
              <Text style={[styles.notesTitle, textAlign]}>{t("appUpdateReleaseNotes")}</Text>
              <Text style={[styles.updateText, textAlign]}>{update.releaseNotes}</Text>
            </>
          ) : null}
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
                <Text style={styles.updateBtnText}>{t("appUpdateNow")}</Text>
              )}
            </LinearGradient>
          </TouchableOpacity>
        </View>
      ) : null}

      {manualState === "up-to-date" && !update ? (
        <Text style={[styles.status, styles.statusOk]} accessibilityLiveRegion="polite">
          {t("appUpdateUpToDate")}
        </Text>
      ) : null}
      {manualState === "failed" ? (
        <Text style={[styles.status, styles.statusMuted]} accessibilityLiveRegion="polite">
          {t("appUpdateCheckFailed")}
        </Text>
      ) : null}
      {manualState === "info-unavailable" ? (
        <Text style={[styles.status, styles.statusMuted]} accessibilityLiveRegion="polite">
          {t("appUpdateInfoUnavailable")}
        </Text>
      ) : null}

      <TouchableOpacity
        onPress={onCheck}
        disabled={checking}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ busy: checking, disabled: checking }}
        style={[styles.checkBtn, checking && styles.checkBtnBusy]}
      >
        {checking ? (
          <View style={styles.checkingRow}>
            <ActivityIndicator size="small" color="#2D579D" />
            <Text style={styles.checkBtnText}>{t("appUpdateChecking")}</Text>
          </View>
        ) : (
          <Text style={styles.checkBtnText}>{t("appUpdateCheckButton")}</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity
        onPress={onDownloadLatest}
        disabled={openingDownloadPage}
        activeOpacity={0.75}
        accessibilityRole="link"
        accessibilityState={{ busy: openingDownloadPage, disabled: openingDownloadPage }}
        style={[styles.downloadLatestButton, openingDownloadPage && styles.checkBtnBusy]}
      >
        {openingDownloadPage ? (
          <ActivityIndicator size="small" color="#2D579D" />
        ) : null}
        <Text style={styles.downloadLatestButtonText}>{t("appUpdateDownloadLatest")}</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 18,
    width: "100%",
    borderRadius: 10,
    padding: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E6ECF2",
    alignItems: "center",
  },
  title: {
    fontSize: 14,
    fontWeight: "700",
    color: "#274273",
    textAlign: "center",
  },
  version: {
    marginTop: 6,
    fontSize: 13,
    color: "#475467",
    textAlign: "center",
  },
  updateBox: {
    marginTop: 12,
    width: "100%",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D7ECF5",
    backgroundColor: "#F4FAFD",
    padding: 12,
  },
  updateBoxRequired: {
    borderColor: "#F0B44C",
    backgroundColor: "#FFFBF2",
  },
  updateTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#182A4E",
  },
  updateText: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 19,
    color: "#556579",
  },
  updateLatest: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: "700",
    color: "#1F3860",
  },
  notesTitle: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: "700",
    color: "#1F3860",
  },
  updateBtnWrapper: {
    marginTop: 12,
    alignSelf: "center",
    borderRadius: 999,
  },
  updateGradient: {
    minHeight: 44,
    minWidth: 160,
    borderRadius: 999,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  updateBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  status: {
    marginTop: 10,
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
  },
  statusOk: {
    color: "#1E7A4C",
    fontWeight: "600",
  },
  statusMuted: {
    color: "#5B6B82",
  },
  checkBtn: {
    marginTop: 12,
    minHeight: 42,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#0F9AD1",
    alignItems: "center",
    justifyContent: "center",
  },
  checkBtnBusy: {
    opacity: 0.8,
  },
  checkingRow: {
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
  },
  checkBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#2D579D",
  },
  downloadLatestButton: {
    marginTop: 8,
    minHeight: 42,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#D7ECF5",
    backgroundColor: "#F4FAFD",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    columnGap: 8,
  },
  downloadLatestButtonText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#2D579D",
  },
});

export default AppUpdateSection;
