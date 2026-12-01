import { Alert, Platform } from "react-native";

/**
 * Show a simple message. React Native Web's Alert.alert is a no-op, so on web fall
 * back to window.alert; otherwise user feedback (success or error) would be silent.
 */
export const notify = (title: string, message?: string): void => {
  if (Platform.OS === "web") {
    if (typeof window !== "undefined" && typeof window.alert === "function") {
      window.alert(message ? `${title}\n\n${message}` : title);
    }
    return;
  }
  Alert.alert(title, message);
};

export type ConfirmDialogOptions = {
  title: string;
  message?: string;
  confirmText: string;
  cancelText: string;
  /** Styles the confirm button as destructive on iOS (e.g. Delete). */
  destructive?: boolean;
};

/**
 * Ask the user to confirm an action; resolves true only when they confirm.
 *
 * Use this instead of a two-button Alert.alert in any screen that can run on web/Electron:
 * React Native Web's Alert.alert shows nothing and never calls its button handlers, so the
 * action behind the confirmation silently never happened there. Web uses the browser's confirm
 * dialog (Electron renders it as a native dialog); dismissing it counts as cancel everywhere.
 */
export const confirmDialog = ({
  title,
  message,
  confirmText,
  cancelText,
  destructive,
}: ConfirmDialogOptions): Promise<boolean> => {
  if (Platform.OS === "web") {
    return Promise.resolve(
      typeof window !== "undefined" && typeof window.confirm === "function"
        ? window.confirm(message ? `${title}\n\n${message}` : title)
        : false
    );
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: cancelText, style: "cancel", onPress: () => resolve(false) },
        {
          text: confirmText,
          style: destructive ? "destructive" : "default",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
};
