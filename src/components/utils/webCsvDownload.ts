// Web / Electron download of a group CSV export. Imported by reportService.web.ts only;
// iOS/Android uses expo-file-system + the share sheet and never loads this file.
//
// Electron desktop: the bytes go through `window.healthAgeDesktop.csvDownload` (electron/preload.cjs).
// The main process shows a native Save dialog, writes the file, and then a confirmation with the
// file name, its folder and a "Show in Finder" button — the same pattern as PDF download.
//
// Plain browser: a Blob is handed to the browser through <a download>; the browser owns where
// the file goes (usually the Downloads folder).

import {
  ReportPdfError,
  reportPdfErrorFromDesktop,
  SavedFileLabels,
} from "./reportPdfShared";

type DesktopDownloadResult =
  | { ok: true; status: "saved" | "cancelled"; filePath?: string; confirmed?: boolean }
  | { ok: false; code?: string; message?: string };

type DesktopCsvDownloadBridge = {
  save?: (payload: {
    bytes: Uint8Array;
    fileName: string;
    labels?: SavedFileLabels;
  }) => Promise<DesktopDownloadResult>;
};

export type CsvDownloadOutcome =
  | { status: "saved"; location?: string; confirmed: boolean }
  | { status: "cancelled" }
  | { status: "browser-download" };

const getDesktopBridge = (): DesktopCsvDownloadBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { csvDownload?: DesktopCsvDownloadBridge } })
        .healthAgeDesktop?.csvDownload;

const triggerBrowserDownload = (bytes: Uint8Array, fileName: string) => {
  const blob = new Blob([bytes as BlobPart], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export async function downloadCsvBytes(
  bytes: Uint8Array | ArrayBuffer,
  fileName: string,
  labels?: SavedFileLabels
): Promise<CsvDownloadOutcome> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  const bridge = getDesktopBridge();
  if (bridge && typeof bridge.save === "function") {
    let result: DesktopDownloadResult;
    try {
      result = await bridge.save({ bytes: data, fileName, labels });
    } catch (error) {
      console.warn("[csv-download] desktop bridge call failed:", error);
      throw new ReportPdfError("write-failed", "The app could not save the CSV.");
    }

    if (!result || typeof result !== "object" || typeof result.ok !== "boolean") {
      throw new ReportPdfError("write-failed", "The app returned an unexpected response.");
    }
    if (result.ok === false) {
      throw reportPdfErrorFromDesktop(result);
    }
    if (result.status === "cancelled") {
      return { status: "cancelled" };
    }
    if (result.status === "saved") {
      return {
        status: "saved",
        location: typeof result.filePath === "string" ? result.filePath : undefined,
        confirmed: result.confirmed === true,
      };
    }
    throw new ReportPdfError("write-failed", "The app returned an unexpected response.");
  }

  triggerBrowserDownload(data, fileName);
  return { status: "browser-download" };
}
