import { Alert, Image, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { goBackOrFallback } from "../components/utils/navigationBack";
import React, { useCallback } from "react";
import Button from "../components/Button";
import * as FileSystem from "expo-file-system";
import { brandTemplatePdf } from "../components/utils/pdfBranding";
import { renderContactLineNative } from "../components/utils/contactLineNative";
import { Asset } from "expo-asset";
import { icons } from "../components/images";
import Font from "../components/CustomisedFont";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { useFocusEffect } from "@react-navigation/native";
import { getSettings } from "../components/utils/reportService";
import i18n from "../components/i18n";
import Modal from "react-native-modal";
import { useTranslation } from "react-i18next";
import * as Sharing from "expo-sharing";
import { forwardIcon } from "../components/utils/rtl";
import { previewAspectRatioFromAsset } from "../components/utils/previewAspectRatio";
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

type SettingsRecord = {
  image?: string | null;
  phoneNumber?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  email?: string | null;
};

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

const arrayBufferToBase64 = (buffer: Uint8Array): string => {
  let binary = "";
  for (let i = 0; i < buffer.byteLength; i += 1) {
    binary += String.fromCharCode(buffer[i]);
  }
  return btoa(binary);
};

const PrintScreen: React.FC<PrintScreenProps> = ({ navigation, route }) => {
  const [customReport, setCustomReport] = React.useState<{
    imageUri: string;
    phoneNumber: string;
    address: string;
    city: string;
    state: string;
    zipCode: string;
    email: string;
  }>({
    imageUri: "",
    phoneNumber: "",
    address: "",
    city: "",
    state: "",
    zipCode: "",
    email: "",
  });
  const { t } = useTranslation();
  const [downloadModal, setDownloadModal] = React.useState(false);
  const [settingsLoadFailed, setSettingsLoadFailed] = React.useState(false);
  const [settingsReady, setSettingsReady] = React.useState(false);
  const insets = useSafeAreaInsets();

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

  const fetchReportSettings = async () => {
    try {
      const currentSettings = (await getSettings()) as SettingsRecord | null;
      setCustomReport({
        imageUri: currentSettings?.image ?? "",
        phoneNumber: currentSettings?.phoneNumber ?? "",
        address: currentSettings?.address ?? "",
        city: currentSettings?.city ?? "",
        state: currentSettings?.state ?? "",
        zipCode: currentSettings?.zipCode ?? "",
        email: currentSettings?.email ?? "",
      });
      setSettingsLoadFailed(false);
      setSettingsReady(true);
    } catch (error) {
      console.warn("Could not load report settings for the printable document:", error);
      setSettingsLoadFailed(true);
      setSettingsReady(false);
      Alert.alert(t("errorTitle"), t("reportSettingsSaveFailed"));
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchReportSettings();
    }, [])
  );

  const getTemplateAsset = (paperSize: PaperSize): number =>
    templates[paperSize][templateLanguage] ?? templates[paperSize].en;

  const buildCustomizedPdf = async (
    paperSize: PaperSize
  ): Promise<{ path: string; warnings: string[] }> => {
    const templateModule = getTemplateAsset(paperSize);
    const templateAsset = Asset.fromModule(templateModule);
    await templateAsset.downloadAsync();

    if (!templateAsset.localUri) {
      throw new Error("Failed to load PDF template.");
    }

    const base64Template = await FileSystem.readAsStringAsync(templateAsset.localUri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    let logoBase64: string | null = null;
    let logoReadFailed = false;
    if (customReport.imageUri) {
      try {
        logoBase64 = await FileSystem.readAsStringAsync(customReport.imageUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      } catch (error) {
        console.warn("Failed to read logo file:", error);
        logoReadFailed = true;
      }
    }

    const branded = await brandTemplatePdf(
      base64Template,
      {
        logo: logoBase64,
        address: customReport.address,
        city: customReport.city,
        state: customReport.state,
        zipCode: customReport.zipCode,
        email: customReport.email,
        phoneNumber: customReport.phoneNumber,
        contactLabels: {
          address: t("Is_Address"),
          city: t("city", { defaultValue: "City" }),
          state: t("state", { defaultValue: "State" }),
          zipCode: t("Is_Zip"),
          email: t("Is_Email"),
          phoneNumber: t("Is_Phone"),
        },
      },
      // Contact text in scripts Helvetica lacks (Turkish ş/ğ, Arabic, Hebrew, Telugu, ...) is drawn
      // by the device's text engine instead of having characters dropped.
      { renderContactLine: renderContactLineNative }
    );
    const modifiedPdfBytes = branded.bytes;
    const warnings: string[] = [];
    if (logoReadFailed || branded.logoFailed) warnings.push(t("brandingLogoInvalid"));
    if (branded.contactCharsDropped) warnings.push(t("brandingContactUnsupported"));

    // Named after the template's real language (not the UI language) so an English fallback
    // is never mislabelled.
    const outputFileName =
      `${docType.toLowerCase()}_${paperSize.toLowerCase()}_${templateLanguage}_${Date.now()}.pdf`;
    const outputPath = `${FileSystem.documentDirectory}${outputFileName}`;

    await FileSystem.writeAsStringAsync(outputPath, arrayBufferToBase64(modifiedPdfBytes), {
      encoding: FileSystem.EncodingType.Base64,
    });

    return { path: outputPath, warnings };
  };

  const saveOrSharePdf = async (pdfPath: string) => {
    const fileName = pdfPath.split("/").pop() ?? "healthage.pdf";

    if (Platform.OS === "android") {
      const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
      if (!permissions.granted) {
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(pdfPath, {
            mimeType: "application/pdf",
            dialogTitle: t("downloadOptions"),
            UTI: "com.adobe.pdf",
          });
        }
        return;
      }

      const base64Pdf = await FileSystem.readAsStringAsync(pdfPath, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const destinationUri = await FileSystem.StorageAccessFramework.createFileAsync(
        permissions.directoryUri,
        fileName,
        "application/pdf"
      );
      await FileSystem.writeAsStringAsync(destinationUri, base64Pdf, {
        encoding: FileSystem.EncodingType.Base64,
      });
      Alert.alert(t("pdfDownloaded"), fileName);
      return;
    }

    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(pdfPath, {
        mimeType: "application/pdf",
        dialogTitle: t("downloadOptions"),
        UTI: "com.adobe.pdf",
      });
      return;
    }

    Alert.alert(t("Error"));
  };

  const handleGenerate = async (paperSize: PaperSize) => {
    if (!settingsReady || settingsLoadFailed) {
      Alert.alert(t("errorTitle"), t("reportSettingsSaveFailed"));
      return;
    }
    try {
      const { path: outputPath, warnings } = await buildCustomizedPdf(paperSize);
      await saveOrSharePdf(outputPath);
      setDownloadModal(false);
      if (warnings.length) {
        // The PDF was still produced; tell the user which branding was left out.
        Alert.alert(t("Error"), warnings.join("\n"));
      }
    } catch (error) {
      console.error("PDF generation failed:", error);
      Alert.alert(t("Error"));
    }
  };

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 12) }]}>
        <Font
          text={docType === "Report" ? "PrintReport" : "PrintQuestion"}
          style={styles.headerTitle}
        />
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("Fs_Close")}
          hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
          onPress={() => goBackOrFallback(navigation, { name: "Main" })}
          style={styles.closeButton}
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
        <Button
          type="intro"
          title="Hs_Download"
          style={styles.downloadButton}
          onPress={() => {
            if (settingsReady && !settingsLoadFailed) setDownloadModal(true);
          }}
          disabled={!settingsReady || settingsLoadFailed}
        />
      </View>

      <Modal
        isVisible={downloadModal}
        onBackdropPress={() => setDownloadModal(false)}
        // Android Back closes the sheet; react-native-modal ignores it without this.
        onBackButtonPress={() => setDownloadModal(false)}
        onSwipeComplete={() => setDownloadModal(false)}
        swipeDirection="down"
        style={styles.modal}
      >
        <View style={[styles.modalContent, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <Font
            text="downloadOptions"
            style={{ color: "#274273", fontSize: 18, fontWeight: 700 }}
          />
          <View
            style={{
              width: "100%",
              borderWidth: 1,
              borderColor: "#F4F6F9",
              marginVertical: 10,
            }}
          />

          <TouchableOpacity
            onPress={() => handleGenerate("A4_SIZE")}
            style={styles.option}
          >
            <Font text="a4Size" style={styles.optionText} />
            <Image
              source={icons.Arrow}
              style={{ width: 10, height: 16, ...forwardIcon() }}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => handleGenerate("US_LETTER")}
            style={styles.option}
          >
            <Font text="usLetter" style={styles.optionText} />
            <Image
              source={icons.Arrow}
              style={{ width: 10, height: 16, ...forwardIcon() }}
            />
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
};

