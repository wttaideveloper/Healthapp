// Run with: node --test src/components/utils/reportMeasurements.test.ts
//
// The report's BMI and blood glucose status, from the data the report screen is actually given: the assessment form's
// submission, and the saved report that History and Group Details pass back in. The screen itself cannot be rendered in a
// plain node test, so the second half reads its source to make sure it goes through the calculations tested here.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calculateBMIValues } from "./BmiCalculation.ts";
import { glucoseStatusForReport } from "./glucoseStatus.ts";
import { normalizeMeasurement } from "./assessmentRanges.ts";

/** What the report screen shows for BMI: the one-decimal number, or "NA". Mirrors its two lines exactly. */
function reportBmiText(reportData: {
  weightValue?: string;
  heightValue?: string;
  selectedWeightUnit?: string;
  selectedHeightUnit?: string;
}): string {
  const bmiValue = calculateBMIValues(
    reportData.weightValue,
    reportData.selectedWeightUnit ?? "Lb",
    reportData.heightValue,
    reportData.selectedHeightUnit ?? "ft in"
  );
  return bmiValue === null ? "NA" : String(bmiValue);
}

/** The values the assessment form puts in the report's route params (healthAgeTest, "start"). */
function submitted(form: {
  weightUnit: "Kg" | "Lb";
  weightText: string;
  heightUnit: "cm" | "ft in";
  heightCmText?: string;
  feet?: string;
  inches?: string;
}) {
  return {
    selectedWeightUnit: form.weightUnit,
    selectedHeightUnit: form.heightUnit,
    weightValue: normalizeMeasurement(form.weightText),
    heightValue: form.heightUnit === "ft in" ? `${form.feet}.${form.inches}` : normalizeMeasurement(form.heightCmText ?? ""),
  };
}

/* ------------------------------------------------------------------ BMI, from the form's submission */

test("report BMI: 68.5 kg and 170 cm shows 23.7 (not the 23.5 of 68 kg)", () => {
  assert.equal(reportBmiText(submitted({ weightUnit: "Kg", weightText: "68.5", heightUnit: "cm", heightCmText: "170" })), "23.7");
  assert.equal(reportBmiText(submitted({ weightUnit: "Kg", weightText: "68", heightUnit: "cm", heightCmText: "170" })), "23.5");
});

test("report BMI: a weight typed with a comma is the same weight", () => {
  assert.equal(reportBmiText(submitted({ weightUnit: "Kg", weightText: "68,5", heightUnit: "cm", heightCmText: "170" })), "23.7");
});

test("report BMI: decimal pounds with feet and inches (the form's default units)", () => {
  assert.equal(reportBmiText(submitted({ weightUnit: "Lb", weightText: "150.5", heightUnit: "ft in", feet: "5", inches: "10" })), "21.6");
  assert.equal(reportBmiText(submitted({ weightUnit: "Lb", weightText: "151", heightUnit: "ft in", feet: "5", inches: "10" })), "21.7");
  assert.equal(reportBmiText(submitted({ weightUnit: "Lb", weightText: "340", heightUnit: "ft in", feet: "5", inches: "10" })), "48.8");
});

test("report BMI: decimal centimetres", () => {
  assert.equal(reportBmiText(submitted({ weightUnit: "Kg", weightText: "68.5", heightUnit: "cm", heightCmText: "165.5" })), "25");
  assert.equal(reportBmiText(submitted({ weightUnit: "Kg", weightText: "68.5", heightUnit: "cm", heightCmText: "165" })), "25.2");
});

test("report BMI: the unit defaults are the form's (pounds, feet and inches) when a saved report has none", () => {
  assert.equal(reportBmiText({ weightValue: "150.5", heightValue: "5.10" }), "21.6");
});

/* ------------------------------------------------------------------ BMI, from a saved report (History / Group Details) */

test("report BMI: a saved report shows the same BMI as the report it was saved from", () => {
  const form = submitted({ weightUnit: "Kg", weightText: "68.5", heightUnit: "cm", heightCmText: "170" });
  const saved = JSON.parse(JSON.stringify(form)); // saved and loaded again
  assert.equal(reportBmiText(saved), reportBmiText(form));
  assert.equal(reportBmiText(saved), "23.7");
});

test("report BMI: a report without usable height or weight shows NA, never NaN, Infinity or 0", () => {
  const reports: Array<Record<string, string | undefined>> = [
    {},
    { weightValue: undefined, heightValue: undefined },
    { weightValue: "", heightValue: "170", selectedWeightUnit: "Kg", selectedHeightUnit: "cm" },
    { weightValue: "68.5", heightValue: "", selectedWeightUnit: "Kg", selectedHeightUnit: "cm" },
    { weightValue: "68.5", heightValue: "0", selectedWeightUnit: "Kg", selectedHeightUnit: "cm" },
    { weightValue: "0", heightValue: "170", selectedWeightUnit: "Kg", selectedHeightUnit: "cm" },
    { weightValue: "abc", heightValue: "170", selectedWeightUnit: "Kg", selectedHeightUnit: "cm" },
    { weightValue: "68.5", heightValue: "abc", selectedWeightUnit: "Kg", selectedHeightUnit: "cm" },
    { weightValue: "68.5", heightValue: "0.0", selectedWeightUnit: "Kg", selectedHeightUnit: "ft in" },
    { weightValue: "68.5", heightValue: "170", selectedWeightUnit: "stone", selectedHeightUnit: "cm" },
  ];
  for (const report of reports) {
    const text = reportBmiText(report);
    assert.equal(text, "NA", JSON.stringify(report));
    assert.ok(!/NaN|Infinity/.test(text));
  }
});

