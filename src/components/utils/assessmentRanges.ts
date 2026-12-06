/**
 * Input limits and validation for the Health Age assessment form (age, blood pressure, blood glucose).
 *
 * IMPORTANT: these are the limits of what the app can RECORD, not statements about health. A value inside a range is not
 * "normal", "safe" or "healthy" - the ranges are wide on purpose so that people with very high or very low readings can
 * enter what their device actually showed. Nothing here rounds, clamps or rewrites what the person typed: a value outside
 * its range is rejected with a message, never silently replaced.
 *
 * Pure functions only (no React / React Native), so they are unit tested directly.
 */

/** Same shape as ValidationError in localizedValidation.ts: a translation key plus its interpolation values. */
export type RangeError = {
  key: string;
  values?: Record<string, string | number>;
  fieldKey?: string;
};

export type GlucoseUnit = "mg/dL" | "mmol/L";

/* ------------------------------------------------------------------------------------------------------------- */
/* Limits                                                                                                         */
/* ------------------------------------------------------------------------------------------------------------- */

export const AGE_LIMITS = { min: 16, max: 100 } as const;

/**
 * The oldest age Health_Age_Table.xlsx has a row for. The table is a lookup by age, so ages above this can be entered and
 * the assessment completed, but Health Age / Potential Age cannot be calculated for them (they are shown as not available
 * rather than invented). A test reads the spreadsheet and fails if this drifts from it.
 */
export const HEALTH_AGE_TABLE_MAX_AGE = 80;

/** Adult cuff readings, in mmHg. Independent ranges: one field never limits the other. */
export const BLOOD_PRESSURE_LIMITS = {
  systolic: { min: 50, max: 300 },
  diastolic: { min: 30, max: 200 },
} as const;

/** What the glucose meter shows, in mg/dL. */
export const GLUCOSE_MG_DL_LIMITS = { min: 20, max: 1000 } as const;

/** Conversion used throughout the app (mg/dL = mmol/L x 18, the factor the American Diabetes Association publishes). */
export const MG_DL_PER_MMOL_L = 18;

/**
 * mmol/L limits are kept in tenths because the form takes one decimal digit (5.6 is "5" and "6"). 1.1 mmol/L is the
 * smallest value that converts to 20 mg/dL; 55.6 mmol/L is what 1000 mg/dL converts to.
 */
export const GLUCOSE_MMOL_TENTHS_LIMITS = { min: 11, max: 556 } as const;

/* ------------------------------------------------------------------------------------------------------------- */
/* Typed text                                                                                                     */
/* ------------------------------------------------------------------------------------------------------------- */

/**
 * What a whole-number text box keeps from what was typed or pasted: digits only, no leading zeros, at most `maxLength`
 * characters. A minus sign, a decimal point or letters are dropped as they are typed (they can never be a valid value),
 * so a field can never hold something that is not a plain non-negative whole number.
 */
export function sanitizeWholeNumber(raw: string, maxLength: number): string {
  const digits = raw.replace(/[^0-9]/g, "").replace(/^0+/, "");
  return digits.slice(0, maxLength);
}

/** One decimal digit, 0-9 ("0" is a real value here: 5.0). */
export function sanitizeSingleDigit(raw: string): string {
  return raw.replace(/[^0-9]/g, "").slice(0, 1);
}

