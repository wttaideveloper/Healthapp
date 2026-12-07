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
import { useAuth } from "../context/authContext";
import { isValidEmail, isValidName } from "../components/utils/validation";
import { icons } from "../components/images";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import BackButton from "../components/BackButton";
import { useTranslation } from "react-i18next";
import { flipIcon, textAlign } from "../components/utils/rtl";
import { type ValidationError } from "../components/utils/localizedValidation";
import { useResponsiveLayout } from "../components/utils/layout";
import { authFieldFocusedStyle, authInnerInputStyle } from "../components/authFieldStyles";

type SignUpScreenProps = {
  navigation: StackNavigationProp<RootStackParamList, "SignUp">;
};

type SignUpFieldErrors = {
  name?: ValidationError;
  email?: ValidationError;
  password?: ValidationError;
};

const SignUpScreen: React.FC<SignUpScreenProps> = ({ navigation }) => {
  const { t } = useTranslation();
  const { signUp, isLoading, isAuthenticated } = useAuth();
  const { isWideLayout: isWebDesktop } = useResponsiveLayout();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<SignUpFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);
  const isNativeMobile = Platform.OS !== "web";

  const backToSignIn = () => {
    navigation.reset({
      index: 0,
      routes: [{ name: "SignIn" }],
    });
  };

  const clearFieldError = (field: keyof SignUpFieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      return { ...prev, [field]: undefined };
    });
  };

  React.useEffect(() => {
    if (isAuthenticated) {
      navigation.replace("InitialScreen");
    }
  }, [isAuthenticated, navigation]);

  const onSignUp = async () => {
    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();
    const nextErrors: SignUpFieldErrors = {};

    if (!normalizedName) {
      nextErrors.name = { key: "validation.nameRequired" };
    } else if (!isValidName(normalizedName)) {
      nextErrors.name = { key: "validation.nameInvalid" };
    }

    if (!normalizedEmail) {
      nextErrors.email = { key: "validation.emailRequired" };
    } else if (!isValidEmail(normalizedEmail)) {
      nextErrors.email = { key: "validation.emailInvalid" };
    }

    if (!password) {
      nextErrors.password = { key: "validation.passwordRequired" };
    } else if (password.length < 8) {
      nextErrors.password = { key: "validation.passwordMinLength", values: { min: 8 } };
    }

    if (nextErrors.name || nextErrors.email || nextErrors.password) {
      setFieldErrors(nextErrors);
      setSubmitError(null);
      return;
    }

    try {
      setFieldErrors({});
      setSubmitError(null);
      const result = await signUp({
        name: normalizedName,
        email: normalizedEmail,
        password,
      });

      if (result.status === "needs_verification") {
        navigation.replace("VerifyEmail", { email: result.email });
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Unable to sign up");
    }
  };

  const cardContent = (
    <>
      <Text style={[styles.title, isNativeMobile ? styles.mobileTitle : null]}>{t("signUpTitle")}</Text>
      <Text style={[styles.subtitle, isNativeMobile ? styles.mobileSubtitle : null]}>{t("signUpDesc")}</Text>

      <Text style={styles.label}>{t("Is_Name")}</Text>
      <TextInput
        style={[
          styles.input,
          nameFocused && !fieldErrors.name ? styles.inputFocused : null,
          fieldErrors.name ? styles.inputError : null,
        ]}
        value={name}
        onFocus={() => setNameFocused(true)}
        onBlur={() => setNameFocused(false)}
        onChangeText={(value) => {
          setName(value);
          clearFieldError("name");
          if (submitError) setSubmitError(null);
        }}
        placeholder={t("yourName")}
        placeholderTextColor="#8b909b"
      />
      {fieldErrors.name ? <Text style={[styles.error, textAlign()]}>{t(fieldErrors.name.key, fieldErrors.name.values)}</Text> : null}

      <Text style={styles.label}>{t("Is_Email")}</Text>
      <TextInput
        style={[
          styles.input,
          emailFocused && !fieldErrors.email ? styles.inputFocused : null,
          fieldErrors.email ? styles.inputError : null,
        ]}
        value={email}
        onFocus={() => setEmailFocused(true)}
        onBlur={() => setEmailFocused(false)}
        onChangeText={(value) => {
          setEmail(value);
          clearFieldError("email");
          if (submitError) setSubmitError(null);
        }}
        autoCapitalize="none"
        keyboardType="email-address"
        placeholder="you@example.com"
        placeholderTextColor="#8b909b"
      />
      {fieldErrors.email ? <Text style={[styles.error, textAlign()]}>{t(fieldErrors.email.key, fieldErrors.email.values)}</Text> : null}

      <Text style={styles.label}>{t("password")}</Text>
      <View
        style={[
          styles.passwordRow,
          passwordFocused && !fieldErrors.password ? styles.inputFocused : null,
          fieldErrors.password ? styles.inputError : null,
        ]}
      >
        <TextInput
          style={styles.passwordInput}
          value={password}
          onFocus={() => setPasswordFocused(true)}
          onBlur={() => setPasswordFocused(false)}
          onChangeText={(value) => {
            setPassword(value);
            clearFieldError("password");
            if (submitError) setSubmitError(null);
          }}
          secureTextEntry={!showPassword}
          // Enter on desktop / Go on a phone keyboard submits, like the button below.
          returnKeyType="go"
          onSubmitEditing={() => {
            if (!isLoading) void onSignUp();
          }}
          placeholder={t("atLeast8Chars")}
          placeholderTextColor="#8b909b"
        />
        <TouchableOpacity
          onPress={() => setShowPassword((prev) => !prev)}
          style={styles.passwordToggle}
          disabled={isLoading}
        >
          <Ionicons
            name={showPassword ? "eye-off-outline" : "eye-outline"}
            size={18}
            color="#1663d6"
          />
        </TouchableOpacity>
      </View>
      {fieldErrors.password ? <Text style={[styles.error, textAlign()]}>{t(fieldErrors.password.key, fieldErrors.password.values)}</Text> : null}

      {submitError ? <Text style={styles.error}>{submitError}</Text> : null}

      <TouchableOpacity style={styles.primaryButtonTouch} onPress={onSignUp} disabled={isLoading}>
        <LinearGradient
          colors={["#16A3DE", "#2D579D"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.primaryButton}
        >
          {isLoading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.primaryText}>{t("signUpAndVerify")}</Text>
          )}
        </LinearGradient>
      </TouchableOpacity>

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
            <Text style={styles.webHeroTitle}>{t("joinHealthAge")}</Text>
            <Text style={styles.webHeroText}>{t("signUpHeroDesc")}</Text>
            <Image source={icons.signup} style={styles.webHeroImage} />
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
  inputError: {
    borderColor: "#DC2626",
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
    marginTop: 18,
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
    paddingVertical: 10,
  },
  secondaryText: {
    color: "#1663d6",
    fontWeight: "600",
  },
  error: {
    marginTop: 10,
    color: "#c62828",
  },
});

export default SignUpScreen;
