/**
 * The printable Health Report document (HTML that is turned into a PDF).
 *
 * This is a DOCUMENT, not a copy of the mobile screen. The previous template put the whole report in a fixed
 * 350px-wide card, centred on a grey page: correct for a phone, but on a Letter or A4 page it left a narrow column with
 * wide empty margins on both sides. Here the report takes the width of the page, and the page itself (size, margins,
 * page numbers, where a page may break) is declared with CSS `@page`, so it does not depend on the screen, the window
 * size or the responsive styles of the app.
 *
 * Two variants, one document:
 *   "print"  Electron desktop (Windows / macOS) and browsers. Chromium prints it, so `@page` sets the paper and the
 *            margins on EVERY page and draws "page / pages" in the footer margin.
 *   "page"   iOS / Android (expo-print). Those engines do not honour `@page`, so the margin is ordinary body padding
 *            and there is no page number; the layout is the same and still uses the full page width.
 *
 * Pure: no imports, no platform code, no clock. Every string arrives already translated; user-entered values are
 * HTML-escaped here. Keep it that way so it can be tested on its own.
 */

export type ReportHtmlVariant = "print" | "page";
export type ReportPaper = "Letter" | "A4";

export type ReportHtmlLabels = {
  documentTitle: string;
  customizedFor: string;
  date: string;
  gender: string;
  age: string;
  height: string;
  weight: string;
  yourHealthAge: string;
  versus: string;
  yourActualAge: string;
  currentAge: string;
  healthAge: string;
  potentialAge: string;
  habitsParagraph: string;
  disclaimerTitle: string;
  disclaimerText: string;
  recommendations: string;
  sources: string;
  source: string;
  /** Alt text for the logo. */
  logoAlt: string;
};

export type ReportHtmlInput = {
  /** Two-letter language code, used for `lang` and for fonts. */
  language: string;
  direction: "ltr" | "rtl";
  variant?: ReportHtmlVariant;
  paper?: ReportPaper;
  /** `data:image/...;base64,...` of the brand logo. When absent (or not a safe image) a text wordmark is printed. */
  logoDataUrl?: string | null;
  labels: ReportHtmlLabels;
  person: { name: string; gender: string; age: string; height: string; weight: string };
  summary: { actualAge: string; healthAge: string; potentialAge: string };
  /** Display text of the report date, already formatted (see formatReportDate). */
  dateText?: string | null;
  recommendations: Array<{ title: string; description: string; sourceUrl: string }>;
  sources: Array<{ title: string; description: string; url: string }>;
};

const escapeHtml = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
// The desktop exporter refuses documents over 1 MB. A logo this size leaves ample room for the report text.
const MAX_LOGO_DATA_URL_LENGTH = 300_000;

const safeLogo = (value: string | null | undefined): string | null =>
  typeof value === "string" && value.length <= MAX_LOGO_DATA_URL_LENGTH && SAFE_IMAGE_DATA_URL.test(value)
    ? value
    : null;

const safeLanguage = (value: string): string => value.toLowerCase().replace(/[^a-z-]/g, "").slice(0, 8) || "en";

/**
 * "2026-12-02" -> "December 2, 2026" in the report's language. A saved report's date is a plain calendar date, so it
 * is read as local year/month/day (parsing it as UTC would show the day before in the Americas). Without a date, the
 * report is new: today.
 */
