import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  ScrollView,
  Image,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { StackNavigationProp } from "@react-navigation/stack";
import { RootStackParamList } from "../navigation/AppNavigator";
import { authService } from "../components/utils/authService";
import { isValidEmail } from "../components/utils/validation";
import { Ionicons } from "@expo/vector-icons";
import BackButton from "../components/BackButton";
import { icons } from "../components/images";
import { LinearGradient } from "expo-linear-gradient";
import { useTranslation } from "react-i18next";
import { flipIcon, textAlign } from "../components/utils/rtl";
import { type DisplayError, isValidationError } from "../components/utils/localizedValidation";
import { useResponsiveLayout } from "../components/utils/layout";
import { authFieldFocusedStyle, authInnerInputStyle } from "../components/authFieldStyles";

type ForgotPasswordScreenProps = {
  navigation: StackNavigationProp<RootStackParamList, "ForgotPassword">;
};

const ForgotPasswordScreen: React.FC<ForgotPasswordScreenProps> = ({ navigation }) => {
  const { t } = useTranslation();
  const { isWideLayout: isWebDesktop } = useResponsiveLayout();
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [otpRequested, setOtpRequested] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [error, setError] = useState<DisplayError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isNativeMobile = Platform.OS !== "web";

  const backToSignIn = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: "SignIn" }],
    });
  };

  const normalizedEmail = email.trim().toLowerCase();

  const onRequestOtp = async () => {
    if (!normalizedEmail) {
      setError({ key: "validation.emailRequired" });
      return;
    }

    if (!isValidEmail(normalizedEmail)) {
      setError({ key: "validation.emailInvalid" });
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      setNotice(null);
      await authService.forgotPassword({ email: normalizedEmail });
      setOtpRequested(true);
      setNotice("If this email is registered, a 6-digit OTP has been sent. It is valid for 10 minutes.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send OTP");
    } finally {
      setIsLoading(false);
    }
  };

  const onResetPassword = async () => {
    if (!normalizedEmail) {
      setError({ key: "validation.emailRequired" });
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setError({ key: "validation.otpSixDigits" });
      return;
    }
    if (newPassword.trim().length < 8) {
      setError({ key: "validation.newPasswordMinLength", values: { min: 8 } });
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      setNotice(null);
      await authService.resetPassword({
        email: normalizedEmail,
        otp: otp.trim(),
        newPassword: newPassword.trim(),
      });
      setNotice("Password reset successful. Please sign in with your new password.");
      setTimeout(() => {
        backToSignIn();
      }, 450);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reset password");
    } finally {
      setIsLoading(false);
    }
  };

  const cardContent = (
    <>
      <Text style={[styles.title, isNativeMobile ? styles.mobileTitle : null]}>{t("forgotPasswordTitle")}</Text>
      <Text style={[styles.subtitle, isNativeMobile ? styles.mobileSubtitle : null]}>{t("forgotPasswordDesc")}</Text>

      <Text style={styles.label}>{t("Is_Email")}</Text>
      <TextInput
        style={[styles.input, emailFocused ? styles.inputFocused : null]}
        value={email}
        onFocus={() => setEmailFocused(true)}
        onBlur={() => setEmailFocused(false)}
        onChangeText={(value) => {
          setEmail(value);
          if (error) setError(null);
        }}
        autoCapitalize="none"
        keyboardType="email-address"
        // Enter on desktop / Go on a phone keyboard submits, like the button below.
        returnKeyType="go"
        onSubmitEditing={() => {
          if (!isLoading) void onRequestOtp();
        }}
        placeholder="you@example.com"
        placeholderTextColor="#8b909b"
      />

      {!otpRequested ? (
        <TouchableOpacity style={styles.primaryButtonTouch} onPress={onRequestOtp} disabled={isLoading}>
          <LinearGradient
            colors={["#16A3DE", "#2D579D"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.primaryButton}
          >
            {isLoading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.primaryText}>{t("sendOtp")}</Text>}
          </LinearGradient>
        </TouchableOpacity>
      ) : (
        <>
          <Text style={styles.label}>{t("otp")}</Text>
          <TextInput
            style={styles.input}
            value={otp}
            onChangeText={(value) => {
              setOtp(value.replace(/[^0-9]/g, ""));
              if (error) setError(null);
            }}
            keyboardType="number-pad"
            placeholder={t("sixDigitOtp")}
            placeholderTextColor="#8b909b"
            maxLength={6}
          />

          <Text style={styles.label}>{t("newPassword")}</Text>
          <View style={[styles.passwordRow, passwordFocused ? styles.inputFocused : null]}>
            <TextInput
              style={styles.passwordInput}
              value={newPassword}
              onFocus={() => setPasswordFocused(true)}
              onBlur={() => setPasswordFocused(false)}
              onChangeText={(value) => {
                setNewPassword(value);
                if (error) setError(null);
              }}
              secureTextEntry={!showPassword}
              // Enter on desktop / Go on a phone keyboard submits, like the button below.
              returnKeyType="go"
              onSubmitEditing={() => {
                if (!isLoading) void onResetPassword();
              }}
              placeholder={t("atLeast8Chars")}
              placeholderTextColor="#8b909b"
            />
            <TouchableOpacity
              onPress={() => setShowPassword((prev) => !prev)}
              style={styles.passwordToggle}
              disabled={isLoading}
            >
              <Ionicons name={showPassword ? "eye-off-outline" : "eye-outline"} size={18} color="#1663d6" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.primaryButtonTouch} onPress={onResetPassword} disabled={isLoading}>
            <LinearGradient
              colors={["#16A3DE", "#2D579D"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.primaryButton}
            >
              {isLoading ? (
                <ActivityIndicator color="#ffffff" />
              ) : (
                <Text style={styles.primaryText}>{t("resetPassword")}</Text>
              )}
            </LinearGradient>
          </TouchableOpacity>

          <TouchableOpacity style={styles.secondaryButton} onPress={onRequestOtp} disabled={isLoading}>
            <Text style={styles.secondaryText}>{t("resendOtp")}</Text>
          </TouchableOpacity>
        </>
      )}

      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {error ? (
        <Text style={[styles.error, textAlign()]}>
          {isValidationError(error) ? t(error.key, error.values) : error}
        </Text>
      ) : null}

      <TouchableOpacity
        style={styles.secondaryButton}
        onPress={backToSignIn}
        disabled={isLoading}
      >
        <Text style={styles.secondaryText}>{t("backToSignIn")}</Text>
      </TouchableOpacity>
    </>
  );

  if (isWebDesktop) {
    return (
      <View style={styles.webShell}>
        <View style={styles.webFrame}>
          <ScrollView
            style={styles.webHeroPane}
            contentContainerStyle={styles.webHero}
            showsVerticalScrollIndicator={false}
          >
            <View style={{ marginBottom: 16 }}>
              <BackButton fallback={{ name: "SignIn" }} />
            </View>
            <Image source={icons.menuLogo} style={styles.webLogo} />
            <Text style={styles.webHeroTitle}>{t("resetYourPassword")}</Text>
            <Text style={styles.webHeroText}>{t("resetPasswordHeroDesc")}</Text>
            <Image source={icons.forgotPassword} style={styles.webHeroImage} />
          </ScrollView>
          <KeyboardAvoidingView
            style={styles.webCardWrap}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <ScrollView
              contentContainerStyle={styles.webCardScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={[styles.card, styles.webCard]}>{cardContent}</View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.keyboardRoot}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isNativeMobile ? styles.mobileScrollContent : null]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.mobileTopBackRow}>
          <View style={styles.mobileTopBackInner}>
            <BackButton fallback={{ name: "SignIn" }} />
          </View>
        </View>
        <View
          style={[
            styles.card,
            Platform.OS === "web" ? styles.webCompactCard : styles.mobileCard,
          ]}
        >
          {cardContent}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  // The keyboard-avoiding root fills the screen; the form scrolls inside it, so every field and
  // button stays reachable on short phones, with the keyboard open, and in small desktop windows.
  keyboardRoot: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  mobileScrollContent: {
    paddingHorizontal: 24,
  },
  mobileTopBackRow: {
    width: "100%",
    marginBottom: 12,
    alignItems: "center",
  },
  mobileTopBackInner: {
    width: "100%",
    maxWidth: 420,
    paddingHorizontal: 24,
  },
  mobileBackButton: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D2D7E2",
    alignItems: "center",
    justifyContent: "center",
  },
  webShell: {
    flex: 1,
    backgroundColor: "#EEF4FA",
    padding: 24,
  },
  webFrame: {
    flex: 1,
    width: "100%",
    maxWidth: 1280,
    alignSelf: "center",
    backgroundColor: "#F7FBFF",
    borderRadius: 24,
    overflow: "hidden",
    flexDirection: "row",
    borderWidth: 1,
    borderColor: "#DDE8F6",
  },
  webHeroPane: {
    flex: 1,
  },
  webHero: {
    flexGrow: 1,
    paddingHorizontal: 56,
    paddingVertical: 44,
    justifyContent: "center",
    backgroundColor: "#E2EEF8",
  },
  webLogo: {
    width: 190,
    height: 56,
    resizeMode: "contain",
    marginBottom: 24,
  },
  webHeroTitle: {
    fontSize: 42,
    fontWeight: "800",
    color: "#1E3A6D",
    marginBottom: 10,
  },
  webHeroText: {
    maxWidth: 430,
    fontSize: 17,
    lineHeight: 26,
    color: "#456088",
  },
  webHeroImage: {
    width: "100%",
    height: 300,
    maxWidth: 480,
    resizeMode: "contain",
    marginTop: 18,
  },
  webCardWrap: {
    width: "100%",
    maxWidth: 560,
  },
  webCardScroll: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 30,
    paddingVertical: 16,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 18,
    padding: 24,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  webCard: {
    width: "100%",
  },
  webCompactCard: {
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
  },
  mobileCard: {
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    backgroundColor: "transparent",
    borderRadius: 0,
    borderWidth: 0,
    borderColor: "transparent",
    padding: 0,
    shadowColor: "transparent",
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  title: {
    fontSize: 34,
    fontWeight: "700",
    color: "#0f172a",
  },
  mobileTitle: {
    fontSize: 50,
    lineHeight: 54,
    marginBottom: 6,
  },
  mobileSubtitle: {
    marginTop: 0,
    marginBottom: 20,
    fontSize: 15,
  },
  subtitle: {
    marginTop: 6,
    marginBottom: 20,
    color: "#455269",
    fontSize: 14,
  },
  label: {
    marginTop: 12,
    marginBottom: 6,
    fontWeight: "600",
    color: "#1f2937",
  },
  input: {
    borderWidth: 1,
    borderColor: "#d8deea",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: "#111827",
    backgroundColor: "#F9FBFD",
    ...authInnerInputStyle,
  },
  inputFocused: {
    ...authFieldFocusedStyle,
  },
  passwordRow: {
    borderWidth: 1,
    borderColor: "#d8deea",
    borderRadius: 12,
    backgroundColor: "#F9FBFD",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  passwordInput: {
    flex: 1,
    color: "#111827",
    paddingVertical: 12,
    ...authInnerInputStyle,
  },
  passwordToggle: {
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginStart: 8,
    alignItems: "center",
    justifyContent: "center",
    minWidth: 28,
  },
  primaryButtonTouch: {
    marginTop: 16,
    borderRadius: 12,
    overflow: "hidden",
  },
  primaryButton: {
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 13,
  },
  primaryText: {
    color: "#ffffff",
    fontWeight: "700",
    fontSize: 15,
  },
  secondaryButton: {
    marginTop: 10,
    alignItems: "center",
    paddingVertical: 8,
  },
  secondaryText: {
    color: "#1663d6",
    fontWeight: "600",
  },
  notice: {
    marginTop: 10,
    color: "#155eef",
    fontSize: 13,
  },
  error: {
    marginTop: 10,
    color: "#c62828",
    fontSize: 13,
  },
});

export default ForgotPasswordScreen;
