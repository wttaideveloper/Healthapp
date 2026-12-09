// Run with: node --test src/components/utils/glucoseStatus.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { classifyGlucose, glucoseReadingFromReport, glucoseReadingsForReport, glucoseStatusForReport } from "./glucoseStatus.ts";
import { MG_DL_PER_MMOL_L } from "./assessmentRanges.ts";

/** A report's glucose fields, as the assessment form submits them (and History/Group pass them on). */
const mmolReport = (whole: string, point: string, fasting: boolean, age = "35") => ({
  selectedGlucoseUnit: "mmol/L",
  bloodGlucose_mg: "",
  bloodGlucose_mmol: whole,
  blood_glucose_mmol_points: point,
  fasting,
  age,
});
const mgReport = (mg: string, fasting: boolean, age = "35") => ({
  selectedGlucoseUnit: "mg/dL",
  bloodGlucose_mg: mg,
  bloodGlucose_mmol: "",
  blood_glucose_mmol_points: "",
  fasting,
  age,
});

/* ------------------------------------------------------------------ the audit's examples */

test("3.9 mmol/L is normal (it was classified low because 3.9 was cut to 3 = 54 mg/dL)", () => {
  assert.equal(glucoseStatusForReport(mmolReport("3", "9", true)), "normal", "fasting");
  assert.equal(glucoseStatusForReport(mmolReport("3", "9", false)), "normal", "after a meal");
  assert.equal(classifyGlucose(3.9, "mmol/L", true), "normal");
});

test("7.3 mmol/L fasting is high (it was normal because 7.3 was cut to 7 = 126 mg/dL)", () => {
  assert.equal(glucoseStatusForReport(mmolReport("7", "3", true)), "high");
});

test("7.9 mmol/L fasting is high, and 7.2 stays normal", () => {
  assert.equal(glucoseStatusForReport(mmolReport("7", "9", true)), "high");
  assert.equal(glucoseStatusForReport(mmolReport("7", "2", true)), "normal", "7.2 = 129.6 mg/dL, not above 130");
});

test("7.3 to 7.9 mmol/L after a meal is normal (the after-meal limit is 180 mg/dL = 10.0 mmol/L)", () => {
  for (const point of ["3", "4", "5", "6", "7", "8", "9"]) assert.equal(glucoseStatusForReport(mmolReport("7", point, false)), "normal", `7.${point}`);
});

/* ------------------------------------------------------------------ decimals and the conversion are not rounded */

test("the conversion factor is the app's own (18 mg/dL per mmol/L)", () => {
  assert.equal(MG_DL_PER_MMOL_L, 18);
  // The same reading in either unit gives the same status.
  for (const [mmol, mg] of [[3.9, 70.2], [3.8, 68.4], [7.2, 129.6], [7.3, 131.4], [10, 180], [9.9, 178.2]] as const) {
    for (const fasting of [true, false]) {
      assert.equal(classifyGlucose(mmol, "mmol/L", fasting), classifyGlucose(mg, "mg/dL", fasting), `${mmol} mmol/L = ${mg} mg/dL, fasting ${fasting}`);
    }
  }
});

test("nothing is rounded before the comparison", () => {
  assert.equal(classifyGlucose(69.9, "mg/dL", false), "low", "69.9 is below 70, it is not rounded up to 70");
  assert.equal(classifyGlucose(70, "mg/dL", false), "normal");
  assert.equal(classifyGlucose(130, "mg/dL", true), "normal");
  assert.equal(classifyGlucose(130.4, "mg/dL", true), "high", "130.4 is above 130, it is not rounded down to 130");
  assert.equal(classifyGlucose(179.9, "mg/dL", false), "normal");
  assert.equal(classifyGlucose(180, "mg/dL", false), "high");
  // Two decimals of mmol/L, as a pure function (the form takes one): 3.88 = 69.84 mg/dL is low, 3.89 = 70.02 is normal.
  assert.equal(classifyGlucose(3.88, "mmol/L", false), "low");
  assert.equal(classifyGlucose(3.89, "mmol/L", false), "normal");
});

test("the decimal digit of the stored mmol/L reading is read, whatever its length", () => {
  assert.equal(glucoseReadingFromReport(mmolReport("3", "9", true))?.value, 3.9);
  assert.equal(glucoseReadingFromReport(mmolReport("5", "0", true))?.value, 5, "5.0 is a real reading, not a missing one");
  assert.equal(glucoseReadingFromReport(mmolReport("12", "25", true))?.value, 12.25);
  assert.deepEqual(glucoseReadingFromReport(mmolReport("3", "9", true)), { value: 3.9, unit: "mmol/L" });
});

