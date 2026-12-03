import test from "node:test";
import assert from "node:assert/strict";
import { buildInterestResumeParams, resolveInterestReportName } from "./interestResume.ts";

const answers = Array.from({ length: 12 }, (_, index) => ({
  questionId: index + 1,
  text: `answer-${index + 1}`,
  points: index % 2,
}));

test("report navigation reconstructs the Interest screen with report inputs and answers", () => {
  const params = buildInterestResumeParams({
    name: "A Person", age: "42", gender: "female", height: "5.6", weight: "145",
    heightValue: "5.6", weightValue: "145", bloodGlucose: "92", bloodPressure: "120/80",
    fasting: true, bloodPressureSys: "120", bloodPressureDia: "80", bloodGlucose_mg: "92",
    bloodGlucose_mmol: "", selectedGlucoseUnit: "mg/dL", blood_glucose_mmol_points: "",
    selectedWeightUnit: "Lb", selectedHeightUnit: "ft in",
  }, answers);

  assert.ok(params);
  assert.deepEqual(params.answers, answers);
  assert.equal(params.totalScore, answers.reduce((sum, answer) => sum + answer.points, 0));
  assert.equal(params.reportData.name, "A Person");
  assert.equal(params.reportData.heightValue, "5.6");
  assert.equal(params.reportData.bloodPressureSys, "120");
});

test("the waist answer and its unit survive the trip from the report back to Interests", () => {
  const waist = {
    selectedWaistUnit: "cm", waist_Circumference_In: "32", waist_Circumference_In_points: "",
    waist_Circumference_Cm: "94", waist_Circumference_Cm_points: "",
  };
  const required = { age: "42", heightValue: "5.6", weightValue: "145" };

  const params = buildInterestResumeParams({ ...required, ...waist }, answers);
  assert.ok(params);
  for (const [key, value] of Object.entries(waist)) {
    assert.equal(params.reportData[key as keyof typeof waist], value, key);
  }
  // An older report without a waist answer must not hand the form an empty one.
  assert.equal(buildInterestResumeParams(required, answers)?.reportData.waist_Circumference_Cm, undefined);
});

test("reports without a complete assessment payload have no Interest return target", () => {
  assert.equal(buildInterestResumeParams(undefined, answers), null);
  assert.equal(buildInterestResumeParams({ age: "42", heightValue: "5.6", weightValue: "145" }, answers.slice(0, 11)), null);
  assert.equal(buildInterestResumeParams(
    { age: "42", heightValue: "5.6", weightValue: "145" },
    [...answers.slice(0, 11), { ...answers[11], questionId: 11 }]
  ), null);
});

test("edited Interests name is used for the regenerated report, with the saved name as fallback", () => {
  assert.equal(resolveInterestReportName("  Updated Name  ", "Original Name"), "Updated Name");
  assert.equal(resolveInterestReportName("  ", "Original Name"), "Original Name");
  assert.equal(resolveInterestReportName("", undefined), "Unknown");
});
