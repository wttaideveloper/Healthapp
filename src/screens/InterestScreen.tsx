import {
  Alert,
  BackHandler,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import React from 'react';
import Font from "../components/CustomisedFont";
import ProgressBar from "../components/ProgressBar";
import { icons } from "../components/images";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import Button from "../components/Button";
import {
  calculateHealthAge,
  calculatePotentialHealthAge,
  readExcelFile,
} from "../components/utils/readExcel";
// import RNBlobUtil from 'react-native-blob-util';
// import htmlToDocx from 'html-to-docx';
// import RNFS from "react-native-fs";
// import Share from "react-native-share";
import RNFS from "react-native-fs";
import * as DocumentPicker from "expo-document-picker";
import { LinearGradient } from "expo-linear-gradient";
import CheckBox from "../components/checkbox";
import CustomInput from "../components/CustomInput";
import { addReport, hasAssessmentReport, saveAssessmentReport } from "../components/utils/reportService";
import { ASSESSMENT_SESSION_FIELD, isAssessmentSessionId } from "../components/utils/assessmentSession";
import { getCurrentOwnerId, isReportStorageError } from "../components/utils/historyStorage";
import { confirmDialog, notify } from "../components/utils/notify";
import { useTranslation } from "react-i18next";
import { useSubscription } from "../context/subScriptionContext";
import { isValidName } from "../components/utils/validation";
import { waistCircumferenceResumeFields } from "../components/utils/waistCircumferenceResume";
import { resolveInterestReportName } from "../components/utils/interestResume";
import { useAuth } from "../context/authContext";
import { flipIcon, forwardIcon, startEnd, textAlign } from "../components/utils/rtl";
import { useResponsiveLayout } from "../components/utils/layout";
import {
  ASSESSMENT_DRAFT_GROUP,
  assessmentDraftKey,
  readDraftField,
  useDiscardDraftWhenRouteRemoved,
  useRouteDraft,
} from "../components/utils/screenDraft";

type SelectedInterest = { Id: number; interestTopic: string };
const NO_INTERESTS: SelectedInterest[] = [];
const createEmptyContactValues = () => ({
  Name: "",
  Phone: "",
  Zip: "",
  Address: "",
});
import AssessmentUnavailable from "../components/AssessmentUnavailable";
import { canAskInterests } from "../components/utils/assessmentData";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { type ValidationError } from "../components/utils/localizedValidation";
import {
  FREE_DAILY_TASK_LIMIT,
  getDailyLimitStatus,
} from "../components/utils/usageLimit";


type InterestScreenProps = DrawerScreenProps<DrawerParamList, "InterestScreen">;

const InterestTopics = [
  {
    id: 1,
    icon: icons.weightManagement,
    description: "Is_WeightManagement",
  },
  {
    id: 2,
    icon: icons.fitness,
    description: "Is_FitAndExercise",
  },
  {
    id: 3,
    icon: icons.noSmoking,
    description: "Is_StopSmoking",
  },
  {
    id: 4,
    icon: icons.healthyCooking,
    description: "Is_HealthyCooking",
  },
  {
    id: 5,
    icon: icons.stressReduction,
    description: "Is_StressReduction",
  },
  {
    id: 6,
    icon: icons.heartDiseasePrevent,
    description: "Is_PreventHeartDisease",
  },
  {
    id: 7,
    icon: icons.depressionRecovery,
    description: "Is_DepressionRecovery",
  },
  {
    id: 8,
    icon: icons.diabetes,
    description: "Is_ReversingDiabetes",
  },
  {
    id: 9,
    icon: icons.naturalRemedies,
    description: "Is_NaturalRemedies",
  },
  {
    id: 10,
    icon: icons.spiritual,
    description: "Is_SpiritualHealth",
  },
  {
    id: 11,
    icon: icons.ImproveMental,
    description: "Is_ImprovingMentalPerformance",
  },
  {
    id: 12,
    icon: icons.other,
    description: "Is_Other",
  },
];
const InterestScreen: React.FC<InterestScreenProps> = ({
  navigation,
  route,
}) => {
  const { t } = useTranslation();
  const { width, isWideLayout: isWebDesktop } = useResponsiveLayout();
  const insets = useSafeAreaInsets();
  const interestCardWidth = Math.max(
    132,
    Math.min(155, (Math.min(width, isWebDesktop ? 1120 : width) - 50) / 2)
  );
  const { isSubscribed } = useSubscription();
  const { user } = useAuth();
  // Step, chosen interests and entered details live in this route's draft, not component state,
  // so resizing the window across the desktop/mobile breakpoint (which remounts the screen) no
  // longer clears them. See screenDraft.ts.
  const draftKey = assessmentDraftKey(route.params?.assessmentKey, "interests", route.key);
  const [otherText, setOtherText] = useRouteDraft(draftKey, "otherText", "");
  const [interestError, setInterestError] = React.useState<ValidationError | null>(null);

  const [interestList, setInterestList] = useRouteDraft<SelectedInterest[]>(
    draftKey,
    "interestList",
    NO_INTERESTS
  ); // Store selected interest IDs
  useDiscardDraftWhenRouteRemoved(navigation, route.key, ASSESSMENT_DRAFT_GROUP);

  const toggleInterest = (id: number, interestTopic: string) => {
    setInterestError(null);
    setInterestList(
      (prevList) =>
        prevList.some((item) => item.Id === id)
          ? prevList.filter((item) => item.Id !== id) // Remove if already selected
          : [...prevList, { Id: id, interestTopic }] // Add if not selected
    );
  };

  const [questionsText, setQuestionsText] = React.useState("");
  const [step, setStep] = useRouteDraft(draftKey, "step", 1);
  const [value, setValue] = useRouteDraft(draftKey, "value", createEmptyContactValues);
  const [formError, setFormError] = React.useState<ValidationError | null>(null);

  React.useEffect(() => {
    const fallbackName =
      route?.params?.reportData?.name?.trim?.() ||
      user?.name?.trim?.() ||
      "";

    setValue((prev) => ({
      ...prev,
      Name: prev.Name || fallbackName,
    }));
  }, [route?.params?.reportData?.name, user?.name]);
  
  // React.useEffect(() => {
  //   const backAction = () => {
  //     navigation.navigate("healthAgeTest"); // Ensure back goes to healthAgeTest
  //     return true; // Prevent default behavior
  //   };

  //   const backHandler = BackHandler.addEventListener(
  //     "hardwareBackPress",
  //     backAction
  //   );
  //   return () => backHandler.remove(); // Cleanup
  // }, [navigation]);




  const [healthAge, setHealthAge] = React.useState<any>();
  const [potentialAge, setPotentialAge] = React.useState<any>();
  const totalScore = Array.isArray(route.params.answers)
    ? route.params.answers.reduce((sum, answer) => sum + (answer.points || 0), 0)
    : 0; // Default to 0 if answers is undefined or not an array
  const reportName = resolveInterestReportName(value.Name, route?.params?.reportData?.name);

  
  // The session of the assessment this screen belongs to: written by the form it was started from (healthAgeTest.tsx).
  const readAssessmentSessionId = () =>
    readDraftField<string | null>(route.params?.assessmentKey, ASSESSMENT_SESSION_FIELD);

  // Persists the report and tells the user when that fails. Returns whether it was saved. It is
  // awaited before leaving this screen, so History can show the new report straight away and a
  // failure is never silent.
  // One assessment is saved ONCE: pressing Next again (after Back from the report, or a second tap) finds the report
  // this assessment already has and keeps it, instead of adding another to History. See assessmentSession.ts.
  const saveReport = async (healthAge: any,potentialAge:any): Promise<boolean> => {
    try {
      // The signed-in account (or the guest). This used to be the hardcoded string "user", which
      // attached every report on the device to nobody in particular.
      const ownerId = await getCurrentOwnerId();
      const sessionId = readAssessmentSessionId();
      const reportArguments = [
        reportName,
        "", // Email is not collected on this screen (not required for the Health Age flow); user_email column allows empty string.
        "Report",
        route.params?.answers,
        {
          name: reportName,
          height: route?.params?.reportData.height ?? "0",
          age: route?.params?.reportData.age ?? "0",
          gender: route?.params?.reportData.gender ?? "Unknown",
          weight: route?.params?.reportData.weight ?? "0",
          bloodGlucose: route?.params?.reportData.bloodGlucose ?? "0",
          bloodGlucoseFasting: route?.params?.reportData.bloodGlucoseFasting,
          bloodGlucosePostMeal: route?.params?.reportData.bloodGlucosePostMeal,
          bloodPressure: route?.params?.reportData.bloodPressure ?? "0",
          fasting: route?.params?.reportData.fasting ?? false, // Assuming boolean
          bloodPressureSys:route?.params?.reportData?.bloodPressureSys,
          bloodPressureDia:route?.params?.reportData?.bloodPressureDia,
          bloodGlucose_mg:route?.params?.reportData?.bloodGlucose_mg,
          bloodGlucose_mmol:route?.params?.reportData?.bloodGlucose_mmol,
          blood_glucose_mmol_points : route?.params?.reportData?.blood_glucose_mmol_points,
          selectedGlucoseUnit:route?.params?.reportData?.selectedGlucoseUnit,
          healthAge: healthAge,
          potentialAge: potentialAge,
          selectedWeightUnit: route?.params?.reportData?.selectedWeightUnit,
          selectedHeightUnit:route?.params?.reportData?.selectedHeightUnit,
          heightValue:route.params.reportData.heightValue,
          weightValue:route.params.reportData.weightValue,
        }
      ] as const;
      // Without a session id (not expected: the form always makes one) there is nothing to recognise the assessment by.
      if (isAssessmentSessionId(sessionId)) await saveAssessmentReport(sessionId, ...reportArguments);
      else await addReport(ownerId, ...reportArguments);
      return true;
    } catch (error) {
      console.error("Error saving report:", error);
      // The report itself is still shown; only its History entry is missing, and the user must
      // be told rather than discovering an empty History later. (English fallback text until the
      // translations are added.)
      notify(
        t("errorTitle"),
        isReportStorageError(error) && error.code === "unreadable"
          ? t("reportSaveUnreadable", {
              defaultValue:
                "Your saved History could not be read, so this report was not added to it. Your existing reports have not been changed.",
            })
          : t("reportSaveFailed", {
              defaultValue:
                "This report could not be saved to History on this device. You can still view it now, but it will not appear in History.",
            })
      );
      return false;
    }
  };

  // One calculation at a time: a double tap on "Next" used to run this twice and save twice.
  const calculatingRef = React.useRef(false);
  const handleCalculate = async () => {
    if (calculatingRef.current) return;
    calculatingRef.current = true;
    try {
      await calculateAndSave();
    } finally {
      calculatingRef.current = false;
    }
  };

  const calculateAndSave = async () => {
    // This assessment's report already exists: saving it again is not a new report, so it does not count against (and
    // is not blocked by) the daily limit - a free user at 3 of 3 can still return to the report they just made.
    const alreadySaved = await hasAssessmentReport(readAssessmentSessionId());
    const limitStatus = alreadySaved ? null : await getDailyLimitStatus(Boolean(isSubscribed));
    // notify/confirmDialog instead of Alert.alert: on web/Electron Alert.alert shows nothing, so
    // "Calculate" silently did nothing for a free user at the daily limit.
    if (limitStatus && !limitStatus.allowed && limitStatus.countUnavailable) {
      notify(t("Error"), t("dailyLimitCheckFailed"));
      return;
    }
    if (limitStatus && !limitStatus.allowed) {
      const goToPurchase = await confirmDialog({
        title: `${t("dailyLimit")} : ${limitStatus.used}/${FREE_DAILY_TASK_LIMIT}`,
        message: t("JoinPro"),
        confirmText: t("purchase"),
        cancelText: t("Hs_Cancel"),
      });
      if (goToPurchase) {
        navigation.navigate("Purchase");
      }
      return;
    }

    const data = await readExcelFile();
    if (data) {
      const reportAge = route.params?.reportData?.age ?? "0";
      const calculatedHealthAge = calculateHealthAge(
        data,
        parseInt(reportAge, 10),
        totalScore == 0.5 ? 0 : totalScore
      );
      const calculatePotentialAge = calculatePotentialHealthAge(
        data,
        parseInt(reportAge, 10),
        12
      );
      // Persist BEFORE navigating away (not fire-and-forget), so History has the report.
      await saveReport(calculatedHealthAge,calculatePotentialAge);
      setHealthAge(calculatedHealthAge);
      setPotentialAge(calculatePotentialAge);
      // Keep this route's in-progress Interests state while the report is open. The report's
      // explicit return action brings the user back here; route removal clears the draft.
      navigation.navigate("ReportScreen", {
        assessmentKey: route.params?.assessmentKey,
        age: reportAge,
        answers: route.params?.answers,
        reportData: {
          name: reportName,
          height: route?.params?.reportData.height,
          age: route?.params?.reportData.age,
          gender: route?.params?.reportData.gender,
          weight: route?.params?.reportData.weight,
          bloodGlucose: route?.params?.reportData.bloodGlucose,
          bloodGlucoseFasting: route?.params?.reportData.bloodGlucoseFasting,
          bloodGlucosePostMeal: route?.params?.reportData.bloodGlucosePostMeal,
          bloodPressure: route?.params?.reportData.bloodPressure,
          fasting: route?.params?.reportData.fasting,
          bloodPressureSys:route?.params?.reportData?.bloodPressureSys,
          bloodPressureDia:route?.params?.reportData?.bloodPressureDia,
          bloodGlucose_mg:route?.params?.reportData?.bloodGlucose_mg,
          bloodGlucose_mmol:route?.params?.reportData?.bloodGlucose_mmol,
          blood_glucose_mmol_points : route?.params?.reportData?.blood_glucose_mmol_points,
          selectedGlucoseUnit:route?.params?.reportData?.selectedGlucoseUnit,
          healthAge:calculatedHealthAge,
          potentialAge:calculatePotentialAge,
          selectedHeightUnit: route?.params?.reportData?.selectedHeightUnit,
          selectedWeightUnit: route?.params?.reportData?.selectedWeightUnit,
          heightValue:route.params.reportData.heightValue,
          weightValue:route.params.reportData.weightValue,
          // Carried so that Back from the report can hand the waist answer to the form again.
          ...waistCircumferenceResumeFields(route.params.reportData),
        },
      });

    }
  };



  const handleNext = () => {
    if (step == 1) {
      if (interestList.length == 0) {
        setInterestError({ key: "validation.interestRequired" });
        return;
      }
      setInterestError(null);
      setFormError(null);
      setStep(2);
    } else {
      const name = value.Name.trim();
      if (!name) {
        setFormError({ key: "validation.nameRequired" });
        return;
      }
      if (!isValidName(name)) {
        setFormError({ key: "validation.nameInvalid" });
        return;
      }
      setFormError(null);
      handleCalculate();

    }
  };

    const goBackToPreviousScreen = React.useCallback(() => {
        if (step > 1) {
          setStep(1);
          return;
        }

        navigation.navigate("QuestionsScreen", {
          assessmentKey: route?.params?.assessmentKey,
          name: route?.params?.reportData?.name,
          height: route?.params?.reportData?.height,
          age: route?.params?.reportData?.age,
          gender: route?.params?.reportData?.gender,
          weight: route?.params?.reportData?.weight,
          bloodGlucose: route?.params?.reportData?.bloodGlucose,
          bloodGlucoseFasting: route?.params?.reportData?.bloodGlucoseFasting,
          bloodGlucosePostMeal: route?.params?.reportData?.bloodGlucosePostMeal,
          bloodPressure: route?.params?.reportData?.bloodPressure,
          fasting: route?.params?.reportData?.fasting,
          bloodPressureSys: route?.params?.reportData?.bloodPressureSys,
          bloodPressureDia: route?.params?.reportData?.bloodPressureDia,
          bloodGlucose_mg: route?.params?.reportData?.bloodGlucose_mg,
          bloodGlucose_mmol: route?.params?.reportData?.bloodGlucose_mmol,
          selectedGlucoseUnit: route?.params?.reportData?.selectedGlucoseUnit,
          blood_glucose_mmol_points: route?.params?.reportData?.blood_glucose_mmol_points,
          selectedWeightUnit: route?.params?.reportData?.selectedWeightUnit,
          selectedHeightUnit: route?.params?.reportData?.selectedHeightUnit,
          heightValue: route?.params?.reportData?.heightValue,
          weightValue: route?.params?.reportData?.weightValue,
          selectedWaistUnit: route?.params?.reportData?.selectedWaistUnit,
          waist_Circumference_In: route?.params?.reportData?.waist_Circumference_In,
          waist_Circumference_In_points: route?.params?.reportData?.waist_Circumference_In_points,
          waist_Circumference_Cm: route?.params?.reportData?.waist_Circumference_Cm,
          waist_Circumference_Cm_points: route?.params?.reportData?.waist_Circumference_Cm_points,
          // pop: return to the questions screen this flow came from. A plain navigate pushes a
          // NEW questions screen on a stack (desktop shell), which restarted at question 1 with
          // every answer gone. The mobile drawer ignores pop and reuses its one questions route.
        } as any, { pop: true });
      }, [navigation, route?.params?.reportData, route?.params?.assessmentKey, step, setStep]);
    
      React.useEffect(() => {
        const backAction = () => {
          goBackToPreviousScreen();
          return true; // Prevent default back action
        };
    
        const backHandler = BackHandler.addEventListener(
          "hardwareBackPress",
          backAction
        );
    
        return () => backHandler.remove();
      }, [goBackToPreviousScreen]);
  const handleBack = () => {
    goBackToPreviousScreen();
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 24 : 0}
    >
      <View style={[styles.container, isWebDesktop ? styles.desktopContainer : null]}>
      <View style={{ marginVertical: 20 }}>
        <Font
          text="Is_Interests"
          style={{ fontWeight: 700, fontSize: 20, color: "#262F40" }}
        ></Font>
      </View>
      <ScrollView
        contentContainerStyle={styles.scrollViewContainer}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
      >
        {step == 1 ? (
          <>
            <Font
              text="Is_TellYourInterest"
              style={{ color: "#262F40", fontSize: 14 }}
            ></Font>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "center",
                gap: 10,
                marginTop: 20,
              }}
            >
              {InterestTopics.map((val, index) => (
                <TouchableOpacity
                onPress={()=> toggleInterest(val.id, val.description)}
                key={val.id}
                  style={{
                    width: interestCardWidth,
                    flexDirection: "column",
                    justifyContent: "center",
                    alignItems: "center",
                    borderWidth: 1,
                    borderColor: "#F2F5F9",
                    paddingVertical: 10,
                    borderRadius: 20,
                    gap: 4,
                  }}
                >
                  <Image
                    source={val.icon}
                    style={{ width: 40, height: 40 }}
                    resizeMode="center"
                  ></Image>
                  <Font
                    text={val.description}
                    style={{
                      fontSize: 13,
                      color: "#262F40",
                      textAlign: "center",
                    }}
                  ></Font>
                  <View style={{ position: "absolute", top: 10, ...startEnd({ end: 10 }) }}>
                    <CheckBox
                      value={interestList.some((item) => item.Id === val.id)}
                      setValue={() => toggleInterest(val.id, val.description)}
                    ></CheckBox>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          </>
        ) : (
          <View style={{ gap: 10 }}>
            <CustomInput
              title="Is_Name"
              placeHolder={t("enterName")}
              value={value.Name}
              onChangeText={(val) => {
                setValue((prev) => ({ ...prev, Name: val }));
                if (formError) setFormError(null);
              }}
            ></CustomInput>
            <CustomInput
              title="Is_Address"
              placeHolder={"Enter Address"}
              value={value.Address}
              onChangeText={(val) =>
                setValue((prev) => ({ ...prev, Address: val }))
              }
            ></CustomInput>
            <CustomInput
            type="phone-pad"
              title="Is_Phone"
              placeHolder={"Enter Phone"}
              value={value.Phone}
              onChangeText={(val) =>
                setValue((prev) => ({ ...prev, Phone: val }))
              }
            ></CustomInput>
            <CustomInput
              title="Is_Zip"
              placeHolder={"Enter Zip"}
              value={value.Zip}
              onChangeText={(val) =>
                setValue((prev) => ({ ...prev, Zip: val }))
              }
            ></CustomInput>
          </View>
        )}
      </ScrollView>
      {step == 2 && formError ? (
        <Text style={[styles.formErrorText, textAlign()]}>{t(formError.key, formError.values)}</Text>
      ) : null}
      {step == 1 && interestError ? (
        <Text style={[styles.formErrorText, textAlign()]}>{t(interestError.key, interestError.values)}</Text>
      ) : null}
      {step == 1 && interestList.some((item) => item.Id === 12) && (
        <CustomInput
          placeHolder={t("Is_Other")}
          style={{ marginBottom: 10 }}
          value={otherText}
          onChangeText={(val) => setOtherText(val)}
        ></CustomInput>
      )}

      <View
        style={[styles.navRow, { paddingBottom: 8 + insets.bottom }]}
      >
        <TouchableOpacity
          onPress={() => {
            handleBack();
          }}
          style={styles.navBtn}
        >
          <Image source={icons.Arrow} style={[{ width: 10, height: 16  }, flipIcon()]}></Image>
          <Font
            style={styles.navText}
            text="back"
          ></Font>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            handleNext();
          }}
          style={styles.navBtn}
        >
          <Font
            style={styles.navText}
            text={step == 2 ? "Is_ShowReport" : "next"}
          ></Font>
          <Image
            source={icons.Arrow}
            style={{width: 10, height: 16 , ...forwardIcon() }}
          ></Image>
        </TouchableOpacity>
      </View>
      </View>
    </KeyboardAvoidingView>
  );
};

