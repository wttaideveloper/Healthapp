/**
 * Self-contained, print-first one-page HealthAge assessment report.
 *
 * Layout contract (keep it this way):
 *   .sheet is a single column of sections, each at its natural height:
 *     header, intro, personal data, recommendations (two column containers), disclaimer, sources, footer.
 *   The disclaimer, the sources and the footer are siblings of the recommendations section, never inside a column, so
 *   they always get the full report width. Nothing is absolutely positioned and no section may be shrunk below its
 *   content, so sections cannot overlap. Content that is too tall makes the sheet taller, which produces a second page,
 *   which the exporters detect.
 *
 * Fitting on one page: HTML cannot shrink text to fit, the exporters run with JavaScript off or without it, and every
 * OS has different fonts. So the report is built at several type sizes (REPORT_FIT_STEPS, roomiest first) and the
 * exporter keeps the first one its own PDF engine puts on exactly one page. Nothing is hidden, clipped or dropped.
 *
 * Pure: no imports, no platform code, no clock. Every string arrives already translated and is HTML-escaped here.
 */

/**
 * "print"  Electron desktop and browsers. Declares the paper with `@page`, and carries the on-screen (preview) rules.
 * "page"   iOS / Android print engines. They ignore `@page`, and get no screen rules at all, so a phone-sized web view
 *          can never switch the PDF to the phone layout.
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
  bloodPressure: string;
  bloodGlucose: string;
  bmi: string;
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
  logoAlt: string;
};

export type ReportHtmlInput = {
  language: string;
  direction: "ltr" | "rtl";
  variant?: ReportHtmlVariant;
  paper: ReportPaper;
  logoDataUrl?: string | null;
  labels: ReportHtmlLabels;
  person: { name: string; gender: string; age: string; height: string; weight: string };
  measurements: {
    bloodPressure: string;
    bloodGlucose: string;
    bmi: string;
    glucoseReadings?: Array<{ label: string; value: string }>;
  };
  summary: { actualAge: string; healthAge: string; potentialAge: string };
  dateText?: string | null;
  recommendations: Array<{ title: string; description: string; sourceUrl: string }>;
  sources: Array<{ title: string; description: string; url: string }>;
  /** Index into REPORT_FIT_STEPS. Left out: an estimate based on the amount of text. */
  fitIndex?: number;
};

export const PAPER_DIMENSIONS_PT: Record<ReportPaper, { width: number; height: number }> = {
  A4: { width: 595.28, height: 841.89 },
  Letter: { width: 612, height: 792 },
};

export type ReportFitStep = {
  /** Type size multiplier (readability floors in typeFor still apply). */
  scale: number;
  /** The per-recommendation source follows the description instead of taking its own line. */
  inlineSource: boolean;
};

/** Roomiest first. Short reports use the large ones so the page is not mostly blank. */
export const REPORT_FIT_STEPS: readonly ReportFitStep[] = [
  { scale: 1.55, inlineSource: false },
  { scale: 1.43, inlineSource: false },
  { scale: 1.32, inlineSource: false },
  { scale: 1.2, inlineSource: false },
  { scale: 1.1, inlineSource: false },
  { scale: 1, inlineSource: false },
  // Giving up the source's own line saves more room than a smaller size would, so it comes before shrinking further.
  { scale: 1, inlineSource: true },
  { scale: 0.93, inlineSource: true },
  { scale: 0.87, inlineSource: true },
  { scale: 0.82, inlineSource: true },
];

const PAGE_PADDING = { top: 20, side: 25, bottom: 18 };
const COLUMN_GAP = 14;
// The sheet's minimum height stays this far under the paper height. Page heights are rounded differently by each print
// engine (Android uses whole points), and an exactly page-sized box can spill a blank second page.
const SHEET_HEIGHT_SLACK = 4;

