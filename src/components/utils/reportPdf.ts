// Native (iOS / Android / Mac Catalyst) report PDF export.
// Web and Electron use reportPdf.web.ts (Metro picks it automatically on web).
//
// Pipeline: HTML -> expo-print (fallback: react-native-html-to-pdf) -> move into a private,
// properly named export folder -> validate the file (exists, non-empty, "%PDF-" header,
// "%%EOF" trailer) -> hand it to the OS share sheet. On iOS the share sheet is also how the
// user saves to Files ("Save to Files"), so Save PDF and Share Report both use it.
// The report never leaves the device except by the user's own choice in that sheet.

import * as FileSystem from "expo-file-system";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import {
  assertReportPdfInput,
  ReportPdfError,
  ReportPdfInput,
  ReportPdfOptions,
  ReportPdfOutcome,
} from "./reportPdfShared";

const PDF_MIME_TYPE = "application/pdf";
const PDF_UTI = "com.adobe.pdf";
const EXPORT_ROOT_NAME = "HealthAgeReports/";
// base64("%PDF-") without padding. Every valid PDF file starts with these bytes.
const PDF_HEADER_BASE64_PREFIX = "JVBERi0";
// A one-page PDF with real text is tens of KB; anything this small is an empty shell.
const MIN_PDF_BYTES = 1024;
const TRAILER_SCAN_BYTES = 1024;
// Exports older than this are deleted at the start of the next export. They are never
// deleted right after sharing because the share target may still be reading the file.
const STALE_EXPORT_MS = 10 * 60 * 1000;

type GeneratedPdf = {
  /** file:// URI of the validated PDF. */
  uri: string;
  /** file:// URI of the private folder that contains it (deleted as a unit). */
  dir: string;
  size: number;
};

type HtmlToPdfModule = {
  convert: (options: {
    html: string;
    fileName: string;
    directory?: string;
  }) => Promise<{ filePath?: string | null }>;
};

/** Some generators return a bare filesystem path; sharing and FileSystem need file://. */
const toFileUri = (location: string): string =>
  /^file:\/\//i.test(location)
    ? location
    : `file://${location
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/")}`;

const deleteQuietly = async (uri: string | null | undefined): Promise<void> => {
  if (!uri) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch (error) {
    console.warn("[report-pdf] cleanup failed:", error);
  }
};

// Restricted to URI-safe characters so the name can be embedded in a file:// URI verbatim.
const sanitizeFileName = (fileName: string): string => {
  const cleaned = fileName
    .replace(/\.pdf$/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._]+|[._]+$/g, "");
  return `${cleaned.slice(0, 120) || "Health_Report"}.pdf`;
};

const getExportRoot = (): string => {
  const base = FileSystem.cacheDirectory;
  if (!base) {
    throw new ReportPdfError("unsupported", "This device has no storage available for PDF export.");
  }
  return `${base}${EXPORT_ROOT_NAME}`;
};

/** Removes export folders from earlier runs that are old enough to no longer be in use. */
const pruneStaleExports = async (root: string): Promise<void> => {
  try {
    const rootInfo = await FileSystem.getInfoAsync(root);
    if (!rootInfo.exists) return;
    const now = Date.now();
    const names = await FileSystem.readDirectoryAsync(root);
    await Promise.all(
      names.map(async (name) => {
        const entryUri = `${root}${name}`;
        const info = await FileSystem.getInfoAsync(entryUri);
        if (info.exists && now - info.modificationTime * 1000 > STALE_EXPORT_MS) {
          await FileSystem.deleteAsync(entryUri, { idempotent: true });
        }
      })
    );
  } catch (error) {
    console.warn("[report-pdf] could not prune old exports:", error);
  }
};

const generateWithExpoPrint = async (html: string): Promise<string> => {
  const printed = await Print.printToFileAsync({ html, base64: false });
  // expo-print on iOS can resolve with an error object instead of rejecting when the PDF
  // data is missing, which leaves `uri` undefined. A page count of 0 is a PDF with no pages.
  if (!printed || typeof printed.uri !== "string" || printed.uri.length === 0) {
    throw new Error("expo-print returned no file");
  }
  const uri = toFileUri(printed.uri);
  if (typeof printed.numberOfPages === "number" && printed.numberOfPages < 1) {
    await deleteQuietly(uri);
    throw new Error("expo-print produced a PDF with no pages");
  }
  return uri;
};

const loadHtmlToPdf = (): HtmlToPdfModule | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require("react-native-html-to-pdf");
    return (mod?.default ?? mod) as HtmlToPdfModule;
  } catch {
    return null;
  }
};

const generateWithHtmlToPdf = async (html: string): Promise<string> => {
  const converter = loadHtmlToPdf();
  if (!converter) {
    throw new Error("react-native-html-to-pdf is not available");
  }
  const result = await converter.convert({
    html,
    fileName: `HealthAge_report_${Date.now().toString(36)}`,
    directory: "Documents",
  });
  if (!result?.filePath) {
    throw new Error("react-native-html-to-pdf returned no file path");
  }
  // This library returns a bare path (no file://), which expo-sharing and FileSystem
  // would treat as a missing or unreadable file.
  return toFileUri(result.filePath);
};

const readBase64 = (uri: string, position: number, length: number): Promise<string> =>
  FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
    position,
    length,
  });

