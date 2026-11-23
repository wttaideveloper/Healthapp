export type MedicalSource = {
  /** i18n keys for the localized title / description (see components/i18n.ts). */
  titleKey: string;
  descriptionKey: string;
  /**
   * English text. It is the i18n `defaultValue`, so a language that has not been given a
   * translation yet shows the English wording rather than a raw key.
   */
  title: string;
  description: string;
  url: string;
};

export const CORE_MEDICAL_SOURCES: MedicalSource[] = [
  {
    titleKey: "Rs_MedicalSource1Title",
    descriptionKey: "Rs_MedicalSource1Desc",
    title: "Alameda County Study and lifestyle habits",
    description: "Background research connecting lifestyle habits with longevity and mortality risk.",
    url: "https://pubmed.ncbi.nlm.nih.gov/3097736/",
  },
  {
    titleKey: "Rs_MedicalSource2Title",
    descriptionKey: "Rs_MedicalSource2Desc",
    title: "Adventist Health Study longevity findings",
    description: "Research summary on smoking, body weight, exercise, diet, nuts, and life expectancy.",
    url: "https://adventisthealthstudy.org/studies/AHS-1/findings-longevity",
  },
  {
    titleKey: "Rs_MedicalSource3Title",
    descriptionKey: "Rs_MedicalSource3Desc",
    title: "CDC adult BMI categories",
    description: "BMI formula, adult BMI ranges, and CDC reminder that BMI is a screening measure.",
    url: "https://www.cdc.gov/bmi/adult-calculator/bmi-categories.html",
  },
  {
    titleKey: "Rs_MedicalSource4Title",
    descriptionKey: "Rs_MedicalSource4Desc",
    title: "American Heart Association blood pressure categories",
    description: "Adult blood pressure categories and guidance to confirm results with a clinician.",
    url: "https://www.heart.org/en/health-topics/high-blood-pressure/understanding-blood-pressure-readings",
  },
  {
    titleKey: "Rs_MedicalSource5Title",
    descriptionKey: "Rs_MedicalSource5Desc",
    title: "CDC diabetes testing",
    description: "Fasting glucose and glucose tolerance ranges used for diabetes and prediabetes screening.",
    url: "https://www.cdc.gov/diabetes/diabetes-testing/index.html",
  },
  {
    titleKey: "Rs_MedicalSource6Title",
    descriptionKey: "Rs_MedicalSource6Desc",
    title: "CDC blood sugar targets",
    description: "Typical blood sugar targets and guidance to personalize targets with a care team.",
    url: "https://www.cdc.gov/diabetes/treatment/index.html",
  },
];

type Translate = (key: string, options?: { defaultValue?: string }) => string;

/**
 * Title and description of a source in the active language. Shared by the on-screen report,
 * the generated report PDF and the About screen so they always agree. Languages without a
 * translation yet fall back to the English text.
 */
export const getLocalizedSource = (
  source: MedicalSource,
  t: Translate
): { title: string; description: string; url: string } => ({
  title: t(source.titleKey, { defaultValue: source.title }),
  description: t(source.descriptionKey, { defaultValue: source.description }),
  url: source.url,
});

/**
 * Maps each assessment question to the citation that backs the guidance behind
 * it. Apple Guideline 1.4.1 requires medical information to carry sources that
 * are easy for the user to find, including in the profile-creation flow where
 * the weight question is auto-classified from the user's BMI.
 *
 * Every URL here is reused from REPORT_SOURCE_BY_TOPIC below - no new or
 * invented references.
 */
export const QUESTION_SOURCE_BY_KEY: Record<string, keyof typeof REPORT_SOURCE_BY_TOPIC> = {
  howOftenEatBreakfast: "breakfast",
  howOftenSnack: "snacking",
  howManyFruitsVeggies: "fruitsVegetables",
  howManyWholeGrains: "wholeGrains",
  howManyNutsSeeds: "nuts",
  howOftenRedMeat: "redMeat",
  howOftenExercise: "exercise",
  howIsWeight: "weight",
  howOftenSleep: "sleep",
  whatIsTobaccoHistory: "tobacco",
  howManyAlcohol: "alcohol",
  howRateSpirituality: "spirituality",
};

/** Citation for a question key, or null when the question has no medical claim. */
export const getQuestionSourceUrl = (questionKey: string): string | null => {
  const topic = QUESTION_SOURCE_BY_KEY[questionKey];
  return topic ? REPORT_SOURCE_BY_TOPIC[topic] : null;
};

export const REPORT_SOURCE_BY_TOPIC = {
  breakfast: "https://www.cdc.gov/healthy-weight-growth/be-sugar-smart/index.html",
  snacking: "https://pubmed.ncbi.nlm.nih.gov/34144310/",
  fruitsVegetables: "https://www.cdc.gov/nutrition/features/eat-more-fruits-vegetables.html",
  wholeGrains: "https://www.cdc.gov/nchs/products/databriefs/db341.htm",
  nuts: "https://adventisthealthstudy.org/studies/AHS-1/findings-nuts",
  redMeat: "https://www.who.int/news-room/questions-and-answers/item/cancer-carcinogenicity-of-the-consumption-of-red-meat-and-processed-meat",
  exercise: "https://health.gov/our-work/nutrition-physical-activity/physical-activity-guidelines",
  weight: "https://www.cdc.gov/bmi/adult-calculator/bmi-categories.html",
  sleep: "https://www.nhlbi.nih.gov/health/sleep/why-sleep-important",
  tobacco: "https://www.cdc.gov/tobacco/about/benefits-of-quitting.html",
  alcohol: "https://www.who.int/news/item/04-01-2023-no-level-of-alcohol-consumption-is-safe-for-our-health",
  spirituality: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3671693/",
  bloodGlucose: "https://www.cdc.gov/diabetes/diabetes-testing/index.html",
  bloodPressure: "https://www.heart.org/en/health-topics/high-blood-pressure/understanding-blood-pressure-readings",
};
