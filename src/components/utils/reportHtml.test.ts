// Run with: node --test src/components/utils/reportHtml.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { buildReportHtml, formatReportDate, type ReportHtmlInput } from "./reportHtml.ts";

const labels: ReportHtmlInput["labels"] = {
  documentTitle: "Health Report",
  customizedFor: "Customized Report for :",
  date: "Date",
  gender: "Gender",
  age: "Age",
  height: "Height",
  weight: "Weight",
  yourHealthAge: "Your health age is",
  versus: "vs",
  yourActualAge: "your actual age is",
  currentAge: "Current Age",
  healthAge: "Health Age",
  potentialAge: "Potential Age",
  habitsParagraph: "Healthy habits matter.",
  disclaimerTitle: "Medical disclaimer",
  disclaimerText: "Not medical advice.",
  recommendations: "Recommendations",
  sources: "Medical sources",
  source: "Source",
  logoAlt: "Health Expo Resources",
};

const recommendation = (n: number) => ({
  title: `Recommendation ${n}`,
  description: `Description ${n} `.repeat(12),
  sourceUrl: `https://example.org/source/${n}`,
});

const base = (overrides: Partial<ReportHtmlInput> = {}): ReportHtmlInput => ({
  language: "en",
  direction: "ltr",
  labels,
  person: { name: "Jane Doe", gender: "Female", age: "52", height: "5'6\"", weight: "150 lb" },
  summary: { actualAge: "52", healthAge: "57", potentialAge: "46" },
  dateText: "December 2, 2026",
  recommendations: [1, 2, 3].map(recommendation),
  sources: [{ title: "WHO", description: "Guidance", url: "https://who.int/x" }],
  ...overrides,
});

const PNG = "data:image/png;base64,iVBORw0KGgo=";