/** Throws ReportPdfError("invalid-pdf") unless the file is a complete, non-empty PDF. */
const validatePdfFile = async (uri: string): Promise<number> => {
  const info = await FileSystem.getInfoAsync(uri, { size: true });
  if (!info.exists || info.isDirectory) {
    throw new ReportPdfError("invalid-pdf", "The PDF file was not created.");
  }
  if (typeof info.size !== "number" || info.size < MIN_PDF_BYTES) {
    throw new ReportPdfError("invalid-pdf", "The generated PDF was empty, so it was not used.");
  }

  const head = await readBase64(uri, 0, 8);
  if (!head.startsWith(PDF_HEADER_BASE64_PREFIX)) {
    throw new ReportPdfError("invalid-pdf", "The generated file is not a valid PDF.");
  }

  const decode = (globalThis as { atob?: (data: string) => string }).atob;
  if (typeof decode === "function") {
    const tailLength = Math.min(info.size, TRAILER_SCAN_BYTES);
    const tail = decode(await readBase64(uri, info.size - tailLength, tailLength));
    if (!tail.includes("%%EOF")) {
      throw new ReportPdfError("invalid-pdf", "The generated PDF is incomplete, so it was not used.");
    }
    // A complete PDF's trailer is "startxref <offset> %%EOF"; without it the file is truncated or
    // is not a PDF at all (same rule the desktop app applies).
    if (!/startxref\s+\d+\s*%%EOF/.test(tail)) {
      throw new ReportPdfError("invalid-pdf", "The generated PDF is damaged, so it was not used.");
    }
  }

  return info.size;
};

/**
 * Generates the report PDF into a fresh private folder under its final, friendly file name
 * and validates it. Tries expo-print first, then react-native-html-to-pdf.
 */
const createValidatedPdf = async (input: ReportPdfInput): Promise<GeneratedPdf> => {
  const root = getExportRoot();
  await pruneStaleExports(root);

  const dir = `${root}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const target = `${dir}${sanitizeFileName(input.fileName)}`;

  const generators: Array<{ name: string; run: () => Promise<string> }> = [
    { name: "expo-print", run: () => generateWithExpoPrint(input.html) },
    { name: "react-native-html-to-pdf", run: () => generateWithHtmlToPdf(input.html) },
  ];

  for (const generator of generators) {
    let produced: string | null = null;
    try {
      produced = await generator.run();
      await FileSystem.moveAsync({ from: produced, to: target });
      produced = null; // moved; `target` now owns the file
      const size = await validatePdfFile(target);
      return { uri: target, dir, size };
    } catch (error) {
      console.warn(`[report-pdf] ${generator.name} could not produce a valid PDF:`, error);
      await deleteQuietly(produced);
      await deleteQuietly(target);
    }
  }

  await deleteQuietly(dir);
  throw new ReportPdfError(
    "generation-failed",
    "The report could not be converted to a PDF on this device."
  );
};

/** Opens the OS share sheet for the PDF. iOS: includes "Save to Files". */
const presentShareSheet = async (
  pdf: GeneratedPdf,
  input: ReportPdfInput,
  options: ReportPdfOptions
): Promise<void> => {
  let available = false;
  try {
    available = await Sharing.isAvailableAsync();
  } catch {
    available = false;
  }
  if (!available) {
    await deleteQuietly(pdf.dir);
    throw new ReportPdfError("sharing-unavailable", "Sharing is not available on this device.");
  }

  try {
    const pending = Sharing.shareAsync(pdf.uri, {
      mimeType: PDF_MIME_TYPE,
      UTI: PDF_UTI,
      dialogTitle: input.title,
    });
    try {
      options.onHandoff?.();
    } catch (callbackError) {
      // A faulty UI callback must not be mistaken for a failed share.
      console.warn("[report-pdf] onHandoff callback threw:", callbackError);
    }
    await pending;
  } catch (error) {
    // shareAsync only rejects when the sheet could not be presented, so the file was never
    // handed to anything and is safe to remove. After a successful presentation the file is
    // intentionally kept: the share target may still be reading it (stale exports are
    // pruned by the next export).
    console.warn("[report-pdf] share sheet failed:", error);
    await deleteQuietly(pdf.dir);
    throw new ReportPdfError("sharing-unavailable", "The share sheet could not be opened.");
  }
};

/** Android only: copy into a folder the user picks via the Storage Access Framework. */
const saveToAndroidFolder = async (
  pdf: GeneratedPdf,
  input: ReportPdfInput,
  options: ReportPdfOptions
): Promise<ReportPdfOutcome> => {
  const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!permissions.granted) {
    // No folder chosen: fall back to the share sheet so the user can still save the file.
    await presentShareSheet(pdf, input, options);
    return { status: "handed-off" };
  }

  try {
    const base64Pdf = await FileSystem.readAsStringAsync(pdf.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const destinationUri = await FileSystem.StorageAccessFramework.createFileAsync(
      permissions.directoryUri,
      sanitizeFileName(input.fileName),
      PDF_MIME_TYPE
    );
    await FileSystem.writeAsStringAsync(destinationUri, base64Pdf, {
      encoding: FileSystem.EncodingType.Base64,
    });
  } catch (error) {
    console.warn("[report-pdf] Android save failed:", error);
    throw new ReportPdfError("write-failed", "The file could not be saved to the chosen folder.");
  } finally {
    await deleteQuietly(pdf.dir);
  }
  return { status: "saved" };
};

export async function saveReportPdf(
  input: ReportPdfInput,
  options: ReportPdfOptions = {}
): Promise<ReportPdfOutcome> {
  assertReportPdfInput(input);
  const pdf = await createValidatedPdf(input);
  if (Platform.OS === "android") {
    return saveToAndroidFolder(pdf, input, options);
  }
  await presentShareSheet(pdf, input, options);
  return { status: "handed-off" };
}

export async function shareReportPdf(
  input: ReportPdfInput,
  options: ReportPdfOptions = {}
): Promise<ReportPdfOutcome> {
  assertReportPdfInput(input);
  const pdf = await createValidatedPdf(input);
  await presentShareSheet(pdf, input, options);
  return { status: "handed-off" };
}
