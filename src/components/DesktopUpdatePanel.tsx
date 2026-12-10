import React from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";

import { openLatestMacVersionDownloadPage } from "./utils/appUpdateActions";
import {
  getDesktopRetryAction,
  getDesktopUpdateErrorKey,
  type DesktopUpdateState,
} from "./utils/desktopUpdateCore";
import { cancelDesktopUpdate, downloadDesktopUpdate, installDesktopUpdate } from "./utils/desktopUpdater";
import { useDirection } from "./utils/rtl";

type Props = {
  /** A state with an update on offer (see isDesktopUpdateOffered). */
  state: DesktopUpdateState;
  /** "Later". Leave out where the update cannot be postponed. */
  onLater?: () => void;
  releaseNotes?: string | null;
  /** Offer the download page when something fails. Leave out where that link is already on screen. */
  showManualDownload?: boolean;
  /** Leave out the heading and versions where the surrounding screen already shows them. */
  compact?: boolean;
};

const TITLE_KEYS: Partial<Record<DesktopUpdateState["status"], string>> = {
  available: "appUpdateAvailableTitle",
  downloading: "appUpdateDownloadingTitle",
  downloaded: "appUpdateReadyTitle",
  installing: "appUpdateInstallingTitle",
  cancelled: "appUpdateCancelledTitle",
  error: "appUpdateFailedTitle",
};

/**
 * The in-app update, from "available" to "restarting", with the buttons for each step. The one
 * place this is drawn: the floating notice, the About screen and the required-update screen use it.
 */
const DesktopUpdatePanel: React.FC<Props> = ({ state, onLater, releaseNotes, showManualDownload, compact }) => {
  const { t } = useTranslation();
  const { textAlign } = useDirection();
  const [busy, setBusy] = React.useState(false);
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // One request at a time: a second click while the first is on its way does nothing.
  const run = async (request: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await request();
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const { status } = state;
  const percent = state.progressPercent ?? 0;
  const message =
    status === "available"
      ? t("appUpdateAvailableMessage")
      : status === "downloaded"
        ? t("appUpdateReadyMessage")
        : status === "installing"
          ? t("appUpdateInstallingMessage")
          : status === "cancelled"
            ? t("appUpdateCancelledMessage")
            : status === "error"
              ? t(getDesktopUpdateErrorKey(state))
              : null;

  const primary =
    status === "available" || status === "cancelled"
      ? { label: t("appUpdateNow"), onPress: downloadDesktopUpdate }
      : status === "downloaded"
        ? { label: t("appUpdateInstallRestart"), onPress: installDesktopUpdate }
        : status === "error"
          ? {
              label: t("retryLabel"),
              onPress: getDesktopRetryAction(state) === "install" ? installDesktopUpdate : downloadDesktopUpdate,
            }
          : null;

  return (
    <View style={styles.panel} accessibilityLiveRegion="polite">
      {compact ? null : (
        <>
          <Text style={[styles.title, textAlign]} accessibilityRole="header">
            {t(TITLE_KEYS[status] ?? "appUpdateAvailableTitle")}
          </Text>
          <View style={styles.versions}>
            {state.currentVersion ? (
              <Text style={[styles.versionText, textAlign]}>
                {t("appUpdateCurrentVersion", { version: state.currentVersion })}
              </Text>
            ) : null}
            <Text style={[styles.versionText, styles.versionLatest, textAlign]}>
              {t("appUpdateLatestVersion", { version: state.latestVersion })}
            </Text>
          </View>
        </>
      )}

      {message ? <Text style={[styles.message, status === "error" && styles.errorText, textAlign]}>{message}</Text> : null}

      {releaseNotes && status === "available" ? (
        <>
          <Text style={[styles.notesTitle, textAlign]}>{t("appUpdateReleaseNotes")}</Text>
          <Text style={[styles.message, textAlign]}>{releaseNotes}</Text>
        </>
      ) : null}

      {status === "downloading" ? (
        <View style={styles.progress}>
          <View
            style={styles.track}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
          >
            <View style={[styles.fill, { width: `${percent}%` }]} />
          </View>
          <Text style={[styles.progressText, textAlign]}>{t("appUpdateDownloadProgress", { percent })}</Text>
        </View>
      ) : null}

      {status === "installing" ? <ActivityIndicator style={styles.spinner} size="small" color="#2D579D" /> : null}

      {status !== "installing" ? (
        <View style={styles.actions}>
          {status === "downloading" ? (
            <TouchableOpacity
              onPress={() => run(cancelDesktopUpdate)}
              disabled={busy}
              activeOpacity={0.65}
              accessibilityRole="button"
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryText}>{t("appUpdateCancelDownload")}</Text>
            </TouchableOpacity>
          ) : null}
          {onLater && status !== "downloading" ? (
            <TouchableOpacity onPress={onLater} activeOpacity={0.65} accessibilityRole="button" style={styles.secondaryBtn}>
              <Text style={styles.secondaryText}>{t("appUpdateLater")}</Text>
            </TouchableOpacity>
          ) : null}
          {primary ? (
            <TouchableOpacity
              onPress={() => run(primary.onPress)}
              disabled={busy}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityState={{ busy, disabled: busy }}
              style={styles.primaryWrapper}
            >
              <LinearGradient
                colors={["#0F9AD1", "#2D579D"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.primaryGradient}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryText}>{primary.label}</Text>
                )}
              </LinearGradient>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {showManualDownload && status === "error" ? (
        <TouchableOpacity
          onPress={() => run(() => openLatestMacVersionDownloadPage(t))}
          disabled={busy}
          accessibilityRole="link"
          style={styles.linkBtn}
        >
          <Text style={styles.linkText}>{t("appUpdateDownloadLatest")}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  panel: {
    width: "100%",
  },
  title: {
    fontSize: 17,
    fontWeight: "700",
    color: "#182A4E",
  },
  versions: {
    marginTop: 10,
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
  message: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 20,
    color: "#556579",
  },
  errorText: {
    color: "#963E35",
  },
  notesTitle: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: "700",
    color: "#1F3860",
  },
  progress: {
    marginTop: 12,
  },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "#E6ECF2",
    overflow: "hidden",
  },
  fill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "#0F9AD1",
  },
  progressText: {
    marginTop: 6,
    fontSize: 13,
    fontWeight: "600",
    color: "#1F3860",
  },
  spinner: {
    marginTop: 12,
  },
  actions: {
    marginTop: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    columnGap: 8,
    rowGap: 8,
  },
  secondaryBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#4B5A70",
  },
  primaryWrapper: {
    flexShrink: 1,
    borderRadius: 999,
  },
  primaryGradient: {
    minHeight: 44,
    minWidth: 140,
    borderRadius: 999,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  linkBtn: {
    marginTop: 6,
    minHeight: 36,
    alignSelf: "center",
    justifyContent: "center",
  },
  linkText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#2D579D",
    textDecorationLine: "underline",
  },
});

export default DesktopUpdatePanel;
