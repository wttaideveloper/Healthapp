// Run with: node --test src/components/utils/assessmentRanges.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import {
  AGE_LIMITS,
  BLOOD_PRESSURE_LIMITS,
  GLUCOSE_MG_DL_LIMITS,
  HEALTH_AGE_TABLE_MAX_AGE,
  MG_DL_PER_MMOL_L,
  ageOptions,
  diastolicOptions,
  glucoseEntryForUnit,
  glucoseMgOptions,
  isBeyondHealthAgeTable,
  mgToMmolTenths,
  mmolFields,
  mmolPointOptions,
  mmolTenthsToMg,
  mmolToTenths,
  mmolWholeOptions,
  sanitizeSingleDigit,
  sanitizeWholeNumber,
  shouldAcceptWheelValue,
  systolicOptions,
  validateAge,
  validateBloodPressure,
  validateDiastolic,
  validateGlucose,
  validateGlucoseMg,
  validateGlucoseMmol,
  validateSystolic,
  type GlucoseEntry,
} from "./assessmentRanges.ts";

/* ------------------------------------------------------------------------------------------------ age */

test("age: 16 to 100 are accepted, including 80 and 100", () => {
  for (const age of ["16", "17", "45", "79", "80", "81", "99", "100"]) {
    assert.equal(validateAge(age), null, age);
  }
});

test("age: above 100 is rejected, and so is below the minimum", () => {
  for (const age of ["101", "150", "999", "15", "0"]) {
    const error = validateAge(age);
    assert.equal(error?.key, "validation.ageRange", age);
    assert.deepEqual(error?.values, { min: 16, max: 100 });
  }
});

test("age: empty, negative, decimal, spaced and non-numeric text is rejected", () => {
  assert.equal(validateAge("")?.key, "validation.fieldRequired");
  assert.equal(validateAge("   ")?.key, "validation.fieldRequired");
  for (const bad of ["-20", "20.5", "2 0", "abc", "20a", "1e2", "+30", "0x20", "１００"]) {
    assert.equal(validateAge(bad)?.key, "validation.ageRange", bad);
  }
});

test("age: a three-digit age can be typed (the box used to cut input at two digits)", () => {
  assert.equal(sanitizeWholeNumber("100", 3), "100");
  assert.equal(sanitizeWholeNumber("1000", 3), "100");
  assert.equal(validateAge(sanitizeWholeNumber("100", 3)), null);
});

test("age: the wheel offers every age from 16 to 100, once, in order", () => {
  const options = ageOptions();
  assert.equal(options[0], "16");
  assert.equal(options[options.length - 1], "100");
  assert.equal(options.length, 85);
  assert.equal(new Set(options).size, options.length);
  assert.ok(options.includes("80") && options.includes("81") && options.includes("100"));
  assert.equal(AGE_LIMITS.max, 100);
});

test("age: every age the wheel offers passes validation (picker and manual entry agree)", () => {
  for (const option of ageOptions()) assert.equal(validateAge(option), null, option);
});

test("age: the Health Age table coverage constant matches the spreadsheet", () => {
  const file = new URL("../../../assets/files/Health_Age_Table.xlsx", import.meta.url);
  const workbook = XLSX.read(readFileSync(file), { type: "buffer" });
  const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
  const ages = rows
    .slice(1)
    .map((row) => Number(row[0]))
    .filter((age) => Number.isFinite(age) && age > 0);
  assert.equal(
    Math.max(...ages),
    HEALTH_AGE_TABLE_MAX_AGE,
    "Health_Age_Table.xlsx changed: update HEALTH_AGE_TABLE_MAX_AGE (and this is the place to relax the 'not available' note)"
  );
  assert.equal(Math.min(...ages), AGE_LIMITS.min);
});

test("age: ages beyond the table are flagged so their Health Age is shown as not available", () => {
  assert.equal(isBeyondHealthAgeTable(80), false);
  assert.equal(isBeyondHealthAgeTable(81), true);
  assert.equal(isBeyondHealthAgeTable(100), true);
  assert.equal(isBeyondHealthAgeTable(Number.NaN), false);
});

/* ------------------------------------------------------------------------------------------ typed text */

