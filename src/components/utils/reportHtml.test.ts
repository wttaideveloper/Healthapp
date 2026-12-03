import test from "node:test";
import assert from "node:assert/strict";
import {
  buildReportDocument,
  buildReportHtml,
  formatReportDate,
  REPORT_FIT_STEPS,
  type ReportHtmlInput,
} from "./reportHtml.ts";

const labels: ReportHtmlInput["labels"] = {
  documentTitle: "Health Report", customizedFor: "Customized report for", date: "Date",
  gender: "Gender", age: "Age", height: "Height", weight: "Weight",
  bloodPressure: "Blood pressure", bloodGlucose: "Blood glucose", bmi: "BMI",
  yourHealthAge: "Your health age is", versus: "versus", yourActualAge: "your actual age is",
  currentAge: "Current age", healthAge: "Health age", potentialAge: "Potential health age",
  habitsParagraph: "Healthy habits support better health.", disclaimerTitle: "Medical disclaimer",
  disclaimerText: "This report does not replace advice from a qualified health professional.",
  recommendations: "Recommendations", sources: "Medical references", source: "Source",
  logoAlt: "Health Expo Resources",
};
const recommendation = (n: number) => ({
  title: `Recommendation ${n}`, description: `Complete description ${n}.`, sourceUrl: `https://example.org/${n}`,
});
const many = (count: number) => Array.from({ length: count }, (_, index) => recommendation(index + 1));
const base = (overrides: Partial<ReportHtmlInput> = {}): ReportHtmlInput => ({
  language: "en", direction: "ltr", paper: "A4", variant: "print", labels,
  person: { name: "Jane Doe", gender: "Female", age: "52", height: "5 ft 6 in", weight: "150 lb" },
  measurements: { bloodPressure: "120/80", bloodGlucose: "92 mg/dL", bmi: "24.2" },
  summary: { actualAge: "52", healthAge: "57", potentialAge: "46" },
  dateText: "December 2, 2026", recommendations: many(3),
  sources: [{ title: "WHO guidance", description: "Guidance", url: "https://www.who.int/news-room/a-long-address/" }],
  ...overrides,
});

const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;
const styleOf = (html: string) => /<style>([\s\S]*)<\/style>/.exec(html)![1];

/** Class names of the parent of every element, found by walking the (well formed) generated markup. */
const parentClasses = (html: string): Map<string, string[]> => {
  const found = new Map<string, string[]>();
  const stack: string[] = [];
  const body = html.slice(html.indexOf("<body>"));
  for (const match of body.matchAll(/<(\/?)([a-z0-9]+)([^>]*?)>/g)) {
    const [, closing, tag, attributes] = match;
    if (closing) { stack.pop(); continue; }
    const name = /class="([^"]*)"/.exec(attributes)?.[1] ?? tag;
    found.set(name, [...(found.get(name) ?? []), stack[stack.length - 1] ?? ""]);
    if (!["img", "br", "meta"].includes(tag)) stack.push(name);
  }
  return found;
};

test("the report keeps the banner, data panel and two-column recommendation design", () => {
  const html = buildReportHtml(base({ logoDataUrl: "data:image/png;base64,iVBORw0KGgo=" }));
  assert.match(html, /class="title-band"/);
  assert.match(html, /class="customized"/);
  assert.equal(count(html, /class="rec-column"/g), 2);
  assert.match(html, /data:image\/png;base64,iVBORw0KGgo=/);
  assert.match(html, /120\/80/);
  assert.match(html, /92 mg\/dL/);
  assert.match(html, /24\.2/);
});

test("disclaimer, sources and footer are full-width siblings of the recommendations, never inside a column", () => {
  const html = buildReportHtml(base({ recommendations: many(14) }));
  const parents = parentClasses(html);
  for (const section of ["header", "customized", "recommendations", "disclaimer", "sources", "footer"]) {
    assert.deepEqual(parents.get(section), ["sheet"], `${section} must be a direct child of the sheet`);
  }
  assert.deepEqual(parents.get("rec-column"), ["rec-columns", "rec-columns"]);
  assert.deepEqual(new Set(parents.get("recommendation")), new Set(["rec-column"]));
  const positions = ['class="rec-columns"', 'class="disclaimer"', 'class="sources"', 'class="footer"'].map((m) => html.indexOf(m));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
});

test("the layout cannot squeeze or overlap sections", () => {
  const css = styleOf(buildReportHtml(base()));
  // The original defect: a footer grid whose `auto` track took all the width and left the disclaimer 0pt.
  assert.doesNotMatch(css, /grid-template-columns:[^;}]*\)\s+auto/);
  assert.doesNotMatch(css, /position:\s*(absolute|fixed)/);
  assert.doesNotMatch(css, /overflow:\s*hidden|line-clamp|transform:/);
  // Sections keep their natural height; only empty spacers flex.
  assert.match(css, /\.sheet > \* \{ flex: 0 0 auto;/);
});

test("recommendations keep their order: down the first column, then down the second", () => {
  const html = buildReportHtml(base({ recommendations: many(7) }));
  const order = [...html.matchAll(/class="rec-title">Recommendation (\d+)</g)].map((m) => Number(m[1]));
  assert.deepEqual(order, [1, 2, 3, 4, 5, 6, 7]);
});

test("one recommendation uses a single column and none leaves out the empty section", () => {
  assert.equal(count(buildReportHtml(base({ recommendations: many(1) })), /class="rec-column"/g), 1);
  const none = buildReportHtml(base({ recommendations: [] }));
  assert.doesNotMatch(none, /class="recommendations"/);
  assert.match(none, /class="disclaimer"/);
});