test("a report saved without the decimal digit is its whole number (7 is 7.0)", () => {
  const legacy = { selectedGlucoseUnit: "mmol/L", bloodGlucose_mmol: "7", fasting: true, age: "35" };
  assert.equal(glucoseReadingFromReport(legacy)?.value, 7);
  assert.equal(glucoseStatusForReport(legacy), "normal");
  assert.equal(glucoseReadingFromReport({ ...legacy, blood_glucose_mmol_points: "" })?.value, 7);
  assert.equal(glucoseReadingFromReport({ ...legacy, blood_glucose_mmol_points: null })?.value, 7);
});

/* ------------------------------------------------------------------ mg/dL */

test("representative mg/dL values, fasting (adult)", () => {
  const expected: Array<[string, string]> = [["20", "low"], ["54", "low"], ["69", "low"], ["70", "normal"], ["99", "normal"], ["100", "normal"], ["126", "normal"], ["130", "normal"], ["131", "high"], ["180", "high"], ["400", "high"], ["1000", "high"]];
  for (const [mg, status] of expected) assert.equal(glucoseStatusForReport(mgReport(mg, true)), status, `${mg} mg/dL fasting`);
});

test("representative mg/dL values, after a meal", () => {
  const expected: Array<[string, string]> = [["69", "low"], ["70", "normal"], ["131", "normal"], ["140", "normal"], ["179", "normal"], ["180", "high"], ["250", "high"]];
  for (const [mg, status] of expected) assert.equal(glucoseStatusForReport(mgReport(mg, false)), status, `${mg} mg/dL after a meal`);
});

test("under 13 the fasting limit is 180 mg/dL; from 13 it is 130", () => {
  assert.equal(classifyGlucose(150, "mg/dL", true, 10), "normal");
  assert.equal(classifyGlucose(180, "mg/dL", true, 10), "normal");
  assert.equal(classifyGlucose(181, "mg/dL", true, 10), "high");
  assert.equal(classifyGlucose(150, "mg/dL", true, 12), "normal");
  assert.equal(classifyGlucose(150, "mg/dL", true, 13), "high");
  assert.equal(classifyGlucose(150, "mg/dL", true, 5), "normal");
  assert.equal(classifyGlucose(150, "mg/dL", true), "high", "no age: the adult range");
  assert.equal(classifyGlucose(150, "mg/dL", true, null), "high");
  assert.equal(classifyGlucose(150, "mg/dL", true, Number.NaN), "high");
  assert.equal(glucoseStatusForReport(mgReport("150", true, "not an age")), "high", "an age that is not a number: the adult range");
});

/* ------------------------------------------------------------------ the rules did not change */

/** The rule table exactly as ReportScreen had it before the fix (its checkGlucoseLevel), kept here as the reference. */
function legacyCheckGlucoseLevel(glucoseValue: number, unit: "mg/dL" | "mmol/L", isFasting: boolean, age?: number): string {
  const valueMgDl = unit === "mmol/L" ? glucoseValue * 18 : glucoseValue;
  if (isFasting) {
    if (valueMgDl < 70) return "low";
    if (age === undefined) {
      if (valueMgDl > 130) return "high";
    } else if (age < 6) {
      if (valueMgDl > 180) return "high";
    } else if (age >= 6 && age <= 12) {
      if (valueMgDl > 180) return "high";
    } else {
      if (valueMgDl > 130) return "high";
    }
    return "normal";
  }
  if (valueMgDl < 70) return "low";
  if (age === undefined || age >= 13) {
    if (valueMgDl >= 180) return "high";
  } else {
    if (valueMgDl >= 180) return "high";
  }
  return "normal";
}

test("every mg/dL reading the form accepts (20 to 1000) is classified exactly as before, at every age and meal state", () => {
  for (const age of [undefined, 1, 5, 6, 10, 12, 13, 16, 35, 80, 100]) {
    for (const fasting of [true, false]) {
      for (let mg = 20; mg <= 1000; mg += 1) {
        assert.equal(classifyGlucose(mg, "mg/dL", fasting, age), legacyCheckGlucoseLevel(mg, "mg/dL", fasting, age), `${mg} mg/dL, fasting ${fasting}, age ${age}`);
      }
    }
  }
});

