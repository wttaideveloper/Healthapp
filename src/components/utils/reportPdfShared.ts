import { PDFDocument } from "pdf-lib";

// Types and helpers shared by the platform-specific report PDF exporters:
//   - reportPdf.ts      iOS / Android (expo-print + expo-sharing)
//   - reportPdf.web.ts  Electron desktop (native IPC bridge) and plain browsers
//
// Keep this file free of platform imports so both implementations can use it.

/**
 * Translated text for the desktop "saved" confirmation (title, message, dismiss button). It is
 * display-only; the desktop app falls back to English for anything missing.
 */
export type SavedFileLabels = {
  title: string;
  message: string;
  close: string;
  /** Title of the native Save dialog. Optional: the desktop app has its own English wording. */
  saveTitle?: string;
  /** Text of the "reveal in the file manager" button. Optional, same fallback. */
  reveal?: string;
};
// The `t` function of react-i18next. `any` options keep i18next's own (very wide) option type
// assignable here without importing its types into a platform-free module.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Translate = (key: string, options?: any) => string;

/**
 * The translated text for the desktop Save dialog and its "saved" confirmation. `reveal` names the
 * file manager of the platform the app is running on (Finder, File Explorer); on any other platform
 * it is left out and the desktop app uses its generic wording.
 */
export const buildSavedFileLabels = (
  t: Translate,
  kind: "pdf" | "csv" = "pdf"
): SavedFileLabels => {
  const platform =
    typeof navigator !== "undefined" ? `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}` : "";
  const reveal = /Mac/i.test(platform)
    ? t("showInFinder", { defaultValue: "Show in Finder" })
    : /Win/i.test(platform)
    ? t("showInFileExplorer", { defaultValue: "Show in File Explorer" })
    : undefined;
  const isCsv = kind === "csv";

  return {
    title: t("success"),
    message: isCsv
      ? t("csvSavedSuccessfully", { defaultValue: "CSV saved successfully." })
      : t("pdfSavedSuccessfully"),
    close: t("Fs_Close"),
    saveTitle: isCsv
      ? t("csvSaveDialogTitle", { defaultValue: "Save CSV" })
      : t("pdfSaveDialogTitle", { defaultValue: "Save PDF" }),
    ...(reveal ? { reveal } : {}),
  };
};

export type ReportPdfInput = {
  /** Complete, self-contained HTML document for the report. Never leaves the device. */
  html: string;
  /**
   * The same report at progressively smaller type sizes. The exporter uses the first document, in the order `html`,
   * then these, that its PDF engine puts on exactly one page (see utils/reportHtml.ts).
   */
  denserHtml?: string[];
  /** Suggested file name, e.g. "Jane_Doe_health_Report.pdf". */
  fileName: string;
  /** Human-readable title for OS save/share UI, e.g. "Health Report". */
  title: string;
  /** The physical page selected for this dynamic report. */
  paper: "A4" | "Letter";
  /** Desktop only: text for the confirmation shown after a successful save. */
  savedLabels?: SavedFileLabels;
};

export type ReportPdfOutcome =
  /**
   * The PDF was written to disk. `location` is the saved path when the platform reports it.
   * `confirmed` means the desktop app already showed its own "saved" confirmation (file name,
   * folder, Show in Finder), so the caller must not show a second one.
   */
  | { status: "saved"; location?: string; confirmed?: boolean }
  /**
   * The finished PDF was handed to an OS-owned UI (iOS share sheet, macOS share sheet,
   * browser print dialog). The OS does not report whether the user completed or abandoned
   * it, so callers must NOT show a success or error message for this status.
   */
  | { status: "handed-off" }
  /** The user dismissed a Save dialog. Not an error; show nothing. */
  | { status: "cancelled" };

export type ReportPdfOptions = {
  /**
   * Called once the OS share UI has been requested. expo-sharing on iOS can leave its
   * promise pending forever (for example after "Save to Files" is cancelled), so callers
   * that lock their buttons while exporting must unlock here instead of waiting for the
   * exporter's promise to settle.
   */
  onHandoff?: () => void;
};

export type ReportPdfErrorCode =
  | "invalid-input"
  | "unsupported"
  | "generation-failed"
  | "invalid-pdf"
  | "page-overflow"
  | "write-failed"
  | "sharing-unavailable"
  | "popup-blocked"
  | "busy";