test("whole-number text: digits only, no leading zeros, nothing negative or fractional survives", () => {
  assert.equal(sanitizeWholeNumber("12a3", 3), "123");
  assert.equal(sanitizeWholeNumber("-120", 3), "120");
  assert.equal(sanitizeWholeNumber("12.5", 3), "125");
  assert.equal(sanitizeWholeNumber("007", 3), "7");
  assert.equal(sanitizeWholeNumber("000", 3), "");
  assert.equal(sanitizeWholeNumber("", 3), "");
  assert.equal(sanitizeSingleDigit("0"), "0", "0 is a real decimal digit (5.0)");
  assert.equal(sanitizeSingleDigit("78"), "7");
  assert.equal(sanitizeSingleDigit("x"), "");
});

/* ------------------------------------------------------------------------------------ blood pressure */

test("blood pressure: normal readings are accepted", () => {
  assert.equal(validateBloodPressure("120", "80"), null);
  assert.equal(validateBloodPressure("90", "60"), null);
  assert.equal(validateBloodPressure("110", "70"), null);
});

test("blood pressure: the old limits (159 / 139) no longer block real high readings", () => {
  for (const [sys, dia] of [["160", "100"], ["180", "120"], ["200", "140"], ["220", "150"], ["250", "180"]]) {
    assert.equal(validateBloodPressure(sys, dia), null, `${sys}/${dia}`);
  }
});

test("blood pressure: the limits themselves are accepted and one beyond is rejected", () => {
  const { systolic, diastolic } = BLOOD_PRESSURE_LIMITS;
  assert.equal(systolic.max, 300);
  assert.equal(diastolic.max, 200);
  assert.equal(validateSystolic("300"), null);
  assert.equal(validateSystolic("301")?.key, "validation.systolicRange");
  assert.equal(validateDiastolic("200"), null);
  assert.equal(validateDiastolic("201")?.key, "validation.diastolicRange");
  assert.equal(validateSystolic(String(systolic.min)), null);
  assert.equal(validateSystolic(String(systolic.min - 1))?.key, "validation.systolicRange");
  assert.equal(validateDiastolic(String(diastolic.min)), null);
  assert.equal(validateDiastolic(String(diastolic.min - 1))?.key, "validation.diastolicRange");
});

test("blood pressure: values above the maximum are rejected, never lowered to it", () => {
  const error = validateBloodPressure("500", "80");
  assert.equal(error?.key, "validation.systolicRange");
  assert.deepEqual(error?.values, { min: 50, max: 300 });
  assert.equal(validateBloodPressure("120", "250")?.key, "validation.diastolicRange");
});

test("blood pressure: systolic and diastolic are validated independently, each on its own range", () => {
  // 250 is fine as a systolic but far above the diastolic maximum; 150 is fine as a diastolic and not a systolic problem.
  assert.equal(validateSystolic("250"), null);
  assert.equal(validateDiastolic("250")?.key, "validation.diastolicRange");
  assert.equal(validateDiastolic("150"), null);
  assert.equal(validateSystolic("40")?.key, "validation.systolicRange");
  assert.equal(validateDiastolic("40"), null, "40 is above the diastolic minimum even though it is below the systolic one");
  // A bad value in one never changes the verdict on the other.
  assert.equal(validateBloodPressure("120", "999")?.key, "validation.diastolicRange");
  assert.equal(validateBloodPressure("999", "80")?.key, "validation.systolicRange");
  // Both bad: the first problem is reported, deterministically.
  assert.equal(validateBloodPressure("999", "999")?.key, "validation.systolicRange");
});

test("blood pressure: empty, negative, decimal and non-numeric text is rejected", () => {
  assert.equal(validateSystolic("")?.key, "validation.fieldRequired");
  assert.equal(validateDiastolic("  ")?.key, "validation.fieldRequired");
  for (const bad of ["-120", "120.5", "12o", "abc", "1,20", "٣٠٠"]) {
    assert.equal(validateSystolic(bad)?.key, "validation.systolicRange", bad);
    assert.equal(validateDiastolic(bad)?.key, "validation.diastolicRange", bad);
  }
});