test("the report is NOT a fixed-width mobile card: it takes the width of the page", () => {
  const html = buildReportHtml(base());
  assert.doesNotMatch(html, /350px/, "the old 350px card is gone");
  assert.doesNotMatch(html, /body\s*\{[^}]*justify-content:\s*center/, "the body no longer centres a narrow column");
  assert.doesNotMatch(html, /transform:\s*scale|zoom:/, "nothing is shrunk to fit");
  assert.doesNotMatch(html, /#f5f7fa/i, "no grey screen background around the page");
  assert.match(html, /\.doc\s*\{\s*width:\s*100%/);
  // Nothing in the document carries a pixel width wider than a logo or an icon.
  const widths = [...html.matchAll(/(?<![-a-z])width:\s*(\d+)px/g)].map((m) => Number(m[1]));
  assert.ok(widths.every((w) => w <= 20), `only small fixed widths remain, found ${widths.join(", ")}`);
});

test("print variant declares the paper, a margin on every page, and page numbers", () => {
  const html = buildReportHtml(base());
  assert.match(html, /@page\s*\{[^}]*size:\s*Letter/s);
  assert.match(html, /margin:\s*0\.55in 0\.6in 0\.7in/);
  assert.match(html, /@bottom-center\s*\{[^}]*content:\s*"\\200E " counter\(page\) " \/ " counter\(pages\)/s);
});

test("A4 and US Letter are both supported, and anything else falls back to Letter", () => {
  assert.match(buildReportHtml(base({ paper: "A4" })), /size:\s*A4/);
  assert.match(buildReportHtml(base({ paper: "Letter" })), /size:\s*Letter/);
  assert.match(buildReportHtml(base({ paper: "Legal" as never })), /size:\s*Letter/);
});

test("page variant (iOS/Android) uses padding instead of @page and has no page-number rule", () => {
  const html = buildReportHtml(base({ variant: "page" }));
  assert.doesNotMatch(html, /@page/);
  assert.doesNotMatch(html, /counter\(page\)/);
  assert.match(html, /body\s*\{\s*padding:\s*28px 30px/);
  // Same document, same full-width layout.
  assert.match(html, /\.doc\s*\{\s*width:\s*100%/);
  assert.doesNotMatch(html, /350px/);
});

test("pages break cleanly: recommendations and the disclaimer are never split, headings stay with their content", () => {
  const html = buildReportHtml(base());
  assert.match(html, /\.recommendation\s*\{[^}]*break-inside:\s*avoid/s);
  assert.match(html, /\.recommendation\s*\{[^}]*page-break-inside:\s*avoid/s);
  assert.match(html, /\.disclaimer\s*\{[^}]*break-inside:\s*avoid/s);
  assert.match(html, /\.section-title\s*\{[^}]*break-after:\s*avoid/s);
  assert.match(html, /\.sources li\s*\{[^}]*break-inside:\s*avoid/s);
});

test("the header carries the brand, the title, the date, the person and the four facts", () => {
  const html = buildReportHtml(base({ logoDataUrl: PNG }));
  assert.match(html, /<img class="logo" src="data:image\/png;base64,iVBORw0KGgo=" alt="Health Expo Resources">/);
  assert.match(html, /doc-title">Health Report</);
  assert.match(html, /Date:<\/span><span>December 2, 2026</);
  assert.match(html, /Customized Report for :/);
  assert.match(html, /person-name">Jane Doe</);
  for (const label of ["Gender", "Age", "Height", "Weight"]) assert.match(html, new RegExp(`class="label">${label}<`));
  assert.equal((html.match(/class="fact"/g) ?? []).length, 4);
});

test("the three ages are presented in a balanced summary: actual, health, potential", () => {
  const html = buildReportHtml(base());
  const boxes = [...html.matchAll(/age-value">([^<]*)<\/div><div class="age-label">([^<]*)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(boxes, [
    ["52", "Current Age"],
    ["57", "Health Age"],
    ["46", "Potential Age"],
  ]);
  assert.match(html, /Your health age is <strong>57<\/strong> vs your actual age is <strong>52<\/strong>/);
});

test("every recommendation and source is rendered, with an aligned drawn check mark", () => {
  const html = buildReportHtml(base({ recommendations: [1, 2, 3, 4, 5].map(recommendation) }));
  assert.equal((html.match(/class="recommendation"/g) ?? []).length, 5);
  assert.equal((html.match(/class="check-icon"/g) ?? []).length, 5);
  assert.doesNotMatch(html, /✔/, "the check is CSS, not a glyph that needs a font");
  assert.match(html, /Source: <a href="https:\/\/example\.org\/source\/5" dir="ltr">/);
  assert.match(html, /<strong>WHO<\/strong>/);
});

test("anything the person typed is escaped; a hostile value cannot add markup", () => {
  const html = buildReportHtml(
    base({ person: { name: '<script>alert(1)</script>"', gender: "<b>x</b>", age: "1", height: "2", weight: "3" } })
  );
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;&quot;/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
});

test("URLs are escaped inside attributes", () => {
  const html = buildReportHtml(
    base({ sources: [{ title: "T", description: "D", url: 'https://x.org/?a=1&b="2"' }] })
  );
  assert.match(html, /href="https:\/\/x\.org\/\?a=1&amp;b=&quot;2&quot;"/);
});

test("only a real image data URL becomes the logo; anything else prints the text wordmark instead", () => {
  const unsafe = ['javascript:alert(1)', "https://evil.example/logo.png", 'data:text/html;base64,PHA+', 'data:image/svg+xml;base64,PHN2Zz4=', PNG.replace("png", 'png"onerror="x'), "", null, undefined];
  for (const logoDataUrl of unsafe) {
    const html = buildReportHtml(base({ logoDataUrl: logoDataUrl as never }));
    assert.doesNotMatch(html, /<img/, String(logoDataUrl));
    assert.match(html, /class="wordmark"/);
  }
  assert.match(buildReportHtml(base({ logoDataUrl: "data:image/jpeg;base64,/9j/4AAQ" })), /<img class="logo"/);
});

test("right-to-left reports flip with logical properties, not physical left/right", () => {
  const html = buildReportHtml(base({ language: "ar", direction: "rtl" }));
  assert.match(html, /<html lang="ar" dir="rtl">/);
  const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
  assert.doesNotMatch(style.replace(/html\[dir="rtl"\][^\n]*\n/g, ""), /(margin|padding|border)-(left|right)\s*:/);
  assert.match(style, /margin-inline-end/);
  assert.match(style, /border-inline-start/);
  // The check mark's mirror is explicit.
  assert.match(style, /html\[dir="rtl"\] \.check-icon::after/);
  // Measurements keep their own order in a right-to-left report ("5 ft 6 in", not "ft 6 in 5").
  assert.match(style, /\.fact \.value\s*\{[^}]*unicode-bidi:\s*plaintext/);
  // The page number reads "1 / 2" in every direction (a left-to-right mark leads it).
  assert.match(buildReportHtml(base({ language: "ar", direction: "rtl" })), /content:\s*"\\200E " counter\(page\) " \/ " counter\(pages\)/);
});

test("language codes are sanitised and the Urdu font rule is kept", () => {
  assert.match(buildReportHtml(base({ language: 'en"><script>' })), /<html lang="enscript" dir="ltr">/);
  assert.match(buildReportHtml(base({ language: "ur" })), /html\[lang="ur"\] \*/);
});

test("the document stays far under the desktop exporter's 1 MB limit even with a logo and a long report", () => {
  const logo = "data:image/png;base64," + "A".repeat(63_000);
  const html = buildReportHtml(
    base({
      logoDataUrl: logo,
      recommendations: Array.from({ length: 16 }, (_, i) => recommendation(i + 1)),
      sources: Array.from({ length: 12 }, (_, i) => ({ title: `S${i}`, description: "d ".repeat(40), url: `https://example.org/${i}` })),
    })
  );
  assert.ok(html.length < 400_000, `size ${html.length}`);
  // An oversized "logo" is dropped rather than risking the export.
  const huge = buildReportHtml(base({ logoDataUrl: "data:image/png;base64," + "A".repeat(400_000) }));
  assert.doesNotMatch(huge, /<img/);
  assert.ok(huge.length < 100_000);
});

test("formatReportDate: a saved calendar date is shown as that day, in the report's language", () => {
  assert.equal(formatReportDate("2026-12-02", "en"), "December 2, 2026");
  assert.equal(formatReportDate("2026-01-01", "en"), "January 1, 2026", "no UTC shift to the day before");
  assert.equal(formatReportDate("2026-12-02T23:59:00.000Z", "en"), "December 2, 2026");
  assert.match(formatReportDate("2026-12-02", "de"), /2\. Dezember 2026/);
});

test("formatReportDate: no date means a new report (today); unreadable text is kept; a bad language never throws", () => {
  const now = new Date(2027, 2, 9, 10, 0, 0);
  assert.equal(formatReportDate(undefined, "en", now), "March 9, 2027");
  assert.equal(formatReportDate("", "en", now), "March 9, 2027");
  assert.equal(formatReportDate("sometime in spring", "en", now), "sometime in spring");
  assert.doesNotThrow(() => formatReportDate("2026-12-02", "!!", now));
  assert.doesNotThrow(() => formatReportDate("2026-12-02", "zzzzzzzzzz", now));
});

test("no date line is printed when there is no date text", () => {
  assert.doesNotMatch(buildReportHtml(base({ dateText: null })), /class="doc-date"/);
});
