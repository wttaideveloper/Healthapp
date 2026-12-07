import React, { useCallback, useRef, useState } from "react";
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
import * as ImagePicker from "expo-image-picker";
import { getSettings, saveSettings } from "../components/utils/reportService";
import { useTranslation } from "react-i18next";
import { notify } from "../components/utils/notify";
import { digitsOnly } from "../components/utils/validation";
import { useDiscardDraftWhenRouteRemoved, useRouteDraft } from "../components/utils/screenDraft";

type SettingsShape = {
  image?: string | null;
  phoneNumber?: string | null;
  address?: string | null;
};

const toPersistentLogoUri = async (uri: string): Promise<string> => {
  if (!uri.startsWith("blob:")) return uri;
  try {
    const blob = await (await fetch(uri)).blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return uri;
  }
};

const ReportSettingsWeb: React.FC = () => {
  const { t } = useTranslation();
  const navigation = useNavigation();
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
  const [dirty, setDirty] = useRouteDraft(draftKey, "dirty", false);
  const [isLoading, setIsLoading] = useState(!dirty);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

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

  const loadSettings = useCallback(async () => {
    try {
      setIsLoading(true);
      const data = (await getSettings()) as SettingsShape | null;
      setLogoUriDraft(data?.image ?? null);
      setPhoneNumberDraft(data?.phoneNumber ?? "");
      setAddressDraft(data?.address ?? "");
    } catch (error) {
      console.warn("Could not load report settings:", error);
    } finally {
      setIsLoading(false);
    }
  }, [setLogoUriDraft, setPhoneNumberDraft, setAddressDraft]);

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
      // blob: URLs die on reload; persist the logo as a data URL so branding survives.
      setLogoUri(await toPersistentLogoUri(picked.uri));
    }
  };

  const onSave = async () => {
    // The ref blocks a second click before `isSaving` has re-rendered the button as disabled.
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      setIsSaving(true);
      await saveSettings(logoUri, phoneNumber.trim(), address.trim());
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

  if (isLoading) {
    return (
      <View style={styles.loaderWrap}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.card}>
        <Text style={styles.title}>{t("reportSetting")}</Text>
        <Text style={styles.subtitle}>{t("updateLogoContactDesc")}</Text>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{t("logo")}</Text>

          {logoUri ? (
            <View style={styles.logoBlock}>
              <Image source={{ uri: logoUri }} style={styles.logoPreview} />
              <TouchableOpacity onPress={clearLogo} style={styles.ghostButton}>
                <Text style={styles.ghostButtonText}>{t("removeLogo")}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity onPress={pickLogo} style={styles.uploadButton}>
              <Text style={styles.uploadButtonText}>{t("uploadLogoAction")}</Text>
            </TouchableOpacity>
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
          <Text style={styles.sectionTitle}>{t("Is_Phone")}</Text>
          <TextInput
            value={phoneNumber}
            onChangeText={(val) => setPhoneNumber(digitsOnly(val))}
            placeholder={t("enterPhone")}
            placeholderTextColor="#8b909b"
            keyboardType="phone-pad"
            inputMode="numeric"
            style={styles.input}
          />
        </View>

        <TouchableOpacity onPress={onSave} disabled={isSaving} style={styles.primaryButton}>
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
  loaderWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    fontSize: 24,
    fontWeight: "700",
    color: "#0f172a",
  },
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
  logoBlock: {
    alignItems: "flex-start",
    gap: 10,
  },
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
});

export default ReportSettingsWeb;