const InterestPage: React.FC<InterestScreenProps> = (props) =>
  canAskInterests(props.route.params) ? <InterestScreen {...props} /> : <AssessmentUnavailable navigation={props.navigation} />;

export default InterestPage;

const styles = StyleSheet.create({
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
    justifyContent: "space-between",
  },
  desktopContainer: {
    width: "100%",
    maxWidth: 1120,
    alignSelf: "center",
    justifyContent: "flex-start",
  },
  scrollViewContainer: { paddingBottom: 30 },
  navRow: {
    width: "100%",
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
  navText: {
    fontWeight: "500",
    color: "#0C9FD5",
    fontSize: 15,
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
  formErrorText: {
    color: "#B42318",
    marginTop: 4,
    marginBottom: 8,
    fontSize: 13,
    fontWeight: "600",
  },
  header: {},
  headerText: {
    fontSize: 18,
    fontWeight: "bold",
    color: "#fff",
  },
  separator: {
    borderBottomWidth: 1,
    borderColor: "#fff",
    marginVertical: 10,
  },
  userInfo: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  userInfoItem: {
    alignItems: "center",
  },
  textP: {
    fontSize: 12,
    color: "#fff",
  },
  boldText: {
    fontWeight: "bold",
    color: "#fff",
  },
  healthAge: {
    marginTop: 15,
    backgroundColor: "#fff8e5",
    padding: 15,
    borderRadius: 10,
    textAlign: "center",
  },
  ageNumbers: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
  },
  ageBox: {
    width: "30%",
    padding: 10,
    backgroundColor: "#eef2f6",
    borderRadius: 10,
    textAlign: "center",
  },
  healthAgeBox: {
    backgroundColor: "#dff5e7",
  },
  description: {
    backgroundColor: "#EBF1F5",
    padding: 10,
    borderRadius: 20,
    marginTop: 15,
    fontSize: 14,
  },
  recommendations: {
    marginTop: 20,
  },
  sectionTitle: {
    fontSize: 16,
    marginBottom: 10,
  },
  recommendation: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#EEF3F7",
    padding: 10,
    borderRadius: 20,
    marginBottom: 10,
  },
  checkIcon: {
    width: 20,
    height: 20,
    backgroundColor: "#4caf50",
    borderRadius: 50,
    justifyContent: "center",
    alignItems: "center",
    marginEnd: 10,
  },
  checkText: {
    color: "white",
    fontSize: 14,
  },
  footer: {
    textAlign: "center",
    marginTop: 10,
    fontSize: 12,
    fontWeight: "300",
  },
});