test("every mmol/L reading the form accepts (1.1 to 55.6) is classified exactly as the old rules classify its true value", () => {
  for (const age of [undefined, 10, 35]) {
    for (const fasting of [true, false]) {
      for (let tenths = 11; tenths <= 556; tenths += 1) {
        const mmol = tenths / 10;
        assert.equal(classifyGlucose(mmol, "mmol/L", fasting, age), legacyCheckGlucoseLevel(mmol, "mmol/L", fasting, age), `${mmol} mmol/L, fasting ${fasting}, age ${age}`);
      }
    }
  }
});

test("every mmol/L reading goes through the report fields to the same status as its value", () => {
  for (let tenths = 11; tenths <= 556; tenths += 1) {
    const whole = String(Math.floor(tenths / 10));
    const point = String(tenths % 10);
    for (const fasting of [true, false]) {
      assert.equal(glucoseStatusForReport(mmolReport(whole, point, fasting)), classifyGlucose(tenths / 10, "mmol/L", fasting, 35), `${whole}.${point}`);
    }
  }
});

test("the old whole-number cut-off really was the bug: it gives a different answer for exactly the audit's readings", () => {
  const cutOff = (whole: string, point: string, fasting: boolean) => legacyCheckGlucoseLevel(parseInt(`${whole}.${point}`), "mmol/L", fasting, 35);
  assert.equal(cutOff("3", "9", true), "low");
  assert.equal(cutOff("7", "3", true), "normal");
  assert.notEqual(cutOff("3", "9", true), glucoseStatusForReport(mmolReport("3", "9", true)));
  assert.notEqual(cutOff("7", "3", true), glucoseStatusForReport(mmolReport("7", "3", true)));
});

/* ------------------------------------------------------------------ missing and invalid input */

test("no reading, or one that is not a number, has no status (it is not low, normal or high by default)", () => {
  const none: Array<Record<string, unknown>> = [
    {},
    { selectedGlucoseUnit: "mg/dL" },
    { selectedGlucoseUnit: "mmol/L" },
    mgReport("", true),
    mgReport("abc", true),
    mgReport("0", true),
    mgReport("-90", true),
    mgReport("9 0", true),
    mgReport("1e3", true),
    mgReport("Infinity", true),
    mgReport("NaN", true),
    { selectedGlucoseUnit: "mg/dL", bloodGlucose_mg: null },
    { selectedGlucoseUnit: "mg/dL", bloodGlucose_mg: 90 },
    mmolReport("", "5", true),
    mmolReport("x", "5", true),
    mmolReport("5", "x", true),
    mmolReport("-5", "5", true),
    mmolReport("5.5", "5", true),
    mmolReport("0", "0", true),
    mmolReport("0", "", true),
    { selectedGlucoseUnit: "mmol/L", bloodGlucose_mmol: null, blood_glucose_mmol_points: "5" },
    { selectedGlucoseUnit: "mmol/L", bloodGlucose_mmol: undefined, blood_glucose_mmol_points: "5" },
    { selectedGlucoseUnit: "mmol/L", bloodGlucose_mmol: "5", blood_glucose_mmol_points: 5 },
    // A mg/dL report does not borrow the mmol/L fields, nor the other way round.
    { selectedGlucoseUnit: "mg/dL", bloodGlucose_mg: "", bloodGlucose_mmol: "7", blood_glucose_mmol_points: "3", fasting: true },
    { selectedGlucoseUnit: "mmol/L", bloodGlucose_mg: "140", bloodGlucose_mmol: "", blood_glucose_mmol_points: "", fasting: true },
  ];
  for (const fields of none) {
    assert.equal(glucoseStatusForReport(fields as never), null, JSON.stringify(fields));
    assert.equal(glucoseReadingFromReport(fields as never), null, JSON.stringify(fields));
  }
});

