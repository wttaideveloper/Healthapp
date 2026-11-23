/**
 * The languages a user can pick, shared by every language picker (first-run
 * LanguageScreen, ChangesLanguage, and the web drawer's language menu) so they can
 * never drift apart.
 *
 * Adding a language here means the app is offering it, so first make sure it has:
 *  - a complete translation bundle in components/i18n.ts (and a `validationMessages`
 *    entry there), and
 *  - ideally printable questionnaire / blank-report PDFs (see PrintScreen*.tsx). A language
 *    without them may still be listed, but the Print screen must say so instead of silently
 *    serving the English PDF (that is how Arabic is handled today).
 *
 * Right-to-left languages are listed in RTL_LANGUAGES (utils/rtl.ts), which also drives the
 * generated report's `dir` attribute.
 */
export type SelectableLanguage = {
  code: string;
  /** Endonym shown in the picker. */
  name: string;
  /** Glyph shown in the picker's circle. */
  letter: string;
};

export const SELECTABLE_LANGUAGES: SelectableLanguage[] = [
  { code: "hi", name: "हिंदी", letter: "अ" }, // Hindi
  { code: "en", name: "English", letter: "A" }, // English
  { code: "es", name: "Español", letter: "A" }, // Spanish
  { code: "ja", name: "日本語", letter: "あ" }, // Japanese
  { code: "fr", name: "Français", letter: "A" }, // French
  { code: "zh", name: "中文", letter: "中文" }, // Chinese
  { code: "ko", name: "한국어", letter: "ㄱ" }, // Korean
  { code: "ru", name: "Русский", letter: "A" }, // Russian
  { code: "pt", name: "Português", letter: "A" }, // Portuguese
  { code: "de", name: "Deutsch", letter: "A" }, // German
  // { code: "pap", name: "Papiamentu", letter: "A" }, // Papiamentu (bundle exists, not offered)
  // { code: "it", name: "Italiano", letter: "A" }, // Italian (bundle exists, not offered)
  { code: "vi", name: "Tiếng Việt", letter: "A" }, // Vietnamese
  { code: "mg", name: "Malagasy", letter: "A" }, // Malagasy
  { code: "da", name: "Dansk", letter: "A" }, // Danish
  { code: "ta", name: "தமிழ்", letter: "அ" }, // Tamil
  { code: "bn", name: "বাংলা", letter: "ব" }, // Bangla
  { code: "id", name: "Bahasa Indonesia", letter: "A" }, // Indonesian
  { code: "tr", name: "Türkçe", letter: "A" }, // Turkish
  { code: "te", name: "తెలుగు", letter: "అ" }, // Telugu
  { code: "pa", name: "ਪੰਜਾਬੀ", letter: "ਪ" }, // Punjabi
  // RTL languages - the app mirrors its layout for these via src/components/utils/rtl.ts
  { code: "ar", name: "العربية", letter: "ع" }, // Arabic
  { code: "fa", name: "فارسی", letter: "ف" }, // Persian
  { code: "ur", name: "اردو", letter: "ا" }, // Urdu
  { code: "he", name: "עברית", letter: "ע" }, // Hebrew
];
