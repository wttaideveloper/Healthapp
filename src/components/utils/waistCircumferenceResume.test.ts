import test from "node:test";
import assert from "node:assert/strict";
import {
  restoreWaistCircumference,
  waistCircumferenceResumeFields,
} from "./waistCircumferenceResume.ts";

test("waist circumference values and selected unit survive returning from assessment questions", () => {
  const entered = {
    selectedWaistUnit: "cm" as const,
    waist_Circumference_In: "32",
    waist_Circumference_In_points: "5",
    waist_Circumference_Cm: "82",
    waist_Circumference_Cm_points: "5",
  };

  // The form clears its route draft when starting the question flow, then restores from route params on Back.
  const resumed = restoreWaistCircumference(
    {
      selectedWaistUnit: "In" as const,
      waist_Circumference_In: "",
      waist_Circumference_In_points: "",
      waist_Circumference_Cm: "",
      waist_Circumference_Cm_points: "",
    },
    waistCircumferenceResumeFields(entered)
  );

  assert.deepEqual(resumed, entered);
});

test("restoring waist fields does not overwrite other restored assessment answers", () => {
  const clearedForm = {
    name: "",
    blood_glucose_mg: "",
    selectedWaistUnit: "In",
    waist_Circumference_In: "",
    waist_Circumference_In_points: "",
    waist_Circumference_Cm: "",
    waist_Circumference_Cm_points: "",
  };
  const prefill = {
    name: "Sam Taylor",
    blood_glucose_mg: "145",
    selectedWaistUnit: "cm",
    waist_Circumference_In: "32",
    waist_Circumference_In_points: "",
    waist_Circumference_Cm: "81",
    waist_Circumference_Cm_points: "",
  };

  const restored = {
    ...clearedForm,
    name: prefill.name,
    blood_glucose_mg: prefill.blood_glucose_mg,
    ...restoreWaistCircumference(clearedForm, prefill),
  };

  assert.equal(restored.name, "Sam Taylor");
  assert.equal(restored.blood_glucose_mg, "145");
  assert.equal(restored.waist_Circumference_Cm, "81");
});

test("missing resume fields preserve the current waist answer", () => {
  const current = {
    selectedWaistUnit: "cm" as const,
    waist_Circumference_In: "32",
    waist_Circumference_In_points: "",
    waist_Circumference_Cm: "81",
    waist_Circumference_Cm_points: "",
  };

  assert.deepEqual(restoreWaistCircumference(current, {}), current);
});
