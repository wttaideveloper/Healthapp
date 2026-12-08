// Web / Electron report PDF export. Native (iOS/Android) uses reportPdf.ts.
//
// Electron desktop (macOS and Windows): the preload script exposes a narrow
// `window.healthAgeDesktop.reportPdf` bridge. The Electron main process renders the report
// to a PDF locally (webContents.printToPDF), validates it, then shows a native Save dialog
// or the macOS share sheet. No report data is sent to any server.
//
// Plain browser: the print API does not expose its PDF as a File/Blob, so native file sharing
// is unavailable. The report screen offers download, copy-summary and email fallbacks.

import {
  assertReportPdfInput,
  ReportPdfError,
  ReportPdfInput,
  ReportPdfOptions,
  ReportPdfOutcome,
  reportHtmlCandidates,
  reportPaperDimensions,
  reportPdfErrorFromDesktop,
  SavedFileLabels,
} from "./reportPdfShared";

type DesktopPayload = {
  html: string;
  denserHtml?: string[];
  fileName: string;
  paper: "A4" | "Letter";
  labels?: SavedFileLabels;
};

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
      denserHtml: input.denserHtml,
      fileName: input.fileName,
      paper: input.paper,
      labels: input.savedLabels,
    });
  } catch (error) {
    console.warn("[report-pdf] desktop bridge call failed:", error);
    throw new ReportPdfError("generation-failed", "The app could not create the PDF.");
  }

  if (!result || typeof result !== "object" || typeof result.ok !== "boolean") {
    throw new ReportPdfError("generation-failed", "The app returned an unexpected response.");
  }

  if (result.ok === false) {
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

/**
 * Writes the roomiest version of the report that is no taller than the paper into the print window. The browser cannot
 * report a page count, so the paper layout is measured instead: `data-measure` switches the on-screen preview rules off
 * while measuring. If none fits, the smallest version stays.
 */
// On-screen text metrics differ slightly from printed ones, so the measured layout must clear the paper by this much.
const MEASURE_MARGIN_PX = 4;

const writeFittingReport = (target: Document, input: ReportPdfInput): void => {
  const limitPx = (reportPaperDimensions(input.paper).height * 96) / 72 - MEASURE_MARGIN_PX;
  for (const html of reportHtmlCandidates(input)) {
    target.open();
    target.write(html);
    target.close();
    const root = target.documentElement;
    root.setAttribute("data-measure", "");
    const sheet = target.querySelector(".sheet");
    const fits = !sheet || sheet.getBoundingClientRect().height <= limitPx;
    root.removeAttribute("data-measure");
    if (fits) return;
  }
};

const printInBrowser = (input: ReportPdfInput): ReportPdfOutcome => {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    throw new ReportPdfError("popup-blocked", "The browser blocked the print window.");
  }
  writeFittingReport(printWindow.document, input);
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

  if (kind === "share") {
    // window.print() can display the report but cannot return the resulting PDF bytes for
    // navigator.share({ files }), so do not pretend a print dialog is a share action.
    throw new ReportPdfError("sharing-unavailable", "This browser cannot share the report PDF directly.");
  }

  return printInBrowser(input);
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