test("blood pressure: both wheels cover their whole range and agree with manual entry", () => {
  const sys = systolicOptions();
  const dia = diastolicOptions();
  assert.deepEqual([sys[0], sys[sys.length - 1]], ["50", "300"]);
  assert.deepEqual([dia[0], dia[dia.length - 1]], ["30", "200"]);
  assert.ok(sys.includes("120") && dia.includes("80"), "the usual starting positions are still on the wheels");
  assert.ok(sys.includes("159") && dia.includes("139"), "the old maximums are still there");
  for (const option of sys) assert.equal(validateSystolic(option), null, option);
  for (const option of dia) assert.equal(validateDiastolic(option), null, option);
});

/* ------------------------------------------------------------------------------------ blood glucose */

test("glucose: existing normal values still work in both units", () => {
  for (const mg of ["70", "90", "99", "100", "140", "180"]) assert.equal(validateGlucoseMg(mg), null, mg);
  assert.equal(validateGlucoseMmol("5", "5"), null);
  assert.equal(validateGlucoseMmol("7", "8"), null);
  assert.equal(validateGlucoseMmol("3", "9"), null);
});

test("glucose: high readings are accepted, up to 1000 mg/dL", () => {
  for (const mg of ["181", "250", "400", "600", "999", "1000"]) assert.equal(validateGlucoseMg(mg), null, mg);
  assert.equal(GLUCOSE_MG_DL_LIMITS.max, 1000);
});

test("glucose: above the maximum or below the minimum is rejected, never changed", () => {
  const high = validateGlucoseMg("1001");
  assert.equal(high?.key, "validation.glucoseMgRange");
  assert.deepEqual(high?.values, { min: 20, max: 1000 });
  assert.equal(validateGlucoseMg("5000")?.key, "validation.glucoseMgRange");
  assert.equal(validateGlucoseMg("19")?.key, "validation.glucoseMgRange");
  assert.equal(validateGlucoseMg("20"), null);
});

test("glucose: empty, negative, decimal and non-numeric mg/dL is rejected", () => {
  assert.equal(validateGlucoseMg("")?.key, "validation.fieldRequired");
  for (const bad of ["-100", "100.5", "1o0", "abc", "1,000"]) {
    assert.equal(validateGlucoseMg(bad)?.key, "validation.glucoseMgRange", bad);
  }
});

test("glucose: mmol/L is accepted across the converted range and rejected beyond it", () => {
  assert.equal(validateGlucoseMmol("1", "1"), null, "1.1 mmol/L = 20 mg/dL");
  assert.equal(validateGlucoseMmol("1", "0")?.key, "validation.glucoseMmolRange", "1.0 is below the minimum");
  assert.equal(validateGlucoseMmol("33", "3"), null, "33.3 mmol/L ~ 600 mg/dL");
  assert.equal(validateGlucoseMmol("55", "6"), null, "55.6 mmol/L ~ 1000 mg/dL");
  const high = validateGlucoseMmol("55", "7");
  assert.equal(high?.key, "validation.glucoseMmolRange");
  assert.deepEqual(high?.values, { min: 1.1, max: 55.6 });
  assert.equal(validateGlucoseMmol("99", "9")?.key, "validation.glucoseMmolRange");
  // Nothing chosen asks for the reading; one wheel chosen asks for the other one by name.
  assert.equal(validateGlucoseMmol("", "")?.key, "validation.fieldRequired");
  assert.equal(validateGlucoseMmol("", "5")?.key, "validation.glucoseMmolWholeRequired");
  assert.equal(validateGlucoseMmol("5", "")?.key, "validation.glucoseMmolPointRequired");
  assert.equal(validateGlucoseMmol("-5", "5")?.key, "validation.glucoseMmolRange");
  assert.equal(validateGlucoseMmol("5", "x")?.key, "validation.glucoseMmolRange");
});

test("glucose: validation follows the unit that is selected", () => {
  const entry: GlucoseEntry = { mg: "250", mmolWhole: "", mmolPoint: "" };
  assert.equal(validateGlucose("mg/dL", entry), null);
  assert.equal(validateGlucose("mmol/L", entry)?.key, "validation.fieldRequired");
});

