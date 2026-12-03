export type WaistCircumferenceUnit = string;

export type WaistCircumferenceValues = {
  selectedWaistUnit: WaistCircumferenceUnit;
  waist_Circumference_In: string;
  waist_Circumference_In_points: string;
  waist_Circumference_Cm: string;
  waist_Circumference_Cm_points: string;
};

type PartialWaistCircumferenceValues = Partial<WaistCircumferenceValues>;

export const waistCircumferenceResumeFields = (
  values: PartialWaistCircumferenceValues
): PartialWaistCircumferenceValues => ({
  selectedWaistUnit: values.selectedWaistUnit,
  waist_Circumference_In: values.waist_Circumference_In,
  waist_Circumference_In_points: values.waist_Circumference_In_points,
  waist_Circumference_Cm: values.waist_Circumference_Cm,
  waist_Circumference_Cm_points: values.waist_Circumference_Cm_points,
});

/** Keep the two displayed unit values intact while the assessment is away on its question screens. */
export const restoreWaistCircumference = (
  current: PartialWaistCircumferenceValues,
  saved: PartialWaistCircumferenceValues
): WaistCircumferenceValues => ({
  selectedWaistUnit: saved.selectedWaistUnit ?? current.selectedWaistUnit ?? "In",
  waist_Circumference_In: saved.waist_Circumference_In ?? current.waist_Circumference_In ?? "",
  waist_Circumference_In_points: saved.waist_Circumference_In_points ?? current.waist_Circumference_In_points ?? "",
  waist_Circumference_Cm: saved.waist_Circumference_Cm ?? current.waist_Circumference_Cm ?? "",
  waist_Circumference_Cm_points: saved.waist_Circumference_Cm_points ?? current.waist_Circumference_Cm_points ?? "",
});
