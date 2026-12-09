import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from "react-native";
import { goBackOrFallback } from "../components/utils/navigationBack";
import React, { useCallback } from "react";
import Button from "../components/Button";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system";
import { icons } from "../components/images";
import Font from "../components/CustomisedFont";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import { DrawerScreenProps } from "@react-navigation/drawer";
import CustomInput from "../components/CustomInput";
import {
  getSettings,
  saveSettings,
} from "../components/utils/reportService";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "react-i18next";
import { notify } from "../components/utils/notify";
import {
  useDiscardDraftWhenRouteRemoved,
  useRouteDraft,
} from "../components/utils/screenDraft";
import { withTimeout } from "../components/utils/withTimeout";

/** A settings read that takes longer than this is reported as a failure (with Retry), not waited on forever. */
const SETTINGS_LOAD_TIMEOUT_MS = 10_000;

type ReportScreenProps = DrawerScreenProps<DrawerParamList, "ReportSettings">;
const ReportSettings: React.FC<ReportScreenProps> = ({ navigation, route }) => {
  const { t } = useTranslation();
  // The edited values live in this route's draft, not component state, and `dirty` marks unsaved
  // edits. Saved settings used to be reloaded on every focus, which threw away unsaved edits each
  // time the user came back here, and on every remount caused by resizing a Mac window across the
  // desktop/mobile breakpoint. See screenDraft.ts.
  const draftKey = route.key;
  useDiscardDraftWhenRouteRemoved(navigation, draftKey);
  const [logoUri, setLogoUriDraft] = useRouteDraft<string | null>(
    draftKey,
    "logoUri",
    null,
  );
  const [contactDetails, setContactDetailsDraft] = useRouteDraft(
    draftKey,
    "contactDetails",
    "",
  );
  const [addrDetails, setAddrDetailsDraft] = useRouteDraft(
    draftKey,
    "addrDetails",
    "",
  );
  const [cityDetails, setCityDetailsDraft] = useRouteDraft(draftKey, "cityDetails", "");
  const [stateDetails, setStateDetailsDraft] = useRouteDraft(draftKey, "stateDetails", "");
  const [zipDetails, setZipDetailsDraft] = useRouteDraft(draftKey, "zipDetails", "");
  const [emailDetails, setEmailDetailsDraft] = useRouteDraft(draftKey, "emailDetails", "");
  const [dirty, setDirty] = useRouteDraft(draftKey, "dirty", false);
  const [isLoading, setIsLoading] = React.useState(!dirty);
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const [logoPreviewFailed, setLogoPreviewFailed] = React.useState(false);
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  const savingRef = React.useRef(false);

  React.useEffect(() => setLogoPreviewFailed(false), [logoUri]);

  // User edits mark the form as having unsaved changes; loading saved settings does not.
  const setLogoUri = (value: string | null) => {
    setLogoUriDraft(value);
    setLogoPreviewFailed(false);
    setDirty(true);
  };
  const setContactDetails = (value: string) => {
    setContactDetailsDraft(value);
    setDirty(true);
  };
  const setAddrDetails = (value: string) => {
    setAddrDetailsDraft(value);
    setDirty(true);
  };
  const setCityDetails = (value: string) => {
    setCityDetailsDraft(value);
    setDirty(true);
  };
  const setStateDetails = (value: string) => {
    setStateDetailsDraft(value);
    setDirty(true);
  };
  const setZipDetails = (value: string) => {
    setZipDetailsDraft(value);
    setDirty(true);
  };
  const setEmailDetails = (value: string) => {
    setEmailDetailsDraft(value);
    setDirty(true);
  };

  // Keep the selected logo in app storage so the OS cannot clear the picker cache.
  const pickImage = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: "images",
        allowsEditing: true,
        aspect: [4, 3],
        quality: 1,
      });
      if (!result.canceled) {
        const asset = result.assets[0];
        const fileName = asset.fileName ?? asset.uri;
        const mimeType = asset.mimeType?.toLowerCase();
        const extension = mimeType === "image/png" || /\.png$/i.test(fileName)
          ? "png"
          : mimeType === "image/jpeg" || mimeType === "image/jpg" || /\.jpe?g$/i.test(fileName)
            ? "jpg"
            : null;
        if (!extension) {
          notify(t("errorTitle"), t("brandingLogoInvalid"));
          return;
        }
        if (!FileSystem.documentDirectory) throw new Error("App storage is unavailable.");
        const destination = `${FileSystem.documentDirectory}report-logo-${Date.now()}.${extension}`;
        await FileSystem.copyAsync({ from: asset.uri, to: destination });
        setLogoUri(destination);
      }
    } catch (error) {
      console.error("Could not select report logo:", error);
      notify(t("errorTitle"), t("brandingLogoInvalid"));
    }
  };

  const saveReportSettings = async () => {
    // The ref blocks a second tap while the save is still running.
    if (savingRef.current) return;
    if (loadFailed) return;
    savingRef.current = true;
    setIsSaving(true);
    try {
      // saveSettings throws when the save fails (it never returns false), so reaching the next line means it worked.
      await saveSettings(
        contactDetails.trim(),
        addrDetails.trim(),
        logoUri,
        cityDetails.trim(),
        stateDetails.trim(),
        zipDetails.trim(),
        emailDetails.trim()
      );
      setDirty(false);
      notify(t("reportSettingsSaved"));
      await fetchReportSettings();
    } catch (error) {
      // Was unhandled: a failed save gave no message at all.
      console.error("Could not save report settings:", error);
      notify(t("errorTitle"), t("reportSettingsSaveFailed"));
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const fetchReportSettings = async () => {
    setIsLoading(true);
    setLoadFailed(false);
    try {
      // No settings row yet reads as null: show empty fields instead of failing.
      const currentSettings = (await withTimeout(
        getSettings(),
        SETTINGS_LOAD_TIMEOUT_MS,
        "Timed out loading report settings."
      )) as {
        phoneNumber?: string | null;
        address?: string | null;
        image?: string | null;
        city?: string | null;
        state?: string | null;
        zipCode?: string | null;
        email?: string | null;
      } | null;
      setContactDetailsDraft(currentSettings?.phoneNumber ?? "");
      setAddrDetailsDraft(currentSettings?.address ?? "");
      setCityDetailsDraft(currentSettings?.city ?? "");
      setStateDetailsDraft(currentSettings?.state ?? "");
      setZipDetailsDraft(currentSettings?.zipCode ?? "");
      setEmailDetailsDraft(currentSettings?.email ?? "");
      setLogoUriDraft(currentSettings?.image || null);
    } catch (error) {
      console.warn("Could not load report settings:", error);
      setLoadFailed(true);
      notify(t("errorTitle"), t("reportSettingsLoadFailed", { defaultValue: "Report settings could not be loaded. Please try again." }));
    } finally {
      setIsLoading(false);
    }
  };
  useFocusEffect(
    useCallback(() => {
      // Unsaved edits win over what is stored: reload only when there are none.
      if (!dirtyRef.current) {
        fetchReportSettings();
      } else {
        setIsLoading(false);
      }
    }, []),
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{ flex: 1 }}
    >
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <ScrollView>
          <View style={styles.container}>
            {isLoading ? <ActivityIndicator color="#0C9FD5" /> : null}
            {loadFailed ? (
              <TouchableOpacity onPress={fetchReportSettings} style={{ paddingVertical: 12 }}>
                <Text style={{ color: "#B42318", fontSize: 14 }}>
                  {t("reportSettingsLoadFailed", { defaultValue: "Report settings could not be loaded. Please try again." })} · {t("retry", { defaultValue: "Retry" })}
                </Text>
              </TouchableOpacity>
            ) : null}
            <View
              style={{
                marginVertical: 20,
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              <Font
                text="reportSetting"
                style={{ fontWeight: 700, fontSize: 20, color: "#262F40" }}
              ></Font>
              <TouchableOpacity
                hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
                onPress={() => goBackOrFallback(navigation, { name: "Main" })}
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
            <View
              style={{
                flexDirection: "row",
                width: "100%",
                justifyContent: "center",
              }}
            >
              <Image
                source={icons.reportSetting}
                style={{
                  // Fixed 321px overflowed 320px-wide phones; scale down but never past the artwork size.
                  width: "100%",
                  maxWidth: 321,
                  aspectRatio: 321 / 115,
                  borderWidth: 2,
                  borderColor: "#DFE9F0",
                  borderRadius: 12,
                }}
              ></Image>
            </View>
            {/* <Button title="pickLogo" onPress={pickImage} /> */}
            <View style={{ flexDirection: "column", gap: 10 }}>
              {!logoUri && (
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "center",
                    width: "100%",
                  }}
                >
                  <View
                    style={{
                      flexDirection: "column",
                      justifyContent: "center",
                      width: "100%",
                      gap: 10,
                    }}
                  >
                    <View style={{ alignItems: "center", paddingVertical: 8 }}>
                      <Image
                        source={icons.splashScreen}
                        resizeMode="contain"
                        style={{ width: 150, height: 70 }}
                      />
                      <Text style={{ color: "#596579", fontSize: 13 }}>
                        {t("defaultBranding", { defaultValue: "Default Health Expo branding" })}
                      </Text>
                    </View>
                    <Font
                      style={{ fontSize: 16, fontWeight: 400 }}
                      text={"uploadLogo"}
                    ></Font>
                    <View
                      style={[
                        {
                          borderWidth: 1,
                          borderColor: "#dfe9f0",
                          borderRadius: 99999,
                        },
                      ]}
                    >
                      <TouchableOpacity
                        onPress={pickImage}
                        style={{
                          flexDirection: "row",
                          justifyContent: "flex-start",
                          gap: 8,
                          padding: 10,
                        }}
                      >
                        <Image
                          source={icons.upload}
                          style={{ width: 18, height: 18 }}
                        ></Image>
                        <Font
                          style={{
                            color: "#b1b1b1",
                            fontSize: 14,
                            fontWeight: 400,
                          }}
                          text="upload"
                        ></Font>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )}
              {logoUri && (
                <>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      marginVertical: 10,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "column",
                        justifyContent: "center",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Image
                        source={logoPreviewFailed ? icons.splashScreen : { uri: logoUri }}
                        resizeMode="contain"
                        style={{ width: 140, height: 100, marginTop: 10 }}
                        onError={() => setLogoPreviewFailed(true)}
                      />
                      {logoPreviewFailed ? (
                        <Text style={{ color: "#B42318", fontSize: 12 }}>{t("brandingLogoInvalid")}</Text>
                      ) : null}
                    </View>
                  </View>
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      width: "100%",
                    }}
                  >
                    <Button
                      title="removeLogo"
                      onPress={() => setLogoUri(null)}
                      style={{ padding: 5 }}
                    ></Button>
                  </View>
                </>
              )}

              <View style={{ marginVertical: 10 }}>
                <Font
                  text="contactDetails"
                  style={{ fontWeight: 700, fontSize: 18, color: "#262F40" }}
                ></Font>
              </View>

              <CustomInput
                title="Is_Address"
                placeHolder={t("enterAddress")}
                value={addrDetails}
                onChangeText={(val) => setAddrDetails(val)}
              ></CustomInput>
              <View style={{ width: "100%", gap: 10 }}>
                <Text style={{ fontSize: 16, color: "#262F40" }}>{t("city", { defaultValue: "City" })}</Text>
                <TextInput
                  value={cityDetails}
                  onChangeText={setCityDetails}
                  placeholder={t("city", { defaultValue: "City" })}
                  placeholderTextColor="#b2b2b2"
                  style={styles.contactInput}
                />
              </View>
              <View style={{ width: "100%", gap: 10 }}>
                <Text style={{ fontSize: 16, color: "#262F40" }}>{t("state", { defaultValue: "State" })}</Text>
                <TextInput
                  value={stateDetails}
                  onChangeText={setStateDetails}
                  placeholder={t("state", { defaultValue: "State" })}
                  placeholderTextColor="#b2b2b2"
                  style={styles.contactInput}
                />
              </View>
              <CustomInput
                title="Is_Zip"
                placeHolder={t("Is_Zip")}
                value={zipDetails}
                onChangeText={setZipDetails}
              ></CustomInput>
              <CustomInput
                title="Is_Email"
                type="email-address"
                placeHolder={t("Is_Email")}
                value={emailDetails}
                onChangeText={setEmailDetails}
              ></CustomInput>
              <CustomInput
                title="Is_Phone"
                type="phone-pad"
                placeHolder={t("enterPhone")}
                value={contactDetails}
                onChangeText={(val) => setContactDetails(val)}
              ></CustomInput>
            </View>
            <Button
              title="Hs_save"
              style={{ padding: 10, marginTop: 40 }}
              onPress={saveReportSettings}
              disabled={loadFailed || isLoading || isSaving}
            />
          </View>
        </ScrollView>
      </TouchableWithoutFeedback>
    </KeyboardAvoidingView>
  );
};

export default ReportSettings;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    // justifyContent: "center",
    // alignItems: "center",
    backgroundColor: "white",
    paddingHorizontal: 20,
    paddingVertical: 10,
    // flexDirection: "column",
    // justifyContent: "space-between",
    // Unlike ReportSettings.web.tsx (capped at maxWidth 760), this native
    // version had no width cap, so on the Mac Catalyst desktop-width shell
    // (which bundles this file, not the .web.tsx one) the text inputs
    // stretched to the full ~1180px shell width. Matches the web sibling's cap.
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
  },
  contactInput: {
    borderWidth: 1,
    borderColor: "#dfe9f0",
    borderRadius: 99999,
    padding: 10,
    color: "#262F40",
  },
});
