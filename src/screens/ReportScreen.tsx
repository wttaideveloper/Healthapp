import { DrawerScreenProps } from "@react-navigation/drawer";
import React from "react";
import {
  Alert,
  BackHandler,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from "react-native";
import Button from "../components/Button";
import Font from "../components/CustomisedFont";
import { icons } from "../components/images";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import { useAuth } from "../context/authContext";
// import * as Print from 'expo-print';
// import RNBlobUtil from 'react-native-blob-util';
// import htmlToDocx from 'html-to-docx';
// import RNFS from "react-native-fs";
// import Share from "react-native-share";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";
import { calculateBMIValues } from "../components/utils/BmiCalculation";
import { glucoseReadingsForReport } from "../components/utils/glucoseStatus";
import { CommonActions, useFocusEffect } from "@react-navigation/native";
import { previousRouteName, REPORT_RETURN_ROUTES } from "../components/utils/navigationBack";
import { confirmDialog, notify } from "../components/utils/notify";
import { flipIcon, isRTL } from "../components/utils/rtl";
import AssessmentUnavailable from "../components/AssessmentUnavailable";
import { canShowReport } from "../components/utils/assessmentData";
import { genderLabel } from "../components/utils/genderLabel";
import { buildInterestResumeParams } from "../components/utils/interestResume";
import { saveReportPdf, shareReportPdf } from "../components/utils/reportPdf";
import { buildReportDocument, formatReportDate, type ReportPaper } from "../components/utils/reportHtml";
import { getReportLogoDataUrl } from "../components/utils/reportLogo";
import { formatAgeResult } from "../components/utils/ageResult";
import {
  buildReportPdfFileName,
  buildSavedFileLabels,
  isReportPdfError,
} from "../components/utils/reportPdfShared";
import { deleteReports } from "../components/utils/reportService";
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from "../components/utils/legal";
import {
  CORE_MEDICAL_SOURCES,
  getLocalizedSource,
  REPORT_SOURCE_BY_TOPIC,
} from "../components/utils/medicalSources";

type ReportScreenProps = DrawerScreenProps<DrawerParamList, "ReportScreen">;

type HealthTip = {
  id: number;
  title: string;
  description: string;
  citations_link: string;
}

const healthTips = [
  {
    id: 1,
    title: "Rs_1_title",
    description: "Rs_1_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.breakfast
  },
  {
    id: 2,
    title: "Rs_2_title",
    description: "Rs_2_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.snacking
  },
  {
    id: 3,
    title: "Rs_3_title",
    description: "Rs_3_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.fruitsVegetables

  },
  {
    id: 4,
    title: "Rs_4_title",
    description: "Rs_4_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.wholeGrains

  },
  {
    id: 5,
    title: "Rs_5_title",
    description: "Rs_5_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.nuts

  },
  {
    id: 6,
    title: "Rs_6_title",
    description: "Rs_6_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.redMeat

  },
  {
    id: 7,
    title: "Rs_7_title",
    description: "Rs_7_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.exercise

  },
  {
    id: 8,
    title: "Rs_8_title",
    description: "Rs_8_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.weight

  },
  {
    id: 9,
    title: "Rs_9_title",
    description: "Rs_9_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.sleep

  },
  {
    id: 10,
    title: "Rs_10_title",
    description: "Rs_10_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.tobacco

  },
  {
    id: 11,
    title: "Rs_11_title",
    description: "Rs_11_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.alcohol

  },
  {
    id: 12,
    title: "Rs_12_title",
    description: "Rs_12_desc",
    citations_link: REPORT_SOURCE_BY_TOPIC.spirituality
  },
];
const ReportScreen: React.FC<ReportScreenProps> = ({ navigation, route }) => {
  const { t, i18n } = useTranslation();
  // F1: Bind report screen to the current authenticated account. Defined before the effect
  // that uses it so the callback is stable.
  const { user } = useAuth();

  const goHomeFromReport = React.useCallback(() => {
    // Always close report to Home to avoid returning to Interests and re-submitting.
    navigation.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [{ name: "Main" as never }],
      })
    );
  }, [navigation]);

  // F1: If the account changes while this report is open, close immediately so the previous
  // account's health data cannot remain visible to the new account holder.
  const goHomeFromReportRef = React.useRef(goHomeFromReport);
  goHomeFromReportRef.current = goHomeFromReport;
  const ownerAtMountRef = React.useRef<string | null>(user?.id ?? null);
  React.useEffect(() => {
    const currentOwner = user?.id ?? null;
    if (ownerAtMountRef.current !== null && ownerAtMountRef.current !== currentOwner) {
      goHomeFromReportRef.current();
    }
  }, [user?.id]);

  // Opened from History or a report group: go back to it. Opened from the assessment flow
  // (Interests): keep returning Home so Back never lands on a screen that re-submits.
  const closeReport = React.useCallback(() => {
    const previous = previousRouteName(navigation.getState?.());
    if (previous && REPORT_RETURN_ROUTES.includes(previous) && navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    goHomeFromReport();
  }, [navigation, goHomeFromReport]);

  // Report PDF export state. The ref is the real re-entrancy guard (it changes synchronously,
  // so a fast double tap cannot start two exports); the state only drives the buttons' look.
  const [pdfAction, setPdfAction] = React.useState<"save" | "share" | null>(null);
  const [showShareFallback, setShowShareFallback] = React.useState(false);
  const [reportPaper, setReportPaper] = React.useState<ReportPaper>("A4");
  const pdfExportLockRef = React.useRef(false);

  const openExternalUrl = async (url: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        notify(t("Error"), t("unableToOpenLink"));
        return;
      }
      await Linking.openURL(url);
    } catch (error) {
      console.error("Failed to open URL:", error);
      notify(t("Error"), t("unableToOpenLink"));
    }
  };

  useFocusEffect(
    React.useCallback(() => {
      const backAction = () => {
        closeReport();
        return true;
      };

      const backHandler = BackHandler.addEventListener("hardwareBackPress", backAction);
      return () => backHandler.remove();
    }, [closeReport])
  );
  const answers = Array.isArray(route?.params?.answers) ? route.params.answers : [];
  const reportId = route?.params?.reportId;
  const reportData = (route?.params?.reportData ?? {}) as DrawerParamList["ReportScreen"]["reportData"];
  const { healthAge, potentialAge } = reportData;
  // Health Age and Potential Age come from a table that ends at age 80. For an older age they are null: say "Not available"
  // instead of printing "null" or leaving the box empty.
  const healthAgeText = formatAgeResult(healthAge, t("Rs_AgeUnavailable"));
  const potentialAgeText = formatAgeResult(potentialAge, t("Rs_AgeUnavailable"));

  const userName = reportData.name
    ? reportData.name
      .split(" ")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ")
    : "NA";
  const safePdfName = React.useMemo(() => buildReportPdfFileName(userName), [userName]);
  // const totalScore = route?.params?.totalScore || "NA";
  const userGender = reportData.gender || "NA";

  const userAge = reportData.age || "NA";
  const userHeight = reportData.height || "NA";
  const userWeight = reportData.weight || "NA";
  const glucoseReadings = glucoseReadingsForReport(reportData);
  const glucoseDisplayLines = glucoseReadings.length
    ? glucoseReadings.map((reading) => {
        const label = reading.measurement === "fasting"
          ? t("fasting")
          : reading.measurement === "postMeal"
            ? t("postMeal")
            : t("BloodGlucose");
        return `${label}: ${reading.value} ${reading.unit}`;
      })
    : ["NA"];
  const bloodPressure = reportData.bloodPressure || "NA";
  // One BMI for the whole report (the box on screen and the PDF), from the decimal weight and height as entered: 68.5 kg is
  // 68.5, not 68. It is rounded to one decimal only here, for display; "NA" when there is no usable height and weight.
  const bmiValue = calculateBMIValues(
    reportData.weightValue,
    reportData.selectedWeightUnit ?? "Lb",
    reportData.heightValue,
    reportData.selectedHeightUnit ?? "ft in"
  );
  const bmiText = bmiValue === null ? "NA" : String(bmiValue);

  const interestParams = buildInterestResumeParams(reportData, answers);
  const canReturnToInterests = !reportId && interestParams !== null;
  const returnToInterests = React.useCallback(() => {
    if (!interestParams) return;
    navigation.navigate("InterestScreen", { ...interestParams, assessmentKey: route.params?.assessmentKey }, { pop: true });
  }, [interestParams, navigation, route.params?.assessmentKey]);

  function checkBloodPressureStatus(
    systolic: number,
    diastolic: number
  ): string {
    if (systolic < 90 || diastolic < 60) {
      return "low"; // Hypotension
    } else if (systolic <= 120 && diastolic <= 80) {
      return "normal"; // Normal blood pressure
    } else {
      return "high"; // Elevated or hypertension
    }
  }

  const bloodPressureStatus = reportData.bloodPressureSys && reportData.bloodPressureDia
    ? checkBloodPressureStatus(parseInt(reportData.bloodPressureSys), parseInt(reportData.bloodPressureDia))
    : "normal";
  // The glucose reading keeps its decimals (3.9 mmol/L is 70.2 mg/dL, not 3 mmol/L); see utils/glucoseStatus.ts. null means the
  // report holds no usable reading, which gets no glucose recommendation (it is not treated as normal, low or high).
  const glucoseRecommendations = glucoseReadings
    .filter((reading) => reading.status === "low" || reading.status === "high")
    .map((reading) => ({
      id: 13,
      title: `${reading.measurement === "fasting" ? t("fasting") : reading.measurement === "postMeal" ? t("postMeal") : t("BloodGlucose")}: ${t("maintainBloodGlucose")}`,
      description: reading.status === "low" ? "maintainLowBloodGlucoseDesc" : "maintainHighBloodGlucoseDesc",
      citations_link: REPORT_SOURCE_BY_TOPIC.bloodGlucose,
    }));
  const glucoseNeedsAttention = glucoseRecommendations.length > 0;

  // Diagnostic: status values only, no health measurements
  // bloodPressureStatus and each glucose status are "low"/"normal"/"high" — not PII

  const bloodRelatedRecommendations = [
    {
      id: 14,
      title: "maintainBloodPressure",
      description:
        bloodPressureStatus == "low"
          ? "maintainLowBloodPressureDesc"
          : "maintainHighBloodPressureDesc",
      citations_link: REPORT_SOURCE_BY_TOPIC.bloodPressure

    },
  ];
  const recommendations = answers
    .filter((answer) => answer.points < 1)
    .map((answer) => healthTips.find((tip) => tip.id === answer.questionId))
    .filter(Boolean) as HealthTip[];

  // Add blood-related recommendations based on status
  // if (bloodPressureStatus !== "normal" && bloodGlucoseStatus!=="normal") {
  //   recommendations.push(...bloodRelatedRecommendations);
  // } else if (bloodPressureStatus !=="normal") {
  //   recommendations.push(bloodRelatedRecommendations.find(rec => rec.id === 14));
  // } else if (bloodGlucoseStatus !=="normal") {
  //   recommendations.push(bloodRelatedRecommendations.find(rec => rec.id === 13));
  // }
  if (bloodPressureStatus !== "normal" && glucoseNeedsAttention) {
    recommendations.unshift(...glucoseRecommendations, ...bloodRelatedRecommendations);
  } else if (bloodPressureStatus !== "normal") {
    const bpRec = bloodRelatedRecommendations.find((rec) => rec.id === 14);
    if (bpRec) recommendations.unshift(bpRec);
  } else if (glucoseNeedsAttention) {
    recommendations.unshift(...glucoseRecommendations);
  }

  // Recommendations count only: do not log recommendation content (health information)
  // console.log("Recommendations computed:", recommendations.length);

  // Language metadata for the generated report PDF. `lang` lets the PDF engine choose the right
  // script variant and font (Urdu vs Arabic naskh, Japanese vs Chinese Han glyphs, ...), and
  // `dir` flips the layout and text alignment for Arabic, Hebrew, Urdu and Persian. Fonts come
  // from the operating system (iOS, macOS and Windows all ship fonts for these scripts); the
  // HTML is not allowed to embed font files, so a device missing a script's font cannot show it.
  const reportLanguage = (i18n.language || "en").toLowerCase().split("-")[0].replace(/[^a-z]/g, "") || "en";
  const reportDirection = isRTL(reportLanguage) ? "rtl" : "ltr";

  // The report document for the PDF. It is built when the person taps Save or Share (not on every render) because the
  // logo is read asynchronously. The layout lives in utils/reportHtml.ts: a print-first page that uses the full width
  // of the paper and declares its own page size, margins and page numbers, so it does not depend on this screen's
  // responsive layout, the window size, or the mobile styling used on screen. Source URLs stay left-to-right inside
  // right-to-left text (see reportHtml.ts).
  const buildPdfDocument = async (): Promise<{ html: string; denserHtml: string[] }> =>
    buildReportDocument({
      language: reportLanguage,
      direction: reportDirection,
      paper: reportPaper,
      // Chromium (the desktop app and browsers) honours @page; the iOS/Android print engines do not.
      variant: Platform.OS === "web" ? "print" : "page",
      logoDataUrl: await getReportLogoDataUrl(),
      dateText: formatReportDate(route?.params?.reportDate, reportLanguage),
      labels: {
        documentTitle: t("healthReport"),
        customizedFor: t("Rs_CustomizedReport"),
        date: t("Fs_Date"),
        gender: t("gender"),
        age: t("age"),
        height: t("height"),
        weight: t("weight"),
        yourHealthAge: t("Rs_YourHealthAge"),
        versus: t("Rs_Versus", { defaultValue: "vs" }),
        yourActualAge: t("Rs_YourActualAge"),
        currentAge: t("Rs_CurrentAge"),
        healthAge: t("Rs_HealthAge"),
        potentialAge: t("Rs_PotentialAge"),
        habitsParagraph: t("Rs_HealthyHabitsParagraph"),
        disclaimerTitle: t("Rs_MedicalDisclaimerTitle"),
        disclaimerText: t("Rs_MedicalDisclaimerText"),
        recommendations: t("Rs_Recommendations"),
        sources: t("Rs_MedicalSources"),
        source: t("Rs_Source"),
        bloodPressure: t("BloodPressure"),
        bloodGlucose: t("BloodGlucose"),
        bmi: t("BMI"),
        logoAlt: "Health Expo Resources",
      },
      person: {
        name: userName,
        gender: genderLabel(reportData.gender, t),
        age: String(userAge),
        height: String(userHeight),
        weight: String(userWeight),
      },
      measurements: {
        bloodPressure: String(bloodPressure),
        bloodGlucose: glucoseDisplayLines.join("\n"),
        glucoseReadings: glucoseReadings.map((reading, index) => ({
          label: glucoseDisplayLines[index].split(":", 1)[0] ?? t("BloodGlucose"),
          value: `${reading.value} ${reading.unit}`,
        })),
        bmi: bmiText,
      },
      summary: {
        actualAge: String(userAge),
        healthAge: healthAgeText,
        potentialAge: potentialAgeText,
      },
      recommendations: recommendations.map((rec) => ({
        title: t(rec.title),
        description: t(rec.description),
        sourceUrl: rec.citations_link,
      })),
      sources: CORE_MEDICAL_SOURCES.map((rawSource) => {
        const source = getLocalizedSource(rawSource, t);
        return { title: source.title, description: source.description, url: source.url };
      }),
    });

  // F7: Removed log containing height measurement (health data)

  // Text for a failed export. The detail comes from ReportPdfError and says what actually went
  // wrong; the headline reuses the existing translated string where one exists.
  const describePdfFailure = (action: "save" | "share", error: unknown): string => {
    if (isReportPdfError(error) && error.code === "popup-blocked") {
      return `${t("popupBlocked")}\n\n${t("popupBlockedDesc")}`;
    }
    const headline =
      action === "share"
        ? t("failedToSharePdf", { defaultValue: "Failed to share PDF" })
        : t("failedToDownloadPdf");
    return isReportPdfError(error) ? `${headline}\n\n${error.message}` : headline;
  };

  // Single entry point for Save PDF and Share Report. It serves reports opened straight from the
  // assessment flow and reports opened from History (History's "View" navigates to this screen).
  // All platform work lives in utils/reportPdf.ts (iOS/Android) and reportPdf.web.ts (Electron/web).
  const runPdfExport = async (action: "save" | "share") => {
    if (pdfExportLockRef.current) return;
    pdfExportLockRef.current = true;
    setPdfAction(action);

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      pdfExportLockRef.current = false;
      setPdfAction(null);
    };

    try {
      const reportDocument = await buildPdfDocument();
      const exportReport = action === "save" ? saveReportPdf : shareReportPdf;
      const outcome = await exportReport(
        {
          ...reportDocument,
          fileName: safePdfName,
          title: t("healthReport"),
          paper: reportPaper,
          // Desktop only: text for its native "saved" confirmation (file name, folder, Show in Finder).
          savedLabels: buildSavedFileLabels(t),
        },
        // iOS can leave the share-sheet promise pending forever (for example after "Save to
        // Files" is cancelled), so unlock when the sheet is requested, not when it settles.
        { onHandoff: release }
      );
      // On desktop the app has already confirmed the save itself ("confirmed"); otherwise
      // (Android) show the message here.
      if (outcome.status === "saved" && !outcome.confirmed) {
        notify(
          t("success"),
          outcome.location
            ? `${t("pdfSavedSuccessfully")}\n${outcome.location}`
            : t("pdfSavedSuccessfully")
        );
      }
      // "handed-off": the OS share/print UI owns the outcome and never reports it back.
      // "cancelled": the user dismissed the Save dialog. Neither shows a success or error.
    } catch (error) {
      if (
        action === "share" &&
        isReportPdfError(error) &&
        (error.code === "sharing-unavailable" || error.code === "unsupported")
      ) {
        setShowShareFallback(true);
        return;
      }
      console.error(`Report PDF ${action} failed:`, error);
      notify(t("errorTitle"), describePdfFailure(action, error));
    } finally {
      release();
    }
  };

  const downloadPDF = () => runPdfExport("save");
  const SharePDF = () => runPdfExport("share");

  const getReportSummary = () => [
    `${t("Rs_CustomizedReport")}: ${userName}`,
    `${t("age")}: ${userAge}`,
    `${t("gender")}: ${userGender}`,
    `${t("height")}: ${userHeight}`,
    `${t("weight")}: ${userWeight}`,
    `${t("BloodGlucose")}: ${glucoseDisplayLines.join("; ")}`,
    `${t("BloodPressure")}: ${bloodPressure}`,
    `${t("BMI")}: ${bmiText}`,
    `${t("Rs_HealthAge")}: ${healthAgeText}`,
    `${t("Rs_Recommendations")}:\n${recommendations.map((rec) => `• ${t(rec.title)}: ${t(rec.description)}`).join("\n") || "NA"}`,
  ].join("\n");

  const copyReportSummary = async () => {
    const summary = getReportSummary();
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
      } else if (typeof document !== "undefined") {
        const textarea = document.createElement("textarea");
        textarea.value = summary;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        document.body.removeChild(textarea);
        if (!copied) throw new Error("Clipboard copy was not accepted");
      } else {
        throw new Error("Clipboard is unavailable");
      }
      setShowShareFallback(false);
      notify(t("success"), t("shareSummaryCopied", { defaultValue: "Report summary copied to the clipboard." }));
    } catch {
      notify(t("Error"), t("shareSummaryCopyFailed", { defaultValue: "Could not copy the report summary." }));
    }
  };

  const emailReportSummary = async () => {
    const manualAttachmentNote = t("shareEmailAttachmentNote", {
      defaultValue: "This email contains a report summary only. Download the PDF and attach it manually to send the full report.",
    });
    const mailto = `mailto:?subject=${encodeURIComponent(t("healthReport"))}&body=${encodeURIComponent(`${getReportSummary()}\n\n${manualAttachmentNote}`)}`;
    try {
      await Linking.openURL(mailto);
      setShowShareFallback(false);
    } catch {
      notify(t("Error"), t("unableToOpenEmail", { defaultValue: "Could not open your email application." }));
    }
  };

  const downloadFromShareFallback = () => {
    setShowShareFallback(false);
    downloadPDF();
  };

  // Back handler is registered via useFocusEffect above.
  // confirmDialog rather than Alert.alert: on web/Electron Alert.alert shows nothing and never runs
  // its buttons, so Delete did nothing there. The ref stops a second click (or a second dialog)
  // from starting another delete while one is in progress.
  const deletingReportRef = React.useRef(false);
  const handleDeleteCurrentReport = React.useCallback(async () => {
    if (!reportId || deletingReportRef.current) return;
    deletingReportRef.current = true;
    try {
      const confirmed = await confirmDialog({
        title: t("deleteReport"),
        message: t("deleteReportConfirm"),
        confirmText: t("Hs_Delete"),
        cancelText: t("Hs_Cancel"),
        destructive: true,
      });
      if (!confirmed) return;
      await deleteReports([reportId]);
      // pop: return to the History this report was opened from (removing the deleted report
      // from the history) instead of pushing a new History above it. The drawer ignores pop.
      navigation.navigate("HistoryScreen", undefined, { pop: true });
    } catch (error) {
      console.error("Failed to delete report:", error);
      notify(t("errorTitle"), t("historyDeleteFailed", {
        defaultValue: "The report could not be deleted. Nothing was changed. Please try again.",
      }));
    } finally {
      deletingReportRef.current = false;
    }
  }, [navigation, reportId, t]);

  return (
    <View style={styles.container}>
      <View
        style={{
          marginVertical: 20,
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <View style={styles.reportHeadingGroup}>
          <Font
            text="Rs_Report"
            style={{ fontWeight: 700, fontSize: 20, color: "#262F40" }}
          ></Font>
          {canReturnToInterests ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("backToInterests", { defaultValue: "Back to Interests" })}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              onPress={returnToInterests}
              style={styles.editAssessmentButton}
            >
              <Image source={icons.Arrow} style={[styles.editAssessmentArrow, flipIcon(i18n.language)]} />
              <Text style={styles.editAssessmentText}>
                {t("backToInterests", { defaultValue: "Back to Interests" })}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={styles.headerActions}>
          {reportId ? (
            <TouchableOpacity
              onPress={handleDeleteCurrentReport}
              style={styles.deleteHeaderAction}
            >
              <Image source={icons.delete} style={{ width: 16, height: 16 }} />
              <Text style={styles.deleteHeaderText}>{t("Hs_Delete")}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }} onPress={closeReport}
            style={{
              flexDirection: "row",
              gap: 4,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <Font
              text="Fs_Close"
              style={{ fontWeight: 500, fontSize: 16, color: "#0C9FD5" }}
            ></Font>
            <Image
              source={icons.close}
              style={{
                width: 25,
                height: 25,
              }}
            ></Image>
          </TouchableOpacity>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.scrollViewContainer}>
        <LinearGradient
          colors={["#0B9FD5", "#284374"]}
          style={{ padding: 15, borderRadius: 20 }}
        >
          <Font text="Rs_CustomizedReport" style={styles.textP}></Font>
          <Text style={styles.headerText}>{userName}</Text>
          <View style={styles.separator} />
          <View style={styles.userInfo}>
            <View style={styles.userInfoItem}>
              <Font text="gender" style={styles.textP}></Font>
              <Font text={userGender as string} style={styles.boldText}></Font>
            </View>
            <View style={styles.userInfoItem}>
              <Font text="age" style={styles.textP}></Font>
              <Font text={userAge} style={styles.boldText}></Font>
            </View>
            <View style={styles.userInfoItem}>
              <Font text="height" style={styles.textP}></Font>
              <Font text={userHeight} style={styles.boldText}></Font>
            </View>
            <View style={styles.userInfoItem}>
              <Font text="weight" style={styles.textP}></Font>
              <Font text={userWeight} style={styles.boldText}></Font>
            </View>
          </View>
        </LinearGradient>
        <View style={[styles.ageNumbers, { ...{ marginTop: 10 } }]}>
          <View
            style={[styles.ageBox, { ...{ backgroundColor: "#C8E0E8" } }]}
          >
            <Font
              text={bloodPressure}
              style={{ fontSize: 20, color: "#194959" }}
            ></Font>
            <Font
              text={"BloodPressure"}
              style={{ fontSize: 12, color: "#194959" }}
            ></Font>
          </View>
          <View style={[styles.ageBox, styles.healthAgeBox]}>
            {glucoseDisplayLines.map((line, index) => (
              <Font
                key={`glucose-reading-${index}`}
                text={line}
                style={{ fontSize: glucoseDisplayLines.length > 1 ? 12 : 20, color: "#194959", writingDirection: "ltr" }}
              />
            ))}
            <Font
              text={"BloodGlucose"}
              style={{ fontSize: 12, color: "#194959" }}
            ></Font>
          </View>
          <View style={styles.ageBox}>
            <Font
              text={bmiText}
              style={{ fontSize: 20, color: "#194959" }}
            ></Font>
            <Font
              text={"BMI"}
              style={{ fontSize: 12, color: "#194959" }}
            ></Font>
          </View>
        </View>
        <View style={styles.healthAge}>

          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Font text={"Rs_YourHealthAge"}></Font>
            <Font text={" " + healthAgeText + " "}></Font>
            <Text style={{ fontFamily: "Poppins", fontSize: 16 }}>
              {t("Rs_Versus", { defaultValue: "VS" }) + " "}
            </Text>
            <Font text={"Rs_YourActualAge"}></Font>
            <Font text={" " + userAge}></Font>
          </View>
          <View style={styles.ageNumbers}>
            <View
              style={[styles.ageBox, { ...{ backgroundColor: "#C8E0E8" } }]}
            >
              <Font
                text={userAge}
                style={{ fontSize: 24, color: "#194959" }}
              ></Font>
              <Font
                text={"Rs_CurrentAge"}
                style={{ fontSize: 12, color: "#194959" }}
              ></Font>
            </View>
            <View style={[styles.ageBox, styles.healthAgeBox]}>
              <Font
                text={healthAgeText}
                style={{ fontSize: 24, color: "#194959" }}
              ></Font>
              <Font
                text={"Rs_HealthAge"}
                style={{ fontSize: 12, color: "#194959" }}
              ></Font>
            </View>
            <View style={styles.ageBox}>
              <Font
                text={potentialAgeText}
                style={{ fontSize: 24, color: "#194959" }}
              ></Font>
              <Font
                text={"Rs_PotentialAge"}
                style={{ fontSize: 12, color: "#194959" }}
              ></Font>
            </View>
          </View>
        </View>
        <Font
          text="Rs_HealthyHabitsParagraph"
          style={styles.description}
        ></Font>
        <View style={styles.disclaimerCard}>
          <Text style={styles.disclaimerTitle}>{t("Rs_MedicalDisclaimerTitle")}</Text>
          <Text style={styles.disclaimerText}>{t("Rs_MedicalDisclaimerText")}</Text>
        </View>
        <View style={styles.recommendations}>
          <Font text="Rs_Recommendations" style={styles.sectionTitle}></Font>
          {recommendations.length > 0 ? (
            recommendations.map((rec, index) => (
              <View key={index} style={styles.recommendationCard}>
                <View style={styles.recommendationTextContainer}>
                  <View style={styles.recommendationHeader}>
                    {/* Group Checkbox and Title to stay on the left */}
                    <View style={styles.titleGroup}>
                      <View style={styles.checkIcon}>
                        <Text style={styles.checkText}>✔</Text>
                      </View>
                      <Font
                        text={rec?.title}
                        style={styles.recommendationTitle}
                      />
                    </View>

                    {/* Info icon pushed to the far right */}
                    <TouchableOpacity
                      onPress={() => openExternalUrl(rec?.citations_link)}
                      style={styles.citationButton}
                      accessibilityLabel={t("Rs_Source")}
                    >
                      <Text style={styles.citationIcon}>i</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Description wraps below the header */}
                  <Font text={rec?.description} style={styles.recommendationDesc} />
                  <TouchableOpacity
                    onPress={() => openExternalUrl(rec?.citations_link)}
                    style={styles.sourceLink}
                  >
                    <Text style={styles.sourceLinkLabel}>{t("Rs_Source")}: </Text>
                    <Text style={styles.sourceLinkText}>{rec?.citations_link}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          ) : null}
        </View>
        <View style={styles.sourcesCard}>
          <Text style={styles.sourcesTitle}>{t("Rs_MedicalSources")}</Text>
          {CORE_MEDICAL_SOURCES.map((rawSource) => {
            const source = getLocalizedSource(rawSource, t);
            return (
              <TouchableOpacity
                key={source.url}
                style={styles.sourceItem}
                onPress={() => openExternalUrl(source.url)}
              >
                <Text style={styles.sourceTitle}>{source.title}</Text>
                <Text style={styles.sourceDescription}>{source.description}</Text>
                <Text style={styles.sourceUrl}>{source.url}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={styles.legalSection}>
          <Text style={styles.disclosureText}>{t("autoRenewableNote")}</Text>
          <View style={styles.linkRow}>
            <TouchableOpacity onPress={() => openExternalUrl(TERMS_OF_USE_URL)}>
              <Text style={styles.legalLink}>{t("termsOfUse")}</Text>
            </TouchableOpacity>
            <Text style={styles.linkSeparator}> • </Text>
            <TouchableOpacity onPress={() => openExternalUrl(PRIVACY_POLICY_URL)}>
              <Text style={styles.legalLink}>{t("privacyPolicy")}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
      <View
        style={{
          width: "100%",
          // position: "static",
          //   bottom: 30,
          //   left:20,
          gap: 10,
          paddingVertical: 10,
          // justifyContent: "space-between",
        }}
      >
        <View style={styles.paperPicker} accessibilityRole="radiogroup">
          {(["A4", "Letter"] as const).map((paper) => (
            <TouchableOpacity
              key={paper}
              accessibilityRole="radio"
              accessibilityState={{ selected: reportPaper === paper }}
              accessibilityLabel={paper === "Letter" ? "US Letter" : paper}
              disabled={pdfAction !== null}
              onPress={() => setReportPaper(paper)}
              style={[styles.paperOption, reportPaper === paper && styles.paperOptionSelected]}
            >
              <Text style={[styles.paperOptionText, reportPaper === paper && styles.paperOptionTextSelected]}>
                {paper === "Letter" ? "US Letter" : "A4"}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.exportButtons}>
          {/* Button's `disabled` only changes its look; the real double-tap guard is pdfExportLockRef. */}
          <Button
            title="Rs_SavePdf"
            onPress={downloadPDF}
            disabled={pdfAction !== null}
            style={{ padding: 10 }}
          ></Button>

          <Button
            title="Rs_ShareReport"
            onPress={SharePDF}
            disabled={pdfAction !== null}
            style={{ padding: 10 }}
          ></Button>
        </View>
      </View>
      <Modal
        visible={showShareFallback}
        transparent
        animationType="fade"
        onRequestClose={() => setShowShareFallback(false)}
      >
        <View style={styles.shareModalOverlay}>
          <View
            style={[styles.shareModal, isRTL(reportLanguage) ? { direction: "rtl" } : null]}
            accessibilityViewIsModal
            accessibilityLabel={t("Rs_ShareReport")}
          >
            <View style={styles.shareModalHeader}>
              <Text accessibilityRole="header" style={styles.shareModalTitle}>
                {t("Rs_ShareReport")}
              </Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t("Fs_Close")}
                onPress={() => setShowShareFallback(false)}
                style={styles.shareModalClose}
              >
                <Text style={styles.shareModalCloseText}>×</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.shareModalDescription}>
              {t("shareReportFallbackDescription", {
                defaultValue: "Choose how you would like to share this report.",
              })}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={downloadFromShareFallback}
              style={styles.shareModalPrimaryAction}
            >
              <Text style={styles.shareModalPrimaryText}>
                {t("shareDownloadPdf", { defaultValue: "Download PDF" })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={copyReportSummary}
              style={styles.shareModalAction}
            >
              <Text style={styles.shareModalActionText}>
                {t("shareCopySummary", { defaultValue: "Copy Report Summary" })}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={emailReportSummary}
              style={styles.shareModalAction}
            >
              <Text style={styles.shareModalActionText}>
                {t("shareEmailReport", { defaultValue: "Email Report" })}
              </Text>
            </TouchableOpacity>
            <Text style={styles.shareModalNote}>
              {t("shareEmailAttachmentNote", {
                defaultValue: "Email includes a summary only. Download the PDF and attach it manually to send the full report.",
              })}
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const ReportPage: React.FC<React.ComponentProps<typeof ReportScreen>> = (props) =>
  canShowReport(props.route.params) ? <ReportScreen {...props} /> : <AssessmentUnavailable navigation={props.navigation} />;

export default ReportPage;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    // justifyContent: "center",
    // alignItems: "center",
    backgroundColor: "white",
    paddingHorizontal: 20,
    paddingVertical: 10,
    flexDirection: "column",
    justifyContent: "space-between",
  },
  paperPicker: {
    alignSelf: "flex-end",
    flexDirection: "row",
    gap: 6,
    marginBottom: 6,
  },
  exportButtons: { flexDirection: "row", gap: 10 },
  paperOption: {
    minWidth: 72,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#C9D5E0",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
  },
  paperOptionSelected: { borderColor: "#0B9FD5", backgroundColor: "#EAF7FC" },
  paperOptionText: { color: "#475569", fontSize: 13, fontWeight: "600" },
  paperOptionTextSelected: { color: "#0878A7" },
  scrollViewContainer: {},
  question: { fontSize: 20 },
  subQuestion: { fontSize: 12, fontWeight: 400 },
  option: {
    padding: 15,
    marginVertical: 5,
    backgroundColor: "#ddd",
    alignSelf: "flex-start",
  },
  selectedOption: { backgroundColor: "#87CEEB" },
  nextButton: {
    marginTop: 20,
    padding: 15,
    backgroundColor: "#007BFF",
    borderRadius: 5,
  },
  nextButtonText: { color: "white", textAlign: "center", fontSize: 18 },
  result: { fontSize: 24, textAlign: "center" },
  header: {},
  headerText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#fff",
  },
  separator: {
    borderBottomWidth: 1,
    borderColor: "#fff",
    marginVertical: 10,
  },
  userInfo: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  userInfoItem: {
    alignItems: "center",
  },
  textP: {
    fontSize: 12,
    color: "#fff",
  },
  boldText: {
    fontWeight: "bold",
    color: "#fff",
  },
  healthAge: {
    marginTop: 15,
    backgroundColor: "#fff8e5",
    padding: 15,
    borderRadius: 10,
    textAlign: "center",
  },
  ageNumbers: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
  },
  ageBox: {
    width: "30%",
    padding: 10,
    backgroundColor: "#eef2f6",
    borderRadius: 10,
    textAlign: "center",
  },
  healthAgeBox: {
    backgroundColor: "#dff5e7",
  },
  description: {
    backgroundColor: "#EBF1F5",
    padding: 10,
    borderRadius: 20,
    marginTop: 15,
    fontSize: 14,
  },
  recommendations: {
    marginTop: 20,
  },
  disclaimerCard: {
    marginTop: 14,
    backgroundColor: "#FFF3F3",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#FFD6D6",
  },
  disclaimerTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#9C1B1B",
    marginBottom: 6,
  },
  disclaimerText: {
    fontSize: 13,
    lineHeight: 19,
    color: "#7A1A1A",
  },
  sourcesCard: {
    marginTop: 14,
    backgroundColor: "#F4FAFD",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#D7ECF5",
  },
  sourcesTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#194959",
    marginBottom: 6,
  },
  sourceItem: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "#D7ECF5",
  },
  sourceTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#194959",
  },
  sourceDescription: {
    marginTop: 3,
    fontSize: 12,
    lineHeight: 17,
    color: "#3E5964",
  },
  sourceUrl: {
    marginTop: 4,
    color: "#0B85B4",
    fontSize: 11,
    textDecorationLine: "underline",
  },
  sectionTitle: {
    fontSize: 16,
    marginBottom: 10,
  },
  recommendationCard: {
    backgroundColor: "#EEF3F7",
    padding: 16,
    borderRadius: 18,
    marginBottom: 16,
    width: '100%',
  },
  recommendationTextContainer: {
    width: '100%',
  },
  recommendationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between', // This creates the "eye-thing" space-between effect
    width: '100%',
    marginBottom: 8,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1, // This ensures the title takes up available space but doesn't push the icon off-screen
    marginEnd: 10,
  },
  recommendationTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#222',
    marginStart: 10, // Space between checkmark and text
    flexShrink: 1, // Allows title to wrap if it's too long
  },
  citationButton: {
    padding: 4,
    marginStart: 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#e3f1fa',
    width: 22,
    height: 22,
  },
  citationIcon: {
    fontSize: 14,
    color: '#0B9FD5',
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 16,
  },
  recommendationDesc: {
    flexWrap: 'wrap',
    flexShrink: 1,
    width: '100%',
    fontSize: 14,
    color: '#333',
    marginTop: 6,
    lineHeight: 20,
  },
  sourceLink: {
    marginTop: 8,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
  },
  sourceLinkLabel: {
    color: "#3E5964",
    fontSize: 12,
    fontWeight: "600",
  },
  sourceLinkText: {
    color: "#0B9FD5",
    fontSize: 12,
    textDecorationLine: "underline",
    flexShrink: 1,
  },
  checkIcon: {
    width: 24,
    height: 24,
    backgroundColor: "#4caf50",
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    alignSelf: 'center',
    flexShrink: 0,
  },
  checkText: {
    color: "white",
    fontSize: 14,
  },
  footer: {
    textAlign: "center",
    marginTop: 10,
    fontSize: 12,
    fontWeight: "300",
  },
  iconsContainer: {
    display: 'flex',
    flexDirection: 'row',
    width: '100%',
    paddingHorizontal: 10,
    justifyContent: 'flex-end',
  },
  legalSection: { marginTop: 20, paddingVertical: 20, borderTopWidth: 1, borderTopColor: "#E6ECF2", alignItems: "center" },
  disclosureText: { color: "#7D8699", fontSize: 11, textAlign: "center", marginBottom: 10, lineHeight: 16 },
  linkRow: { flexDirection: "row", alignItems: "center" },
  legalLink: { color: "#0B9FD4", fontSize: 12, textDecorationLine: "underline", fontWeight: "500" },
  linkSeparator: { color: "#7D8699", marginHorizontal: 8 },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  reportHeadingGroup: {
    flexShrink: 1,
    alignItems: "flex-start",
    gap: 6,
  },
  editAssessmentButton: {
    minHeight: 44,
    paddingHorizontal: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: 8,
  },
  editAssessmentArrow: {
    width: 18,
    height: 18,
    resizeMode: "contain",
  },
  editAssessmentText: {
    color: "#0C9FD5",
    fontSize: 14,
    fontWeight: "600",
  },
  deleteHeaderAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#F5C3C3",
    backgroundColor: "#FFF3F3",
  },
  deleteHeaderText: {
    color: "#C62828",
    fontSize: 13,
    fontWeight: "600",
  },
  shareModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(12, 24, 42, 0.48)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  shareModal: {
    width: "100%",
    maxWidth: 520,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 22,
    gap: 12,
    shadowColor: "#102A43",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 8,
  },
  shareModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  shareModalTitle: {
    flex: 1,
    color: "#284374",
    fontSize: 20,
    fontWeight: "700",
    textAlign: "auto",
  },
  shareModalClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F1F5F9",
  },
  shareModalCloseText: { color: "#284374", fontSize: 26, lineHeight: 30 },
  shareModalDescription: { color: "#3E5964", fontSize: 14, lineHeight: 21, textAlign: "auto" },
  shareModalPrimaryAction: {
    minHeight: 46,
    borderRadius: 10,
    backgroundColor: "#284374",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  shareModalPrimaryText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700", textAlign: "center" },
  shareModalAction: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: "#D7E1EC",
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  shareModalActionText: { color: "#284374", fontSize: 15, fontWeight: "600", textAlign: "center" },
  shareModalNote: { color: "#596B7B", fontSize: 12, lineHeight: 18, textAlign: "auto" },

});