test("classifyGlucose refuses a value that is not a positive number, and a unit it does not know", () => {
  for (const bad of [0, -1, -70, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(classifyGlucose(bad, "mg/dL", true), null, String(bad));
    assert.equal(classifyGlucose(bad, "mmol/L", false), null, String(bad));
  }
  for (const bad of [undefined, null, "5.5", {}, []]) assert.equal(classifyGlucose(bad as never, "mmol/L", true), null, String(bad));
  assert.equal(classifyGlucose(100, "mg/L" as never, true), null);
  assert.equal(classifyGlucose(100, undefined as never, true), null);
});

test("an unknown unit reads the mmol/L fields, as the report screen always did", () => {
  assert.deepEqual(glucoseReadingFromReport({ bloodGlucose_mmol: "5", blood_glucose_mmol_points: "6", bloodGlucose_mg: "999" }), { value: 5.6, unit: "mmol/L" });
});

test("the meal state is read as the boolean the form stores", () => {
  assert.equal(glucoseStatusForReport({ ...mgReport("150", true), fasting: undefined }), "normal", "no meal state: after a meal");
  assert.equal(glucoseStatusForReport({ ...mgReport("150", true), fasting: null }), "normal");
  assert.equal(glucoseStatusForReport(mgReport("150", true)), "high");
});

/* ------------------------------------------------------------------ separate fasting and after-meal readings (report screen, History, PDF) */

test("fasting and after-meal readings are each classified by their own meal state", () => {
  assert.deepEqual(
    glucoseReadingsForReport({ selectedGlucoseUnit: "mg/dL", bloodGlucoseFasting: "135", bloodGlucosePostMeal: "150", age: "35" }),
    [
      { measurement: "fasting", value: "135", unit: "mg/dL", status: "high" }, // fasting: high above 130
      { measurement: "postMeal", value: "150", unit: "mg/dL", status: "normal" }, // after a meal: high only from 180
    ]
  );
  // The legacy single-reading meal flag does not change readings that carry their own meal state.
  assert.deepEqual(
    glucoseReadingsForReport({ selectedGlucoseUnit: "mg/dL", bloodGlucoseFasting: "95", bloodGlucosePostMeal: "190", fasting: false, age: "35" }).map((reading) => reading.status),
    ["normal", "high"]
  );
});

test("mmol/L readings keep their decimals and unit, and are compared as mg/dL", () => {
  assert.deepEqual(
    glucoseReadingsForReport({ selectedGlucoseUnit: "mmol/L", bloodGlucoseFasting: "7.3", bloodGlucosePostMeal: "3.9", age: "35" }),
    [
      { measurement: "fasting", value: "7.3", unit: "mmol/L", status: "high" }, // 131.4 mg/dL
      { measurement: "postMeal", value: "3.9", unit: "mmol/L", status: "normal" }, // 70.2 mg/dL, not 3 mmol/L
    ]
  );
});

test("a child's fasting reading uses the under-13 limit", () => {
  assert.equal(glucoseReadingsForReport({ bloodGlucoseFasting: "150", age: "10" })[0]?.status, "normal");
  assert.equal(glucoseReadingsForReport({ bloodGlucoseFasting: "150", age: "13" })[0]?.status, "high");
});

test("only the readings that were entered are returned, and none gives no reading and no status", () => {
  assert.deepEqual(glucoseReadingsForReport({ bloodGlucoseFasting: "", bloodGlucosePostMeal: "190" }).map((reading) => [reading.measurement, reading.status]), [["postMeal", "high"]]);
  assert.deepEqual(glucoseReadingsForReport({ bloodGlucoseFasting: "88", bloodGlucosePostMeal: "" }).map((reading) => [reading.measurement, reading.status]), [["fasting", "normal"]]);
  for (const fields of [
    {},
    { bloodGlucoseFasting: "", bloodGlucosePostMeal: "" },
    { bloodGlucoseFasting: "abc", bloodGlucosePostMeal: "0" },
    { bloodGlucoseFasting: null, bloodGlucosePostMeal: null },
    { bloodGlucose: "NA" },
    { bloodGlucose: "" },
  ]) {
    assert.deepEqual(glucoseReadingsForReport(fields), [], JSON.stringify(fields));
  }
});

test("a report saved before the split holds one reading, which keeps its meal state", () => {
  assert.deepEqual(glucoseReadingsForReport(mgReport("95", true)), [{ measurement: "fasting", value: "95", unit: "mg/dL", status: "normal" }]);
  assert.deepEqual(glucoseReadingsForReport(mgReport("190", false)), [{ measurement: "postMeal", value: "190", unit: "mg/dL", status: "high" }]);
  assert.deepEqual(glucoseReadingsForReport(mmolReport("3", "9", true)), [{ measurement: "fasting", value: "3.9", unit: "mmol/L", status: "normal" }]);
  // No meal state was stored: the reading is shown as it is, and classified as after a meal (the same as glucoseStatusForReport).
  assert.deepEqual(
    glucoseReadingsForReport({ selectedGlucoseUnit: "mg/dL", bloodGlucose_mg: "150" }),
    [{ measurement: "unspecified", value: "150", unit: "mg/dL", status: "normal" }]
  );
  // The oldest records only have the plain `bloodGlucose` text.
  assert.deepEqual(glucoseReadingsForReport({ bloodGlucose: "110", fasting: false }), [{ measurement: "postMeal", value: "110", unit: "mg/dL", status: "normal" }]);
});
