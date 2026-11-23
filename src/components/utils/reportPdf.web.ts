// Web / Electron report PDF export. Native (iOS/Android) uses reportPdf.ts.
//
// Electron desktop (macOS and Windows): the preload script exposes a narrow
// `window.healthAgeDesktop.reportPdf` bridge. The Electron main process renders the report
// to a PDF locally (webContents.printToPDF), validates it, then shows a native Save dialog
// or the macOS share sheet. No report data is sent to any server.
//
// Plain browser: there is no way to produce a PDF file locally without a PDF service, so
// the report opens in the browser's print dialog ("Save as PDF"), as before. Nothing is
// uploaded.

import {
  assertReportPdfInput,
  ReportPdfError,
  ReportPdfInput,
  ReportPdfOptions,
  ReportPdfOutcome,
  reportPdfErrorFromDesktop,
  SavedFileLabels,
} from "./reportPdfShared";

type DesktopPayload = { html: string; fileName: string; labels?: SavedFileLabels };

type DesktopResult =
  | {
      ok: true;
      status: "saved" | "handed-off" | "cancelled";
      filePath?: string;
      confirmed?: boolean;
    }
  | { ok: false; code?: string; message?: string };

type DesktopReportPdfBridge = {
  save?: (payload: DesktopPayload) => Promise<DesktopResult>;
  share?: (payload: DesktopPayload) => Promise<DesktopResult>;
};

declare global {
  interface Window {
    healthAgeDesktop?: { reportPdf?: DesktopReportPdfBridge };
  }
}

const getDesktopBridge = (): DesktopReportPdfBridge | undefined =>
  typeof window !== "undefined" ? window.healthAgeDesktop?.reportPdf : undefined;

const isElectronShell = (): boolean =>
  typeof navigator !== "undefined" && /\bElectron\//i.test(navigator.userAgent);

const callDesktop = async (
  kind: "save" | "share",
  bridge: DesktopReportPdfBridge,
  input: ReportPdfInput
): Promise<ReportPdfOutcome> => {
  const invoke = bridge[kind];
  if (typeof invoke !== "function") {
    throw new ReportPdfError("unsupported", "This version of the app cannot export PDFs.");
  }

  let result: DesktopResult;
  try {
    result = await invoke({
      html: input.html,
      fileName: input.fileName,
      labels: input.savedLabels,
    });
  } catch (error) {
    console.warn("[report-pdf] desktop bridge call failed:", error);
    throw new ReportPdfError("generation-failed", "The app could not create the PDF.");
  }

  if (!result || typeof result !== "object" || typeof result.ok !== "boolean") {
    throw new ReportPdfError("generation-failed", "The app returned an unexpected response.");
  }

  if (!result.ok) {
    throw reportPdfErrorFromDesktop(result);
  }

  switch (result.status) {
    case "saved":
      return {
        status: "saved",
        location: typeof result.filePath === "string" ? result.filePath : undefined,
        confirmed: result.confirmed === true,
      };
    case "cancelled":
      return { status: "cancelled" };
    case "handed-off":
      return { status: "handed-off" };
    default:
      throw new ReportPdfError("generation-failed", "The app returned an unexpected response.");
  }
};

const printInBrowser = (html: string): ReportPdfOutcome => {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    throw new ReportPdfError("popup-blocked", "The browser blocked the print window.");
  }
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
  return { status: "handed-off" };
};

const exportReportPdf = async (
  kind: "save" | "share",
  input: ReportPdfInput
): Promise<ReportPdfOutcome> => {
  assertReportPdfInput(input);

  const bridge = getDesktopBridge();
  if (bridge) {
    return callDesktop(kind, bridge, input);
  }

  if (isElectronShell()) {
    // Electron without the bridge means an app shell older than this web bundle. A popup
    // would be blocked there, so fail with a clear message instead of doing nothing.
    throw new ReportPdfError(
      "unsupported",
      "Please update the Health Age app to export PDF reports."
    );
  }

  return printInBrowser(input.html);
};

// `options` is accepted for parity with the native implementation; the web flows do not
// have an un-awaitable OS sheet, so there is nothing to hand off early.
export async function saveReportPdf(
  input: ReportPdfInput,
  _options: ReportPdfOptions = {}
): Promise<ReportPdfOutcome> {
  return exportReportPdf("save", input);
}

export async function shareReportPdf(
  input: ReportPdfInput,
  _options: ReportPdfOptions = {}
): Promise<ReportPdfOutcome> {
  return exportReportPdf("share", input);
}
