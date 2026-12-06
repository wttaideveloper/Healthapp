// Web / Electron download of an already-built PDF: the bundled questionnaire and blank-report
// templates (optionally branded with pdf-lib). Imported by PrintScreen.web.tsx only; the native
// PrintScreen.tsx (iOS/Android) has its own flow and never loads this file.
//
// Electron desktop (macOS and Windows): the bytes go to the main process through the restricted
// `window.healthAgeDesktop.pdfDownload` bridge (electron/preload.cjs). The main process validates
// them as a real PDF, shows a native Save dialog, writes the file, and only then shows a
// confirmation with the file name, its folder and a "Show in Finder" button.
//
// Plain browser: unchanged from before. A Blob is handed to the browser through <a download>,
// and the browser owns where the file goes.

import {
  ReportPdfError,
  reportPdfErrorFromDesktop,
  SavedFileLabels,
} from "./reportPdfShared";

type DesktopDownloadResult =
  | { ok: true; status: "saved" | "cancelled"; filePath?: string; confirmed?: boolean }
  | { ok: false; code?: string; message?: string };

type DesktopPdfDownloadBridge = {
  save?: (payload: {
    bytes: Uint8Array;
    fileName: string;
    labels?: SavedFileLabels;
  }) => Promise<DesktopDownloadResult>;
};

export type PdfDownloadOutcome =
  /** Written to disk by the desktop app. `confirmed`: it already showed its own confirmation. */
  | { status: "saved"; location?: string; confirmed: boolean }
  /** The user dismissed the Save dialog. Not an error; show nothing. */
  | { status: "cancelled" }
  /** Plain browser: the download was started, but the browser decides where it goes. */
  | { status: "browser-download" };

// The global `window.healthAgeDesktop` type is declared in reportPdf.web.ts for the report
// bridge; this file reads its own part of it through a local cast.
const getDesktopBridge = (): DesktopPdfDownloadBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { pdfDownload?: DesktopPdfDownloadBridge } })
        .healthAgeDesktop?.pdfDownload;

const isElectronShell = (): boolean =>
  typeof navigator !== "undefined" && /\bElectron\//i.test(navigator.userAgent);

const triggerBrowserDownload = (bytes: Uint8Array, fileName: string) => {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export async function downloadPdfBytes(
  bytes: Uint8Array | ArrayBuffer,
  fileName: string,
  labels?: SavedFileLabels
): Promise<PdfDownloadOutcome> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  const bridge = getDesktopBridge();
  if (bridge && typeof bridge.save === "function") {
    let result: DesktopDownloadResult;
    try {
      result = await bridge.save({ bytes: data, fileName, labels });
    } catch (error) {
      console.warn("[pdf-download] desktop bridge call failed:", error);
      throw new ReportPdfError("write-failed", "The app could not save the PDF.");
    }

    if (!result || typeof result !== "object" || typeof result.ok !== "boolean") {
      throw new ReportPdfError("write-failed", "The app returned an unexpected response.");
    }
    // `=== false` (not `!result.ok`) so the compiler narrows to the `{ ok: false }` answer: the app is not compiled with strictNullChecks,
    // and without it a truthiness test does not discriminate a union on a boolean. `ok` is known to be a boolean from the check above.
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

  if (isElectronShell()) {
    // Electron without the bridge means an app shell older than this web bundle; its implicit
    // download cannot report where the file went, so fail clearly instead of pretending.
    throw new ReportPdfError(
      "unsupported",
      "Please update the Health Age app to download PDF files."
    );
  }

  triggerBrowserDownload(data, fileName);
  return { status: "browser-download" };
}
