import { PDFDocument, PDFPage, StandardFonts, rgb } from "pdf-lib";

// Shared by the native (PrintScreen.tsx) and web (PrintScreen.web.tsx) printable-form
// flows so branding behaves identically. Only imports pdf-lib, so it is unit-testable
// under `node --test`.
//
// Layout constants match the previous native implementation: logo 30x30 at the bottom
// left, contact line starting at x = 70 on the first page.

export type PdfSource = string | Uint8Array | ArrayBuffer; // string = base64

export type BrandingInput = {
  /** PNG or JPG, as base64 or raw bytes. Omit/null to skip the logo. */
  logo?: PdfSource | null;
  address?: string | null;
  phoneNumber?: string | null;
};

export type BrandingResult = {
  bytes: Uint8Array;
  /** A logo was supplied but could not be embedded (not a valid PNG/JPG). */
  logoFailed: boolean;
  /**
   * Some contact characters could not be drawn and were dropped. Only happens when the text
   * needs characters the built-in font lacks AND no contact-line renderer was supplied (or it
   * failed); with a working renderer, any script is drawn and this stays false.
   */
  contactCharsDropped: boolean;
};

/**
 * A rendered line of contact text, ready to be placed on the page. The renderer is supplied
 * by the platform (it needs a real text engine, which pdf-lib's built-in Helvetica is not):
 *  - "png": raster image (web/Electron canvas)
 *  - "pdf": single-page vector PDF (native, via expo-print)
 */
export type ContactOverlay = {
  kind: "png" | "pdf";
  bytes: Uint8Array;
};

export type ContactLineRenderOptions = {
  /** Width of the area the text may use, in PDF points. */
  widthPt: number;
  /** Height of that area (two lines), in PDF points. */
  heightPt: number;
  fontSizePt: number;
  lineHeightPt: number;
  /** Base direction detected from the text itself. */
  direction: "ltr" | "rtl";
};

/** Renders `text` with the platform's own fonts, shaping and bidi. Return null when unable. */
export type ContactLineRenderer = (
  text: string,
  options: ContactLineRenderOptions
) => Promise<ContactOverlay | null>;

export type BrandingOptions = {
  /**
   * Used only when the contact text contains characters Helvetica cannot encode (for example
   * Turkish ş/ğ/İ, or any Arabic, Hebrew, Indic or CJK text). Without it those characters are
   * dropped, as before.
   */
  renderContactLine?: ContactLineRenderer;
};

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
// A character that starts a left-to-right run: Latin, Greek, Cyrillic, Indic, SE Asian, CJK, ...
const LTR_LETTER = /[A-Za-zÀ-ɏͰ-֏ऀ-῿぀-퟿]/;

/**
 * Base direction of a string = direction of its first strongly-directional character
 * (the usual "auto" rule), defaulting to left-to-right.
 */
export const detectTextDirection = (text: string): "ltr" | "rtl" => {
  for (const ch of text) {
    if (RTL_CHAR.test(ch)) return "rtl";
    if (LTR_LETTER.test(ch)) return "ltr";
  }
  return "ltr";
};

const isPng = (src: PdfSource): boolean => {
  if (typeof src === "string") return src.startsWith("iVBORw0KGgo");
  const b = src instanceof Uint8Array ? src : new Uint8Array(src);
  return b.length > 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
};

const isJpg = (src: PdfSource): boolean => {
  if (typeof src === "string") return src.startsWith("/9j/");
  const b = src instanceof Uint8Array ? src : new Uint8Array(src);
  return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
};

/**
 * Strip a `data:<mime>;base64,` prefix, returning bare base64. Returns the input
 * unchanged when it has no data-URL prefix.
 */
export const stripDataUrlPrefix = (value: string): string => {
  const match = /^data:[^;,]+;base64,/i.exec(value);
  return match ? value.slice(match[0].length) : value;
};

// Geometry of the contact line on the first page (same as the original drawText call).
const CONTACT_X = 70;
const CONTACT_WIDTH = 430;
const CONTACT_FONT_SIZE = 10;
const CONTACT_LINE_HEIGHT = 12;
const CONTACT_MAX_LINES = 2;

/** Draws the contact line through the platform renderer. Returns false if it could not. */
const drawContactOverlay = async (
  pdfDoc: PDFDocument,
  page: PDFPage,
  text: string,
  render: ContactLineRenderer
): Promise<boolean> => {
  try {
    const heightPt = CONTACT_LINE_HEIGHT * CONTACT_MAX_LINES;
    const overlay = await render(text, {
      widthPt: CONTACT_WIDTH,
      heightPt,
      fontSizePt: CONTACT_FONT_SIZE,
      lineHeightPt: CONTACT_LINE_HEIGHT,
      direction: detectTextDirection(text),
    });
    if (!overlay || !overlay.bytes || overlay.bytes.length === 0) return false;

    // The first line's baseline lands at about y = 15, like the Helvetica version.
    const box = { x: CONTACT_X, y: 1, width: CONTACT_WIDTH, height: heightPt };
    if (overlay.kind === "png") {
      page.drawImage(await pdfDoc.embedPng(overlay.bytes), box);
    } else {
      const [embedded] = await pdfDoc.embedPdf(overlay.bytes, [0]);
      page.drawPage(embedded, box);
    }
    return true;
  } catch (error) {
    console.warn("Contact-line renderer failed, falling back to the built-in font:", error);
    return false;
  }
};

export const brandTemplatePdf = async (
  template: PdfSource,
  branding: BrandingInput,
  options: BrandingOptions = {}
): Promise<BrandingResult> => {
  const pdfDoc = await PDFDocument.load(template as any);
  const firstPage = pdfDoc.getPages()[0];
  if (!firstPage) {
    throw new Error("The PDF template has no pages.");
  }

  let logoFailed = false;
  if (branding.logo) {
    try {
      const logo = branding.logo;
      let image;
      if (isPng(logo)) {
        image = await pdfDoc.embedPng(logo as any);
      } else if (isJpg(logo)) {
        image = await pdfDoc.embedJpg(logo as any);
      } else {
        throw new Error("Unsupported logo format (PNG or JPG required).");
      }
      firstPage.drawImage(image, { x: 5, y: 0, width: 30, height: 30 });
    } catch (error) {
      console.warn("Failed to embed logo:", error);
      logoFailed = true;
    }
  }

  const rawLine = [branding.address, branding.phoneNumber]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("  |  ");

  let contactCharsDropped = false;
  if (rawLine) {
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    let line = "";
    for (const ch of rawLine) {
      try {
        font.widthOfTextAtSize(ch, 10);
        line += ch;
      } catch {
        contactCharsDropped = true;
      }
    }
    line = line.trim();

    // Text Helvetica cannot encode (Turkish ş/ğ/İ, Arabic, Hebrew, Indic, CJK, ...): let the
    // platform render it with real fonts instead of dropping characters.
    let drawnByRenderer = false;
    if (contactCharsDropped && options.renderContactLine) {
      drawnByRenderer = await drawContactOverlay(
        pdfDoc,
        firstPage,
        rawLine,
        options.renderContactLine
      );
      if (drawnByRenderer) contactCharsDropped = false;
    }

    if (line && !drawnByRenderer) {
      firstPage.drawText(line, {
        x: 70,
        y: 15,
        size: 10,
        font,
        color: rgb(0, 0, 0),
        maxWidth: 430,
        lineHeight: 12,
      });
    }
  }

  const bytes = await pdfDoc.save();
  return { bytes, logoFailed, contactCharsDropped };
};
