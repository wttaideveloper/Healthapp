import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { reportHtmlCandidates, validateReportPdfBytes } from "./reportPdfShared.ts";

const makePdf = async (paper: "A4" | "Letter", count = 1): Promise<Uint8Array> => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const size = paper === "A4" ? [595.28, 841.89] : [612, 792];
  for (let index = 0; index < count; index += 1) {
    const page = pdf.addPage(size as [number, number]);
    for (let row = 0; row < 40; row += 1) {
      page.drawText(`A complete report line ${row}`, { x: 24, y: 24 + row * 14, font, size: 12 });
    }
  }
  return pdf.save();
};

test("validates one A4 page and one Letter page", async () => {
  await validateReportPdfBytes(await makePdf("A4"), "A4");
  await validateReportPdfBytes(await makePdf("Letter"), "Letter");
});

test("rejects multi-page PDFs and paper-size mismatches", async () => {
  // "page-overflow" is what tells the exporters to try the next smaller version of the report.
  await assert.rejects(validateReportPdfBytes(await makePdf("A4", 2), "A4"), { code: "page-overflow", message: /one page/ });
  await assert.rejects(validateReportPdfBytes(await makePdf("Letter"), "A4"), /page size/);
});

test("rejects invalid or incomplete PDF bytes", async () => {
  await assert.rejects(validateReportPdfBytes(new Uint8Array(32), "Letter"), /empty or incomplete/);
  const invalid = new Uint8Array(1100);
  invalid.set(new TextEncoder().encode("%PDF-1.7"));
  await assert.rejects(validateReportPdfBytes(invalid, "Letter"), /page tree could not be read/);
});

test("export candidates are the report followed by its denser versions", () => {
  const input = { html: "a", denserHtml: ["b", " ", "c"], fileName: "r.pdf", title: "r", paper: "A4" as const };
  assert.deepEqual(reportHtmlCandidates(input), ["a", "b", "c"]);
  assert.deepEqual(reportHtmlCandidates({ ...input, denserHtml: undefined }), ["a"]);
});
