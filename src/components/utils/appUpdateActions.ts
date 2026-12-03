// "Update Now" for the app update notice and About's "Check for Updates". Never downloads or
// installs anything: it only sends the person to where the update is.
import { Linking, Platform } from "react-native";

import { notify } from "./notify";
import { isOfficialStoreUrl } from "./updateCheckCore";
import type { UpdateCheckResult } from "./updateCheckTypes";

type Translate = (key: string, options?: any) => string;

/**
 * - Web app: reloads the page, which loads the newest deployed version.
 * - Everywhere else (Android, iOS, the desktop app): opens the store or download page with
 *   Linking.openURL, the way the app opens every external link. The link is checked again here and
 *   only a plain https URL is opened; on iOS and Android it must be the official store page
 *   (apps.apple.com, play.google.com). In the desktop app the main process additionally hands only
 *   https links to the system browser (electron/security.cjs).
 * - No usable link, or it cannot be opened: explains where to update instead.
 *
 * Returns whether the person was sent to the update. That is all it means: the store was opened. It is NOT a sign that
 * the app was updated; only a fresh check of the installed version can say that.
 */
export const openAppUpdate = async (result: UpdateCheckResult | null, t: Translate): Promise<boolean> => {
  const explainWhereToUpdate = () => notify(t("appUpdateNow"), t("appUpdateNoLinkMessage"));

  if (result?.platform === "web" && Platform.OS === "web" && typeof window !== "undefined") {
    window.location.reload();
    return true;
  }

  const url = result?.updateUrl;
  if (!isOfficialStoreUrl(result?.platform ?? null, url)) {
    explainWhereToUpdate();
    return false;
  }

  try {
    await Linking.openURL(url);
    return true;
  } catch {
    explainWhereToUpdate();
    return false;
  }
};
