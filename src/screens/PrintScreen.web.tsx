import React from "react";
import { goBackOrFallback } from "../components/utils/navigationBack";
import { Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { Asset } from "expo-asset";
import Button from "../components/Button";
import Font from "../components/CustomisedFont";
import { icons } from "../components/images";
import { getSettings } from "../components/utils/reportService";
import { brandTemplatePdf, stripDataUrlPrefix, type BrandingInput } from "../components/utils/pdfBranding";
import { renderContactLineWithCanvas } from "../components/utils/contactLineCanvas";
import { notify } from "../components/utils/notify";
import { downloadPdfBytes } from "../components/utils/webPdfDownload";
import { buildSavedFileLabels } from "../components/utils/reportPdfShared";
import { previewAspectRatioFromAsset } from "../components/utils/previewAspectRatio";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import i18n from "../components/i18n";
import { useTranslation } from "react-i18next";
import PrintableDocumentPreview from "../components/PrintableDocumentPreview";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type PrintScreenProps = DrawerScreenProps<DrawerParamList, "PrintScreen">;
type PaperSize = "A4_SIZE" | "US_LETTER";
type DocType = "Report" | "Questionnaire";
type LanguageCode =
  | "ar"
  | "bn"
  | "da"
  | "de"
  | "en"
  | "es"
  | "fa"
  | "fr"
  | "he"
  | "hi"
  | "id"
  | "ja"
  | "ko"
  | "mg"
  | "pa"
  | "pt"
  | "ru"
  | "ta"
  | "ur"
  | "te"
  | "tr"
  | "vi"
  | "zh";

/**
 * Per-language assets (preview image or PDF template). A language may have none: Arabic is
 * selectable but no Arabic printable PDFs have been supplied yet, so it is intentionally
 * absent from the tables below and the screen says so instead of silently showing English.
 * English is always present.
 */
type LocalizedAssets = Partial<Record<LanguageCode, number>> & { en: number };

const SUPPORTED_LANGUAGES: LanguageCode[] = [
  "ar",
  "bn",
  "da",
  "de",
  "en",
  "es",
  "fa",
  "fr",
  "he",
  "hi",
  "id",
  "ja",
  "ko",
  "mg",
  "pa",
  "pt",
  "ru",
  "ta",
  "ur",
  "te",
  "tr",
  "vi",
  "zh",
];

const normalizeLanguage = (value: string | undefined): LanguageCode => {
  const base = (value ?? "en").toLowerCase().split("-")[0] as LanguageCode;
  return SUPPORTED_LANGUAGES.includes(base) ? base : "en";
};

// Previews are page-1 renders of the A4 PDFs in assets/files/Reports/A4_SIZE, one per
// language that has a printable PDF (display-only; they never decide which PDF is used).
const reportPreviewA4: LocalizedAssets = {
  bn: require("../../assets/files/Reports/A4_SIZE/Report_bn.png"),
  id: require("../../assets/files/Reports/A4_SIZE/Report_id.png"),
  tr: require("../../assets/files/Reports/A4_SIZE/Report_tr.png"),
  te: require("../../assets/files/Reports/A4_SIZE/Report_te.png"),
  pa: require("../../assets/files/Reports/A4_SIZE/Report_pa.png"),
  fa: require("../../assets/files/Reports/A4_SIZE/Report_fa.png"),
  ur: require("../../assets/files/Reports/A4_SIZE/Report_ur.png"),
  he: require("../../assets/files/Reports/A4_SIZE/Report_he.png"),
  da: require("../../assets/files/Reports/A4_SIZE/Report_da.png"),
  de: require("../../assets/files/Reports/A4_SIZE/Report_de.png"),
  en: require("../../assets/files/Reports/A4_SIZE/Report_en.png"),
  es: require("../../assets/files/Reports/A4_SIZE/Report_es.png"),
  fr: require("../../assets/files/Reports/A4_SIZE/Report_fr.png"),
  hi: require("../../assets/files/Reports/A4_SIZE/Report_hi.png"),
  ja: require("../../assets/files/Reports/A4_SIZE/Report_ja.png"),
  ko: require("../../assets/files/Reports/A4_SIZE/Report_ko.png"),
  mg: require("../../assets/files/Reports/A4_SIZE/Report_mg.png"),
  pt: require("../../assets/files/Reports/A4_SIZE/Report_pt.png"),
  ru: require("../../assets/files/Reports/A4_SIZE/Report_ru.png"),
  ta: require("../../assets/files/Reports/A4_SIZE/Report_ta.png"),
  vi: require("../../assets/files/Reports/A4_SIZE/Report_vi.png"),
  zh: require("../../assets/files/Reports/A4_SIZE/Report_zh.png"),
};

// Previews are page-1 renders of the A4 PDFs in assets/files/Questionnaires/A4_SIZE, one per
// language that has a printable PDF (display-only; they never decide which PDF is used).
const questionnairePreviewA4: LocalizedAssets = {
  bn: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_bn.png"),
  id: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_id.png"),
  tr: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_tr.png"),
  te: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_te.png"),
  pa: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_pa.png"),
  fa: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_fa.png"),
  ur: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_ur.png"),
  he: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_he.png"),
  da: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_da.png"),
  de: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_de.png"),
  en: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_en.png"),
  es: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_es.png"),
  fr: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_fr.png"),
  hi: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_hi.png"),
  ja: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_ja.png"),
  ko: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_ko.png"),
  mg: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_mg.png"),
  pt: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_pt.png"),
  ru: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_ru.png"),
  ta: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_ta.png"),
  vi: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_vi.png"),
  zh: require("../../assets/files/Questionnaires/A4_SIZE/Questionnaire_zh.png"),
};

const reportTemplates: Record<PaperSize, LocalizedAssets> = {
  A4_SIZE: {
    bn: require("../../assets/files/Reports/A4_SIZE/REPORT A4 bangla.pdf"),
    id: require("../../assets/files/Reports/A4_SIZE/REPORT A4 Indonesian.pdf"),
    tr: require("../../assets/files/Reports/A4_SIZE/REPORT A4 Turkish.pdf"),
    te: require("../../assets/files/Reports/A4_SIZE/REPORT A4 Telugu.pdf"),
    pa: require("../../assets/files/Reports/A4_SIZE/REPORT A4 punjabi.pdf"),
    fa: require("../../assets/files/Reports/A4_SIZE/REPORT A4 farsi.pdf"),
    ur: require("../../assets/files/Reports/A4_SIZE/REPORT A4 Urdu.pdf"),
    he: require("../../assets/files/Reports/A4_SIZE/REPORT A4 Hebrew.pdf"),
    da: require("../../assets/files/Reports/A4_SIZE/da.pdf"),
    de: require("../../assets/files/Reports/A4_SIZE/de.pdf"),
    en: require("../../assets/files/Reports/A4_SIZE/en.pdf"),
    es: require("../../assets/files/Reports/A4_SIZE/es.pdf"),
    fr: require("../../assets/files/Reports/A4_SIZE/fr.pdf"),
    hi: require("../../assets/files/Reports/A4_SIZE/hi.pdf"),
    ja: require("../../assets/files/Reports/A4_SIZE/ja.pdf"),
    ko: require("../../assets/files/Reports/A4_SIZE/ko.pdf"),
    mg: require("../../assets/files/Reports/A4_SIZE/mg.pdf"),
    pt: require("../../assets/files/Reports/A4_SIZE/pt.pdf"),
    ru: require("../../assets/files/Reports/A4_SIZE/ru.pdf"),
    ta: require("../../assets/files/Reports/A4_SIZE/ta.pdf"),
    vi: require("../../assets/files/Reports/A4_SIZE/vi.pdf"),
    zh: require("../../assets/files/Reports/A4_SIZE/zh.pdf"),
  },
  US_LETTER: {
    bn: require("../../assets/files/Reports/US_LETTER/REPORT US bangla.pdf"),
    id: require("../../assets/files/Reports/US_LETTER/REPORT US indonesion.pdf"),
    tr: require("../../assets/files/Reports/US_LETTER/REPORT US Turkish.pdf"),
    te: require("../../assets/files/Reports/US_LETTER/REPORT US Telugu.pdf"),
    pa: require("../../assets/files/Reports/US_LETTER/REPORT US punjabi.pdf"),
    fa: require("../../assets/files/Reports/US_LETTER/REPORT US farsi.pdf"),
    ur: require("../../assets/files/Reports/US_LETTER/REPORT US urdu.pdf"),
    he: require("../../assets/files/Reports/US_LETTER/REPORT US Hebrew.pdf"),
    da: require("../../assets/files/Reports/US_LETTER/da.pdf"),
    de: require("../../assets/files/Reports/US_LETTER/de.pdf"),
    en: require("../../assets/files/Reports/US_LETTER/en.pdf"),
    es: require("../../assets/files/Reports/US_LETTER/es.pdf"),
    fr: require("../../assets/files/Reports/US_LETTER/fr.pdf"),
    hi: require("../../assets/files/Reports/US_LETTER/hi.pdf"),
    ja: require("../../assets/files/Reports/US_LETTER/ja.pdf"),
    ko: require("../../assets/files/Reports/US_LETTER/ko.pdf"),
    mg: require("../../assets/files/Reports/US_LETTER/mg.pdf"),
    pt: require("../../assets/files/Reports/US_LETTER/pt.pdf"),
    ru: require("../../assets/files/Reports/US_LETTER/ru.pdf"),
    ta: require("../../assets/files/Reports/US_LETTER/ta.pdf"),
    vi: require("../../assets/files/Reports/US_LETTER/vi.pdf"),
    zh: require("../../assets/files/Reports/US_LETTER/zh.pdf"),
  },
};

const questionnaireTemplates: Record<PaperSize, LocalizedAssets> = {
  A4_SIZE: {
    bn: require("../../assets/files/Questionnaires/A4_SIZE/Bangla_A4.pdf"),
    id: require("../../assets/files/Questionnaires/A4_SIZE/Indonesian_A4.pdf"),
    tr: require("../../assets/files/Questionnaires/A4_SIZE/Turkish_A4.pdf"),
    te: require("../../assets/files/Questionnaires/A4_SIZE/Telugu_A4.pdf"),
    pa: require("../../assets/files/Questionnaires/A4_SIZE/Punjabi_A4.pdf"),
    fa: require("../../assets/files/Questionnaires/A4_SIZE/Persian-Farsi_A4.pdf"),
    ur: require("../../assets/files/Questionnaires/A4_SIZE/Urdu_A4.pdf"),
    he: require("../../assets/files/Questionnaires/A4_SIZE/Hebrew_A4.pdf"),
    da: require("../../assets/files/Questionnaires/A4_SIZE/da.pdf"),
    de: require("../../assets/files/Questionnaires/A4_SIZE/de.pdf"),
    en: require("../../assets/files/Questionnaires/A4_SIZE/en.pdf"),
    es: require("../../assets/files/Questionnaires/A4_SIZE/es.pdf"),
    fr: require("../../assets/files/Questionnaires/A4_SIZE/fr.pdf"),
    hi: require("../../assets/files/Questionnaires/A4_SIZE/hi.pdf"),
    ja: require("../../assets/files/Questionnaires/A4_SIZE/ja.pdf"),
    ko: require("../../assets/files/Questionnaires/A4_SIZE/ko.pdf"),
    mg: require("../../assets/files/Questionnaires/A4_SIZE/mg.pdf"),
    pt: require("../../assets/files/Questionnaires/A4_SIZE/pt.pdf"),
    ru: require("../../assets/files/Questionnaires/A4_SIZE/ru.pdf"),
    ta: require("../../assets/files/Questionnaires/A4_SIZE/ta.pdf"),
    vi: require("../../assets/files/Questionnaires/A4_SIZE/vi.pdf"),
    zh: require("../../assets/files/Questionnaires/A4_SIZE/zh.pdf"),
  },
  US_LETTER: {
    bn: require("../../assets/files/Questionnaires/US_LETTER/Bangla_US Legal.pdf"),
    id: require("../../assets/files/Questionnaires/US_LETTER/Indonesia_US Legal.pdf"),
    tr: require("../../assets/files/Questionnaires/US_LETTER/Turkish_US Legal.pdf"),
    te: require("../../assets/files/Questionnaires/US_LETTER/Telugu_US Legal.pdf"),
    pa: require("../../assets/files/Questionnaires/US_LETTER/Punjabi_US Legal.pdf"),
    fa: require("../../assets/files/Questionnaires/US_LETTER/Persian-Farsi_US Legal.pdf"),
    ur: require("../../assets/files/Questionnaires/US_LETTER/Urdu_US Legal.pdf"),
    he: require("../../assets/files/Questionnaires/US_LETTER/Hebrew_US Legal.pdf"),
    da: require("../../assets/files/Questionnaires/US_LETTER/da.pdf"),
    de: require("../../assets/files/Questionnaires/US_LETTER/de.pdf"),
    en: require("../../assets/files/Questionnaires/US_LETTER/en.pdf"),
    es: require("../../assets/files/Questionnaires/US_LETTER/es.pdf"),
    fr: require("../../assets/files/Questionnaires/US_LETTER/fr.pdf"),
    hi: require("../../assets/files/Questionnaires/US_LETTER/hi.pdf"),
    ja: require("../../assets/files/Questionnaires/US_LETTER/ja.pdf"),
    ko: require("../../assets/files/Questionnaires/US_LETTER/ko.pdf"),
    mg: require("../../assets/files/Questionnaires/US_LETTER/mg.pdf"),
    pt: require("../../assets/files/Questionnaires/US_LETTER/pt.pdf"),
    ru: require("../../assets/files/Questionnaires/US_LETTER/ru.pdf"),
    ta: require("../../assets/files/Questionnaires/US_LETTER/ta.pdf"),
    vi: require("../../assets/files/Questionnaires/US_LETTER/vi.pdf"),
    zh: require("../../assets/files/Questionnaires/US_LETTER/zh.pdf"),
  },
};

type BrandingSettings = {
  image?: string | null;
  phoneNumber?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  email?: string | null;
};

/** data: URLs are used directly; blob:/http URLs are fetched and re-encoded as base64. */
const loadLogoBase64 = async (uri: string): Promise<string | null> => {
  if (/^data:/i.test(uri)) {
    return stripDataUrlPrefix(uri);
  }
  try {
    const res = await fetch(uri);
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  } catch {
    return null;
  }
};

type PreparedPdf = {
  bytes: Uint8Array | ArrayBuffer;
  warnings: Array<"logo" | "contact">;
};

/**
 * Loads the bundled template PDF and applies the user's branding. Saving is done by the caller
 * (downloadPdfBytes), after this has succeeded, so nothing is reported as downloaded early.
 *
 * This is a module-level function, so it has no `t` of its own: the caller translates the contact labels
 * (it has the screen's `t`) and passes them in. Reading `t` here threw "t is not defined" on every download.
 */
const prepareAssetPdf = async (
  moduleId: number,
  settings: BrandingSettings | null,
  contactLabels: NonNullable<BrandingInput["contactLabels"]>
): Promise<PreparedPdf> => {
  const asset = Asset.fromModule(moduleId);
  await asset.downloadAsync();
  const res = await fetch(asset.uri);
  if (!res.ok) {
    throw new Error(`Failed to fetch PDF asset: ${res.status}`);
  }
  const ab = await res.arrayBuffer();

  // Any of the logo or the six contact fields counts: settings holding only a city, state, ZIP or email used to be
  // ignored, so the template was downloaded unbranded.
  const hasBranding = Boolean(
    settings?.image ||
      [
        settings?.phoneNumber,
        settings?.address,
        settings?.city,
        settings?.state,
        settings?.zipCode,
        settings?.email,
      ].some((value) => typeof value === "string" && value.trim())
  );
  if (!hasBranding) {
    return { bytes: ab, warnings: [] };
  }

  const warnings: PreparedPdf["warnings"] = [];
  let logo: string | null = null;
  if (settings?.image) {
    logo = await loadLogoBase64(settings.image);
    if (!logo) warnings.push("logo");
  }
  const branded = await brandTemplatePdf(
    new Uint8Array(ab),
    {
      logo,
      address: settings?.address,
      city: settings?.city,
      state: settings?.state,
      zipCode: settings?.zipCode,
      email: settings?.email,
      phoneNumber: settings?.phoneNumber,
      contactLabels,
    },
    // Contact text in scripts Helvetica lacks (Turkish ş/ğ, Arabic, Hebrew, Telugu, ...) is drawn
    // by the browser's text engine instead of having characters dropped.
    { renderContactLine: renderContactLineWithCanvas }
  );
  if (branded.logoFailed && !warnings.includes("logo")) warnings.push("logo");
  if (branded.contactCharsDropped) warnings.push("contact");
  return { bytes: branded.bytes, warnings };
};

const PrintScreenWeb: React.FC<PrintScreenProps> = ({ navigation, route }) => {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  // Web linking writes /PrintScreen with no params, so `route.params` can be missing.
  // Treat that as Questionnaire instead of throwing (which showed "Something went wrong").
  const docType: DocType = route.params?.screen === "Report" ? "Report" : "Questionnaire";
  const language = normalizeLanguage(i18n?.language);

  // The PDF actually served. It is the selected language whenever a PDF exists for it; if not
  // (Arabic today) it is English, and the screen says so rather than silently serving English.
  const templates = docType === "Report" ? reportTemplates : questionnaireTemplates;
  const templateLanguage: LanguageCode = templates.A4_SIZE[language] ? language : "en";
  const usingFallbackTemplate = templateLanguage !== language;

  const previews = docType === "Report" ? reportPreviewA4 : questionnairePreviewA4;
  const previewAsset = previews[templateLanguage] ?? previews.en;
  const previewAspectRatio = previewAspectRatioFromAsset(previewAsset);

  const getTemplateAsset = (paperSize: PaperSize): number =>
    templates[paperSize][templateLanguage] ?? templates[paperSize].en;

  // Guards against a second Save dialog / download while one is already in progress.
  const downloadInFlightRef = React.useRef(false);

  const handleDownload = async (paperSize: PaperSize) => {
    if (downloadInFlightRef.current) return;
    downloadInFlightRef.current = true;
    try {
      const template = getTemplateAsset(paperSize);
      // Named after the template's real language (not the UI language) so an English fallback
      // is never mislabelled.
      const fileName = `${docType.toLowerCase()}_${paperSize.toLowerCase()}_${templateLanguage}.pdf`;
      const settings = (await getSettings()) as BrandingSettings | null;
      // Translated here, where `t` exists, and handed to prepareAssetPdf (a module-level function).
      const contactLabels = {
        address: t("Is_Address"),
        city: t("city", { defaultValue: "City" }),
        state: t("state", { defaultValue: "State" }),
        zipCode: t("Is_Zip"),
        email: t("Is_Email"),
        phoneNumber: t("Is_Phone"),
      };
      const { bytes, warnings } = await prepareAssetPdf(template, settings, contactLabels);

      const outcome = await downloadPdfBytes(bytes, fileName, buildSavedFileLabels(t));

      // Cancelling the Save dialog is not an error and nothing was saved: say nothing.
      if (outcome.status === "cancelled") return;

      if (outcome.status === "saved") {
        // The desktop app has already confirmed (file name, folder, Show in Finder) unless its
        // confirmation could not be shown; only then fall back to a plain message.
        if (!outcome.confirmed) {
          notify(
            t("downloaded"),
            outcome.location ? `${fileName}\n${outcome.location}` : fileName
          );
        }
      } else {
        // Plain browser: the browser owns the download, so the file name is all we know.
        notify(t("downloaded"), fileName);
      }

      if (warnings.length) {
        notify(
          t("errorTitle"),
          warnings
            .map((w) => (w === "logo" ? t("brandingLogoInvalid") : t("brandingContactUnsupported")))
            .join("\n")
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Download failed";
      notify(t("errorTitle"), message);
    } finally {
      downloadInFlightRef.current = false;
    }
  };

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 10) }]}>
        <Font
          text={docType === "Report" ? "PrintReport" : "PrintQuestion"}
          style={styles.headerTitle}
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("Fs_Close")}
          onPress={() => goBackOrFallback(navigation, { name: "Main" })}
          style={styles.closeBtn}
        >
          <Font text="Fs_Close" style={styles.closeText} />
          <Image source={icons.close} style={styles.closeIcon} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.previewScroll}
        contentContainerStyle={styles.previewContent}
        showsVerticalScrollIndicator={false}
      >
        <PrintableDocumentPreview
          docType={docType}
          previewAsset={previewAsset}
          previewAspectRatio={previewAspectRatio}
        />

      {usingFallbackTemplate ? (
        <Text style={styles.fallbackNotice}>{t("printableUnavailableNotice")}</Text>
      ) : null}
      </ScrollView>

      <View style={[styles.actionFooter, { paddingBottom: Math.max(insets.bottom, 24) }]}>
        <View style={styles.actionButtons}>
          <Button type="intro" title="Hs_Download" style={styles.primaryBtn} onPress={() => handleDownload("A4_SIZE")} />
          <Button
            type="intro"
            title="downloadUsLetter"
            style={styles.secondaryBtn}
            onPress={() => handleDownload("US_LETTER")}
          />
        </View>
        <Text style={styles.note}>{t("webDownloadTemplatesNote")}</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F7FB" },
  header: {
    minHeight: 60,
    paddingHorizontal: 18,
    paddingBottom: 11,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E7EDF4",
  },
  headerTitle: { flex: 1, fontWeight: 700, fontSize: 20, color: "#262F40" },
  closeBtn: { flexDirection: "row", gap: 4, justifyContent: "center", alignItems: "center", minHeight: 42, flexShrink: 0 },
  closeText: { fontWeight: 500, fontSize: 16, color: "#0C9FD5" },
  closeIcon: { width: 25, height: 25 },
  previewScroll: { flex: 1 },
  previewContent: { flexGrow: 1, alignItems: "stretch", paddingHorizontal: 12, paddingVertical: 14 },
  actionFooter: { paddingTop: 10, paddingHorizontal: 16, backgroundColor: "#FFFFFF", borderTopWidth: 1, borderTopColor: "#E7EDF4" },
  actionButtons: { width: "100%", maxWidth: 920, alignSelf: "center", flexDirection: "row", flexWrap: "wrap", gap: 10 },
  primaryBtn: { flex: 1, flexBasis: 180, padding: 10, marginTop: 0 },
  secondaryBtn: { flex: 1, flexBasis: 180, padding: 10, marginTop: 0 },
  fallbackNotice: {
    marginTop: 16,
    padding: 10,
    borderRadius: 10,
    backgroundColor: "#FFF8E5",
    color: "#6B4E00",
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  note: { width: "100%", maxWidth: 920, alignSelf: "center", marginTop: 8, color: "#7D8699", fontSize: 12, lineHeight: 16, textAlign: "center" },
});

export default PrintScreenWeb;

