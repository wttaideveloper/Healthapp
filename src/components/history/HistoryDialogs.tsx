import React from "react";
import { KeyboardAvoidingView, Platform, Pressable, useWindowDimensions, View } from "react-native";
import Modal from "react-native-modal";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ActionButton, HText } from "./historyPrimitives";
import { DIALOG_CENTERED_MIN_WIDTH, historyColors, historyRadius } from "./historyTheme";

/**
 * The shared shell for History dialogs: a centered card on tablets and desktop windows, a bottom
 * sheet on phones. It owns the title row (with a Close button), the keyboard handling and the
 * maximum height; the content is whatever the dialog needs.
 */
export const DialogSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidth?: number;
  children: React.ReactNode;
}> = ({ visible, onClose, title, subtitle, maxWidth = 520, children }) => {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const centered = width >= DIALOG_CENTERED_MIN_WIDTH;

  return (
    <Modal
      isVisible={visible}
      onBackdropPress={onClose}
      // Android Back and web Escape close the dialog; react-native-modal ignores both without this.
      onBackButtonPress={onClose}
      onSwipeComplete={centered ? undefined : onClose}
      swipeDirection={centered ? undefined : "down"}
      backdropOpacity={0.45}
      style={{
        margin: 0,
        justifyContent: centered ? "center" : "flex-end",
        alignItems: centered ? "center" : "stretch",
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 24 : 0}
        style={centered ? { width: "100%", maxWidth, paddingHorizontal: 16 } : undefined}
      >
        <View
          style={{
            backgroundColor: historyColors.surface,
            maxHeight: Math.max(280, height * 0.9),
            paddingHorizontal: 20,
            paddingTop: centered ? 20 : 10,
            paddingBottom: Math.max(insets.bottom, 20),
            borderRadius: centered ? historyRadius.sheet : 0,
            borderTopLeftRadius: historyRadius.sheet,
            borderTopRightRadius: historyRadius.sheet,
            gap: 14,
          }}
        >
          {centered ? null : (
            <View
              style={{
                alignSelf: "center",
                width: 40,
                height: 4,
                borderRadius: 2,
                backgroundColor: historyColors.borderStrong,
              }}
            />
          )}
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <HText accessibilityRole="header" style={{ fontSize: 20, fontWeight: "700", color: historyColors.navy }}>
                {title}
              </HText>
              {subtitle ? (
                <HText style={{ fontSize: 13.5, color: historyColors.muted, lineHeight: 20 }}>{subtitle}</HText>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Fs_Close")}
              onPress={onClose}
              hitSlop={8}
              style={(state) => ({
                width: 36,
                height: 36,
                borderRadius: 18,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: historyColors.fill,
                opacity: state.pressed ? 0.7 : 1,
              })}
            >
              <Ionicons name="close" size={20} color={historyColors.body} />
            </Pressable>
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/** A yes / no question before something is deleted or removed. Nothing happens until Confirm. */
export const ConfirmDialog: React.FC<{
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}> = ({ visible, title, message, confirmLabel, cancelLabel, onConfirm, onCancel }) => (
  <DialogSheet visible={visible} onClose={onCancel} title={title} maxWidth={440}>
    <View style={{ alignItems: "center", gap: 12, paddingVertical: 4 }}>
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          backgroundColor: historyColors.dangerSoft,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Ionicons name="trash-outline" size={28} color={historyColors.danger} />
      </View>
      {message ? (
        <HText style={{ fontSize: 14.5, color: historyColors.body, textAlign: "center", lineHeight: 22 }}>
          {message}
        </HText>
      ) : null}
    </View>
    <View style={{ flexDirection: "row", gap: 12 }}>
      <ActionButton grow variant="secondary" label={cancelLabel} onPress={onCancel} />
      <ActionButton grow variant="danger" label={confirmLabel} onPress={onConfirm} />
    </View>
  </DialogSheet>
);