export function formatReportDate(
  value: string | null | undefined,
  language: string,
  now: Date = new Date()
): string {
  let date = now;
  if (typeof value === "string" && value.trim() !== "") {
    const calendar = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
    if (calendar) {
      date = new Date(Number(calendar[1]), Number(calendar[2]) - 1, Number(calendar[3]));
    } else {
      const parsed = new Date(value);
      if (Number.isNaN(parsed.getTime())) return value.trim();
      date = parsed;
    }
  }
  try {
    return date.toLocaleDateString(safeLanguage(language), { year: "numeric", month: "long", day: "numeric" });
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

const pageRules = (variant: ReportHtmlVariant, paper: ReportPaper): string =>
  variant === "print"
    ? `
    /* The page: paper, margins on every page, and "page / pages" in the bottom margin. Chromium honours all of it. */
    @page {
      size: ${paper};
      margin: 0.55in 0.6in 0.7in;
      @bottom-center {
        /* The leading U+200E (left-to-right mark) keeps the numbers in reading order in right-to-left reports too:
           without it the footer of page 1 of 2 reads "2 / 1". */
        content: "\\200E " counter(page) " / " counter(pages);
        font: 9pt Arial, Helvetica, sans-serif;
        color: #64748B;
      }
    }
    body { padding: 0; }`
    : `
    /* iOS / Android do not apply CSS page rules: the margin is plain padding around the document. */
    body { padding: 28px 30px; }`;

const css = (variant: ReportHtmlVariant, paper: ReportPaper): string => `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 10.5pt;
      line-height: 1.5;
      color: #1E293B;
      background: #FFFFFF;
    }
    ${pageRules(variant, paper)}
    .doc { width: 100%; }

    /* Header: brand on one side, document title and date on the other. */
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      padding-bottom: 10px;
      border-bottom: 2px solid #0B9FD5;
    }
    .logo { display: block; height: 42px; width: auto; }
    .wordmark { color: #284374; line-height: 1.1; }
    .wordmark span { display: block; font-size: 12pt; }
    .wordmark strong { display: block; font-size: 15pt; letter-spacing: 0.3px; }
    .doc-meta { text-align: end; }
    .doc-title { font-size: 17pt; font-weight: 700; color: #284374; line-height: 1.2; }
    .doc-date { margin-top: 3px; font-size: 9.5pt; color: #475569; }
    .doc-date .label { color: #64748B; margin-inline-end: 4px; }

    /* Who the report is for. */
    .person { margin-top: 14px; }
    .person-for { font-size: 9.5pt; color: #64748B; }
    .person-name { display: block; margin-top: 1px; font-size: 16pt; font-weight: 700; color: #0F172A; overflow-wrap: anywhere; }
    .facts {
      display: flex;
      margin-top: 8px;
      border: 1px solid #D9E2EC;
      border-radius: 6px;
    }
    .fact { flex: 1; padding: 7px 10px; text-align: center; min-width: 0; }
    .fact + .fact { border-inline-start: 1px solid #D9E2EC; }
    .fact .label { display: block; font-size: 8.5pt; color: #64748B; }
    /* plaintext: a value like "5 ft 6 in" keeps its own order inside a right-to-left report instead of becoming "ft 6 in 5". */
    .fact .value { display: block; margin-top: 1px; font-size: 11pt; font-weight: 700; color: #0F172A; overflow-wrap: anywhere; unicode-bidi: plaintext; }

    /* Health age summary. */
    .summary { margin-top: 16px; padding: 12px 14px; background: #FFF8E5; border: 1px solid #F3E2B3; border-radius: 6px; break-inside: avoid; page-break-inside: avoid; }
    .summary-line { text-align: center; font-size: 10.5pt; }
    .age-grid { display: flex; gap: 10px; margin-top: 10px; }
    .age-box { flex: 1; padding: 9px 6px; text-align: center; background: #EEF2F6; border-radius: 6px; min-width: 0; }
    .age-box:nth-child(2) { background: #DFF5E7; }
    .age-value { font-size: 22pt; font-weight: 700; line-height: 1.1; color: #0F172A; }
    .age-label { margin-top: 3px; font-size: 9pt; color: #475569; }

    .habits { margin-top: 14px; font-size: 10.5pt; line-height: 1.55; }

    .disclaimer {
      margin-top: 14px;
      padding: 8px 12px;
      font-size: 9pt;
      line-height: 1.45;
      color: #7A1F1F;
      background: #FFF5F5;
      border: 1px solid #F3C9C9;
      border-inline-start: 3px solid #B42318;
      border-radius: 4px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .disclaimer strong { display: block; margin-bottom: 2px; }

    /* Section headings stay with the content that follows them. */
    .section-title {
      margin: 18px 0 8px;
      padding-bottom: 4px;
      font-size: 12.5pt;
      color: #284374;
      border-bottom: 1px solid #D9E2EC;
      break-after: avoid;
      page-break-after: avoid;
    }

    /* A recommendation is never split across two pages. */
    .recommendation {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      margin-bottom: 8px;
      padding: 9px 12px;
      background: #F8FAFC;
      border: 1px solid #E5EBF2;
      border-radius: 6px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    /* The check mark is drawn, not typed, so it needs no font and always sits on the first line. */
    .check-icon {
      flex: none;
      position: relative;
      width: 18px;
      height: 18px;
      margin-top: 2px;
      background: #4CAF50;
      border-radius: 50%;
    }
    .check-icon::after {
      content: "";
      position: absolute;
      left: 6px;
      top: 3px;
      width: 4px;
      height: 8px;
      border: solid #FFFFFF;
      border-width: 0 2px 2px 0;
      transform: rotate(45deg);
    }
    html[dir="rtl"] .check-icon::after { left: auto; right: 6px; }
    .rec-text { flex: 1; min-width: 0; }
    .rec-title { font-size: 11pt; font-weight: 700; color: #0F172A; }
    .rec-body { margin-top: 2px; font-size: 10pt; line-height: 1.5; color: #334155; }
    .rec-source { margin-top: 4px; font-size: 8.5pt; color: #64748B; }
    .rec-source a, .source-url { color: #0B7FB0; unicode-bidi: isolate; overflow-wrap: anywhere; }

    .sources { margin-top: 4px; }
    .sources ul { padding-inline-start: 18px; }
    .sources li { margin-bottom: 7px; font-size: 9pt; line-height: 1.45; color: #194959; break-inside: avoid; page-break-inside: avoid; }
    .sources li strong { color: #0F172A; }

    /* Urdu is normally set in Nastaliq, which needs taller lines to avoid clipping. */
    html[lang="ur"] * { font-family: "Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Geeza Pro", Arial, sans-serif; }
    html[lang="ur"] body { line-height: 2; }
`;

export function buildReportHtml(input: ReportHtmlInput): string {
  const variant: ReportHtmlVariant = input.variant ?? "print";
  const paper: ReportPaper = input.paper === "A4" ? "A4" : "Letter";
  const { labels, person, summary } = input;
  const language = safeLanguage(input.language);
  const direction = input.direction === "rtl" ? "rtl" : "ltr";
  const logo = safeLogo(input.logoDataUrl);

  const brand = logo
    ? `<img class="logo" src="${logo}" alt="${escapeHtml(labels.logoAlt)}">`
    : `<div class="wordmark"><span>Health Expo</span><strong>RESOURCES</strong></div>`;

  const dateBlock = input.dateText
    ? `<div class="doc-date"><span class="label">${escapeHtml(labels.date)}:</span><span>${escapeHtml(input.dateText)}</span></div>`
    : "";

  const fact = (label: string, value: string) =>
    `<div class="fact"><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(value)}</span></div>`;

  const ageBox = (value: string, label: string) =>
    `<div class="age-box"><div class="age-value">${escapeHtml(value)}</div><div class="age-label">${escapeHtml(label)}</div></div>`;

  // Translated text (titles, descriptions, headings) is trusted copy and is inserted as written, exactly as before;
  // anything the person typed or measured is escaped.
  const recommendations = input.recommendations
    .map(
      (rec) => `
      <div class="recommendation">
        <div class="check-icon"></div>
        <div class="rec-text">
          <div class="rec-title">${rec.title}</div>
          <div class="rec-body">${rec.description}</div>
          <div class="rec-source">${escapeHtml(labels.source)}: <a href="${escapeHtml(rec.sourceUrl)}" dir="ltr">${escapeHtml(rec.sourceUrl)}</a></div>
        </div>
      </div>`
    )
    .join("");

  const sources = input.sources
    .map(
      (source) => `
        <li>
          <strong>${escapeHtml(source.title)}</strong><br>
          ${escapeHtml(source.description)}<br>
          <a class="source-url" href="${escapeHtml(source.url)}" dir="ltr">${escapeHtml(source.url)}</a>
        </li>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="${language}" dir="${direction}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(labels.documentTitle)}</title>
  <style>${css(variant, paper)}</style>
</head>
<body>
  <div class="doc">
    <header class="doc-header">
      <div class="brand">${brand}</div>
      <div class="doc-meta">
        <div class="doc-title">${escapeHtml(labels.documentTitle)}</div>
        ${dateBlock}
      </div>
    </header>

    <section class="person">
      <div class="person-for">${labels.customizedFor}</div>
      <strong class="person-name">${escapeHtml(person.name)}</strong>
      <div class="facts">
        ${fact(labels.gender, person.gender)}
        ${fact(labels.age, person.age)}
        ${fact(labels.height, person.height)}
        ${fact(labels.weight, person.weight)}
      </div>
    </section>

    <section class="summary">
      <p class="summary-line">${labels.yourHealthAge} <strong>${escapeHtml(summary.healthAge)}</strong> ${labels.versus} ${labels.yourActualAge} <strong>${escapeHtml(summary.actualAge)}</strong></p>
      <div class="age-grid">
        ${ageBox(summary.actualAge, labels.currentAge)}
        ${ageBox(summary.healthAge, labels.healthAge)}
        ${ageBox(summary.potentialAge, labels.potentialAge)}
      </div>
    </section>

    <p class="habits">${labels.habitsParagraph}</p>

    <div class="disclaimer">
      <strong>${labels.disclaimerTitle}</strong>
      <p>${labels.disclaimerText}</p>
    </div>

    <section class="recommendations">
      <h2 class="section-title">${labels.recommendations}</h2>
      ${recommendations}
    </section>

    <section class="sources">
      <h2 class="section-title">${labels.sources}</h2>
      <ul>${sources}</ul>
    </section>
  </div>
</body>
</html>
`;
}
