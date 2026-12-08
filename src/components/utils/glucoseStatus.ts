/**
 * Whether a blood glucose reading is low, normal or high, for the report's recommendations.
 *
 * Pure functions (no React / React Native), so they are unit tested directly.
 *
 * The reading keeps every decimal it was entered with. 3.9 mmol/L is 70.2 mg/dL (normal), not 3 mmol/L = 54 mg/dL (low): the
 * value is converted and compared as it is, and nothing is rounded before the comparison. A reading that cannot be used
 * (missing, not a number, zero or negative) gives null - no status at all - never "low", "normal" or "high" by default.
 */

export type GlucoseStatus = "low" | "normal" | "high";
export type GlucoseUnit = "mg/dL" | "mmol/L";

/**
 * mg/dL = mmol/L x 18, the app-wide conversion (the same factor as MG_DL_PER_MMOL_L in assessmentRanges, which a test keeps
 * equal; it is repeated here so this file needs no imports).
 */
const MG_DL_PER_MMOL_L = 18;

/** The rules, in mg/dL. Unchanged from the table the report screen has always used. */
const LOW_BELOW_MG_DL = 70;
const FASTING_ADULT_HIGH_ABOVE_MG_DL = 130;
const FASTING_CHILD_HIGH_ABOVE_MG_DL = 180;
const AFTER_MEAL_HIGH_FROM_MG_DL = 180;

/**
 * Classify a reading. `value` is in `unit`; `age` (whole years) only matters while fasting, and an age that is not known
 * uses the adult range.
 *
 *  - below 70 mg/dL: low (fasting or after a meal)
 *  - fasting: high above 130 mg/dL for age 13 and over or unknown; above 180 mg/dL for under 13
 *  - after a meal: high from 180 mg/dL
 *  - otherwise normal
 */
export function classifyGlucose(
  value: number,
  unit: GlucoseUnit,
  isFasting: boolean,
  age?: number | null
): GlucoseStatus | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  if (unit !== "mg/dL" && unit !== "mmol/L") return null;

  const valueMgDl = unit === "mmol/L" ? value * MG_DL_PER_MMOL_L : value;
  if (valueMgDl < LOW_BELOW_MG_DL) return "low";

  if (isFasting) {
    const highAbove =
      typeof age === "number" && Number.isFinite(age) && age < 13
        ? FASTING_CHILD_HIGH_ABOVE_MG_DL
        : FASTING_ADULT_HIGH_ABOVE_MG_DL;
    return valueMgDl > highAbove ? "high" : "normal";
  }
  return valueMgDl >= AFTER_MEAL_HIGH_FROM_MG_DL ? "high" : "normal";
}

/** The fields of a report that hold the glucose reading, the meal state and the age (the report screen's route params). */
export type GlucoseReportFields = {
  selectedGlucoseUnit?: string | null;
  bloodGlucoseFasting?: string | null;
  bloodGlucosePostMeal?: string | null;
  bloodGlucose_mg?: string | null;
  bloodGlucose_mmol?: string | null;
  blood_glucose_mmol_points?: string | null;
  fasting?: boolean | null;
  age?: string | number | null;
};

export type GlucoseReportReading = {
  measurement: "fasting" | "postMeal" | "unspecified";
  value: string;
  unit: GlucoseUnit;
  status: GlucoseStatus | null;
};