/* ------------------------------------------------------------------ glucose, from the form's submission and a saved report */

test("report glucose: the audit's readings, as the form submits them", () => {
  const submit = (unit: "mg/dL" | "mmol/L", entry: { mg?: string; whole?: string; point?: string }, fasting: boolean) => ({
    selectedGlucoseUnit: unit,
    bloodGlucose_mg: entry.mg ?? "",
    bloodGlucose_mmol: entry.whole ?? "",
    blood_glucose_mmol_points: entry.point ?? "",
    fasting,
    age: "35",
  });
  assert.equal(glucoseStatusForReport(submit("mmol/L", { whole: "3", point: "9" }, true)), "normal");
  assert.equal(glucoseStatusForReport(submit("mmol/L", { whole: "7", point: "3" }, true)), "high");
  assert.equal(glucoseStatusForReport(submit("mmol/L", { whole: "7", point: "9" }, true)), "high");
  assert.equal(glucoseStatusForReport(submit("mg/dL", { mg: "70" }, true)), "normal");
  assert.equal(glucoseStatusForReport(submit("mg/dL", { mg: "131" }, true)), "high");
  // saved and loaded again
  const saved = JSON.parse(JSON.stringify(submit("mmol/L", { whole: "7", point: "3" }, true)));
  assert.equal(glucoseStatusForReport(saved), "high");
});

test("report glucose: a report with no glucose reading has no status, so no glucose recommendation", () => {
  assert.equal(glucoseStatusForReport({}), null);
  assert.equal(glucoseStatusForReport({ selectedGlucoseUnit: "mg/dL", bloodGlucose_mg: "", fasting: true }), null);
});

/* ------------------------------------------------------------------ the screens go through these calculations (source text) */

const read = (relative: string) => readFileSync(new URL(relative, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const reportScreen = read("../../screens/ReportScreen.tsx");
const countOf = (source: string, needle: string | RegExp) => (typeof needle === "string" ? source.split(needle).length - 1 : (source.match(needle) ?? []).length);

test("screen: the report works out BMI once, from the decimal weight, and shows that one value on screen and in the PDF", () => {
  assert.equal(countOf(reportScreen, "calculateBMIValues("), 1, "one BMI calculation for the whole report");
  assert.match(reportScreen, /calculateBMIValues\(\s*reportData\.weightValue,\s*reportData\.selectedWeightUnit \?\? "Lb",\s*reportData\.heightValue,\s*reportData\.selectedHeightUnit \?\? "ft in"\s*\)/);
  assert.match(reportScreen, /bmi: bmiText,/, "the PDF");
  assert.match(reportScreen, /text=\{bmiText\}/, "the screen");
});

test("screen: nothing cuts the weight, height or glucose reading to a whole number", () => {
  assert.doesNotMatch(reportScreen, /parseInt\([^)]*(weightValue|heightValue|bloodGlucose_mmol|bloodGlucose_mg|blood_glucose_mmol_points)/);
  assert.doesNotMatch(reportScreen, /(Math\.(round|floor|trunc|ceil))\([^)]*(weightValue|heightValue|bloodGlucose)/);
  assert.equal(countOf(reportScreen, "checkGlucoseLevel"), 0, "the glucose rules live in utils/glucoseStatus.ts, once");
});

test("screen: each glucose status comes from the shared classification and is not guessed when there is no reading", () => {
  // The report holds up to two readings (fasting and after a meal), each classified in utils/glucoseStatus.ts with its own meal state.
  assert.equal(countOf(reportScreen, "glucoseReadingsForReport(reportData)"), 1);
  // Only a reading classified "low" or "high" gets a recommendation. No reading gives an empty list, which is not "needs attention".
  assert.match(reportScreen, /glucoseReadings\s*\.filter\(\(reading\) => reading\.status === "low" \|\| reading\.status === "high"\)/);
  assert.match(reportScreen, /const glucoseNeedsAttention = glucoseRecommendations\.length > 0;/);
  assert.doesNotMatch(reportScreen, /glucoseStatusForReport\(/, "the single-reading status is no longer used by the report screen");
  assert.doesNotMatch(reportScreen, /bloodGlucoseStatus !== "normal"/, "a missing reading must not count as needing attention");
});

test("the screens that pass the measurements on do not cut them either", () => {
  const files = [
    "../../screens/healthAgeTest.tsx",
    "../../screens/QuestionsScreen.tsx",
    "../../screens/InterestScreen.tsx",
    "../../screens/HistoryScreen.tsx",
    "../../screens/GroupDetailsScreen.tsx",
    "./interestResume.ts",
  ];
  for (const file of files) {
    assert.doesNotMatch(
      read(file),
      /(parseInt|parseFloat|Math\.(round|floor|trunc|ceil))\([^)]*(weightValue|heightValue|weight_Kg|weight_Lb|height_Cm|bloodGlucose_mmol|bloodGlucose_mg)/,
      `${file} must pass the measurements on as entered`
    );
  }
});