test("glucose: mg/dL to mmol/L uses 18 and rounds to one decimal place without floating-point drift", () => {
  assert.equal(MG_DL_PER_MMOL_L, 18);
  assert.equal(mgToMmolTenths(90), 50, "90 mg/dL = 5.0 mmol/L");
  assert.equal(mgToMmolTenths(100), 56, "100 mg/dL = 5.6 mmol/L");
  assert.equal(mgToMmolTenths(180), 100, "180 mg/dL = 10.0 mmol/L");
  assert.equal(mgToMmolTenths(70), 39, "70 mg/dL = 3.9 mmol/L");
  assert.equal(mgToMmolTenths(250), 139, "250 mg/dL = 13.9 mmol/L");
  assert.equal(mgToMmolTenths(600), 333);
  assert.equal(mgToMmolTenths(1000), 556);
  assert.equal(mgToMmolTenths(20), 11);
});

test("glucose: mmol/L to mg/dL uses 18 and returns a whole number", () => {
  assert.equal(mmolTenthsToMg(50), 90);
  assert.equal(mmolTenthsToMg(56), 101);
  assert.equal(mmolTenthsToMg(100), 180);
  assert.equal(mmolTenthsToMg(333), 599, "33.3 mmol/L = 599.4 mg/dL");
  assert.equal(mmolTenthsToMg(11), 20);
});

test("glucose: a mmol/L reading is read from its two fields exactly", () => {
  assert.equal(mmolToTenths("5", "6"), 56);
  assert.equal(mmolToTenths("5", "0"), 50);
  assert.equal(mmolToTenths("12", ""), 120);
  assert.equal(mmolToTenths("", "5"), null);
  assert.equal(mmolToTenths("5", "55"), null);
  assert.deepEqual(mmolFields(56), { whole: "5", point: "6" });
  assert.deepEqual(mmolFields(50), { whole: "5", point: "0" });
  assert.deepEqual(mmolFields(556), { whole: "55", point: "6" });
});

test("glucose: the wheels cover the full range in both units", () => {
  const mg = glucoseMgOptions();
  assert.deepEqual([mg[0], mg[mg.length - 1]], ["20", "1000"]);
  assert.ok(mg.includes("100") && mg.includes("180") && mg.includes("181"));
  for (const option of mg) assert.equal(validateGlucoseMg(option), null, option);

  const whole = mmolWholeOptions();
  assert.deepEqual([whole[0], whole[whole.length - 1]], ["1", "55"]);
  assert.ok(whole.includes("5"), "5.x mmol/L is on the wheel (it used to start at 50)");
  assert.deepEqual(mmolPointOptions(), ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]);
});

test("glucose unit switch: a value entered in mg/dL appears converted in mmol/L", () => {
  const entered: GlucoseEntry = { mg: "100", mmolWhole: "", mmolPoint: "" };
  const switched = glucoseEntryForUnit("mmol/L", entered, "mg/dL");
  assert.deepEqual(switched, { mg: "100", mmolWhole: "5", mmolPoint: "6" });
  assert.equal(validateGlucose("mmol/L", switched), null);
});

test("glucose unit switch: a value entered in mmol/L appears converted in mg/dL", () => {
  const entered: GlucoseEntry = { mg: "", mmolWhole: "7", mmolPoint: "8" };
  const switched = glucoseEntryForUnit("mg/dL", entered, "mmol/L");
  assert.deepEqual(switched, { mg: "140", mmolWhole: "7", mmolPoint: "8" });
});

test("glucose unit switch: going back and forth never changes what the person entered", () => {
  // 100 mg/dL converts to 5.6 mmol/L, which would convert back to 101. The original must come back exactly.
  let entry: GlucoseEntry = { mg: "100", mmolWhole: "", mmolPoint: "" };
  entry = glucoseEntryForUnit("mmol/L", entry, "mg/dL");
  entry = glucoseEntryForUnit("mg/dL", entry, "mg/dL");
  assert.equal(entry.mg, "100");
  for (let i = 0; i < 5; i += 1) {
    entry = glucoseEntryForUnit("mmol/L", entry, "mg/dL");
    entry = glucoseEntryForUnit("mg/dL", entry, "mg/dL");
  }
  assert.equal(entry.mg, "100");

  let mmol: GlucoseEntry = { mg: "", mmolWhole: "5", mmolPoint: "6" };
  mmol = glucoseEntryForUnit("mg/dL", mmol, "mmol/L");
  mmol = glucoseEntryForUnit("mmol/L", mmol, "mmol/L");
  assert.deepEqual([mmol.mmolWhole, mmol.mmolPoint], ["5", "6"]);
});

