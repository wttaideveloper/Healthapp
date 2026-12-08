export type InterestAnswer = { questionId: number; text: string; points: number };

export type InterestResumeParams = {
  totalScore: number;
  answers: InterestAnswer[];
  reportData: {
    name?: string;
    height?: string;
    age?: string;
    gender?: string;
    weight?: string;
    heightValue: string;
    weightValue: string;
    bloodGlucose?: string;
    bloodGlucoseFasting?: string;
    bloodGlucosePostMeal?: string;
    bloodPressure?: string;
    fasting?: boolean;
    bloodPressureSys: string;
    bloodPressureDia: string;
    bloodGlucose_mg: string;
    bloodGlucose_mmol: string;
    selectedGlucoseUnit: string;
    blood_glucose_mmol_points: string;
    selectedWeightUnit: string;
    selectedHeightUnit: string;
    selectedWaistUnit?: string;
    waist_Circumference_In?: string;
    waist_Circumference_In_points?: string;
    waist_Circumference_Cm?: string;
    waist_Circumference_Cm_points?: string;
  };
};

/** Left undefined when absent, so the form keeps what it has instead of being handed an empty answer. */
const optionalString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

export const resolveInterestReportName = (editedName: string, previousName?: string): string =>
  editedName.trim() || previousName?.trim() || "Unknown";

/** Reconstruct the existing InterestScreen route from a report created by the assessment flow. */
export const buildInterestResumeParams = (
  data: Record<string, unknown> | null | undefined,
  answerList: unknown
): InterestResumeParams | null => {
  if (!data || !Array.isArray(answerList) || answerList.length !== 12) return null;
  const answers = answerList as InterestAnswer[];
  const questionIds = new Set(answers.map((answer) => answer?.questionId));
  if (
    answers.some((answer) => !answer || !Number.isInteger(answer.questionId) || typeof answer.text !== "string" || !Number.isFinite(answer.points)) ||
    questionIds.size !== 12 ||
    !data.age ||
    !data.heightValue ||
    !data.weightValue
  ) return null;

  return {
    totalScore: answers.reduce((sum, answer) => sum + answer.points, 0),
    answers,
    reportData: {
      name: typeof data.name === "string" ? data.name : "",
      height: typeof data.height === "string" ? data.height : "",
      age: String(data.age),
      gender: typeof data.gender === "string" ? data.gender : "",
      weight: typeof data.weight === "string" ? data.weight : "",
      heightValue: String(data.heightValue),
      weightValue: String(data.weightValue),
      bloodGlucose: typeof data.bloodGlucose === "string" ? data.bloodGlucose : "",
      bloodGlucoseFasting: optionalString(data.bloodGlucoseFasting),
      bloodGlucosePostMeal: optionalString(data.bloodGlucosePostMeal),
      bloodPressure: typeof data.bloodPressure === "string" ? data.bloodPressure : "",
      fasting: Boolean(data.fasting),
      bloodPressureSys: typeof data.bloodPressureSys === "string" ? data.bloodPressureSys : "",
      bloodPressureDia: typeof data.bloodPressureDia === "string" ? data.bloodPressureDia : "",
      bloodGlucose_mg: typeof data.bloodGlucose_mg === "string" ? data.bloodGlucose_mg : "",
      bloodGlucose_mmol: typeof data.bloodGlucose_mmol === "string" ? data.bloodGlucose_mmol : "",
      selectedGlucoseUnit: typeof data.selectedGlucoseUnit === "string" ? data.selectedGlucoseUnit : "mg/dL",
      blood_glucose_mmol_points: typeof data.blood_glucose_mmol_points === "string" ? data.blood_glucose_mmol_points : "",
      selectedWeightUnit: typeof data.selectedWeightUnit === "string" ? data.selectedWeightUnit : "Lb",
      selectedHeightUnit: typeof data.selectedHeightUnit === "string" ? data.selectedHeightUnit : "ft in",
      selectedWaistUnit: optionalString(data.selectedWaistUnit),
      waist_Circumference_In: optionalString(data.waist_Circumference_In),
      waist_Circumference_In_points: optionalString(data.waist_Circumference_In_points),
      waist_Circumference_Cm: optionalString(data.waist_Circumference_Cm),
      waist_Circumference_Cm_points: optionalString(data.waist_Circumference_Cm_points),
    },
  };
};
