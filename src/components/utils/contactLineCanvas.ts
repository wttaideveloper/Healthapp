// Web / Electron renderer for the branded contact line (address | phone) on printable PDFs.
// Used by PrintScreen.web.tsx only.
//
// pdf-lib's built-in Helvetica cannot encode Turkish ş/ğ/İ/ı or any Arabic, Hebrew, Indic
// (Telugu, Gurmukhi, ...) or CJK text, so brandTemplatePdf hands such text to this renderer.
// A canvas uses the browser's own text engine, which does the complex-script shaping, the
// right-to-left reordering and the system-font fallback that pdf-lib cannot, and the result is
// embedded in the PDF as a transparent PNG. Nothing is dropped, and nothing leaves the device.

import type { ContactLineRenderer } from "./pdfBranding";

// Canvas pixels per PDF point. 4x keeps 10 pt text crisp when the PDF is zoomed or printed.
const SCALE = 4;
const FONT_STACK = 'Helvetica, Arial, "Segoe UI", Tahoma, sans-serif';

/** Greedy line breaking that also works for scripts written without spaces (CJK, Thai). */
const wrapText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidthPx: number,
  maxLines: number
): string[] => {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const units = /\s/.test(paragraph)
      ? paragraph.split(/(\s+)/).filter((part) => part.length > 0)
      : Array.from(paragraph);
    let current = "";
    for (const unit of units) {
      const candidate = current + unit;
      if (current && ctx.measureText(candidate.trimEnd()).width > maxWidthPx) {
        lines.push(current.trimEnd());
        current = unit.trimStart();
      } else {
        current = candidate;
      }
    }
    if (current.trim()) lines.push(current.trimEnd());
    if (lines.length >= maxLines) break;
  }

  if (lines.length <= maxLines) return lines;

  // Too long for the available lines: keep what fits and end with an ellipsis, as a printed
  // footer would, instead of silently overflowing the page.
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidthPx) {
    last = last.slice(0, -1);
  }
  kept[maxLines - 1] = `${last.trimEnd()}…`;
  return kept;
};

export const renderContactLineWithCanvas: ContactLineRenderer = async (text, options) => {
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(options.widthPt * SCALE);
  canvas.height = Math.round(options.heightPt * SCALE);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const maxLines = Math.max(1, Math.round(options.heightPt / options.lineHeightPt));
  ctx.direction = options.direction;
  ctx.textAlign = options.direction === "rtl" ? "right" : "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#000000";
  ctx.font = `${options.fontSizePt * SCALE}px ${FONT_STACK}`;

  const lines = wrapText(ctx, text, canvas.width, maxLines);
  if (lines.length === 0) return null;

  const x = options.direction === "rtl" ? canvas.width : 0;
  // Baseline of the first line sits ~0.9 em below the top of its line box.
  const firstBaseline =
    ((options.lineHeightPt - options.fontSizePt) / 2 + options.fontSizePt * 0.9) * SCALE;
  lines.forEach((line, index) => {
    ctx.fillText(line, x, firstBaseline + index * options.lineHeightPt * SCALE);
  });

  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return null;
  return { kind: "png", bytes: new Uint8Array(await blob.arrayBuffer()) };
};