/** mg/dL as entered ("95", or "95.5" if a decimal was stored), else null. */
function parseMgDl(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * mmol/L from its two stored parts: the whole number ("3") and the decimal digits ("9") are 3.9. A report saved without the
 * decimal digit (before the form had one) is the whole number: 7 is 7.0.
 */
function parseMmol(whole: unknown, point: unknown): number | null {
  if (typeof whole !== "string" || !/^\d+$/.test(whole.trim())) return null;
  const pointText = point === undefined || point === null ? "" : typeof point === "string" ? point.trim() : null;
  if (pointText === null || !/^\d*$/.test(pointText)) return null;
  const value = Number(pointText === "" ? whole.trim() : `${whole.trim()}.${pointText}`);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * The reading a report holds, in the unit it was entered in; null when there is none or it is not a usable number.
 * "mg/dL" reads the mg/dL field; any other unit reads the mmol/L fields (as the report screen has always done).
 */
export function glucoseReadingFromReport(fields: GlucoseReportFields): { value: number; unit: GlucoseUnit } | null {
  if (fields.selectedGlucoseUnit === "mg/dL") {
    const value = parseMgDl(fields.bloodGlucose_mg);
    return value === null ? null : { value, unit: "mg/dL" };
  }
  const value = parseMmol(fields.bloodGlucose_mmol, fields.blood_glucose_mmol_points);
  return value === null ? null : { value, unit: "mmol/L" };
}

/** Whole years from the report's age text; undefined (so the adult range) when it is not a whole number. */
function wholeYears(raw: unknown): number | undefined {
  if (typeof raw === "number") return Number.isInteger(raw) && raw > 0 ? raw : undefined;
  if (typeof raw !== "string" || !/^\d{1,3}$/.test(raw.trim())) return undefined;
  const years = Number(raw.trim());
  return years > 0 ? years : undefined;
}

/** The status of the glucose reading a report holds; null when it holds no usable reading. */
export function glucoseStatusForReport(fields: GlucoseReportFields): GlucoseStatus | null {
  const reading = glucoseReadingFromReport(fields);
  if (reading === null) return null;
  return classifyGlucose(reading.value, reading.unit, Boolean(fields.fasting), wholeYears(fields.age));
}

/** Separate report readings retain their own meal context. Older records fall back to their one legacy reading. */
export function glucoseReadingsForReport(fields: GlucoseReportFields & { bloodGlucose?: string | null }): GlucoseReportReading[] {
  const unit: GlucoseUnit = fields.selectedGlucoseUnit === "mmol/L" ? "mmol/L" : "mg/dL";
  const explicitReadings = fields.bloodGlucoseFasting !== undefined || fields.bloodGlucosePostMeal !== undefined;
  if (explicitReadings) {
    return ([
      ["fasting", fields.bloodGlucoseFasting],
      ["postMeal", fields.bloodGlucosePostMeal],
    ] as const).flatMap(([measurement, raw]) => {
      const text = typeof raw === "string" ? raw.trim() : "";
      const value = parseMgDl(text);
      if (!text || value === null) return [];
      return [{
        measurement,
        value: text,
        unit,
        status: classifyGlucose(value, unit, measurement === "fasting", wholeYears(fields.age)),
      }];
    });
  }

  const reading = glucoseReadingFromReport(fields);
  if (reading === null) {
    const legacyValue = typeof fields.bloodGlucose === "string" ? fields.bloodGlucose.trim() : "";
    const value = parseMgDl(legacyValue);
    if (!legacyValue || value === null) return [];
    const measurement = typeof fields.fasting === "boolean" ? (fields.fasting ? "fasting" : "postMeal") : "unspecified";
    return [{
      measurement,
      value: legacyValue,
      unit,
      status: classifyGlucose(value, unit, fields.fasting === true, wholeYears(fields.age)),
    }];
  }

  const valueText = reading.unit === "mg/dL"
    ? (typeof fields.bloodGlucose_mg === "string" ? fields.bloodGlucose_mg.trim() : String(reading.value))
    : [fields.bloodGlucose_mmol, fields.blood_glucose_mmol_points].filter((part) => typeof part === "string" && part !== "").join(".") || String(reading.value);
  const measurement = typeof fields.fasting === "boolean" ? (fields.fasting ? "fasting" : "postMeal") : "unspecified";
  return [{
    measurement,
    value: valueText,
    unit: reading.unit,
    status: classifyGlucose(reading.value, reading.unit, fields.fasting === true, wholeYears(fields.age)),
  }];
}
