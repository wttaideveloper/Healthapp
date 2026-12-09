import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useFocusEffect, useNavigation, useRoute } from "@react-navigation/native";
import type { DrawerScreenProps } from "@react-navigation/drawer";
import type { DrawerParamList } from "../navigation/DrawerNavigator";
import * as ImagePicker from "expo-image-picker";
// This screen only ever runs on web, so it imports the web service by name: TypeScript resolves the plain
// "reportService" to the native file (a different saveSettings argument order), which hid a swapped call.
import { getSettings, saveSettings } from "../components/utils/reportService.web";
import { goBackOrFallback } from "../components/utils/navigationBack";
import { icons } from "../components/images";
import { useTranslation } from "react-i18next";
import { notify } from "../components/utils/notify";
import { useDiscardDraftWhenRouteRemoved, useRouteDraft } from "../components/utils/screenDraft";
import { withTimeout } from "../components/utils/withTimeout";

/** A settings read that takes longer than this is reported as a failure (with Retry), not waited on forever. */
const SETTINGS_LOAD_TIMEOUT_MS = 10_000;

type SettingsShape = {
  image?: string | null;
  phoneNumber?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  email?: string | null;
};

const toPersistentLogoUri = async (uri: string): Promise<string> => {
  if (uri.startsWith("data:image/")) return uri;
  const blob = await (await fetch(uri)).blob();
  if (blob.type && blob.type !== "image/png" && blob.type !== "image/jpeg") {
    throw new Error("The selected logo format is not supported.");
  }
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

const ReportSettingsWeb: React.FC = () => {
  const { t } = useTranslation();
  const navigation = useNavigation<DrawerScreenProps<DrawerParamList, "ReportSettings">["navigation"]>();
  const route = useRoute();
  // The edited values live in this route's draft, not component state, and `dirty` marks unsaved
  // edits. Saved settings used to be reloaded on every focus, which threw away unsaved edits each
  // time the user came back to this screen, and on every remount caused by resizing the window
  // across the desktop/mobile breakpoint. See screenDraft.ts.
  const draftKey = route.key;
  useDiscardDraftWhenRouteRemoved(navigation, draftKey);
  const [logoUri, setLogoUriDraft] = useRouteDraft<string | null>(draftKey, "logoUri", null);
  const [phoneNumber, setPhoneNumberDraft] = useRouteDraft(draftKey, "phoneNumber", "");
  const [address, setAddressDraft] = useRouteDraft(draftKey, "address", "");
  const [city, setCityDraft] = useRouteDraft(draftKey, "city", "");
  const [state, setStateDraft] = useRouteDraft(draftKey, "state", "");
  const [zipCode, setZipCodeDraft] = useRouteDraft(draftKey, "zipCode", "");
  const [email, setEmailDraft] = useRouteDraft(draftKey, "email", "");
  const [dirty, setDirty] = useRouteDraft(draftKey, "dirty", false);
  const [isLoading, setIsLoading] = useState(!dirty);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [logoPreviewFailed, setLogoPreviewFailed] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => setLogoPreviewFailed(false), [logoUri]);

  // User edits mark the form as having unsaved changes; loading saved settings does not.
  const setLogoUri = (value: string | null) => {
    setLogoUriDraft(value);
    setDirty(true);
  };
  const setPhoneNumber = (value: string) => {
    setPhoneNumberDraft(value);
    setDirty(true);
  };
  const setAddress = (value: string) => {
    setAddressDraft(value);
    setDirty(true);
  };
  const setCity = (value: string) => {
    setCityDraft(value);
    setDirty(true);
  };
  const setState = (value: string) => {
    setStateDraft(value);
    setDirty(true);
  };
  const setZipCode = (value: string) => {
    setZipCodeDraft(value);
    setDirty(true);
  };
  const setEmail = (value: string) => {
    setEmailDraft(value);
    setDirty(true);
  };

  const loadSettings = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadFailed(false);
      const data = (await withTimeout(
        getSettings(),
        SETTINGS_LOAD_TIMEOUT_MS,
        "Timed out loading report settings."
      )) as SettingsShape | null;
      setLogoUriDraft(data?.image ?? null);
      setPhoneNumberDraft(data?.phoneNumber ?? "");
      setAddressDraft(data?.address ?? "");
      setCityDraft(data?.city ?? "");
      setStateDraft(data?.state ?? "");
      setZipCodeDraft(data?.zipCode ?? "");
      setEmailDraft(data?.email ?? "");
    } catch (error) {
      console.warn("Could not load report settings:", error);
      setLoadFailed(true);
      notify(t("errorTitle"), t("reportSettingsLoadFailed", { defaultValue: "Report settings could not be loaded. Please try again." }));
    } finally {
      setIsLoading(false);
    }
  }, [setLogoUriDraft, setPhoneNumberDraft, setAddressDraft, setCityDraft, setStateDraft, setZipCodeDraft, setEmailDraft, t]);

  // Read through a ref so typing (or saving) does not re-run the focus effect and reload.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useFocusEffect(
    useCallback(() => {
      // Unsaved edits win over what is stored: reload only when there are none.
      if (dirtyRef.current) {
        setIsLoading(false);
        return;
      }
      loadSettings();
    }, [loadSettings])
  );

  const pickLogo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: "images",
      allowsEditing: true,
      aspect: [4, 3],
      quality: 1,
    });

    if (!result.canceled) {
      const picked = result.assets[0];
      const mimeType = picked.mimeType?.toLowerCase();
      if (mimeType && mimeType !== "image/png" && mimeType !== "image/jpeg" && mimeType !== "image/jpg") {
        notify(t("errorTitle"), t("brandingLogoInvalid"));
        return;
      }
      try {
        // blob: URLs die on reload; persist the logo as a data URL so branding survives.
        setLogoUri(await toPersistentLogoUri(picked.uri));
      } catch (error) {
        console.warn("Could not persist selected report logo:", error);
        notify(t("errorTitle"), t("brandingLogoInvalid"));
      }
    }
  };

  const onSave = async () => {
    // The ref blocks a second click before `isSaving` has re-rendered the button as disabled.
    if (savingRef.current) return;
    if (loadFailed) return;
    savingRef.current = true;
    try {
      setIsSaving(true);
      // reportService.web.ts takes (image, phoneNumber, address, ...), NOT the native (phoneNumber, address,
      // image, ...) order: passing the native order stored the logo in `address`.
      await saveSettings(logoUri, phoneNumber.trim(), address.trim(), city.trim(), state.trim(), zipCode.trim(), email.trim());
      setDirty(false);
      notify(t("reportSettingsSaved"));
    } catch (error) {
      // Was unhandled: a failed save looked exactly like a successful one.
      console.error("Could not save report settings:", error);
      notify(t("errorTitle"), t("reportSettingsSaveFailed"));
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const clearLogo = () => {
    setLogoUri(null);
  };

  // The title and Close button are part of the loading view too: the screen opens at once, and can
  // always be left, even while (or if) the saved settings are slow to arrive.
  const header = (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>{t("reportSetting")}</Text>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("Fs_Close")}
          onPress={() => goBackOrFallback(navigation, { name: "Main" })}
          style={styles.closeButton}
        >
          <Text style={styles.closeButtonText}>{t("Fs_Close")}</Text>
          <Text style={styles.closeGlyph}>×</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.subtitle}>{t("updateLogoContactDesc")}</Text>
    </>
  );

  if (isLoading) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.card}>
          {header}
          <View style={styles.loadingBlock}>
            <ActivityIndicator />
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card}>
        {header}

        {loadFailed ? (
          <TouchableOpacity accessibilityRole="button" onPress={loadSettings} style={styles.loadError}>
            <Text style={styles.loadErrorText}>
              {t("reportSettingsLoadFailed", { defaultValue: "Report settings could not be loaded. Please try again." })} · {t("retry", { defaultValue: "Retry" })}
            </Text>
          </TouchableOpacity>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("logo")}</Text>

          {logoUri ? (
            <View style={styles.logoBlock}>
              <Image
                source={logoPreviewFailed ? icons.splashScreen : { uri: logoUri }}
                resizeMode="contain"
                style={styles.logoPreview}
                onError={() => setLogoPreviewFailed(true)}
              />
              {logoPreviewFailed ? <Text style={styles.logoError}>{t("brandingLogoInvalid")}</Text> : null}
              <TouchableOpacity onPress={clearLogo} style={styles.ghostButton}>
                <Text style={styles.ghostButtonText}>{t("removeLogo")}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.defaultLogoBlock}>
              <Image source={icons.splashScreen} resizeMode="contain" style={styles.defaultLogo} />
              <Text style={styles.defaultLogoLabel}>{t("defaultBranding", { defaultValue: "Default Health Expo branding" })}</Text>
              <TouchableOpacity onPress={pickLogo} style={styles.uploadButton}>
                <Text style={styles.uploadButtonText}>{t("uploadLogoAction")}</Text>
              </TouchableOpacity>
            </View>
          )}

          {logoUri ? (
            <TouchableOpacity onPress={pickLogo} style={styles.secondaryAction}>
              <Text style={styles.secondaryActionText}>{t("replaceLogo")}</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("Is_Address")}</Text>
          <TextInput
            value={address}
            onChangeText={setAddress}
            placeholder={t("enterAddress")}
            placeholderTextColor="#8b909b"
            style={[styles.input, styles.multilineInput]}
            multiline
          />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("city", { defaultValue: "City" })}</Text>
          <TextInput value={city} onChangeText={setCity} placeholder={t("city", { defaultValue: "City" })} placeholderTextColor="#8b909b" style={styles.input} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("state", { defaultValue: "State" })}</Text>
          <TextInput value={state} onChangeText={setState} placeholder={t("state", { defaultValue: "State" })} placeholderTextColor="#8b909b" style={styles.input} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("Is_Zip")}</Text>
          <TextInput value={zipCode} onChangeText={setZipCode} placeholder={t("Is_Zip")} placeholderTextColor="#8b909b" style={styles.input} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("Is_Email")}</Text>
          <TextInput value={email} onChangeText={setEmail} placeholder={t("Is_Email")} placeholderTextColor="#8b909b" keyboardType="email-address" autoCapitalize="none" style={styles.input} />
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("Is_Phone")}</Text>
          <TextInput
            value={phoneNumber}
            onChangeText={setPhoneNumber}
            placeholder={t("enterPhone")}
            placeholderTextColor="#8b909b"
            keyboardType="phone-pad"
            inputMode="tel"
            style={styles.input}
          />
        </View>

        <TouchableOpacity onPress={onSave} disabled={isSaving || loadFailed} style={[styles.primaryButton, (isSaving || loadFailed) && styles.disabledButton]}>
          <Text style={styles.primaryButtonText}>{isSaving ? t("saving") : t("Hs_save")}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  page: {
    padding: 20,
    paddingTop: 24,
    paddingBottom: 30,
  },
  card: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    backgroundColor: "#ffffff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#dbe6f3",
    padding: 20,
  },
  loadingBlock: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    color: "#0f172a",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  closeButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  closeButtonText: { color: "#0c9fd5", fontSize: 15, fontWeight: "600" },
  closeGlyph: { color: "#0c9fd5", fontSize: 22, lineHeight: 24 },
  loadError: {
    marginTop: 14,
    padding: 12,
    borderRadius: 8,
    backgroundColor: "#fff2f0",
  },
  loadErrorText: { color: "#b42318", fontSize: 13 },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 20,
    color: "#4b5563",
  },
  section: {
    marginTop: 18,
  },
  sectionTitle: {
    marginBottom: 8,
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
  },
  uploadButton: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: "#b8c8df",
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: "#f7fbff",
  },
  uploadButtonText: {
    color: "#21406d",
    fontWeight: "600",
  },
  defaultLogoBlock: {
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: "#d8deea",
    borderRadius: 10,
    backgroundColor: "#f8fbfe",
  },
  defaultLogo: { width: 150, height: 70 },
  defaultLogoLabel: { color: "#596579", fontSize: 13 },
  logoBlock: {
    alignItems: "flex-start",
    gap: 10,
  },
  logoError: { color: "#b42318", fontSize: 12 },
  logoPreview: {
    width: 130,
    height: 130,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#d8deea",
    backgroundColor: "#f8fbfe",
  },
  secondaryAction: {
    marginTop: 10,
    alignSelf: "flex-start",
  },
  secondaryActionText: {
    color: "#1663d6",
    fontSize: 13,
    fontWeight: "600",
  },
  ghostButton: {
    borderWidth: 1,
    borderColor: "#ecc3c3",
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: "#fff7f7",
  },
  ghostButtonText: {
    color: "#b42318",
    fontWeight: "600",
  },
  input: {
    borderWidth: 1,
    borderColor: "#d8deea",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#111827",
    backgroundColor: "#f9fbfd",
    fontSize: 14,
  },
  multilineInput: {
    minHeight: 86,
    textAlignVertical: "top",
  },
  primaryButton: {
    marginTop: 24,
    borderRadius: 10,
    backgroundColor: "#1e62d0",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
  },
  primaryButtonText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 14,
  },
  disabledButton: { opacity: 0.55 },
});

export default ReportSettingsWeb;
