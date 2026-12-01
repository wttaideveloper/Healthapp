import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import BackButton from "../components/BackButton";
import { RouteProp } from "@react-navigation/native";
import { StackNavigationProp } from "@react-navigation/stack";
import { RootStackParamList } from "../navigation/AppNavigator";
import { useAuth } from "../context/authContext";
import { useTranslation } from "react-i18next";
import { textAlign } from "../components/utils/rtl";
import { type DisplayError, isValidationError } from "../components/utils/localizedValidation";

type VerifyEmailRouteProp = RouteProp<RootStackParamList, "VerifyEmail">;
type VerifyEmailNavigationProp = StackNavigationProp<RootStackParamList, "VerifyEmail">;

type VerifyEmailProps = {
  route: VerifyEmailRouteProp;
  navigation: VerifyEmailNavigationProp;
};

const VerifyEmailScreen: React.FC<VerifyEmailProps> = ({ route, navigation }) => {
  const { t } = useTranslation();
  const { verifyEmail, resendVerification, isLoading, pendingVerificationEmail, isAuthenticated } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState<DisplayError | null>(null);
  const targetEmail = pendingVerificationEmail ?? route.params?.email ?? "";

  useEffect(() => {
    if (!targetEmail) {
      navigation.replace("SignIn");
    }
  }, [navigation, targetEmail]);

  useEffect(() => {
    if (isAuthenticated) {
      navigation.replace("InitialScreen");
    }
  }, [isAuthenticated, navigation]);

  const onVerify = async () => {
    if (!code.trim()) {
      setError({ key: "validation.verificationCodeRequired" });
      return;
    }

    try {
      setError(null);
      await verifyEmail(code.trim());
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to verify email";
      if (message.toLowerCase().includes("sign in")) {
        navigation.replace("SignIn");
        return;
      }
      setError(message);
    }
  };

  const onResend = async () => {
    try {
      setError(null);
      await resendVerification();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to resend code");
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <View style={styles.backRow}>
        <BackButton fallback={{ name: "SignUp" }} />
      </View>
      <View style={styles.card}>
        <Text style={styles.title}>{t("verifyEmail")}</Text>
        <Text style={styles.subtitle}>Enter the code sent to {targetEmail}.</Text>

        <Text style={styles.label}>{t("verificationCode")}</Text>
        <TextInput
          style={styles.input}
          value={code}
          onChangeText={setCode}
          // Enter on desktop / Go on a phone keyboard submits, like the button below.
          returnKeyType="go"
          onSubmitEditing={() => {
            if (!isLoading) void onVerify();
          }}
          placeholder={t("sixDigitCode")}
          placeholderTextColor="#8b909b"
          keyboardType="number-pad"
        />

        {error ? (
          <Text style={[styles.error, textAlign()]}>
            {isValidationError(error) ? t(error.key, error.values) : error}
          </Text>
        ) : null}

        <TouchableOpacity style={styles.primaryButton} onPress={onVerify} disabled={isLoading}>
          {isLoading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.primaryText}>{t("verifyAndContinue")}</Text>}
        </TouchableOpacity>

        <TouchableOpacity style={styles.secondaryButton} onPress={onResend} disabled={isLoading}>
          <Text style={styles.secondaryText}>{t("resendCode")}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={() => navigation.replace("SignIn")}
          disabled={isLoading}
        >
          <Text style={styles.secondaryText}>{t("backToSignIn")}</Text>
        </TouchableOpacity>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  backRow: {
    width: "100%",
    maxWidth: 420,
    marginBottom: 12,
  },
  // The root fills the screen; the form scrolls inside it so every field and button stays reachable
  // on short phones, with the keyboard open, and in small desktop windows.
  container: {
    flex: 1,
    backgroundColor: "#f3f7fb",
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  card: {
    // Unlike SignIn/SignUp/ForgotPassword (which all cap their card at 420-560px),
    // this screen had no width constraint at all, so it stretched edge-to-edge on
    // a wide desktop window. Matches backRow's existing 420 cap above.
    width: "100%",
    maxWidth: 420,
    alignSelf: "center",
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 18,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  title: {
    fontSize: 26,
    fontWeight: "700",
    color: "#0f172a",
  },
  subtitle: {
    marginTop: 6,
    marginBottom: 16,
    color: "#455269",
  },
  label: {
    marginTop: 10,
    marginBottom: 6,
    fontWeight: "600",
    color: "#1f2937",
  },
  input: {
    borderWidth: 1,
    borderColor: "#d8deea",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#111827",
    backgroundColor: "#fbfcfe",
  },
  primaryButton: {
    marginTop: 16,
    backgroundColor: "#1663d6",
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
  },
  primaryText: {
    color: "#ffffff",
    fontWeight: "700",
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
  error: {
    marginTop: 10,
    color: "#c62828",
  },
});

export default VerifyEmailScreen;