const escapeHtml = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const SAFE_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_LOGO_DATA_URL_LENGTH = 300_000;
const safeLogo = (value: string | null | undefined): string | null =>
  typeof value === "string" && value.length <= MAX_LOGO_DATA_URL_LENGTH && SAFE_IMAGE_DATA_URL.test(value)
    ? value
    : null;
const safeLanguage = (value: string): string => value.toLowerCase().replace(/[^a-z-]/g, "").slice(0, 8) || "en";

export function formatReportDate(value: string | null | undefined, language: string, now: Date = new Date()): string {
  let date = now;
  if (typeof value === "string" && value.trim() !== "") {
    const calendar = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
    if (calendar) date = new Date(Number(calendar[1]), Number(calendar[2]) - 1, Number(calendar[3]));
    else {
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

/* ------------------------------------------------------------------ *
 * Script differences
 * ------------------------------------------------------------------ */

type Script = {
  /** Fonts that ship with iOS / macOS, Android and Windows. The report cannot embed font files. */
  fonts: string;
  /** Line height multiplier: stacked marks and Nastaliq need more room than Latin. */
  leading: number;
  /** Average character width in em. Only used to estimate sizes, never for layout. */
  charWidth: number;
};

const LATIN: Script = { fonts: 'Arial, Helvetica, "Noto Sans", sans-serif', leading: 1, charWidth: 0.49 };
const indic = (android: string, apple: string, charWidth: number, leading = 1.1): Script => ({
  fonts: `"${android}", "${apple}", "Nirmala UI", Arial, sans-serif`,
  leading,
  charWidth,
});

const SCRIPTS: Record<string, Script> = {
  ru: { ...LATIN, charWidth: 0.54 },
  vi: { ...LATIN, leading: 1.05 },
  hi: indic("Noto Sans Devanagari", "Kohinoor Devanagari", 0.52),
  bn: indic("Noto Sans Bengali", "Kohinoor Bangla", 0.52),
  ta: indic("Noto Sans Tamil", "Tamil Sangam MN", 0.68),
  te: indic("Noto Sans Telugu", "Kohinoor Telugu", 0.62, 1.14),
  pa: indic("Noto Sans Gurmukhi", "Gurmukhi MN", 0.52),
  ja: {
    fonts: '"Noto Sans JP", "Noto Sans CJK JP", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic UI", Meiryo, "Yu Gothic", sans-serif',
    leading: 1.12,
    charWidth: 0.98,
  },
  zh: { fonts: '"Noto Sans SC", "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif', leading: 1.12, charWidth: 1 },
  ko: { fonts: '"Noto Sans KR", "Noto Sans CJK KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', leading: 1.1, charWidth: 0.8 },
  ar: { fonts: '"Noto Naskh Arabic", "Noto Sans Arabic", "Geeza Pro", "Segoe UI", Arial, sans-serif', leading: 1.14, charWidth: 0.43 },
  fa: { fonts: '"Noto Naskh Arabic", "Noto Sans Arabic", "Geeza Pro", "Segoe UI", Arial, sans-serif', leading: 1.14, charWidth: 0.45 },
  ur: {
    fonts: '"Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Noto Naskh Arabic", "Geeza Pro", "Segoe UI", Arial, sans-serif',
    leading: 1.42,
    charWidth: 0.43,
  },
  he: { fonts: '"Noto Sans Hebrew", "Arial Hebrew", Arial, "Segoe UI", sans-serif', leading: 1.02, charWidth: 0.47 },
};

const scriptFor = (language: string): Script => SCRIPTS[language.split("-")[0]] ?? LATIN;

/* ------------------------------------------------------------------ *
 * Type sizes and size estimates
 * ------------------------------------------------------------------ */

/** Sizes in points for one fit step. The lower bounds are the readability floor and are never undercut. */
const typeFor = ({ scale, inlineSource }: ReportFitStep) => {
  const size = (base: number, min: number, max = 99) => Math.min(max, Math.max(min, base * scale));
  return {
    title: size(15, 13, 19),
    date: size(7.2, 6.6, 9.2),
    intro: size(7.6, 6.7, 11),
    caption: size(8.2, 7.4, 12),
    name: size(10.5, 9.4, 15),
    fact: size(7.1, 6.5, 9.5),
    ageLabel: size(7.4, 6.7, 10.5),
    ageValue: size(11, 9.6, 16),
    heading: size(10.5, 9.4, 15),
    recTitle: size(7.9, 6.7),
    recText: size(7.4, 6.4),
    recSource: size(6.3, 5.7),
    disclaimer: size(7.4, 6.7, 10.5),
    sources: size(6.2, 5.7, 9),
    footer: size(6.2, 5.8, 8.4),
    /** Multiplier for the vertical gaps. */
    space: Math.min(1.55, Math.max(0.72, scale)),
    inlineSource,
  };
};
type Type = ReturnType<typeof typeFor>;

const lineCount = (text: string, size: number, width: number, script: Script): number =>
  Math.max(1, Math.ceil((text.length * script.charWidth * size) / width));

const cardHeight = (
  rec: ReportHtmlInput["recommendations"][number],
  type: Type,
  columnWidth: number,
  script: Script
): number => {
  const width = columnWidth - 11;
  const title = lineCount(rec.title, type.recTitle, width, script) * type.recTitle * 1.18;
  const sourceSpace = type.inlineSource ? "x".repeat(22) : "";
  const text = lineCount(rec.description + sourceSpace, type.recText, width, script) * type.recText * 1.24;
  const source = type.inlineSource ? 0 : type.recSource * 1.2 + 1;
  return (title + text + source) * script.leading + 1;
};

/** Left column takes the first recommendations, right column the rest: reading order survives the one-column layout. */
const splitIndex = (heights: number[], gap: number): number => {
  if (heights.length < 2) return heights.length;
  const total = heights.reduce((sum, h) => sum + h + gap, 0);
  let best = 1;
  let bestScore = Number.POSITIVE_INFINITY;
  let left = 0;
  for (let index = 1; index < heights.length; index += 1) {
    left += heights[index - 1] + gap;
    // Shortest tallest column, leaning towards a longer first column: that is how a page is read.
    const right = total - left;
    const score = right > left ? right * 1.08 : left;
    if (score < bestScore - 0.01) {
      best = index;
      bestScore = score;
    }
  }
  return best;
};

const columnWidthFor = (paper: ReportPaper): number =>
  (PAPER_DIMENSIONS_PT[paper].width - 2 * PAGE_PADDING.side - COLUMN_GAP) / 2;

/** Rough page height of the report at one fit step. Only decides where the exporters start trying. */
const estimateHeight = (input: ReportHtmlInput, step: ReportFitStep): number => {
  const script = scriptFor(safeLanguage(input.language));
  const type = typeFor(step);
  const { labels } = input;
  const contentWidth = PAPER_DIMENSIONS_PT[input.paper].width - 2 * PAGE_PADDING.side;
  const columnWidth = columnWidthFor(input.paper);
  const block = (text: string, size: number, width: number, leading: number) =>
    lineCount(text, size, width, script) * size * leading * script.leading;

  const cardGap = 4.5 * type.space;
  const cards = input.recommendations.map((rec) => cardHeight(rec, type, columnWidth, script));
  const split = splitIndex(cards, cardGap);
  const column = (list: number[]) => list.reduce((sum, h) => sum + h + cardGap, 0);
  const recommendations = cards.length
    ? type.heading * 1.2 * script.leading + 14 * type.space + Math.max(column(cards.slice(0, split)), column(cards.slice(split)))
    : 0;

  let sources = type.sources * 1.8 * script.leading;
  const half = columnWidth;
  for (let index = 0; index < input.sources.length; index += 2) {
    const pair = input.sources.slice(index, index + 2).map(
      (source) => block(source.title, type.sources, half, 1.22) + lineCount(displayUrl(source.url), type.sources, half, LATIN) * type.sources * 1.22
    );
    sources += Math.max(...pair) + 2;
  }

  return (
    PAGE_PADDING.top + PAGE_PADDING.bottom +
    Math.max(34, type.title * 1.15 * script.leading + 14) +
    block(labels.habitsParagraph, type.intro, contentWidth, 1.3) +
    (type.caption + type.name) * 1.25 * script.leading + type.fact * 4.6 * script.leading + type.ageValue * 1.9 +
    recommendations +
    block(labels.disclaimerTitle, type.disclaimer, contentWidth, 1.25) +
    block(labels.disclaimerText, type.disclaimer, contentWidth, 1.32) +
    sources +
    type.footer * 1.4 * script.leading +
    44 * type.space
  );
};

// Lenient on purpose: starting one step too roomy costs one extra render, starting too dense would waste page space.
const startingFitIndex = (input: ReportHtmlInput): number => {
  const limit = PAPER_DIMENSIONS_PT[input.paper].height * 1.08;
  const index = REPORT_FIT_STEPS.findIndex((step) => estimateHeight(input, step) <= limit);
  return index === -1 ? REPORT_FIT_STEPS.length - 1 : index;
};

/* ------------------------------------------------------------------ *
 * Styles
 * ------------------------------------------------------------------ */

const pt = (value: number): string => `${Math.round(value * 100) / 100}pt`;

/**
 * On-screen preview only (browser). Every selector is switched off by `data-measure`, which the web exporter sets
 * while it measures the paper layout. None of this applies to printing or to the PDF.
 *   >= 880px  the paper page itself, centred; enlarged from 1000, 1280 and 1600px
 *   600-879   fluid page, two recommendation columns, screen-sized type
 *   < 600px   one column
 *
 * The paper breakpoints leave room for the wider paper (Letter, 816px) plus the margins and a desktop scrollbar.
 */
const screenCss = (): string => {
  const root = "html:not([data-measure])";
  return `
    @media screen {
      ${root} { background: #e9eef3; }
      ${root}, ${root} body { width: auto; }
      ${root} body { background: transparent; padding: 24px 16px; }
      ${root} .sheet { margin: 0 auto; box-shadow: 0 2px 16px rgba(20, 40, 70, 0.18); }
    }
    @media screen and (min-width: 1000px) { ${root} .sheet { zoom: 1.15; } }
    @media screen and (min-width: 1280px) { ${root} .sheet { zoom: 1.25; } }
    @media screen and (min-width: 1600px) { ${root} .sheet { zoom: 1.32; } }
    @media screen and (max-width: 879px) {
      ${root} body { padding: 0; }
      ${root} .sheet { width: 100%; max-width: 760px; min-height: 100vh; padding: 20px 20px 24px; box-shadow: none; }
      ${root} .spacer { display: none; }
      ${root} .header { gap: 12px; }
      ${root} .brand { flex-basis: 96px; }
      ${root} .logo { width: 96px; height: 35px; }
      ${root} .title-band { min-height: 48px; padding: 10px 14px; }
      ${root} .title { font-size: 20px; }
      ${root} .date { font-size: 12px; }
      ${root} .intro { margin-top: 14px; font-size: 14px; }
      ${root} .customized { margin-top: 16px; padding-bottom: 14px; }
      ${root} .customized-title { font-size: 14px; }
      ${root} .person-name { font-size: 18px; }
      ${root} .facts { gap: 10px 12px; margin-top: 10px; }
      ${root} .fact { grid-template-columns: minmax(0, 1fr); align-content: start; gap: 3px; font-size: 13px; }
      ${root} .fact-value { min-height: 30px; padding: 5px 8px; font-size: 14px; }
      ${root} .fact-value.glucose-values { align-items: flex-start; flex-direction: column; gap: 3px; }
      ${root} .age-grid { gap: 10px; margin-top: 12px; }
      ${root} .age-item { flex-direction: column; align-items: stretch; justify-content: flex-end; text-align: center; gap: 4px; }
      ${root} .age-label { flex: 0 0 auto; font-size: 13px; }
      ${root} .age-value { max-width: none; padding: 7px; font-size: 22px; }
      ${root} .section-heading { margin-top: 20px; padding-bottom: 5px; font-size: 18px; }
      ${root} .rec-columns { gap: 20px; margin-top: 12px; }
      ${root} .rec-column { gap: 16px; }
      ${root} .recommendation { grid-template-columns: 8px minmax(0, 1fr); gap: 8px; }
      ${root} .marker { width: 8px; height: 8px; margin-top: 6px; }
      ${root} .rec-title { font-size: 15px; }
      ${root} .rec-description { margin-top: 3px; font-size: 14px; }
      ${root} .rec-source { display: block; margin: 3px 0 0; font-size: 12px; }
      ${root} .disclaimer { margin-top: 22px; padding-top: 12px; }
      ${root} .disclaimer-title { font-size: 15px; }
      ${root} .disclaimer-text { margin-top: 5px; font-size: 14px; }
      ${root} .sources { margin-top: 20px; }
      ${root} .sources-title { font-size: 15px; }
      ${root} .source-list { gap: 12px 18px; margin-top: 8px; font-size: 13px; }
      ${root} .footer { margin-top: 20px; padding-top: 10px; font-size: 12px; }
    }
    @media screen and (max-width: 599px) {
      ${root} .sheet { padding: 14px 14px 20px; }
      ${root} .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      ${root} .header { flex-wrap: wrap; justify-content: space-between; }
      ${root} .title-band { order: 1; flex: 1 0 100%; }
      ${root} .date { max-width: 60%; }
      ${root} .age-grid { grid-template-columns: minmax(0, 1fr); gap: 8px; }
      ${root} .age-item { flex-direction: row; align-items: center; justify-content: space-between; text-align: start; gap: 10px; }
      ${root} .age-label { flex: 1 1 0; }
      ${root} .age-value { min-width: 84px; max-width: 60%; }
      ${root} .rec-columns { flex-direction: column; align-items: stretch; gap: 16px; }
      ${root} .rec-column { flex: 0 0 auto; }
      ${root} .source-list { grid-template-columns: minmax(0, 1fr); }
    }
  `;
};

const pageCss = (variant: ReportHtmlVariant, paper: ReportPaper, language: string, step: ReportFitStep): string => {
  const page = PAPER_DIMENSIONS_PT[paper];
  const script = scriptFor(language);
  const type = typeFor(step);
  const line = (base: number) => Math.round(base * script.leading * 100) / 100;
  const gap = (base: number) => pt(base * type.space);
  // iOS / Android: whole points, so the sheet is never wider than a page rounded down by the print engine.
  const sheetWidth = variant === "page" ? Math.floor(page.width) : page.width;
  const sheetHeight = Math.floor(page.height) - SHEET_HEIGHT_SLACK;

  return `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    ${variant === "print" ? `@page { size: ${paper}; margin: 0; }` : ""}
    html { background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
    html, body { width: ${pt(sheetWidth)}; }
    body { background: #fff; color: #263238; font-family: ${script.fonts}; font-size: ${pt(type.recText)}; line-height: ${line(1.25)}; text-align: start; overflow-wrap: break-word; }
    .sheet { width: ${pt(sheetWidth)}; min-height: ${pt(sheetHeight)}; padding: ${pt(PAGE_PADDING.top)} ${pt(PAGE_PADDING.side)} ${pt(PAGE_PADDING.bottom)}; display: flex; flex-direction: column; background: #fff; }
    .sheet > * { flex: 0 0 auto; min-width: 0; }
    .sheet > .spacer { flex: 1 1 0; }
    .sheet > .spacer-small { max-height: ${gap(10)}; }
    .header { display: flex; align-items: center; gap: 12pt; }
    .brand { flex: 0 0 66pt; }
    .logo { display: block; width: 66pt; height: 24pt; object-fit: contain; }
    .wordmark { color: #284374; font-size: 8pt; font-weight: 700; line-height: 1.15; }
    .title-band { flex: 1 1 0; min-width: 0; min-height: 34pt; padding: 7pt 11pt; display: flex; align-items: center; background: #27a8dc; color: #fff; border-radius: 6pt 0 6pt 6pt; }
    .title { min-width: 0; font-size: ${pt(type.title)}; font-weight: 700; line-height: ${line(1.15)}; }
    .date { flex: 0 1 auto; max-width: 28%; min-width: 0; font-size: ${pt(type.date)}; text-align: end; }
    .intro { margin-top: ${gap(7)}; font-size: ${pt(type.intro)}; line-height: ${line(1.3)}; }
    .customized { margin-top: ${gap(6)}; padding-bottom: ${gap(6)}; border-bottom: 1.25pt solid #284374; }
    .customized-title { color: #284374; font-size: ${pt(type.caption)}; font-weight: 700; line-height: ${line(1.25)}; }
    .person-name { font-size: ${pt(type.name)}; font-weight: 700; line-height: ${line(1.25)}; }
    .facts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: ${gap(3)} 8pt; margin-top: ${gap(4)}; }
    .fact { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); align-items: center; gap: 3pt; font-size: ${pt(type.fact)}; line-height: ${line(1.18)}; }
    .fact-label { min-width: 0; font-weight: 600; }
    .fact-value { min-width: 0; min-height: ${pt(type.fact * 2)}; padding: 2pt 4pt; display: flex; align-items: center; background: #e0eaf8; }
    .fact-value.glucose-values { align-items: flex-start; flex-direction: column; gap: 2pt; }
    .age-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8pt; margin-top: ${gap(6)}; }
    .age-item { min-width: 0; display: flex; align-items: center; gap: 5pt; }
    .age-label { flex: 1 1 0; min-width: 0; font-size: ${pt(type.ageLabel)}; font-weight: 600; line-height: ${line(1.2)}; }
    .age-value { flex: 0 1 auto; min-width: 40pt; max-width: 62%; padding: 3pt 5pt; text-align: center; background: #e0eaf8; font-size: ${pt(type.ageValue)}; font-weight: 700; line-height: ${line(1.2)}; }
    .age-item.health .age-value { background: #cde8ee; }
    .section-heading { margin-top: ${gap(6)}; padding-bottom: ${gap(3)}; border-bottom: 1.25pt solid #284374; color: #284374; font-size: ${pt(type.heading)}; font-weight: 700; line-height: ${line(1.2)}; }
    .rec-columns { display: flex; align-items: flex-start; gap: ${pt(COLUMN_GAP)}; margin-top: ${gap(5)}; }
    .rec-column { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: ${gap(4.5)}; }
    .recommendation { display: grid; grid-template-columns: 6pt minmax(0, 1fr); gap: 5pt; break-inside: avoid; page-break-inside: avoid; }
    .rec-body { min-width: 0; }
    .marker { width: 6pt; height: 6pt; margin-top: ${pt(type.recTitle * 0.28)}; background: #dce8f8; }
    .rec-title { display: block; color: #0878a7; font-size: ${pt(type.recTitle)}; font-weight: 700; line-height: ${line(1.18)}; }
    .rec-description { margin-top: 1pt; font-size: ${pt(type.recText)}; line-height: ${line(1.24)}; }
    .rec-source { display: ${type.inlineSource ? "inline" : "block"}; ${type.inlineSource ? "margin-inline-start: 3pt;" : "margin-top: 1pt;"} color: #51616a; font-size: ${pt(type.recSource)}; }
    a { color: #0878a7; text-decoration: none; unicode-bidi: isolate; overflow-wrap: anywhere; }
    .disclaimer { margin-top: ${gap(7)}; padding-top: ${gap(5)}; border-top: 1.25pt solid #284374; break-inside: avoid; page-break-inside: avoid; }
    .disclaimer-title { color: #284374; font-size: ${pt(type.disclaimer + 0.4)}; font-weight: 700; line-height: ${line(1.25)}; }
    .disclaimer-text { margin-top: 1.5pt; font-size: ${pt(type.disclaimer)}; line-height: ${line(1.32)}; }
    .sources { margin-top: ${gap(6)}; }
    .sources-title { color: #284374; font-size: ${pt(type.sources + 0.6)}; font-weight: 700; line-height: ${line(1.25)}; }
    .source-list { list-style: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: ${gap(2)} ${pt(COLUMN_GAP)}; margin-top: 2pt; font-size: ${pt(type.sources)}; line-height: ${line(1.22)}; }
    .source-list li { min-width: 0; }
    .source-name { display: block; color: #263238; font-weight: 600; overflow-wrap: break-word; }
    .source-url { display: block; unicode-bidi: isolate; overflow-wrap: anywhere; }
    .footer { margin-top: ${gap(6)}; padding-top: 4pt; border-top: 0.75pt solid #284374; color: #52616a; font-size: ${pt(type.footer)}; line-height: ${line(1.3)}; text-align: center; }
    html[dir="rtl"] .title-band { border-radius: 0 6pt 6pt 6pt; }
    html[dir="rtl"] .source-url { text-align: right; }
    html[lang="ko"] body { word-break: keep-all; }
    ${variant === "print" ? screenCss() : ""}
  `;
};

/* ------------------------------------------------------------------ *
 * Document
 * ------------------------------------------------------------------ */

/** "https://www.cdc.gov/x/" -> "cdc.gov/x". The link itself keeps the full address. */
function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
}

const hostOf = (url: string): string => displayUrl(url).split(/[/?#]/)[0] || url;

export function buildReportHtml(input: ReportHtmlInput): string {
  const variant = input.variant ?? "print";
  const paper = input.paper;
  const { labels, person, summary, measurements } = input;
  const language = safeLanguage(input.language);
  const direction = input.direction === "rtl" ? "rtl" : "ltr";
  const requested = input.fitIndex ?? startingFitIndex(input);
  const fitIndex = Math.min(REPORT_FIT_STEPS.length - 1, Math.max(0, Math.trunc(requested) || 0));
  const step = REPORT_FIT_STEPS[fitIndex];
  const logo = safeLogo(input.logoDataUrl);
  const brand = logo
    ? `<img class="logo" src="${logo}" alt="${escapeHtml(labels.logoAlt)}">`
    : `<div class="wordmark">Health Expo<br>RESOURCES</div>`;
  // <bdi>: a value keeps its own reading order ("5 ft 6 in") without leaving the report's alignment.
  const isolated = (value: string) => `<bdi>${escapeHtml(value)}</bdi>`;
  const fact = (label: string, value: string) =>
    `<div class="fact"><span class="fact-label">${escapeHtml(label)}</span><span class="fact-value">${isolated(value)}</span></div>`;
  const glucoseFact = input.measurements.glucoseReadings?.length
    ? `<div class="fact"><span class="fact-label">${escapeHtml(labels.bloodGlucose)}</span><span class="fact-value glucose-values">${input.measurements.glucoseReadings.map((reading) => `<span class="glucose-reading">${isolated(`${reading.label}: ${reading.value}`)}</span>`).join("")}</span></div>`
    : fact(labels.bloodGlucose, input.measurements.bloodGlucose);
  const ages = [
    [labels.currentAge, summary.actualAge, ""],
    [labels.potentialAge, summary.potentialAge, ""],
    [labels.healthAge, summary.healthAge, " health"],
  ];

  const card = (rec: ReportHtmlInput["recommendations"][number]) =>
    `<article class="recommendation"><span class="marker" aria-hidden="true"></span><div class="rec-body">
        <strong class="rec-title">${escapeHtml(rec.title)}</strong>
        <div class="rec-description">${escapeHtml(rec.description)} <span class="rec-source">${escapeHtml(labels.source)}: <a href="${escapeHtml(rec.sourceUrl)}" dir="ltr">${escapeHtml(hostOf(rec.sourceUrl))}</a></span></div>
      </div></article>`;
  const type = typeFor(step);
  const script = scriptFor(language);
  const split = splitIndex(
    input.recommendations.map((rec) => cardHeight(rec, type, columnWidthFor(paper), script)),
    4.5 * type.space
  );
  const columns = [input.recommendations.slice(0, split), input.recommendations.slice(split)]
    .filter((list) => list.length > 0)
    .map((list) => `<div class="rec-column">${list.map(card).join("")}</div>`)
    .join("\n      ");
  const recommendations = input.recommendations.length
    ? `<section class="recommendations">
    <h2 class="section-heading">${escapeHtml(labels.recommendations)}</h2>
    <div class="rec-columns">
      ${columns}
    </div>
  </section>`
    : "";
  const sources = input.sources
    .map(
      (source) =>
        `<li><a href="${escapeHtml(source.url)}"><span class="source-name">${isolated(source.title)}</span><span class="source-url" dir="ltr">${escapeHtml(displayUrl(source.url))}</span></a></li>`
    )
    .join("");
  const date = input.dateText
    ? `<div class="date"><span>${escapeHtml(labels.date)}: </span>${isolated(input.dateText)}</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="${language}" dir="${direction}" data-fit="${fitIndex}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(labels.documentTitle)}</title><style>${pageCss(variant, paper, language, step)}</style></head>
<body><main class="sheet">
  <header class="header"><div class="brand">${brand}</div><div class="title-band"><h1 class="title">${escapeHtml(labels.documentTitle)}</h1></div>${date}</header>
  <p class="intro">${escapeHtml(labels.habitsParagraph)}</p>
  <div class="spacer spacer-small"></div>
  <section class="customized">
    <div class="customized-title">${escapeHtml(labels.customizedFor)}</div>
    <div class="person-name">${isolated(person.name)}</div>
    <div class="facts">${fact(labels.gender, person.gender)}${fact(labels.age, person.age)}${fact(labels.height, person.height)}${fact(labels.weight, person.weight)}${fact(labels.bloodPressure, measurements.bloodPressure)}${glucoseFact}${fact(labels.bmi, measurements.bmi)}</div>
    <div class="age-grid">${ages.map(([label, value, cls]) => `<div class="age-item${cls}"><span class="age-label">${escapeHtml(label)}</span><strong class="age-value">${isolated(value)}</strong></div>`).join("")}</div>
  </section>
  <div class="spacer spacer-small"></div>
  ${recommendations}
  <div class="spacer"></div>
  <section class="disclaimer">
    <h2 class="disclaimer-title">${escapeHtml(labels.disclaimerTitle)}</h2>
    <p class="disclaimer-text">${escapeHtml(labels.disclaimerText)}</p>
  </section>
  <section class="sources">
    <h2 class="sources-title">${escapeHtml(labels.sources)}</h2>
    <ul class="source-list">${sources}</ul>
  </section>
  <footer class="footer"><bdi dir="ltr">${escapeHtml(labels.logoAlt)}</bdi></footer>
</main></body></html>`;
}

/**
 * What an exporter needs: the roomiest version worth trying, and progressively denser versions of the same report to
 * fall back to while the result does not fit on one page.
 */
export function buildReportDocument(input: ReportHtmlInput): { html: string; denserHtml: string[] } {
  const first = startingFitIndex(input);
  const documents = REPORT_FIT_STEPS.slice(first).map((_, offset) =>
    buildReportHtml({ ...input, fitIndex: first + offset })
  );
  return { html: documents[0], denserHtml: documents.slice(1) };
}