export default PrintScreen;

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#F4F7FB",
  },
  header: {
    minHeight: 62,
    paddingHorizontal: 18,
    paddingBottom: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E7EDF4",
  },
  headerTitle: {
    flex: 1,
    fontWeight: 700,
    fontSize: 20,
    color: "#262F40",
  },
  closeButton: {
    flexDirection: "row",
    gap: 4,
    justifyContent: "center",
    alignItems: "center",
    minHeight: 42,
    flexShrink: 0,
  },
  closeText: {
    fontWeight: 500,
    fontSize: 16,
    color: "#0C9FD5",
  },
  closeIcon: {
    width: 25,
    height: 25,
  },
  previewScroll: {
    flex: 1,
  },
  previewContent: {
    flexGrow: 1,
    alignItems: "stretch",
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  actionFooter: {
    paddingTop: 10,
    paddingHorizontal: 16,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#E7EDF4",
  },
  downloadButton: {
    width: "100%",
    minHeight: 48,
    marginTop: 0,
  },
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
  modal: {
    justifyContent: "flex-end",
    margin: 0,
  },
  modalContent: {
    backgroundColor: "white",
    padding: 20,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    alignItems: "center",
  },
  option: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 14,
    backgroundColor: "#f9fafc",
    marginVertical: 5,
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 999999,
    width: "100%",
    alignItems: "center",
  },
  optionText: {
    color: "#0B9FD4",
    fontWeight: 500,
    fontSize: 16,
  },
});
