import React from "react";
import { ActivityIndicator, AppState, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";

import { useUpdateCheck } from "../context/updateCheckContext";
import DesktopUpdatePanel from "./DesktopUpdatePanel";
import { openAppUpdate } from "./utils/appUpdateActions";
import { isDesktopUpdateUnderWay } from "./utils/desktopUpdateCore";
import { useDirection } from "./utils/rtl";
import { useDesktopUpdate } from "./utils/useDesktopUpdate";
import { acknowledgeAnnouncement, loadAcknowledgedAnnouncements } from "./utils/updateConfirmationStorage";
import { addAcknowledged, confirmationFor, isBlockingUpdate, type UpdateConfirmation } from "./utils/updateCheckCore";
import { afterStoreOpened, idleTracker, onAppStateChange, type ReturnTracker } from "./utils/updateReturnTracker";
import type { UpdateCheckResult } from "./utils/updateCheckTypes";

/**
 * Everything about a MANDATORY update that an administrator published (Admin Site -> App Updates). Mounted once (App.tsx),
 * next to UpdateNotice, which handles every other kind of update notice.
 *
 * What a person can see here:
 *  - "Update required": the installed version is below the minimum supported version. A full-screen modal that cannot be
 *    dismissed: no close button, no Later, the Android back button does nothing, and there is no outside to tap. The two ways
 *    forward are "Update Now" (the official store page) and "Check again".
 *  - After "Update Now": nothing is claimed. The store was only opened. When the person comes back (the app left the
 *    foreground and returned) the app asks the server again, reads the installed version again, and only then decides: now
 *    satisfied -> the thank-you; still below the minimum -> the same screen, with a note and Update Now to try again.
 *    (A real update usually restarts the app; the thank-you then appears on launch, once per announcement.)
 *  - "We couldn't check": the check failed (offline, server error). The person is never locked out by that: they can Try
 *    again or Continue, and the requirement returns the next time the server answers.
 *  - The thank-you: "Thank you! You're already using the latest version of HealthAge." with Continue. For an
 *    announcement to everyone it is not shown on launch: UpdateNotice's "What's new" card greets those people instead.
 *
 * Optional updates are not here at all: they stay the card in UpdateNotice, which can be postponed.
 */

type GateView = "blocking" | "failed" | "confirmation";

const MandatoryUpdateGate: React.FC = () => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { textAlign } = useDirection();
  const { result, lastAttemptFailed, isChecking, checkNow } = useUpdateCheck();
  // macOS desktop app: once "Update Now" has started a download here, this screen shows its progress.
  const desktop = useDesktopUpdate();
  const inApp = isDesktopUpdateUnderWay(desktop.state) ? desktop.state : null;

  // The required update that is holding the app, kept so the screen stays while a recheck runs or fails.
  const [held, setHeld] = React.useState<UpdateCheckResult | null>(null);
  const [checkFailed, setCheckFailed] = React.useState(false);
  const [stillOutdated, setStillOutdated] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [opening, setOpening] = React.useState(false);
  const [confirmation, setConfirmation] = React.useState<UpdateConfirmation | null>(null);
  // null until read from the device, so the thank-you is never decided on an unknown history.
  const [acknowledged, setAcknowledged] = React.useState<string[] | null>(null);

  const heldRef = React.useRef(held);
  heldRef.current = held;
  const acknowledgedRef = React.useRef(acknowledged);
  acknowledgedRef.current = acknowledged;
  const trackerRef = React.useRef<ReturnTracker>(idleTracker);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    loadAcknowledgedAnnouncements().then((ids) => {
      if (mountedRef.current) setAcknowledged(ids);
    });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Every answer from the server (or failure to get one) decides what is on screen.
  React.useEffect(() => {
    if (isBlockingUpdate(result, lastAttemptFailed)) {
      setHeld(result);
      setCheckFailed(false);
      setConfirmation(null);
      return;
    }
    if (lastAttemptFailed) {
      // No answer this time. If the app was being held, say so and offer a retry; it is never left locked.
      if (heldRef.current) setCheckFailed(true);
      return;
    }
    // An answer that does not require the update (it was withdrawn, or this version now satisfies it).
    if (heldRef.current) {
      setHeld(null);
      setCheckFailed(false);
      setStillOutdated(false);
    }
    if (acknowledged) {
      const due = confirmationFor(result, acknowledged);
      if (due) setConfirmation(due);
    }
  }, [result, lastAttemptFailed, acknowledged]);

  // Coming back to the app. After "Update Now" the answer is checked from scratch; while the app is held for another reason
  // (the person updated some other way), coming back also checks again at once instead of waiting for the usual interval.
  const verifyAfterStore = React.useCallback(async () => {
    setVerifying(true);
    const snapshot = await checkNow(); // never rejects: it asks the server and reads the installed version again
    if (!mountedRef.current) return;
    setVerifying(false);

    if (snapshot.lastAttemptFailed || !snapshot.result) return; // the effect above shows the retry screen
    if (isBlockingUpdate(snapshot.result, false)) {
      setStillOutdated(true); // still below the minimum: stay, and let them try again
      return;
    }
    const due = confirmationFor(snapshot.result, acknowledgedRef.current ?? [], { returnedFromStore: true });
    if (due) setConfirmation(due);
  }, [checkNow]);

  React.useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      const { tracker, verify } = onAppStateChange(trackerRef.current, next);
      trackerRef.current = tracker;
      if (verify) {
        void verifyAfterStore();
      } else if (next === "active" && heldRef.current) {
        void checkNow();
      }
    });
    return () => subscription.remove();
  }, [checkNow, verifyAfterStore]);

  const view: GateView | null = held ? (checkFailed ? "failed" : "blocking") : confirmation ? "confirmation" : null;
  if (view === null) return null;

  const onUpdateNow = async () => {
    if (opening || !held) return;
    setOpening(true);
    try {
      // Opening the store is all this means. The update itself is only believed after the next check.
      if (await openAppUpdate(held, t)) {
        trackerRef.current = afterStoreOpened();
        setStillOutdated(false);
      }
    } finally {
      if (mountedRef.current) setOpening(false);
    }
  };

  const onTryAgain = () => {
    if (isChecking || verifying) return;
    setStillOutdated(false);
    void checkNow();
  };

  // Not locked out by a failed check: carry on. The requirement returns the next time the server answers.
  const onContinueAnyway = () => {
    setHeld(null);
    setCheckFailed(false);
    setStillOutdated(false);
  };

  const onContinue = () => {
    if (!confirmation) return;
    const { announcementId } = confirmation;
    setConfirmation(null);
    setAcknowledged((ids) => addAcknowledged(ids ?? [], announcementId));
    void acknowledgeAnnouncement(announcementId);
  };

  const busy = isChecking || verifying;

  return (
    <Modal
      visible
      animationType="fade"
      // Required update: the hardware back button must not close it. Everything else can go back.
      onRequestClose={view === "blocking" ? () => undefined : view === "failed" ? onContinueAnyway : onContinue}
      statusBarTranslucent
      supportedOrientations={["portrait", "landscape"]}
    >
      <View style={[styles.backdrop, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        {view === "confirmation" && confirmation ? (
          <View style={[styles.card, styles.cardOk]} accessibilityRole="alert" accessibilityViewIsModal>
            <View style={styles.checkCircle}>
              <Text style={styles.checkMark}>✓</Text>
            </View>
            <Text style={[styles.thanks, styles.center]} accessibilityRole="header">
              {t(confirmation.kind === "latest" ? "appUpdateThanksLatest" : "appUpdateThanksSupported")}
            </Text>
            <TouchableOpacity onPress={onContinue} activeOpacity={0.85} accessibilityRole="button" style={styles.primaryWrapper}>
              <LinearGradient colors={["#0F9AD1", "#2D579D"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryGradient}>
                <Text style={styles.primaryText}>{t("appUpdateContinue")}</Text>
              </LinearGradient>
            </TouchableOpacity>
          </View>
        ) : held ? (
          <View style={styles.card} accessibilityRole="alert" accessibilityViewIsModal>
            <Text style={[styles.title, textAlign]} accessibilityRole="header">
              {held.title ?? t("appUpdateRequiredTitle")}
            </Text>
            <Text style={[styles.message, textAlign]}>
              {t(view === "failed" ? "appUpdateCheckFailedMessage" : "appUpdateBlockingMessage")}
            </Text>

            <View style={styles.versions}>
              {held.currentVersion ? (
                <Text style={[styles.versionText, textAlign]}>{t("appUpdateCurrentVersion", { version: held.currentVersion })}</Text>
              ) : null}
              <Text style={[styles.versionText, styles.versionLatest, textAlign]}>
                {t("appUpdateLatestVersion", { version: held.latestVersion })}
              </Text>
            </View>

            {held.releaseNotes && view === "blocking" ? (
              <View style={styles.notes}>
                <Text style={[styles.notesTitle, textAlign]}>{t("appUpdateReleaseNotes")}</Text>
                <ScrollView style={styles.notesScroll} nestedScrollEnabled>
                  <Text style={[styles.notesText, textAlign]}>{held.releaseNotes}</Text>
                </ScrollView>
              </View>
            ) : null}

            {stillOutdated && view === "blocking" && !inApp ? (
              <Text style={[styles.warning, textAlign]} accessibilityLiveRegion="polite">
                {t("appUpdateStillOutdated")}
              </Text>
            ) : null}

            {verifying ? (
              <View style={styles.verifying} accessibilityLiveRegion="polite">
                <ActivityIndicator size="small" color="#2D579D" />
                <Text style={styles.verifyingText}>{t("appUpdateVerifying")}</Text>
              </View>
            ) : null}

            {view === "blocking" ? (
              <>
                {inApp ? (
                  <View style={styles.inApp}>
                    <DesktopUpdatePanel state={inApp} showManualDownload compact />
                  </View>
                ) : (
                  <TouchableOpacity
                    onPress={onUpdateNow}
                    disabled={opening || verifying}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityState={{ busy: opening, disabled: opening || verifying }}
                    style={styles.primaryWrapper}
                  >
                    <LinearGradient colors={["#0F9AD1", "#2D579D"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryGradient}>
                      {opening ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.primaryText}>{t("appUpdateNow")}</Text>}
                    </LinearGradient>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={onTryAgain}
                  disabled={busy}
                  activeOpacity={0.65}
                  accessibilityRole="button"
                  accessibilityState={{ busy, disabled: busy }}
                  style={styles.secondaryBtn}
                >
                  {busy ? <ActivityIndicator size="small" color="#4B5A70" /> : <Text style={styles.secondaryText}>{t("appUpdateCheckAgain")}</Text>}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  onPress={onTryAgain}
                  disabled={busy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityState={{ busy, disabled: busy }}
                  style={styles.primaryWrapper}
                >
                  <LinearGradient colors={["#0F9AD1", "#2D579D"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.primaryGradient}>
                    {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Text style={styles.primaryText}>{t("retryLabel")}</Text>}
                  </LinearGradient>
                </TouchableOpacity>
                <TouchableOpacity onPress={onContinueAnyway} disabled={busy} activeOpacity={0.65} accessibilityRole="button" style={styles.secondaryBtn}>
                  <Text style={styles.secondaryText}>{t("appUpdateContinue")}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        ) : null}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    paddingHorizontal: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(12, 22, 39, 0.92)",
  },
  card: {
    width: "100%",
    maxWidth: 480,
    maxHeight: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: "#F0B44C",
    padding: 22,
  },
  cardOk: {
    borderColor: "#BFE3D0",
    alignItems: "stretch",
  },
  checkCircle: {
    alignSelf: "center",
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#E6F6EE",
    alignItems: "center",
    justifyContent: "center",
  },
  checkMark: {
    fontSize: 28,
    fontWeight: "700",
    color: "#1E8E5A",
  },
  thanks: {
    marginTop: 16,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: "600",
    color: "#182A4E",
  },
  center: {
    textAlign: "center",
  },
  title: {
    fontSize: 19,
    fontWeight: "700",
    color: "#182A4E",
  },
  message: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 21,
    color: "#556579",
  },
  versions: {
    marginTop: 14,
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
    marginTop: 14,
    flexShrink: 1,
  },
  notesTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#1F3860",
  },
  notesScroll: {
    marginTop: 4,
    maxHeight: 120,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#566478",
  },
  warning: {
    marginTop: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: "#FFF7E6",
    fontSize: 13,
    lineHeight: 19,
    color: "#8A5A00",
  },
  verifying: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    columnGap: 8,
  },
  verifyingText: {
    fontSize: 13,
    color: "#475467",
  },
  inApp: {
    marginTop: 14,
  },
  primaryWrapper: {
    marginTop: 20,
    borderRadius: 999,
    shadowColor: "#0F9AD1",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 4,
  },
  primaryGradient: {
    minHeight: 48,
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
  secondaryBtn: {
    marginTop: 8,
    minHeight: 44,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#4B5A70",
  },
});

export default MandatoryUpdateGate;
