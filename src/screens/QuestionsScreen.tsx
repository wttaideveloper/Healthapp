import {
  Alert,
  BackHandler,
  FlatList,
  Image,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import React from "react";
import Font from "../components/CustomisedFont";
import ProgressBar from "../components/ProgressBar";
import { icons } from "../components/images";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import Button from "../components/Button";
import {
  calculateHealthAge,
  readExcelFile,
} from "../components/utils/readExcel";
import {
  chooseAnswer,
  isOptionSelected,
  isQuestionAnswered,
} from "../components/utils/weightCategory";
import { useTranslation } from "react-i18next";
import { flipIcon, forwardIcon, textAlign } from "../components/utils/rtl";
import { getQuestionSourceUrl } from "../components/utils/medicalSources";
import { type ValidationError } from "../components/utils/localizedValidation";
import { waistCircumferenceResumeFields } from "../components/utils/waistCircumferenceResume";
import { useResponsiveLayout } from "../components/utils/layout";
import {
  ASSESSMENT_DRAFT_GROUP,
  assessmentDraftKey,
  useDiscardDraftWhenRouteRemoved,
  useRouteDraft,
} from "../components/utils/screenDraft";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AssessmentUnavailable from "../components/AssessmentUnavailable";
import { canAskQuestions } from "../components/utils/assessmentData";

type SelectedAnswer = { questionId: number; text: string; points: number };
const NO_ANSWERS: SelectedAnswer[] = [];

type QuestionsProps = DrawerScreenProps<DrawerParamList, "QuestionsScreen">;

const questionsData = [
  {
    id: 1,
    question: "howOftenEatBreakfast",
    subQuestion: "breakfastNote",
    options: [
      { id: 1, text: "lessThan2Days", points: 0 },
      { id: 1, text: "twoToFourDays", points: 0 },
      { id: 1, text: "fiveToSixDays", points: 0.5 },
      { id: 1, text: "everyday", points: 1 },
    ],
  },
  {
    id: 2,
    question: "howOftenSnack",
    options: [
      { id: 2, text: "severalTimesDay", points: 0 },
      { id: 2, text: "onceDay", points: 0 },
      { id: 2, text: "fewTimesWeek", points: 0.5 },
      { id: 2, text: "rarelyNever", points: 1 },
    ],
  },
  {
    id: 3,
    question: "howManyFruitsVeggies",
    subQuestion: "fruitsVeggiesNote",
    options: [
      { id: 3, text: "0-2", points: 0 },
      { id: 3, text: "3-4", points: 0.5 },
      { id: 3, text: "5+", points: 1 },
    ],
  },
  {
    id: 4,
    question: "howManyWholeGrains",
    subQuestion: "wholeGrainsNote",
    options: [
      { id: 4, text: "none", points: 0 },
      { id: 4, text: "1-2", points: 0.5 },
      { id: 4, text: "3+", points: 1 },
    ],
  },
  {
    id: 5,
    question: "howManyNutsSeeds",
    subQuestion: "nutsSeedsNote",
    options: [
      { id: 5, text: "0-2", points: 0 },
      { id: 5, text: "3-4", points: 0.5 },
      { id: 5, text: "5+", points: 1 },
    ],
  },
  {
    id: 6,
    question: "howOftenRedMeat",
    options: [
      { id: 6, text: "threeOrMoreTimesWeek", points: 0 },
      { id: 6, text: "onceTwiceMonth", points: 0.5 },
      { id: 6, text: "never", points: 1 },
    ],
  },
  {
    id: 7,
    question: "howOftenExercise",
    options: [
      { id: 7, text: "rarely", points: 0 },
      { id: 7, text: "oneTwoDaysWeek", points: 0 },
      { id: 7, text: "threeFourDaysWeek", points: 0.5 },
      { id: 7, text: "fiveMoreDaysWeek", points: 1 },
    ],
  },
  {
    id: 8,
    question: "howIsWeight",
    options: [
      { id: 8, text: "severelyOverweight", points: 0 },
      { id: 8, text: "moderatelyOverweight", points: 0 },
      { id: 8, text: "underweight", points: 0 },
      { id: 8, text: "healthyWeight", points: 1 },
    ],
  },
  {
    id: 9,
    question: "howOftenSleep",
    options: [
      { id: 9, text: "twoOrFewerDays", points: 0 },
      { id: 9, text: "threeFourDays", points: 0 },
      { id: 9, text: "fiveSixDays", points: 0.5 },
      { id: 9, text: "everyday", points: 1 },
    ],
  },
  {
    id: 10,
    question: "whatIsTobaccoHistory",
    options: [
      { id: 10, text: "currentlyUse", points: 0 },
      { id: 10, text: "quitLessThanTwoYears", points: 0 },
      { id: 10, text: "quitOverTwoYears", points: 0.5 },
      { id: 10, text: "neverUsed", points: 1 },
    ],
  },
  {
    id: 11,
    question: "howManyAlcohol",
    subQuestion: "alcoholNote",
    options: [
      { id: 11, text: "excessiveAlcohol", points: 0 },
      { id: 11, text: "1-7", points: 0 },
      { id: 11, text: "none", points: 1 },
    ],
  },
  {
    id: 12,
    question: "howRateSpirituality",
    options: [
      { id: 12, text: "noInterest", points: 0 },
      { id: 12, text: "moderatelySpiritual", points: 0.5 },
      { id: 12, text: "deeplySpiritual", points: 1 },
    ],
  },
];

const QuestionsScreen: React.FC<QuestionsProps> = ({ navigation, route }) => {
  const { t } = useTranslation();

  const openSource = React.useCallback((url: string) => {
    Linking.openURL(url).catch(() => undefined);
  }, []);
  const { isWideLayout: isWebDesktop } = useResponsiveLayout();
  const insets = useSafeAreaInsets();
  // Current question and answers live in this route's draft, not component state, so resizing the
  // window across the desktop/mobile breakpoint (which remounts the screen) no longer sends the
  // user back to the first question with every answer cleared. See screenDraft.ts.
  // The answers belong to the assessment, not to this screen instance: after going back to the form and forward again
  // a stack opens a new questions screen, which must show what was already answered.
  const draftKey = assessmentDraftKey(route.params?.assessmentKey, "questions", route.key);
  const [currentIndex, setCurrentIndex] = useRouteDraft(draftKey, "currentIndex", 0);
  const [selectedAnswers, setSelectedAnswers] = useRouteDraft<SelectedAnswer[]>(
    draftKey,
    "selectedAnswers",
    NO_ANSWERS
  );
  useDiscardDraftWhenRouteRemoved(navigation, route.key, ASSESSMENT_DRAFT_GROUP);
  const [questionError, setQuestionError] = React.useState<ValidationError | null>(null);

  // Citation backing the medical guidance behind the current question.
  const questionSourceUrl = getQuestionSourceUrl(
    questionsData[currentIndex].question
  );
  // const [totalScore, setTotalScore] = React.useState(0);
  const [questionsText, setQuestionsText] = React.useState("");
  // const [age, setAge] = React.useState("21");
  // React.useEffect(() => {
  //   const backAction = () => {
  //     navigation.navigate("Main"); // Ensure back goes to healthAgeTest
  //     return true; // Prevent default behavior
  //   };

  //   const backHandler = BackHandler.addEventListener(
  //     "hardwareBackPress",
  //     backAction
  //   );
  //   return () => backHandler.remove(); // Cleanup
  // }, [navigation]);

  const handleSelectAnswer = (
    Id: number,
    selectedOption: string,
    points: number
  ) => {
    if (questionError) {
      setQuestionError(null);
    }
    // The only place an answer is ever set: the person tapping an option. Nothing is pre-selected for any question,
    // including "How is your weight?".
    setSelectedAnswers((prev) => chooseAnswer(prev, Id, { text: selectedOption, points }));
  };

  const handleNext = () => {
    const currentQuestionId = questionsData[currentIndex].id;

    // Every question is mandatory, "How is your weight?" included: nothing is answered for the person, so Next stays
    // blocked (with the same message as every other question) until they tap an option.
    if (!isQuestionAnswered(selectedAnswers, currentQuestionId)) {
      const error = { key: "validation.selectOption" };
      setQuestionError(error);
      if (Platform.OS !== "web") {
        Alert.alert(t("validation.title"), t(error.key), [{ text: t("Fs_Close") }]);
      }
      return;
    }
    if (currentIndex + 1 == 12) {
      if (selectedAnswers.length !== 12) {
        const error = { key: "validation.completeQuestions" };
        setQuestionError(error);
        if (Platform.OS !== "web") {
          Alert.alert(t("validation.title"), t(error.key), [{ text: t("Fs_Close") }]);
        }
        return;
      }
    }
    if (currentIndex < questionsData.length - 1) {
      // Moving on only changes which question is shown. It never adds, changes or removes an answer: in particular the
      // weight question is not filled in from the BMI, so it opens with no option selected.
      setCurrentIndex(currentIndex + 1);
    } else {
      // Calculate total score when quiz ends
      if (currentIndex + 1 !== selectedAnswers.length) {
        // Same localized message and handling as the identical check above (was hardcoded English).
        const error = { key: "validation.completeQuestions" };
        setQuestionError(error);
        if (Platform.OS !== "web") {
          Alert.alert(t("validation.title"), t(error.key), [{ text: t("Fs_Close") }]);
        }
        return;
      }
      const totalScore = selectedAnswers.reduce(
        (sum, answer) => sum + answer.points,
        0
      );
      // setTotalScore(totalScore);
      navigation.navigate("InterestScreen", {
        assessmentKey: route.params?.assessmentKey,
        totalScore: totalScore,
        answers: selectedAnswers,
        reportData: {
          name: route?.params?.name,
          height: route?.params?.height,
          age: route?.params?.age,
          gender: route?.params?.gender,
          weight: route?.params?.weight,
          bloodGlucose: route?.params?.bloodGlucose,
          bloodGlucoseFasting: route?.params?.bloodGlucoseFasting,
          bloodGlucosePostMeal: route?.params?.bloodGlucosePostMeal,
          bloodPressure: route?.params?.bloodPressure,
          fasting: route?.params?.fasting,
          bloodPressureSys: route?.params?.bloodPressureSys,
          bloodPressureDia: route?.params?.bloodPressureDia,
          bloodGlucose_mg: route?.params?.bloodGlucose_mg,
          bloodGlucose_mmol: route?.params?.bloodGlucose_mmol,
          selectedGlucoseUnit: route?.params?.selectedGlucoseUnit,
          blood_glucose_mmol_points: route?.params?.blood_glucose_mmol_points,
          selectedWeightUnit: route?.params?.selectedWeightUnit,
          selectedHeightUnit: route?.params?.selectedHeightUnit,
          heightValue: route?.params?.heightValue,
          weightValue: route?.params?.weightValue,
          selectedWaistUnit: route?.params?.selectedWaistUnit,
          waist_Circumference_In: route?.params?.waist_Circumference_In,
          waist_Circumference_In_points: route?.params?.waist_Circumference_In_points,
          waist_Circumference_Cm: route?.params?.waist_Circumference_Cm,
          waist_Circumference_Cm_points: route?.params?.waist_Circumference_Cm_points,
        },
      });
      setQuestionError(null);
      //   console.log(totalScore, "total Score");
    }
  };

  // Back from the first question: return to the assessment form (its last step), restoring what
  // was entered there. pop: go back to the form this flow came from; a plain navigate pushed a new
  // form on a stack (desktop shell), so going back and forth piled up copies in the history. The
  // mobile drawer ignores pop and reuses its one form route.
  const returnToForm = React.useCallback(() => {
    navigation.navigate(
      "healthAgeTest",
      {
        resumeFromQuestions: true,
        resumeStep: 8,
        prefill: {
          name: route.params?.name,
          age: route.params?.age,
          gender: route.params?.gender,
          selectedHeightUnit: route.params?.selectedHeightUnit,
          selectedWeightUnit: route.params?.selectedWeightUnit,
          selectedGlucoseUnit: route.params?.selectedGlucoseUnit,
          ...waistCircumferenceResumeFields(route.params),
          fasting: route.params?.fasting,
          heightValue: route.params?.heightValue,
          weightValue: route.params?.weightValue,
          bloodPressureSys: route.params?.bloodPressureSys,
          bloodPressureDia: route.params?.bloodPressureDia,
          bloodGlucose_mg: route.params?.bloodGlucose_mg,
          bloodGlucose_mmol: route.params?.bloodGlucose_mmol,
          blood_glucose_mmol_points: route.params?.blood_glucose_mmol_points,
          bloodGlucoseFasting: route.params?.bloodGlucoseFasting,
          bloodGlucosePostMeal: route.params?.bloodGlucosePostMeal,
        },
      },
      { pop: true }
    );
  }, [navigation, route.params]);

  React.useEffect(() => {
    const backAction = () => {
      if (currentIndex === 0) {
        returnToForm();
      } else {
        setCurrentIndex((prev) => Math.max(prev - 1, 0));
      }
      return true; // Prevent default back action
    };

    const backHandler = BackHandler.addEventListener(
      "hardwareBackPress",
      backAction
    );

    return () => backHandler.remove();
  }, [currentIndex, returnToForm, setCurrentIndex]);

  const handleBack = () => {
    if (questionError) {
      setQuestionError(null);
    }
    if (currentIndex == 0) {
      // Return to the previous assessment form flow without losing inputs.
      returnToForm();
    } else {
      setCurrentIndex(currentIndex - 1);
    }
  };


  return (
    <View style={styles.screen}>
      <View style={[styles.container, isWebDesktop ? styles.desktopContainer : null]}>
      <View style={{ marginVertical: 20 }}>
        <Font
          text="newAssessment"
          style={{ fontWeight: 700, fontSize: 20, color: "#262F40" }}
        ></Font>
        <View style={{ marginVertical: 20 }}>
          <ProgressBar
            progress={`${Math.round(
              (selectedAnswers.length / questionsData.length) * 100
            )}%`}
          />
        </View>
      </View>
      <View style={{ marginBottom: 20 }}>
        <View style={{ width: "100%", marginVertical: 20 }}>
          <Image
            source={icons.healthAgeLogo}
            style={{ width: 24, height: 42 }}
          ></Image>
        </View>
        <Font
          text={questionsData[currentIndex].question}
          style={styles.question}
        ></Font>
        <Font
          text={
            questionsData[currentIndex].subQuestion
              ? questionsData[currentIndex].subQuestion
              : ""
          }
          style={styles.subQuestion}
        ></Font>
        {questionError ? (
          <Text style={[styles.errorText, textAlign()]}>
            {t(questionError.key, questionError.values)}
          </Text>
        ) : null}

        {/*
          Apple Guideline 1.4.1: every question that carries medical guidance
          shows its source inline. The weight question is answered by the user
          themselves (nothing is pre-selected from their BMI), and its citation
          (CDC adult BMI categories) is the one Apple specifically asked for in
          the profile-creation flow. It stays shown.
        */}
        {questionSourceUrl ? (
          <TouchableOpacity
            onPress={() => openSource(questionSourceUrl)}
            style={styles.sourceRow}
          >
            <Text style={styles.sourceLabel}>{t("Rs_Source")}: </Text>
            <Text style={styles.sourceLink} numberOfLines={2}>
              {questionSourceUrl}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <FlatList
        data={questionsData[currentIndex].options}
        keyExtractor={(item) => item.text}
        style={{ flex: 1, width: "100%", minHeight: 0 }}
        contentContainerStyle={{ paddingBottom: 10 }}
        renderItem={({ item }) => (
          <>
            <Button
              onPress={() => {
                setQuestionsText(item.text);
                handleSelectAnswer(
                  questionsData[currentIndex].id,
                  item.text,
                  item.points
                );
              }}
              // `disabled` is this Button's "not selected" look, not a block on pressing it: every option is tappable.
              disabled={!isOptionSelected(selectedAnswers, item.id, item.text)}
              title={item.text}
              style={styles.option}
            ></Button>
          </>
        )}
      />
      <View
        style={[
          styles.navRow,
          isWebDesktop ? styles.webBottomRow : null,
          // Same fix as healthAgeTest.tsx: a trailing inline paddingBottom here
          // always wins over webBottomRow's own paddingBottom: 26, silently
          // discarding it on desktop web.
          { paddingBottom: (isWebDesktop ? 26 : 8) + insets.bottom },
        ]}
      >
        <TouchableOpacity
          onPress={() => {
            handleBack();
          }}
          style={[styles.navBtn, isWebDesktop ? styles.webNavBtn : null]}
        >
          <Image source={icons.Arrow} style={[{ width: 10, height: 16 }, flipIcon()]}></Image>
          <Font
            style={{ color: "#0C9FD5", ...(isWebDesktop ? styles.webNavText : styles.navText) }}
            text="back"
          ></Font>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            handleNext();
          }}
          style={[styles.navBtn, isWebDesktop ? styles.webNavBtn : null]}
        >
          <Font
            style={{ color: "#0C9FD5", ...(isWebDesktop ? styles.webNavText : styles.navText) }}
            text={"next"}
          ></Font>
          <Image
            source={icons.Arrow}
            style={{ width: 10, height: 16, ...forwardIcon() }}
          ></Image>
        </TouchableOpacity>
      </View>
      </View>
    </View>
  );
};

const QuestionsPage: React.FC<QuestionsProps> = (props) =>
  canAskQuestions(props.route.params) ? <QuestionsScreen {...props} /> : <AssessmentUnavailable navigation={props.navigation} />;

export default QuestionsPage;

const styles = StyleSheet.create({
  sourceRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    marginTop: 8,
  },
  sourceLabel: {
    fontSize: 11,
    color: "#6B7A90",
  },
  sourceLink: {
    flex: 1,
    fontSize: 11,
    color: "#0B9FD5",
    textDecorationLine: "underline",
  },
  screen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  container: {
    flex: 1,
    // justifyContent: "center",
    // alignItems: "center",
    backgroundColor: "white",
    paddingHorizontal: 20,
    paddingVertical: 10,
    flexDirection: "column",
    justifyContent: Platform.OS === "web" ? "flex-start" : "space-between",
  },
  desktopContainer: {
    width: "100%",
    maxWidth: 1120,
    alignSelf: "center",
    justifyContent: "flex-start",
  },
  question: { fontSize: 20 },
  subQuestion: { fontSize: 12, fontWeight: 400 },
  option: {
    padding: 15,
    marginVertical: 5,
    backgroundColor: "#ddd",
    alignSelf: "flex-start",
  },
  selectedOption: { backgroundColor: "#87CEEB" },
  nextButton: {
    marginTop: 20,
    padding: 15,
    backgroundColor: "#007BFF",
    borderRadius: 5,
  },
  nextButtonText: { color: "white", textAlign: "center", fontSize: 18 },
  result: { fontSize: 24, textAlign: "center" },
  webBottomRow: {
    marginTop: "auto",
    paddingBottom: 26,
    paddingHorizontal: 6,
  },
  navRow: {
    width: "100%",
    position: "static",
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 8,
    paddingBottom: 8,
  },
  navBtn: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    // minHeight, not height: the label must not be clipped at large accessibility text sizes,
    // and 44 is the minimum comfortable touch target.
    minWidth: 112,
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#0C9FD5",
    borderRadius: 999,
    paddingHorizontal: 16,
  },
  webNavBtn: {
    minHeight: 40, // desktop (mouse); still grows with large text
  },
  navText: {
    fontWeight: "500",
    fontSize: 15,
  },
  webNavText: {
    fontSize: 15,
  },
  errorText: {
    marginTop: 8,
    color: "#B42318",
    fontSize: 13,
    fontWeight: "600",
  },
});