export class ReportPdfError extends Error {
  readonly code: ReportPdfErrorCode;

  constructor(code: ReportPdfErrorCode, message: string) {
    super(message);
    this.name = "ReportPdfError";
    this.code = code;
    Object.setPrototypeOf(this, ReportPdfError.prototype);
  }
}

const REPORT_PDF_ERROR_CODES: ReadonlySet<string> = new Set<ReportPdfErrorCode>([
  "invalid-input",
  "unsupported",
  "generation-failed",
  "invalid-pdf",
  "page-overflow",
  "write-failed",
  "sharing-unavailable",
  "popup-blocked",
  "busy",
]);

/** Turns a `{ ok: false }` answer from the Electron bridge into a typed error. */
export const reportPdfErrorFromDesktop = (result: {
  code?: string;
  message?: string;
}): ReportPdfError =>
  new ReportPdfError(
    REPORT_PDF_ERROR_CODES.has(result.code ?? "")
      ? (result.code as ReportPdfErrorCode)
      : "generation-failed",
    typeof result.message === "string" && result.message
      ? result.message
      : "The PDF could not be created."
  );

export const reportPaperDimensions = (paper: "A4" | "Letter") =>
  paper === "A4" ? { width: 595.28, height: 841.89 } : { width: 612, height: 792 };

/** Parse the PDF structure and require one page at the selected physical size. */
export const validateReportPdfBytes = async (
  bytes: Uint8Array,
  paper: "A4" | "Letter"
): Promise<void> => {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1024) {
    throw new ReportPdfError("invalid-pdf", "The report PDF is empty or incomplete.");
  }
  const signature = String.fromCharCode(...bytes.subarray(0, 5));
  if (signature !== "%PDF-") {
    throw new ReportPdfError("invalid-pdf", "The report PDF has an invalid signature.");
  }
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes);
  } catch {
    throw new ReportPdfError("invalid-pdf", "The report PDF structure could not be read.");
  }
  let pages: ReturnType<PDFDocument["getPages"]>;
  try {
    pages = document.getPages();
  } catch {
    throw new ReportPdfError("invalid-pdf", "The report PDF page tree could not be read.");
  }
  if (pages.length > 1) {
    throw new ReportPdfError("page-overflow", "The report did not fit on one page. Reduce the report content and try again.");
  }
  if (pages.length !== 1) {
    throw new ReportPdfError("invalid-pdf", "The report PDF has no page.");
  }
  const expected = reportPaperDimensions(paper);
  const actual = pages[0].getSize();
  const tolerancePt = 1.5;
  if (Math.abs(actual.width - expected.width) > tolerancePt || Math.abs(actual.height - expected.height) > tolerancePt) {
    throw new ReportPdfError(
      "invalid-pdf",
      `The report page size did not match ${paper}. Please try again.`
    );
  }
};

/** The documents to try, roomiest first. */
export const reportHtmlCandidates = (input: ReportPdfInput): string[] => [
  input.html,
  ...(input.denserHtml ?? []).filter((html) => typeof html === "string" && html.trim().length > 0),
];

/** Name-based so it still works if the class is duplicated across bundles. */
export const isReportPdfError = (error: unknown): error is ReportPdfError =>
  error instanceof Error &&
  error.name === "ReportPdfError" &&
  typeof (error as { code?: unknown }).code === "string";

/** Escapes a value for safe interpolation into HTML text content. */
export const escapeHtml = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** "Jane Doe" -> "Jane_Doe_health_Report.pdf". Always returns a usable, path-safe name. */
export const buildReportPdfFileName = (displayName: string): string => {
  const stem = String(displayName ?? "")
    .replace(/[^a-z0-9_-]+/gi, "_")
    .replace(/^_+|_+$/g, "");
  return `${stem || "Health"}_health_Report.pdf`;
};

export const assertReportPdfInput = (input: ReportPdfInput): void => {
  if (
    !input ||
    typeof input.html !== "string" ||
    input.html.trim().length === 0 ||
    typeof input.fileName !== "string" ||
    input.fileName.trim().length === 0 ||
    (input.paper !== "A4" && input.paper !== "Letter")
  ) {
    throw new ReportPdfError("invalid-input", "There is no report content to export.");
  }
};