test("glucose unit switch: editing in the other unit replaces the stale conversion", () => {
  let entry: GlucoseEntry = { mg: "100", mmolWhole: "", mmolPoint: "" };
  entry = glucoseEntryForUnit("mmol/L", entry, "mg/dL");
  // The person now types 9.0 in mmol/L: that becomes the value they entered...
  entry = { ...entry, mmolWhole: "9", mmolPoint: "0" };
  // ...so switching back converts it and overwrites the old mg/dL number.
  entry = glucoseEntryForUnit("mg/dL", entry, "mmol/L");
  assert.equal(entry.mg, "162");
});

test("glucose unit switch: an empty or unreadable entry is not turned into a value", () => {
  assert.deepEqual(glucoseEntryForUnit("mmol/L", { mg: "", mmolWhole: "", mmolPoint: "" }, "mg/dL"), { mg: "", mmolWhole: "", mmolPoint: "" });
  assert.deepEqual(glucoseEntryForUnit("mg/dL", { mg: "", mmolWhole: "", mmolPoint: "" }, "mmol/L"), { mg: "", mmolWhole: "", mmolPoint: "" });
  const untouched: GlucoseEntry = { mg: "100", mmolWhole: "", mmolPoint: "" };
  assert.equal(glucoseEntryForUnit("mmol/L", untouched, null), untouched, "nothing entered: nothing converted");
});

test("glucose unit switch: a high reading converts without being clamped, and is still flagged if out of range", () => {
  const high = glucoseEntryForUnit("mmol/L", { mg: "600", mmolWhole: "", mmolPoint: "" }, "mg/dL");
  assert.deepEqual([high.mmolWhole, high.mmolPoint], ["33", "3"]);
  assert.equal(validateGlucose("mmol/L", high), null);

  const tooHigh = glucoseEntryForUnit("mmol/L", { mg: "2000", mmolWhole: "", mmolPoint: "" }, "mg/dL");
  assert.deepEqual([tooHigh.mmolWhole, tooHigh.mmolPoint], ["111", "1"], "carried over as typed, not capped");
  assert.equal(validateGlucose("mmol/L", tooHigh)?.key, "validation.glucoseMmolRange");
});

/* ------------------------------------------------------------------------------------------------ wheels */

test("wheel: with nothing entered yet, the wheel's position becomes the value (the defaults still fill in)", () => {
  assert.equal(shouldAcceptWheelValue("", "120", systolicOptions(), "120"), true);
  assert.equal(shouldAcceptWheelValue("", "100", glucoseMgOptions(), "100"), true);
});

test("wheel: real movement is accepted", () => {
  assert.equal(shouldAcceptWheelValue("120", "121", systolicOptions(), "120"), true);
  assert.equal(shouldAcceptWheelValue("250", "249", systolicOptions(), "120"), true);
});

test("wheel: a report of the position the wheel was placed at never replaces the entered value", () => {
  const options = systolicOptions();
  // Typed 250: the wheel is placed on 250 and reports 250 - nothing to write.
  assert.equal(shouldAcceptWheelValue("250", "250", options, "120"), false);
  // Typed 301, which the wheel cannot show: it sits on its default 120. When it is remounted and reports 120, that must NOT
  // overwrite the 301 (this used to silently turn an out-of-range reading into 120 and hide the error).
  assert.equal(shouldAcceptWheelValue("301", "120", options, "120"), false);
  assert.equal(shouldAcceptWheelValue("49", "120", options, "120"), false);
  assert.equal(shouldAcceptWheelValue("1001", "100", glucoseMgOptions(), "100"), false);
  assert.equal(shouldAcceptWheelValue("56", "5", mmolWholeOptions(), "5"), false);
});

test("wheel: a typed value the wheel cannot show is still replaced if the person really moves the wheel", () => {
  assert.equal(shouldAcceptWheelValue("301", "121", systolicOptions(), "120"), true);
});
