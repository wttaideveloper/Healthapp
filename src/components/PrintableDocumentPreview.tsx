import React from "react";
import { Image, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useTranslation } from "react-i18next";

import { useResponsiveLayout } from "./utils/layout";

type DocType = "Report" | "Questionnaire";

type PreviewQuestion = {
  question: string;
  note?: string;
  options: string[];
};

const QUESTIONS: PreviewQuestion[] = [
  { question: "howOftenEatBreakfast", note: "breakfastNote", options: ["lessThan2Days", "twoToFourDays", "fiveToSixDays", "everyday"] },
  { question: "howOftenSnack", options: ["severalTimesDay", "onceDay", "fewTimesWeek", "rarelyNever"] },
  { question: "howManyFruitsVeggies", note: "fruitsVeggiesNote", options: ["0-2", "3-4", "5+"] },
  { question: "howManyWholeGrains", note: "wholeGrainsNote", options: ["none", "1-2", "3+"] },
  { question: "howManyNutsSeeds", note: "nutsSeedsNote", options: ["0-2", "3-4", "5+"] },
  { question: "howOftenRedMeat", options: ["threeOrMoreTimesWeek", "onceTwiceMonth", "never"] },
  { question: "howOftenExercise", options: ["rarely", "oneTwoDaysWeek", "threeFourDaysWeek", "fiveMoreDaysWeek"] },
  { question: "howIsWeight", options: ["severelyOverweight", "moderatelyOverweight", "underweight", "healthyWeight"] },
  { question: "howOftenSleep", options: ["twoOrFewerDays", "threeFourDays", "fiveSixDays", "everyday"] },
  { question: "whatIsTobaccoHistory", options: ["currentlyUse", "quitLessThanTwoYears", "quitOverTwoYears", "neverUsed"] },
  { question: "howManyAlcohol", note: "alcoholNote", options: ["excessiveAlcohol", "1-7", "none"] },
  { question: "howRateSpirituality", options: ["noInterest", "moderatelySpiritual", "deeplySpiritual"] },
];

const INTERESTS = [
  "Is_WeightManagement",
  "Is_FitAndExercise",
  "Is_StopSmoking",
  "Is_HealthyCooking",
  "Is_StressReduction",
  "Is_PreventHeartDisease",
  "Is_DepressionRecovery",
  "Is_ReversingDiabetes",
  "Is_NaturalRemedies",
  "Is_SpiritualHealth",
  "Is_ImprovingMentalPerformance",
  "Is_Other",
];

const REPORT_RECOMMENDATIONS = [
  { title: "maintainBloodGlucose", description: "maintainHighBloodGlucoseDesc" },
  { title: "maintainBloodPressure", description: "maintainHighBloodPressureDesc" },
  ...Array.from({ length: 12 }, (_, index) => ({
    title: `Rs_${index + 1}_title`,
    description: `Rs_${index + 1}_desc`,
  })),
];

type Props = {
  docType: DocType;
  previewAsset: number;
  previewAspectRatio: number;
};

/**
 * The PNGs are page-one snapshots of the print PDFs, so their two-column content cannot reflow.
 * Keep those exact paper previews on wide layouts and render a localized, reflowing screen preview
 * on compact layouts. This component never participates in PDF generation.
 */
