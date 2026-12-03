const test = require("node:test");
const assert = require("node:assert/strict");
const { PDFDocument, StandardFonts } = require("pdf-lib");
const { assertReportPdf } = require("./reportPdf.cjs");

async function samplePdf(paper, pageCount = 1) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const size = paper === "A4" ? [595.28, 841.89] : [612, 792];
  for (let index = 0; index < pageCount; index += 1) {
    const page = pdf.addPage(size);
    for (let row = 0; row < 40; row += 1) {
      page.drawText(`Report page ${index + 1}, line ${row}`, { x: 24, y: 24 + row * 14, font, size: 12 });
    }
  }
  return Buffer.from(await pdf.save());
}

test("Electron validator accepts exact one-page A4 and Letter PDFs", async () => {
  await assertReportPdf(await samplePdf("A4"), "A4");
  await assertReportPdf(await samplePdf("Letter"), "Letter");
});

test("Electron validator rejects multiple pages and wrong dimensions", async () => {
  await assert.rejects(assertReportPdf(await samplePdf("A4", 2), "A4"), { code: "page-overflow", message: /one page/ });
  await assert.rejects(assertReportPdf(await samplePdf("Letter"), "A4"), /page size/);
});
