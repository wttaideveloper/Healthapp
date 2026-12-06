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

/**
 * Feet and inches are whole numbers, inches stop at 11 (12 inches are a foot), and together they must be a height.
 * A message names the part that is missing: with the feet chosen, "height is required" would point at the wrong box.
 */
export function validateHeightFtIn(feet: string, inches: string): RangeError | null {
  const noFeet = !feet.trim();
  const noInches = !inches.trim();
  if (noFeet && noInches) return { key: "validation.heightFtInRequired" };
  if (noFeet) return { key: "validation.heightFeetRequired" };
  if (noInches) return { key: "validation.heightInchesRequired" };
  const ft = wholeNumber(feet);
  const inch = wholeNumber(inches);
  if (ft === null) return { key: "validation.measurementInvalid" };
  if (inch === null || inch > 11) return { key: "validation.inchesRange" };
  if (ft * 12 + inch <= 0) return { key: "validation.measurementInvalid" };
  return null;
}

/**
 * Waist circumference. Named in its own message: the question ("What is your waist circumference?") used to stand in for the
 * field name, which read "What is your waist circumference? is required."
 */
export function validateWaist(raw: string): RangeError | null {
  if (!raw.trim()) return { key: "validation.waistRequired" };
  return validateMeasurement(raw, "waist");
}

/* ------------------------------------------------------------------------------------------------------------- */
/* Unit conversion (height, weight, waist)                                                                        */
/* ------------------------------------------------------------------------------------------------------------- */

/** Exactly 2.54 by definition, so 5 ft 5 in is 165.1 cm and 5 ft 6 in is 167.64 cm with nothing left over. */
export const CM_PER_INCH = 2.54;
/** Exactly 0.45359237 kg by definition. */
export const KG_PER_LB = 0.45359237;

/** Highest feet a converted height may have: the feet box takes one digit. */
const MAX_CONVERTED_FEET = 9;

/** A converted number as form text: at most two decimals (what a box accepts), no trailing zeros: 167.64, 165.1, 70. */
function conversionText(amount: number): string | null {
  const rounded = Number(amount.toFixed(2));
  return Number.isFinite(rounded) && rounded > 0 ? String(rounded) : null;
}

/**
 * Feet and inches as centimetres, exactly (whole inches times 2.54: at most two decimals). null when they are not a height.
 * Feet and inches are two whole numbers here. 5 ft 6 in is 66 inches = 167.64 cm. It is NOT 5.6 feet.
 */
export function feetInchesToCm(feet: string, inches: string): string | null {
  const ft = wholeNumber(feet);
  const inch = wholeNumber(inches);
  if (ft === null || inch === null || inch > 11) return null;
  const totalInches = ft * 12 + inch;
  // Integer arithmetic first (inches x 254 hundredths of a centimetre), so there is no 2.54 floating-point residue.
  return totalInches > 0 ? conversionText((totalInches * 254) / 100) : null;
}

/**
 * Centimetres as feet and whole inches (the form takes whole inches), rounded to the nearest inch: 165.5 cm is 5 ft 5 in
 * (65.16 in), 167.64 cm is 5 ft 6 in. null when the text is not a height or would need more than one digit of feet.
 */
export function cmToFeetInches(cm: string): { feet: string; inches: string } | null {
  const value = parseMeasurement(cm);
  if (value === null || value <= 0) return null;
  const totalInches = Math.round((value * 100) / 254);
  const feet = Math.floor(totalInches / 12);
  if (totalInches <= 0 || feet > MAX_CONVERTED_FEET) return null;
  return { feet: String(feet), inches: String(totalInches % 12) };
}

/** Feet and inches written the way the report stores them: "5.6" is 5 ft 6 in and "5.10" is 5 ft 10 in. */
export function heightValueFromFeetInches(feet: string, inches: string): string {
  return `${feet}.${inches}`;
}

/** The reverse: whatever is left of the dot is feet, whatever is right of it is inches (never a fraction of a foot). */
export function feetInchesFromHeightValue(stored: string): { feet: string; inches: string } {
  const [feet = "", inches = ""] = stored.split(".");
  return { feet, inches };
}

export function lbToKg(lb: string): string | null {
  const value = parseMeasurement(lb);
  return value === null ? null : conversionText(value * KG_PER_LB);
}

export function kgToLb(kg: string): string | null {
  const value = parseMeasurement(kg);
  return value === null ? null : conversionText(value / KG_PER_LB);
}

export function inchesToCm(inches: string): string | null {
  const value = parseMeasurement(inches);
  return value === null ? null : conversionText((value * 254) / 100);
}

export function cmToInches(cm: string): string | null {
  const value = parseMeasurement(cm);
  return value === null ? null : conversionText((value * 100) / 254);
}

export type HeightUnit = "ft in" | "cm";
export type WeightUnit = "Lb" | "Kg";
export type WaistUnit = "In" | "cm";

export type HeightEntry = { feet: string; inches: string; cm: string };
export type WeightEntry = { lb: string; kg: string };
export type WaistEntry = { inches: string; cm: string };

/*
 * What a unit switch shows. `source` is the unit the person LAST ENTERED the measurement in (typing or the wheel); the other
 * unit is a conversion of it, shown but never treated as something entered, so switching back returns exactly what was
 * typed (165.5 cm -> ft/in -> cm is 165.5 again, not 165.1). The same rules as glucoseEntryForUnit:
 *  - target === source, or nothing entered yet (source null): the entry comes back untouched. No value is invented.
 *  - the entered value cannot be converted (empty, half a height, not a number): the entry comes back untouched too.
 *    Nothing the person typed is ever wiped by a switch.
 */

