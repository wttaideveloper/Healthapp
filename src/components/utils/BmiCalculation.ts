/**
 * Body mass index: weight in kilograms / (height in metres x height in metres).
 *
 * Pure functions (no React / React Native), so they are unit tested directly. The weight and height are the decimal values
 * the person entered ("68.5" kg, "165.5" cm, "154.5" lb); nothing here truncates them. The BMI itself is only rounded by
 * calculateBMIValues, for display - its category (calculateBMI) is chosen from the unrounded value.
 *
 * A height or weight that does not give a real BMI (missing, not a number, zero or negative, an unknown unit, inches above
 * 11) gives null, never NaN, Infinity or a made-up number.
 */

/** Kilograms in a pound: the factor the app has always used. */
const KG_PER_LB = 0.453592;
const METRES_PER_INCH = 0.0254;
const CM_PER_METRE = 100;

/** A positive, finite number from the text the form stores ("68.5", "68,5") or a number, else null. Never rounds or truncates. */
function positiveDecimal(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(",", ".");
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** The weight in kilograms; null when it is not a positive number or the unit is neither "Kg" nor "Lb". */
function weightInKg(weight: unknown, weightUnit: unknown): number | null {
  const value = positiveDecimal(weight);
  if (value === null || typeof weightUnit !== "string") return null;
  const unit = weightUnit.trim().toLowerCase();
  if (unit === "lb" || unit === "lbs") return value * KG_PER_LB;
  if (unit === "kg") return value;
  return null;
}

/**
 * The height in metres; null when it is not a positive height or the unit is neither "cm" nor "ft in".
 * Feet and inches are stored as "feet.inches" ("5.10" is 5 feet 10 inches, "5.1" is 5 feet 1 inch), inches 0 to 11.
 */
function heightInMetres(height: unknown, heightUnit: unknown): number | null {
  if (typeof heightUnit !== "string") return null;
  const unit = heightUnit.trim().toLowerCase();
  if (unit === "cm") {
    const cm = positiveDecimal(height);
    return cm === null ? null : cm / CM_PER_METRE;
  }
  if (unit === "ft in") {
    if (typeof height !== "string") return null;
    const match = /^(\d+)(?:\.(\d+))?$/.exec(height.trim());
    if (!match) return null;
    const feet = Number(match[1]);
    const inches = match[2] === undefined ? 0 : Number(match[2]);
    if (inches > 11) return null;
    const totalInches = feet * 12 + inches;
    return totalInches > 0 ? totalInches * METRES_PER_INCH : null;
  }
  return null;
}

/**
 * The BMI, unrounded, from weight and height in the units they were entered in; null when it cannot be calculated.
 * weightUnit: "Kg" | "Lb". heightUnit: "cm" | "ft in".
 */
export const bmiFromMeasurements = (
  weight: number | string | null | undefined,
  weightUnit: string | null | undefined,
  height: string | null | undefined,
  heightUnit: string | null | undefined
): number | null => {
  const kilograms = weightInKg(weight, weightUnit);
  const metres = heightInMetres(height, heightUnit);
  if (kilograms === null || metres === null) return null;
  const bmi = kilograms / (metres * metres);
  return Number.isFinite(bmi) && bmi > 0 ? bmi : null;
};

export const calculateBMI = (
  weight: number | string | null | undefined,
  weightUnit: string | null | undefined,
  height: string | null | undefined,
  heightUnit: string | null | undefined
) => {
  const bmi = bmiFromMeasurements(weight, weightUnit, height, heightUnit);

  // A height or weight that does not give a real BMI has no category to suggest (the person chooses one themselves).
  if (bmi === null) return null;

  return bmiCategory(bmi);
};

/**
 * The weight category for a finite, positive BMI (CDC adult categories: under 18.5, 18.5 to under 25, 25 to under 30, 30 and over).
 *
 * The bands are contiguous. They used to be `< 24.9` and `>= 25`, which sent every BMI from 24.9 up to (not including) 25
 * - for example 24.93 - to "severelyOverweight", and `< 29.9` then ended the "moderately" band early. BMI is a decimal, so
 * the value between the bands has to belong to one of them.
 */
export const bmiCategory = (bmi: number): { text: string; points: number } => {
  if (bmi < 18.5) return { text: "underweight", points: 0 };
  if (bmi < 25) return { text: "healthyWeight", points: 1 };
  if (bmi < 30) return { text: "moderatelyOverweight", points: 0 };
  return { text: "severelyOverweight", points: 0 };
};

/** The BMI rounded to one decimal place, for display (23.7); null when it cannot be calculated. */
export const calculateBMIValues = (
  weight: number | string | null | undefined,
  weightUnit: string | null | undefined,
  height: string | null | undefined,
  heightUnit: string | null | undefined
): number | null => {
  const bmi = bmiFromMeasurements(weight, weightUnit, height, heightUnit);
  if (bmi === null) return null;
  const shown = parseFloat(bmi.toFixed(1));
  // A BMI that rounds to 0.0 is not a BMI to show.
  return shown > 0 ? shown : null;
};