const PrintableDocumentPreview: React.FC<Props> = ({ docType, previewAsset, previewAspectRatio }) => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const { isWideLayout } = useResponsiveLayout();
  const responsive = !isWideLayout;
  const twoColumns = width >= 620;

  if (!responsive) {
    return (
      <View style={styles.paperImageFrame}>
        <Image
          source={previewAsset}
          style={[styles.paperImage, { aspectRatio: previewAspectRatio }]}
          resizeMode="contain"
          accessibilityLabel={t(docType === "Report" ? "PrintReport" : "PrintQuestion")}
        />
      </View>
    );
  }

  const fields = docType === "Questionnaire"
    ? ["Is_Name", "gender", "age", "weight", "height", "BloodPressure", "BloodGlucose", "BMI"]
    : ["Is_Name", "gender", "age", "height", "weight", "BloodPressure", "BloodGlucose", "BMI"];

  const questionColumns = twoColumns
    ? [QUESTIONS.slice(0, Math.ceil(QUESTIONS.length / 2)), QUESTIONS.slice(Math.ceil(QUESTIONS.length / 2))]
    : [QUESTIONS];
  const recommendationColumns = twoColumns
    ? [REPORT_RECOMMENDATIONS.slice(0, 7), REPORT_RECOMMENDATIONS.slice(7)]
    : [REPORT_RECOMMENDATIONS];

  return (
    <View style={styles.paper}>
      <View style={styles.brandHeader}>
        <View style={styles.brandMark}>
          <View style={styles.brandMarkLight} />
          <View style={styles.brandMarkDark} />
        </View>
        <Text style={styles.brandText}>Health Expo{"\n"}<Text style={styles.brandTextStrong}>RESOURCES</Text></Text>
        <Text style={styles.documentTitle}>
          {t(docType === "Report" ? "discoverHealthAge" : "printableQuestionnaireTitle")}
        </Text>
      </View>

      {docType === "Questionnaire" ? (
        <>
          <View style={styles.fieldsGrid}>
            {fields.map((field) => (
              <View key={field} style={[styles.field, twoColumns && styles.fieldTablet]}>
                <Text style={styles.fieldLabel}>{t(field)}</Text>
                <View style={styles.answerLine} />
              </View>
            ))}
          </View>

          <View style={styles.questionsGrid}>
            {questionColumns.map((column, columnIndex) => (
              <View key={columnIndex} style={[styles.questionColumn, twoColumns && styles.questionColumnTablet]}>
                {column.map((question) => (
                  <View key={question.question} style={styles.questionBlock}>
                    <Text style={styles.questionTitle}>
                      {t(question.question)}
                      {question.note ? <Text style={styles.questionNote}> {t(question.note)}</Text> : null}
                    </Text>
                    {question.options.map((option, optionIndex) => (
                      <View key={`${question.question}-${optionIndex}`} style={styles.optionRow}>
                        <View style={styles.checkbox} />
                        <Text style={styles.optionText}>{t(option)}</Text>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            ))}
          </View>

          <View style={styles.interestsBlock}>
            <Text style={styles.sectionTitle}>{t("Is_Interests")}</Text>
            <View style={styles.interestsGrid}>
              {INTERESTS.map((interest) => (
                <View key={interest} style={[styles.interestItem, twoColumns && styles.interestItemTablet]}>
                  <View style={styles.checkbox} />
                  <Text style={styles.optionText}>{t(interest)}</Text>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.contactBlock}>
            {[
              { key: "Is_Address", label: t("Is_Address") },
              { key: "city", label: "City" },
              { key: "state", label: "State" },
              { key: "Is_Email", label: t("Is_Email") },
              { key: "Is_Zip", label: t("Is_Zip") },
              { key: "Is_Phone", label: t("Is_Phone") },
            ].map((field) => (
              <View key={field.key} style={styles.contactField}>
                <Text style={styles.contactLabel}>{field.label}</Text>
                <View style={styles.contactLine} />
              </View>
            ))}
          </View>
        </>
      ) : (
        <>
          <Text style={styles.introText}>{t("Rs_HealthyHabitsParagraph")}</Text>
          <View style={styles.customizedBlock}>
            <Text style={styles.sectionTitle}>{t("Rs_CustomizedReport")}</Text>
            <View style={styles.reportFieldsGrid}>
              {fields.map((field) => (
                <View key={field} style={[styles.reportField, twoColumns && styles.reportFieldTablet]}>
                  <Text style={styles.fieldLabel}>{t(field)}</Text>
                  <View style={styles.answerLine} />
                </View>
              ))}
            </View>
            <View style={styles.ageSummaryRow}>
              {["Rs_CurrentAge", "Rs_HealthAge", "Rs_PotentialAge"].map((field) => (
                <View key={field} style={styles.ageSummaryItem}>
                  <Text style={styles.ageSummaryLabel}>{t(field)}</Text>
                  <View style={styles.ageSummaryLine} />
                </View>
              ))}
            </View>
          </View>

          <View style={styles.recommendationsBlock}>
            <Text style={styles.sectionTitle}>{t("Rs_Recommendations")}</Text>
            <View style={styles.recommendationsGrid}>
              {recommendationColumns.map((column, columnIndex) => (
                <View key={columnIndex} style={[styles.recommendationColumn, twoColumns && styles.recommendationColumnTablet]}>
                  {column.map((recommendation) => (
                    <View key={recommendation.title} style={styles.recommendation}>
                      <View style={styles.recommendationMarker} />
                      <View style={styles.recommendationBody}>
                        <Text style={styles.recommendationTitle}>{t(recommendation.title)}</Text>
                        <Text style={styles.recommendationText}>{t(recommendation.description)}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </View>
        </>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  paperImageFrame: {
    width: "100%",
    alignItems: "center",
  },
  paperImage: {
    width: "100%",
    maxWidth: 560,
    borderWidth: 1,
    borderColor: "#D8E1EB",
    borderRadius: 4,
    backgroundColor: "#FFFFFF",
  },
  paper: {
    width: "100%",
    maxWidth: 920,
    alignSelf: "center",
    padding: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D8E1EB",
    borderRadius: 8,
    shadowColor: "#233B56",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  brandHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingBottom: 14,
    borderBottomWidth: 2,
    borderBottomColor: "#2E477B",
  },
  brandMark: {
    width: 25,
    height: 31,
    flexDirection: "row",
    alignItems: "center",
  },
  brandMarkLight: {
    width: 9,
    height: 28,
    backgroundColor: "#38A6D1",
  },
  brandMarkDark: {
    width: 9,
    height: 23,
    marginLeft: 3,
    backgroundColor: "#2E477B",
  },
  brandText: {
    color: "#476181",
    fontSize: 10,
    lineHeight: 12,
  },
  brandTextStrong: {
    color: "#2E477B",
    fontWeight: "800",
  },
  documentTitle: {
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: "#39A4D0",
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 21,
    fontWeight: "800",
    textAlign: "center",
  },
  fieldsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingVertical: 13,
    borderBottomWidth: 2,
    borderBottomColor: "#2E477B",
  },
  field: {
    flexGrow: 1,
    flexBasis: "45%",
    minWidth: 110,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  fieldTablet: {
    flexBasis: "22%",
  },
  fieldLabel: {
    flexShrink: 0,
    color: "#344967",
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "700",
  },
  answerLine: {
    flex: 1,
    minWidth: 18,
    height: 16,
    backgroundColor: "#E2EBF8",
    borderRadius: 2,
  },
  questionsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 18,
    paddingTop: 15,
  },
  questionColumn: {
    width: "100%",
    gap: 15,
  },
  questionColumnTablet: {
    width: "47%",
    minWidth: 0,
  },
  questionBlock: {
    minWidth: 0,
  },
  questionTitle: {
    color: "#202A39",
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  questionNote: {
    color: "#687789",
    fontSize: 11,
    lineHeight: 16,
    fontWeight: "400",
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    marginTop: 4,
  },
  checkbox: {
    width: 10,
    height: 10,
    marginTop: 3,
    flexShrink: 0,
    backgroundColor: "#DCE8F7",
  },
  optionText: {
    flex: 1,
    minWidth: 0,
    color: "#384451",
    fontSize: 13,
    lineHeight: 19,
  },
  interestsBlock: {
    marginTop: 18,
    paddingTop: 13,
    borderTopWidth: 2,
    borderTopColor: "#2E477B",
  },
  sectionTitle: {
    marginBottom: 10,
    color: "#263B5C",
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "800",
  },
  interestsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  interestItem: {
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
  },
  interestItemTablet: {
    width: "48%",
  },
  contactBlock: {
    marginTop: 16,
    marginHorizontal: -18,
    marginBottom: -18,
    paddingHorizontal: 18,
    paddingVertical: 13,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    backgroundColor: "#304A7D",
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  contactField: {
    flexGrow: 1,
    flexBasis: "40%",
    minWidth: 115,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  contactLabel: {
    color: "#E8EEF8",
    fontSize: 12,
    fontWeight: "600",
  },
  contactLine: {
    flex: 1,
    minWidth: 14,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.55)",
  },
  introText: {
    marginTop: 14,
    color: "#3D4754",
    fontSize: 14,
    lineHeight: 21,
  },
  customizedBlock: {
    marginTop: 15,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#D9E1EB",
  },
  reportFieldsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
  },
  reportField: {
    flexGrow: 1,
    flexBasis: "45%",
    minWidth: 120,
    minHeight: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  reportFieldTablet: {
    flexBasis: "22%",
  },
  ageSummaryRow: {
    marginTop: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 9,
  },
  ageSummaryItem: {
    flexGrow: 1,
    flexBasis: "28%",
    minWidth: 110,
    padding: 8,
    borderRadius: 6,
    backgroundColor: "#F2F6FC",
  },
  ageSummaryLabel: {
    color: "#344967",
    fontSize: 11,
    lineHeight: 15,
    fontWeight: "700",
  },
  ageSummaryLine: {
    height: 19,
    marginTop: 4,
    borderRadius: 3,
    backgroundColor: "#DDE7F5",
  },
  recommendationsBlock: {
    marginTop: 16,
    paddingTop: 13,
    borderTopWidth: 2,
    borderTopColor: "#2E477B",
  },
  recommendationsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 16,
  },
  recommendationColumn: {
    width: "100%",
    gap: 13,
  },
  recommendationColumnTablet: {
    width: "47%",
    minWidth: 0,
  },
  recommendation: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  recommendationMarker: {
    width: 9,
    height: 9,
    marginTop: 4,
    backgroundColor: "#DCE8F7",
  },
  recommendationBody: {
    flex: 1,
    minWidth: 0,
  },
  recommendationTitle: {
    color: "#0878A7",
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "700",
  },
  recommendationText: {
    marginTop: 2,
    color: "#3F4B57",
    fontSize: 13,
    lineHeight: 19,
  },
});

export default PrintableDocumentPreview;