test("both variants use explicit physical page dimensions and stay just under one page", () => {
  const a4 = styleOf(buildReportHtml(base({ paper: "A4" })));
  assert.match(a4, /@page \{ size: A4; margin: 0; \}/);
  assert.match(a4, /html, body \{ width: 595\.28pt; \}/);
  assert.match(a4, /\.sheet \{ width: 595\.28pt; min-height: 837pt;/);
  const letter = styleOf(buildReportHtml(base({ paper: "Letter" })));
  assert.match(letter, /@page \{ size: Letter; margin: 0; \}/);
  assert.match(letter, /\.sheet \{ width: 612pt; min-height: 788pt;/);
  // iOS / Android: no @page, and never wider than a page rounded to whole points.
  const native = styleOf(buildReportHtml(base({ paper: "A4", variant: "page" })));
  assert.doesNotMatch(native, /@page/);
  assert.match(native, /\.sheet \{ width: 595pt; min-height: 837pt;/);
});

test("screen preview rules exist only for browsers, only on screen, and switch off while measuring", () => {
  assert.doesNotMatch(styleOf(buildReportHtml(base({ variant: "page" }))), /@media/);
  const css = styleOf(buildReportHtml(base({ variant: "print" })));
  const screen = css.slice(css.indexOf("@media screen"));
  for (const query of css.match(/@media[^{]*/g) ?? []) assert.match(query, /^@media screen/);
  assert.match(screen, /max-width: 879px/);
  assert.match(screen, /max-width: 599px/);
  assert.match(screen, /\.rec-columns \{ flex-direction: column;/);
  for (const line of screen.split("\n")) {
    if (line.includes(".sheet {")) assert.match(line, /html:not\(\[data-measure\]\) \.sheet \{/);
  }
});

test("every fit candidate keeps all recommendations, sources and full text", () => {
  const document = buildReportDocument(base({ recommendations: many(14) }));
  const candidates = [document.html, ...document.denserHtml];
  const steps = candidates.map((html) => Number(/data-fit="(\d+)"/.exec(html)![1]));
  assert.equal(steps[steps.length - 1], REPORT_FIT_STEPS.length - 1);
  steps.forEach((step, index) => assert.equal(step, steps[0] + index));
  for (const html of candidates) {
    assert.equal(count(html, /class="recommendation"/g), 14);
    assert.match(html, /Complete description 14\./);
    assert.match(html, /href="https:\/\/example\.org\/14"/);
    assert.match(html, /WHO guidance/);
    assert.ok(html.includes(labels.disclaimerText));
  }
});

test("a short report starts at the roomiest size and the smallest size stays readable", () => {
  assert.match(buildReportDocument(base({ recommendations: many(2) })).html, /data-fit="0"/);
  const css = styleOf(buildReportHtml(base({ variant: "page", fitIndex: REPORT_FIT_STEPS.length - 1 })));
  const sizes = [...css.matchAll(/font-size: ([\d.]+)pt/g)].map((m) => Number(m[1]));
  assert.ok(Math.min(...sizes) >= 5.7, `smallest size ${Math.min(...sizes)}pt`);
});

test("sources print a readable address and keep the full link", () => {
  const html = buildReportHtml(base());
  assert.match(html, /href="https:\/\/www\.who\.int\/news-room\/a-long-address\/"/);
  assert.match(html, /class="source-url" dir="ltr">who\.int\/news-room\/a-long-address</);
});

test("user values and translated report content are escaped while the safe logo is retained", () => {
  const html = buildReportHtml(base({
    person: { name: '<script>alert(1)</script>', gender: "<b>x</b>", age: "52", height: "1", weight: "2" },
    recommendations: [{ ...recommendation(1), title: "<script>x</script>", description: "<b>copy</b>" }],
  }));
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;b&gt;copy&lt;\/b&gt;/);
});

test("RTL reports set language direction and keep Latin source URLs isolated", () => {
  const html = buildReportHtml(base({ language: "ur", direction: "rtl" }));
  assert.match(html, /<html lang="ur" dir="rtl"/);
  assert.match(html, /href="https:\/\/example\.org\/1" dir="ltr"/);
  assert.match(html, /<bdi>Jane Doe<\/bdi>/);
  assert.match(html, /Noto Nastaliq Urdu/);
});

test("every selectable language can build the report with the RTL direction applied", () => {
  const languages = ["en", "hi", "es", "ja", "fr", "zh", "ko", "ru", "pt", "de", "vi", "mg", "da", "ta", "bn", "id", "tr", "te", "pa", "ar", "fa", "ur", "he"];
  const rtl = new Set(["ar", "fa", "ur", "he"]);
  for (const language of languages) {
    const html = buildReportHtml(base({ language, direction: rtl.has(language) ? "rtl" : "ltr" }));
    assert.match(html, new RegExp(`<html lang="${language}" dir="${rtl.has(language) ? "rtl" : "ltr"}"`));
    assert.match(html, /Recommendations/);
  }
});

test("date formatting preserves calendar dates and localizes month names", () => {
  assert.equal(formatReportDate("2026-12-02", "en"), "December 2, 2026");
  assert.match(formatReportDate("2026-12-02", "de"), /2\. Dezember 2026/);
  assert.equal(formatReportDate("2026-12-02", "en", new Date(2027, 2, 9)), "December 2, 2026");
});