/** The value of a text that is exactly a whole number, else null. Never rounds. */
function wholeNumber(raw: string): number | null {
  const text = raw.trim();
  return /^\d{1,6}$/.test(text) ? Number(text) : null;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Height, weight and waist                                                                                       */
/* ------------------------------------------------------------------------------------------------------------- */

/*
 * Only values that cannot be a measurement are refused: text that is not a number, and nothing or less than nothing.
 * No upper or lower plausibility limit is applied, because none has been agreed for these three. A refused value stays in
 * its box with a message; it is never changed or replaced.
 */

/** A measurement as it will be recorded: surrounding spaces removed and "," read as the decimal point. */
export function normalizeMeasurement(raw: string): string {
  return raw.trim().replace(",", ".");
}

/** The number typed into a height, weight or waist box (up to two decimals), or null when it is not one. */
export function parseMeasurement(raw: string): number | null {
  const text = normalizeMeasurement(raw);
  return /^(\d{1,4}(\.\d{0,2})?|\.\d{1,2})$/.test(text) ? Number(text) : null;
}

export function validateMeasurement(raw: string, fieldKey: string): RangeError | null {
  if (!raw.trim()) return { key: "validation.fieldRequired", fieldKey };
  const value = parseMeasurement(raw);
  if (value === null || value <= 0) return { key: "validation.measurementInvalid" };
  return null;
}

/** Feet and inches are whole numbers, inches stop at 11 (12 inches are a foot), and together they must be a height. */
export function validateHeightFtIn(feet: string, inches: string): RangeError | null {
  if (!feet.trim() || !inches.trim()) return { key: "validation.heightFtInRequired" };
  const ft = wholeNumber(feet);
  const inch = wholeNumber(inches);
  if (ft === null) return { key: "validation.measurementInvalid" };
  if (inch === null || inch > 11) return { key: "validation.inchesRange" };
  if (ft * 12 + inch <= 0) return { key: "validation.measurementInvalid" };
  return null;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Wheel pickers                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------- */

/**
 * Whether a wheel picker's report should be written into the field it belongs to.
 *
 * A wheel reports the position it is at - including when it is (re)mounted, which happens whenever another box on the
 * same step is typed into. A value typed in a box can be one the wheel cannot show (a reading outside its list); the wheel
 * then sits on `defaultLabel`, and reporting that position back used to REPLACE what was typed, silently. So:
 *  - nothing entered yet: the wheel's position becomes the value (the long-standing behaviour that fills in the defaults);
 *  - something entered: a report of the position the wheel was placed at is ignored; only real movement is accepted.
 */
export function shouldAcceptWheelValue(current: string, reported: string, options: readonly string[], defaultLabel: string): boolean {
  if (current === "") return true;
  const placedAt = options.includes(current) ? current : defaultLabel;
  return reported !== placedAt;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Age                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------- */

/** Longest age the form accepts as typed ("100"). */
export const AGE_MAX_DIGITS = String(AGE_LIMITS.max).length;

export function validateAge(raw: string): RangeError | null {
  const text = raw.trim();
  if (!text) return { key: "validation.fieldRequired", fieldKey: "age" };
  const age = wholeNumber(text);
  if (age === null || age < AGE_LIMITS.min || age > AGE_LIMITS.max) {
    return { key: "validation.ageRange", values: { min: AGE_LIMITS.min, max: AGE_LIMITS.max } };
  }
  return null;
}

/** Ages the wheel picker offers, as text, lowest to highest. */
export function ageOptions(): string[] {
  return Array.from({ length: AGE_LIMITS.max - AGE_LIMITS.min + 1 }, (_, i) => String(AGE_LIMITS.min + i));
}

/** True when the Health Age table has no row for this age, so Health Age / Potential Age cannot be calculated. */
export function isBeyondHealthAgeTable(age: number): boolean {
  return Number.isFinite(age) && age > HEALTH_AGE_TABLE_MAX_AGE;
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Blood pressure                                                                                                 */
/* ------------------------------------------------------------------------------------------------------------- */

/** Longest reading accepted as typed ("300"). */
export const BLOOD_PRESSURE_MAX_DIGITS = 3;

export function validateSystolic(raw: string): RangeError | null {
  if (!raw.trim()) return { key: "validation.fieldRequired", fieldKey: "bloodPressure" };
  const value = wholeNumber(raw);
  const { min, max } = BLOOD_PRESSURE_LIMITS.systolic;
  if (value === null || value < min || value > max) return { key: "validation.systolicRange", values: { min, max } };
  return null;
}

export function validateDiastolic(raw: string): RangeError | null {
  if (!raw.trim()) return { key: "validation.fieldRequired", fieldKey: "bloodPressure" };
  const value = wholeNumber(raw);
  const { min, max } = BLOOD_PRESSURE_LIMITS.diastolic;
  if (value === null || value < min || value > max) return { key: "validation.diastolicRange", values: { min, max } };
  return null;
}

/** Each number is judged on its own range; the first problem found is reported. */
export function validateBloodPressure(systolic: string, diastolic: string): RangeError | null {
  return validateSystolic(systolic) ?? validateDiastolic(diastolic);
}

export function systolicOptions(): string[] {
  const { min, max } = BLOOD_PRESSURE_LIMITS.systolic;
  return Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
}

export function diastolicOptions(): string[] {
  const { min, max } = BLOOD_PRESSURE_LIMITS.diastolic;
  return Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Blood glucose                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------- */

/** Longest mg/dL reading accepted as typed ("1000"). */
export const GLUCOSE_MG_DL_MAX_DIGITS = String(GLUCOSE_MG_DL_LIMITS.max).length;
/** Longest whole part of a mmol/L reading accepted as typed ("55"). */
export const GLUCOSE_MMOL_WHOLE_MAX_DIGITS = 2;

/** The form's three glucose fields: one for mg/dL, and the whole and decimal digit of mmol/L. */
export type GlucoseEntry = { mg: string; mmolWhole: string; mmolPoint: string };

export const EMPTY_GLUCOSE_ENTRY: GlucoseEntry = { mg: "", mmolWhole: "", mmolPoint: "" };

export function validateGlucoseMg(raw: string): RangeError | null {
  if (!raw.trim()) return { key: "validation.fieldRequired", fieldKey: "bloodGlucoseLevel" };
  const value = wholeNumber(raw);
  const { min, max } = GLUCOSE_MG_DL_LIMITS;
  if (value === null || value < min || value > max) return { key: "validation.glucoseMgRange", values: { min, max } };
  return null;
}

/** mmol/L as tenths (5.6 -> 56) from its two form fields; null when either is not a plain number. */
export function mmolToTenths(whole: string, point: string): number | null {
  const wholePart = wholeNumber(whole);
  if (wholePart === null) return null;
  const pointText = point.trim();
  if (pointText === "") return wholePart * 10;
  if (!/^\d$/.test(pointText)) return null;
  return wholePart * 10 + Number(pointText);
}

export function validateGlucoseMmol(whole: string, point: string): RangeError | null {
  if (!whole.trim() || !point.trim()) return { key: "validation.fieldRequired", fieldKey: "bloodGlucoseLevel" };
  const tenths = mmolToTenths(whole, point);
  const { min, max } = GLUCOSE_MMOL_TENTHS_LIMITS;
  if (tenths === null || tenths < min || tenths > max) {
    return { key: "validation.glucoseMmolRange", values: { min: min / 10, max: max / 10 } };
  }
  return null;
}

export function validateGlucose(unit: GlucoseUnit, entry: GlucoseEntry): RangeError | null {
  return unit === "mg/dL" ? validateGlucoseMg(entry.mg) : validateGlucoseMmol(entry.mmolWhole, entry.mmolPoint);
}

/** mg/dL -> mmol/L, to one decimal place, as tenths. Integer arithmetic: no floating-point drift at the .x5 boundaries. */
export function mgToMmolTenths(mg: number): number {
  return Math.round((mg * 10) / MG_DL_PER_MMOL_L);
}

/** mmol/L (as tenths) -> mg/dL, rounded to a whole number as meters report it. */
export function mmolTenthsToMg(tenths: number): number {
  return Math.round((tenths * MG_DL_PER_MMOL_L) / 10);
}

export function mmolFields(tenths: number): { whole: string; point: string } {
  return { whole: String(Math.floor(tenths / 10)), point: String(tenths % 10) };
}

/** The mmol/L whole-number wheel (1-55); the decimal digit has its own 0-9 wheel. */
export function mmolWholeOptions(): string[] {
  const max = Math.floor(GLUCOSE_MMOL_TENTHS_LIMITS.max / 10);
  return Array.from({ length: max }, (_, i) => String(i + 1));
}

export function glucoseMgOptions(): string[] {
  const { min, max } = GLUCOSE_MG_DL_LIMITS;
  return Array.from({ length: max - min + 1 }, (_, i) => String(min + i));
}

export const mmolPointOptions = (): string[] => Array.from({ length: 10 }, (_, i) => String(i));

/**
 * The fields to show after the unit is switched to `target`.
 *
 * `source` is the unit the person LAST ENTERED a value in (typing or the wheel). A value they typed is never
 * overwritten by a conversion of itself:
 *  - target === source, or nothing entered yet: the entry is returned untouched (this is what makes 100 mg/dL -> mmol/L ->
 *    mg/dL come back as exactly 100, not as 5.6 mmol/L converted back to 101);
 *  - otherwise the target fields are derived from the source fields, and left empty when the source is not a number.
 * A derived value is displayed but is not treated as something the person entered, so it never replaces the original.
 */
export function glucoseEntryForUnit(target: GlucoseUnit, entry: GlucoseEntry, source: GlucoseUnit | null): GlucoseEntry {
  if (source === null || source === target) return entry;

  if (source === "mg/dL") {
    const mg = wholeNumber(entry.mg);
    if (mg === null) return { ...entry, mmolWhole: "", mmolPoint: "" };
    const { whole, point } = mmolFields(mgToMmolTenths(mg));
    return { ...entry, mmolWhole: whole, mmolPoint: point };
  }

  const tenths = mmolToTenths(entry.mmolWhole, entry.mmolPoint);
  if (tenths === null || entry.mmolWhole.trim() === "") return { ...entry, mg: "" };
  return { ...entry, mg: String(mmolTenthsToMg(tenths)) };
}
