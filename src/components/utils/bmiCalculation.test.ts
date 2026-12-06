// Run with: node --test src/components/utils/bmiCalculation.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { bmiCategory, bmiFromMeasurements, calculateBMI, calculateBMIValues } from "./BmiCalculation.ts";

/** The formula, written out with the units already in kilograms and metres: BMI = kg / (m x m). */
const bmi = (kg: number, metres: number) => kg / (metres * metres);
const close = (actual: number | null, expected: number, tolerance = 1e-9) => {
  assert.notEqual(actual, null);
  assert.ok(Math.abs((actual as number) - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);
};

/* ------------------------------------------------------------------ the decimal weight is used */

test("68.5 kg at 170 cm is 23.70, not the 23.53 of 68 kg", () => {
  close(bmiFromMeasurements("68.5", "Kg", "170", "cm"), bmi(68.5, 1.7));
  close(bmiFromMeasurements("68.5", "Kg", "170", "cm"), 23.7024, 1e-4);
  assert.equal(calculateBMIValues("68.5", "Kg", "170", "cm"), 23.7);
  // 68 kg for comparison
  close(bmiFromMeasurements("68", "Kg", "170", "cm"), 23.5294, 1e-4);
  assert.equal(calculateBMIValues("68", "Kg", "170", "cm"), 23.5);
  assert.notEqual(calculateBMIValues("68.5", "Kg", "170", "cm"), calculateBMIValues("68", "Kg", "170", "cm"));
});

test("the weight can be a number or its text, with a point or a comma", () => {
  for (const weight of [68.5, "68.5", " 68.5 ", "68,5"]) assert.equal(calculateBMIValues(weight, "Kg", "170", "cm"), 23.7, String(weight));
});

test("weight decimals in kilograms change the BMI by exactly their share", () => {
  for (const kg of ["68", "68.1", "68.25", "68.5", "68.75", "68.9", "69"]) close(bmiFromMeasurements(kg, "Kg", "170", "cm"), bmi(Number(kg), 1.7));
});

test("decimal pounds are converted with the pound factor, not cut first (154.5 lb is 70.08 kg, not 154 lb = 69.85 kg)", () => {
  close(bmiFromMeasurements("154.5", "Lb", "170", "cm"), bmi(154.5 * 0.453592, 1.7));
  close(bmiFromMeasurements("154", "Lb", "170", "cm"), bmi(154 * 0.453592, 1.7));
  assert.ok((bmiFromMeasurements("154.5", "Lb", "170", "cm") as number) > (bmiFromMeasurements("154", "Lb", "170", "cm") as number));
  assert.equal(calculateBMIValues("154.5", "Lb", "170", "cm"), 24.2);
  assert.equal(calculateBMIValues("154", "Lb", "170", "cm"), 24.2);
  assert.equal(calculateBMIValues("150.5", "Lb", "5.10", "ft in"), 21.6);
  assert.equal(calculateBMIValues("151", "Lb", "5.10", "ft in"), 21.7);
});

test("the same body in kilograms and in pounds gives the same BMI", () => {
  close(bmiFromMeasurements("68.5", "Kg", "170", "cm"), bmiFromMeasurements(String(68.5 / 0.453592), "Lb", "170", "cm"), 1e-9);
  close(bmiFromMeasurements("70", "Kg", "5.10", "ft in"), bmiFromMeasurements(String(70 / 0.453592), "Lb", "5.10", "ft in"), 1e-9);
});

/* ------------------------------------------------------------------ the height */

test("decimal height in centimetres is used as entered (165.5 cm, not 165 or 166)", () => {
  close(bmiFromMeasurements("68.5", "Kg", "165.5", "cm"), bmi(68.5, 1.655));
  assert.notEqual(calculateBMIValues("68.5", "Kg", "165.5", "cm"), calculateBMIValues("68.5", "Kg", "165", "cm"));
  assert.notEqual(calculateBMIValues("68.5", "Kg", "165.5", "cm"), calculateBMIValues("68.5", "Kg", "166", "cm"));
  close(bmiFromMeasurements("68.5", "Kg", "165,5", "cm"), bmi(68.5, 1.655));
});

test("feet and inches: 5.10 is 5 feet 10 inches (1.778 m) and 5.1 is 5 feet 1 inch (1.549 m)", () => {
  close(bmiFromMeasurements("70", "Kg", "5.10", "ft in"), bmi(70, 70 * 0.0254));
  close(bmiFromMeasurements("70", "Kg", "5.1", "ft in"), bmi(70, 61 * 0.0254));
  close(bmiFromMeasurements("70", "Kg", "5.0", "ft in"), bmi(70, 60 * 0.0254));
  close(bmiFromMeasurements("70", "Kg", "5", "ft in"), bmi(70, 60 * 0.0254));
  close(bmiFromMeasurements("70", "Kg", "5.11", "ft in"), bmi(70, 71 * 0.0254));
  close(bmiFromMeasurements("70", "Kg", "6.0", "ft in"), bmi(70, 72 * 0.0254));
});

test("centimetres and feet-and-inches agree for the same height (5 ft 10 in = 177.8 cm)", () => {
  close(bmiFromMeasurements("70", "Kg", "5.10", "ft in"), bmiFromMeasurements("70", "Kg", "177.8", "cm"), 1e-9);
});

/* ------------------------------------------------------------------ rounding is for display only */

test("only the displayed BMI is rounded; the underlying value is not", () => {
  const exact = bmiFromMeasurements("68.5", "Kg", "170", "cm") as number;
  assert.notEqual(exact, 23.7);
  assert.equal(calculateBMIValues("68.5", "Kg", "170", "cm"), 23.7);
  assert.equal(bmiFromMeasurements("68.5", "Kg", "170", "cm"), exact, "calling the display function does not change it");
});

test("the category is chosen from the unrounded BMI (24.98 displays as 25 but is still under 25)", () => {
  const exact = bmiFromMeasurements("72.2", "Kg", "170", "cm") as number;
  assert.ok(exact > 24.95 && exact < 25, String(exact));
  assert.equal(calculateBMIValues("72.2", "Kg", "170", "cm"), 25);
  assert.equal(calculateBMI("72.2", "Kg", "170", "cm")?.text, "healthyWeight");
  // 68.5 kg at 165.5 cm is 25.009: displays 25 and is over it.
  assert.equal(calculateBMIValues("68.5", "Kg", "165.5", "cm"), 25);
  assert.equal(calculateBMI("68.5", "Kg", "165.5", "cm")?.text, "moderatelyOverweight");
});

test("the category thresholds are unchanged", () => {
  assert.equal(bmiCategory(18.49).text, "underweight");
  assert.equal(bmiCategory(18.5).text, "healthyWeight");
  assert.equal(bmiCategory(24.99).text, "healthyWeight");
  assert.equal(bmiCategory(25).text, "moderatelyOverweight");
  assert.equal(bmiCategory(29.99).text, "moderatelyOverweight");
  assert.equal(bmiCategory(30).text, "severelyOverweight");
  assert.equal(bmiCategory(18.5).points, 1);
  assert.equal(bmiCategory(30).points, 0);
});

test("calculateBMI still classifies with decimal weights in either unit system", () => {
  assert.equal(calculateBMI("70.5", "Kg", "175", "cm")?.text, "healthyWeight");
  assert.equal(calculateBMI("154.5", "Lb", "5.9", "ft in")?.text, "healthyWeight");
  assert.equal(calculateBMI(95.5, "Kg", "175", "cm")?.text, "severelyOverweight");
});

/* ------------------------------------------------------------------ missing and invalid measurements */

test("a missing or invalid height or weight has no BMI: never NaN, Infinity or 0", () => {
  const cases: Array<[unknown, unknown, unknown, unknown]> = [
    [undefined, "Kg", "170", "cm"],
    [null, "Kg", "170", "cm"],
    ["", "Kg", "170", "cm"],
    ["  ", "Kg", "170", "cm"],
    ["abc", "Kg", "170", "cm"],
    ["68.5kg", "Kg", "170", "cm"],
    ["6 8", "Kg", "170", "cm"],
    ["1e2", "Kg", "170", "cm"],
    ["0x10", "Kg", "170", "cm"],
    ["Infinity", "Kg", "170", "cm"],
    ["NaN", "Kg", "170", "cm"],
    [0, "Kg", "170", "cm"],
    ["0", "Kg", "170", "cm"],
    ["0.0", "Kg", "170", "cm"],
    ["-68.5", "Kg", "170", "cm"],
    [-68.5, "Kg", "170", "cm"],
    [Number.NaN, "Kg", "170", "cm"],
    [Number.POSITIVE_INFINITY, "Kg", "170", "cm"],
    [{}, "Kg", "170", "cm"],
    ["68.5", "Kg", undefined, "cm"],
    ["68.5", "Kg", null, "cm"],
    ["68.5", "Kg", "", "cm"],
    ["68.5", "Kg", "0", "cm"],
    ["68.5", "Kg", "0.0", "cm"],
    ["68.5", "Kg", "-170", "cm"],
    ["68.5", "Kg", "abc", "cm"],
    ["68.5", "Kg", "170cm", "cm"],
    ["68.5", "Kg", "Infinity", "cm"],
    ["68.5", "Kg", "0.0", "ft in"],
    ["68.5", "Kg", "0", "ft in"],
    ["68.5", "Kg", "", "ft in"],
    ["68.5", "Kg", "abc", "ft in"],
    ["68.5", "Kg", "5.12", "ft in"],
    ["68.5", "Kg", "5.75", "ft in"],
    ["68.5", "Kg", "-5.10", "ft in"],
    ["68.5", "Kg", "5.1.1", "ft in"],
    ["68.5", "Kg", ".10", "ft in"],
    ["68.5", "Kg", 5.1, "ft in"],
    // a unit that is neither of the two it is stored in
    ["68.5", "stone", "170", "cm"],
    ["68.5", "", "170", "cm"],
    ["68.5", undefined, "170", "cm"],
    ["68.5", "Kg", "170", "inches"],
    ["68.5", "Kg", "170", ""],
    ["68.5", "Kg", "170", undefined],
    ["68.5", "Kg", "170", null],
  ];
  for (const [weight, weightUnit, height, heightUnit] of cases) {
    const label = JSON.stringify([weight, weightUnit, height, heightUnit]);
    assert.equal(bmiFromMeasurements(weight as never, weightUnit as never, height as never, heightUnit as never), null, label);
    assert.equal(calculateBMIValues(weight as never, weightUnit as never, height as never, heightUnit as never), null, label);
    assert.equal(calculateBMI(weight as never, weightUnit as never, height as never, heightUnit as never), null, label);
  }
});

test("a height so small that its square underflows to 0 has no BMI (not Infinity)", () => {
  const tiny = `0.${"0".repeat(200)}1`;
  assert.ok(Number(tiny) > 0, "a positive number as far as the parser can tell");
  assert.equal(bmiFromMeasurements("68.5", "Kg", tiny, "cm"), null);
  assert.equal(calculateBMIValues("68.5", "Kg", tiny, "cm"), null);
  assert.equal(calculateBMI("68.5", "Kg", tiny, "cm"), null);
});

test("a BMI that rounds to 0.0 is not shown", () => {
  assert.equal(calculateBMIValues("0.001", "Kg", "170", "cm"), null);
});

test("extreme but real numbers stay finite", () => {
  const huge = calculateBMIValues("9999.99", "Kg", "1", "cm");
  assert.ok(typeof huge === "number" && Number.isFinite(huge));
  assert.ok(Number.isFinite(bmiFromMeasurements("0.01", "Kg", "300", "cm") as number));
});

test("unit names are matched without regard to case", () => {
  assert.equal(calculateBMIValues("68.5", "kg", "170", "CM"), 23.7);
  assert.equal(calculateBMIValues("154.5", "lb", "170", "cm"), 24.2);
  assert.equal(calculateBMIValues("154.5", "LB", "5.10", "FT IN"), calculateBMIValues("154.5", "Lb", "5.10", "ft in"));
});
