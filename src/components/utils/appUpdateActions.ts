// Update actions for About and update notices. They send the person to a store or the official
// download page; only the macOS desktop app can fetch the update itself (desktopUpdater.ts).
import { Linking, Platform } from "react-native";

import { startDesktopUpdate } from "./desktopUpdater";
import { notify } from "./notify";
import { isOfficialStoreUrl, isSafeUpdateUrl } from "./updateCheckCore";
import type { UpdateCheckResult } from "./updateCheckTypes";

type Translate = (key: string, options?: any) => string;

const OFFICIAL_MACOS_DOWNLOAD_PAGE = "https://healthage.healthexporesources.com/download/";

type UpdateLinkBridge = {
  open?: (url: string) => Promise<{ ok: boolean; code?: string } | null>;
};

const getUpdateLinkBridge = (): UpdateLinkBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { updateLink?: UpdateLinkBridge } }).healthAgeDesktop?.updateLink;

const reportOpenFailure = (t: Translate, titleKey: string) =>
  notify(
    t(titleKey),
    t("appUpdateOpenFailedMessage", {
      defaultValue: "The update page couldn't be opened. Check your connection and try again.",
    })
  );

/** Open an already validated HTTPS URL through Electron's restricted bridge or native Linking. */
const openExternalHttpsUrl = async (
  url: string,
  t: Translate,
  titleKey = "appUpdateNow"
): Promise<boolean> => {
  if (!isSafeUpdateUrl(url)) {
    notify(t("appUpdateNow"), t("appUpdateNoLinkMessage"));
    return false;
  }

  try {
    const desktopBridge = getUpdateLinkBridge();
    if (desktopBridge?.open) {
      const response = await desktopBridge.open(url);
      if (response?.ok === true) return true;
      reportOpenFailure(t, titleKey);
      return false;
    }
    await Linking.openURL(url);
    return true;
  } catch {
    reportOpenFailure(t, titleKey);
    return false;
  }
};

/** Always available manual route to the official macOS downloads page; independent of update API state. */
export const openLatestMacVersionDownloadPage = (t: Translate): Promise<boolean> =>
  openExternalHttpsUrl(OFFICIAL_MACOS_DOWNLOAD_PAGE, t, "appUpdateDownloadLatest");

/**
 * - Web app: reloads the page, which loads the newest deployed version.
 * - macOS desktop app: starts the in-app download. If the in-app updater has nothing to offer, it
 *   continues as below.
 * - Everywhere else (Android, iOS, the desktop app): opens the update link through the restricted
 *   Electron bridge or React Native Linking. iOS and Android are limited to their official store.
 * - No usable link or an opening failure: displays a clear message.
 *
 * Returns whether the person was sent to the update. It is not a sign that the app was updated.
 */
export const openAppUpdate = async (result: UpdateCheckResult | null, t: Translate): Promise<boolean> => {
  if (result?.platform === "web" && Platform.OS === "web" && typeof window !== "undefined") {
    window.location.reload();
    return true;
  }

  if (result?.platform === "macos" && (await startDesktopUpdate())) return true;

  const url = result?.updateUrl;
  if (!isOfficialStoreUrl(result?.platform ?? null, url)) {
    notify(t("appUpdateNow"), t("appUpdateNoLinkMessage"));
    return false;
  }

  return openExternalHttpsUrl(url, t);
};
