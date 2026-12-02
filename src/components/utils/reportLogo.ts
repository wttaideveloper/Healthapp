// The Health Expo Resources logo as a `data:` URL, for the printable report.
//
// The report is rendered to PDF in a sandbox that blocks every request except `data:` URLs (see electron/reportPdf.cjs),
// so the logo has to travel inside the HTML. This is best effort on purpose: if the asset cannot be read on some
// platform the report is still exported, with a text wordmark in its place (see reportHtml.ts), never an error.

import { Asset } from "expo-asset";

// 411x150 px, ~46 KB: sharp at the 42 px print height and far below the 1 MB document limit.
const LOGO_MODULE = require("../../../assets/images/logo.png");
const MAX_LOGO_BYTES = 200_000;

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("could not read the logo"));
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.readAsDataURL(blob);
  });

const loadLogo = async (): Promise<string | null> => {
  try {
    const asset = Asset.fromModule(LOGO_MODULE);
    await asset.downloadAsync();
    const uri = asset.localUri ?? asset.uri;
    if (!uri) return null;

    const response = await fetch(uri);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (blob.size === 0 || blob.size > MAX_LOGO_BYTES) return null;

    const dataUrl = await blobToDataUrl(blob);
    return /^data:image\/png;base64,/.test(dataUrl) ? dataUrl : null;
  } catch (error) {
    console.warn("[report-pdf] the logo could not be loaded; the report will use a text wordmark:", error);
    return null;
  }
};

let pending: Promise<string | null> | null = null;

/** The logo, loaded once and reused. Resolves to null (never rejects) when it cannot be read. */
export const getReportLogoDataUrl = (): Promise<string | null> => {
  if (!pending) {
    pending = loadLogo().then((value) => {
      // A failure is not remembered: the next export tries again.
      if (value === null) pending = null;
      return value;
    });
  }
  return pending;
};
