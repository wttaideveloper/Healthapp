// Native (iOS / Android) renderer for the branded contact line (address | phone) on printable
// PDFs. Used by PrintScreen.tsx only; web and Electron use contactLineCanvas.ts.
//
// pdf-lib's built-in Helvetica cannot encode Turkish ş/ğ/İ/ı or any Arabic, Hebrew, Indic
// (Telugu, Gurmukhi, ...) or CJK text, so brandTemplatePdf hands such text to this renderer.
// expo-print lays the line out with the device's own web engine (complex-script shaping,
// right-to-left reordering, system-font fallback) and returns a one-page PDF, which pdf-lib
// embeds as vector text. Nothing is dropped, and nothing leaves the device.

import * as FileSystem from "expo-file-system";
import * as Print from "expo-print";
import type { ContactLineRenderer } from "./pdfBranding";
import { escapeHtml } from "./reportPdfShared";

const base64ToBytes = (base64: string): Uint8Array => {
  const decode = (globalThis as { atob?: (data: string) => string }).atob;
  if (typeof decode !== "function") {
    throw new Error("Base64 decoding is not available");
  }
  const binary = decode(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

export const renderContactLineNative: ContactLineRenderer = async (text, options) => {
  // expo-print maps one CSS px to one PDF point, so the sizes below are in points.
  const html = `<!DOCTYPE html>
<html dir="${options.direction}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=${options.widthPt}, initial-scale=1.0">
<style>
  html, body { margin: 0; padding: 0; background: transparent; }
  body {
    width: ${options.widthPt}px;
    font: ${options.fontSizePt}px/${options.lineHeightPt}px Helvetica, Arial, sans-serif;
    color: #000000;
    overflow: hidden;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
</style>
</head>
<body dir="${options.direction}">${escapeHtml(text)}</body>
</html>`;

  const printed = await Print.printToFileAsync({
    html,
    width: Math.ceil(options.widthPt),
    height: Math.ceil(options.heightPt),
    base64: true,
  });

  try {
    if (!printed?.base64) return null;
    const bytes = base64ToBytes(printed.base64);
    // A valid PDF starts with "%PDF-"; anything else cannot be embedded.
    if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") return null;
    return { kind: "pdf", bytes };
  } finally {
    if (printed?.uri) {
      FileSystem.deleteAsync(printed.uri, { idempotent: true }).catch(() => {});
    }
  }
};