export function heightEntryForUnit(target: HeightUnit, entry: HeightEntry, source: HeightUnit | null): HeightEntry {
  if (source === null || source === target) return entry;
  if (source === "ft in") {
    const cm = feetInchesToCm(entry.feet, entry.inches);
    return cm === null ? entry : { ...entry, cm };
  }
  const converted = cmToFeetInches(entry.cm);
  return converted === null ? entry : { ...entry, feet: converted.feet, inches: converted.inches };
}

export function weightEntryForUnit(target: WeightUnit, entry: WeightEntry, source: WeightUnit | null): WeightEntry {
  if (source === null || source === target) return entry;
  if (source === "Lb") {
    const kg = lbToKg(entry.lb);
    return kg === null ? entry : { ...entry, kg };
  }
  const lb = kgToLb(entry.kg);
  return lb === null ? entry : { ...entry, lb };
}

export function waistEntryForUnit(target: WaistUnit, entry: WaistEntry, source: WaistUnit | null): WaistEntry {
  if (source === null || source === target) return entry;
  if (source === "In") {
    const cm = inchesToCm(entry.inches);
    return cm === null ? entry : { ...entry, cm };
  }
  const inches = cmToInches(entry.cm);
  return inches === null ? entry : { ...entry, inches };
}

/** The unit on show, the unit the person last entered the measurement in (null: nothing yet), and both units' fields. */
export type UnitState<Unit, Entry> = { unit: Unit; source: Unit | null; entry: Entry };

/*
 * A unit switch as one step. When the person has entered something in the unit on show but nothing has been recorded as the
 * source yet (a draft or a resumed entry), what is on show IS the source.
 */

export function switchHeightUnit(state: UnitState<HeightUnit, HeightEntry>, target: HeightUnit): UnitState<HeightUnit, HeightEntry> {
  if (target === state.unit) return state;
  const { entry } = state;
  const hasEntry = state.unit === "cm" ? entry.cm !== "" : entry.feet !== "" || entry.inches !== "";
  const source = state.source ?? (hasEntry ? state.unit : null);
  return { unit: target, source, entry: heightEntryForUnit(target, entry, source) };
}

export function switchWeightUnit(state: UnitState<WeightUnit, WeightEntry>, target: WeightUnit): UnitState<WeightUnit, WeightEntry> {
  if (target === state.unit) return state;
  const { entry } = state;
  const hasEntry = state.unit === "Lb" ? entry.lb !== "" : entry.kg !== "";
  const source = state.source ?? (hasEntry ? state.unit : null);
  return { unit: target, source, entry: weightEntryForUnit(target, entry, source) };
}

export function switchWaistUnit(state: UnitState<WaistUnit, WaistEntry>, target: WaistUnit): UnitState<WaistUnit, WaistEntry> {
  if (target === state.unit) return state;
  const { entry } = state;
  const hasEntry = state.unit === "In" ? entry.inches !== "" : entry.cm !== "";
  const source = state.source ?? (hasEntry ? state.unit : null);
  return { unit: target, source, entry: waistEntryForUnit(target, entry, source) };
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

/**
 * The entries after a wheel puts `field` on `reported`, or null when the report is only the wheel placing itself (nothing is
 * written then). Only `field` can change: no other entry is initialised, completed or overwritten by it.
 *
 * `entries` must be the NEWEST ones - including the write made by the report just before this one. A wheel can report twice
 * before the screen has rendered again (a quick drag away and back); judging the second report against the last render would
 * still see the old entry, take the report for the wheel placing itself, and drop it, leaving the field on a number the wheel
 * no longer shows. `restingLabel` null: every report is a choice (the wheel never covers a typed entry).
 */
export function applyWheelEntry<T extends Record<string, string>>(
  entries: T,
  field: keyof T & string,
  reported: string,
  options: readonly string[],
  restingLabel: string | null
): T | null {
  if (restingLabel !== null && !shouldAcceptWheelValue(entries[field], reported, options, restingLabel)) return null;
  return { ...entries, [field]: reported };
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

/**
 * Each number is judged on its own range; the first problem found, systolic before diastolic, is reported. With one of the
 * two chosen the message names the other one: "blood pressure is required" would not say which number is still missing.
 */
export function validateBloodPressure(systolic: string, diastolic: string): RangeError | null {
  if (!systolic.trim() && !diastolic.trim()) return validateSystolic(systolic);
  if (!systolic.trim()) return { key: "validation.systolicRequired" };
  const systolicProblem = validateSystolic(systolic);
  if (systolicProblem) return systolicProblem;
  if (!diastolic.trim()) return { key: "validation.diastolicRequired" };
  return validateDiastolic(diastolic);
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
  const noWhole = !whole.trim();
  const noPoint = !point.trim();
  if (noWhole && noPoint) return { key: "validation.fieldRequired", fieldKey: "bloodGlucoseLevel" };
  // One of the two wheels is chosen: say which one is not.
  if (noWhole) return { key: "validation.glucoseMmolWholeRequired" };
  if (noPoint) return { key: "validation.glucoseMmolPointRequired" };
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
