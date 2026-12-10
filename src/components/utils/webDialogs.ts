/**
 * The only place in the app that opens an alert / confirm box on web and desktop.
 *
 * In the Windows desktop app the page's own window.alert / window.confirm must not be used: after one
 * closes, text boxes no longer take focus or typing until the app is switched away from or restarted.
 * There the desktop app provides `window.healthAgeDesktop.dialog` (electron/preload.cjs), whose
 * message boxes are opened by the main process. Everywhere else the browser's dialogs are used.
 *
 * No React Native imports, so it can be tested with plain node.
 */

type DesktopDialogBridge = {
  alert: (message: string) => Promise<void>;
  confirm: (message: string) => Promise<boolean>;
};

const getDesktopDialogs = (): DesktopDialogBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { dialog?: DesktopDialogBridge } }).healthAgeDesktop?.dialog;

/** Shows a message. In the desktop app it returns at once and the box stays until it is closed. */
export const showWebAlert = (message: string): void => {
  const desktop = getDesktopDialogs();
  if (desktop) {
    desktop.alert(message).catch((error) => console.warn("Could not show a message:", error));
    return;
  }
  if (typeof window !== "undefined" && typeof window.alert === "function") {
    window.alert(message);
  }
};

/** Resolves true only when the person chooses OK. Closing the box, or failing to show it, is "no". */
export const showWebConfirm = async (message: string): Promise<boolean> => {
  const desktop = getDesktopDialogs();
  if (desktop) {
    try {
      return (await desktop.confirm(message)) === true;
    } catch (error) {
      console.warn("Could not ask for confirmation:", error);
      return false;
    }
  }
  return typeof window !== "undefined" && typeof window.confirm === "function"
    ? window.confirm(message)
    : false;
};
