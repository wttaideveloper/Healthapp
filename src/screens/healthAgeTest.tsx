import {
  Alert,
  BackHandler,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import React from "react";
import Slider from "../components/slider";
import Font from "../components/CustomisedFont";
import { icons } from "../components/images";
import CustomInput from "../components/CustomInput";
import MeasurementWheel from "../components/MeasurementWheel";
import { arrivedByHistory } from "../navigation/historyTraversal";
import CheckBox from "../components/checkbox";
import Switch from "../components/Switch";
import {
  calculateHealthAge,
  readExcelFile,
} from "../components/utils/readExcel";
import { DrawerScreenProps } from "@react-navigation/drawer";
import { DrawerParamList } from "../navigation/DrawerNavigator";
import { useTranslation } from "react-i18next";
import { Dimensions } from "react-native";
import { isValidName } from "../components/utils/validation";
import { flipIcon, forwardIcon, startEnd, textAlign } from "../components/utils/rtl";
import { type ValidationError } from "../components/utils/localizedValidation";
import {
  restoreWaistCircumference,
  waistCircumferenceResumeFields,
} from "../components/utils/waistCircumferenceResume";
import { useResponsiveLayout } from "../components/utils/layout";
import {
  ASSESSMENT_DRAFT_GROUP,
  discardRouteDraftGroup,
  useDiscardDraftWhenRouteRemoved,
  useRouteDraft,
} from "../components/utils/screenDraft";
import { ASSESSMENT_SESSION_FIELD, newAssessmentSessionId } from "../components/utils/assessmentSession";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  AGE_MAX_DIGITS,
  BLOOD_PRESSURE_MAX_DIGITS,
  GLUCOSE_MG_DL_MAX_DIGITS,
  GLUCOSE_MMOL_WHOLE_MAX_DIGITS,
  HEALTH_AGE_TABLE_MAX_AGE,
  ageOptions as buildAgeOptions,
  applyWheelEntry,
  diastolicOptions as buildDiastolicOptions,
  feetInchesFromHeightValue,
  glucoseEntryForUnit,
  glucoseMgOptions as buildGlucoseMgOptions,
  heightValueFromFeetInches,
  isBeyondHealthAgeTable,
  mmolPointOptions as buildMmolPointOptions,
  mmolWholeOptions as buildMmolWholeOptions,
  normalizeMeasurement,
  sanitizeSingleDigit,
  sanitizeWholeNumber,
  switchHeightUnit,
  switchWaistUnit,
  switchWeightUnit,
  systolicOptions as buildSystolicOptions,
  validateAge,
  validateBloodPressure,
  validateGlucose,
  validateHeightFtIn,
  validateMeasurement,
  validateWaist,
  type GlucoseUnit,
  type HeightUnit,
  type WaistUnit,
  type WeightUnit,
} from "../components/utils/assessmentRanges";

type HealthAgeTestProps = DrawerScreenProps<DrawerParamList, "healthAgeTest">;

// The form's empty answers. Same defaults as before they moved into the route draft.
const createInitialFormValues = () => ({
  name: "",
  age: "",
  gender: "",
  height_Ft: "",
  height_In: "",
  height_Cm: "",
  weight_Kg: "",
  weight_Lb: "",
  weight_Lb_points: "",
  weight_Kg_points: "",
  waist_Circumference_In: "",
  waist_Circumference_In_points: "",
  waist_Circumference_Cm: "",
  waist_Circumference_Cm_points: "",
  blood_pressure_sys: "",
  blood_pressure_dia: "",
  blood_glucose_mg: "",
  blood_glucose_mmol: "",
  blood_glucose_mmol_points: "",
  post_meal_blood_glucose_mg: "",
  post_meal_blood_glucose_mmol: "",
  post_meal_blood_glucose_mmol_points: "",
});

type FormField = keyof ReturnType<typeof createInitialFormValues>;

// The wheel lists are fixed by the input limits (assessmentRanges.ts), so they are built once rather than on every render.
// The wheels and the typed boxes share those limits: whatever a wheel can land on is accepted, and a typed value outside
// them is rejected with a message instead of being clamped.
const AGE_OPTIONS = buildAgeOptions();
const SYSTOLIC_OPTIONS = buildSystolicOptions();
const DIASTOLIC_OPTIONS = buildDiastolicOptions();
const GLUCOSE_MG_OPTIONS = buildGlucoseMgOptions();
const GLUCOSE_MMOL_WHOLE_OPTIONS = buildMmolWholeOptions();
const GLUCOSE_MMOL_POINT_OPTIONS = buildMmolPointOptions();

const HealthAgeTest: React.FC<HealthAgeTestProps> = ({ navigation, route }) => {
  const { t } = useTranslation();
  const { width, isWideLayout: isWebDesktop } = useResponsiveLayout();
  const insets = useSafeAreaInsets();
  const contentGutter = isWebDesktop ? 24 : 20;
  const fullPickerWidth = isWebDesktop
    ? 560
    : Math.max(240, width - contentGutter * 2);
  // react-native-web has no implementation of Alert.alert - calling it is a silent
  // no-op in a browser (no dialog, no error), which is why the Home button appeared
  // unresponsive on web: this was the only path it took at step 1. Native keeps the
  // platform Alert it already had; web shows the in-app modal declared below instead.
  const [showExitConfirm, setShowExitConfirm] = React.useState(false);
  // Leaving the form for Home. pop: return to the Home already at the bottom of a stack (desktop
  // shell) instead of pushing another Home on top and leaving this form orphaned beneath it. The
  // mobile drawer ignores pop and simply switches to Home, but keeps the assessment screens mounted,
  // so their drafts are discarded here: the exit prompt says the entered data will be lost, and an
  // abandoned assessment must not reappear in the next one.
  const goHome = () => {
    navigation.navigate("Main", undefined, { pop: true });
    discardRouteDraftGroup(ASSESSMENT_DRAFT_GROUP);
  };

  const confirmExit = () => {
    if (Platform.OS === "web") {
      setShowExitConfirm(true);
      return;
    }
    Alert.alert(
      t("leavePage"),
      t("leavePageConfirmation"),
      [
        { text: t("Hs_Cancel"), style: "cancel" },
        {
          text: t("home"),
          onPress: () => goHome(),
        },
      ],
      { cancelable: true }
    );
  };

  React.useEffect(() => {
    const backAction = () => {
      confirmExit();
      return true; // Prevent default back action
    };

    const backHandler = BackHandler.addEventListener(
      "hardwareBackPress",
      backAction
    );

    return () => backHandler.remove();
  }, []);

  const [age, setAge] = React.useState("21");
  const [habitScore, setHabitScore] = React.useState("8");
  const [healthAge, setHealthAge] = React.useState<number | null>(null);

  // The current question and every entered value live in this route's draft, not in component
  // state: resizing the window across the desktop/mobile shell breakpoint remounts this screen,
  // which used to reset it to the first question with every field empty. See screenDraft.ts.
  const draftKey = route.key;
  const [step, setStep] = useRouteDraft(draftKey, "step", 1);
  const [value, setValue] = useRouteDraft(draftKey, "value", createInitialFormValues);
  const [popup, setPopup] = useRouteDraft(draftKey, "popup", true);
  const [stepError, setStepError] = React.useState<ValidationError | null>(null);
  const [selectedAge, setSelectedAge] = useRouteDraft(draftKey, "selectedAge", "");
  const [selectedHeightUnit, setSelectedHeightUnit] = useRouteDraft(draftKey, "selectedHeightUnit", "ft in");
  const [selectedWeightUnit, setSelectedWeightUnit] = useRouteDraft(draftKey, "selectedWeightUnit", "Lb");
  const [selectedWaistUnit, setSelectedWaistUnit] = useRouteDraft(draftKey, "selectedWaistUnit", "In");
  const [selectedGlucoseUnit, setSelectedGlucoseUnit] = useRouteDraft(draftKey, "selectedGlucoseUnit", "mg/dL");
  const [switchValue, setSwitchValue] = useRouteDraft(draftKey, "switchValue", "fasting");
  // The unit the glucose value was last ENTERED in. A conversion shown after switching units is derived from it and never
  // replaces it, so mg/dL -> mmol/L -> mg/dL returns exactly what was typed (see glucoseEntryForUnit).
  const [glucoseSource, setGlucoseSource] = useRouteDraft<GlucoseUnit | null>(draftKey, "glucoseSource", null);
  const [postMealGlucoseSource, setPostMealGlucoseSource] = useRouteDraft<GlucoseUnit | null>(draftKey, "postMealGlucoseSource", null);
  React.useEffect(() => {
    // Older saved drafts had one shared glucose entry. Keep it with the selected measurement when
    // opening that draft after the independent fields were introduced.
    if (value.post_meal_blood_glucose_mg !== undefined) return;
    if (switchValue === "fasting") {
      setValue((prev) => ({
        ...prev,
        post_meal_blood_glucose_mg: "",
        post_meal_blood_glucose_mmol: "",
        post_meal_blood_glucose_mmol_points: "",
      }));
      return;
    }
    setValue((prev) => ({
      ...prev,
      post_meal_blood_glucose_mg: prev.blood_glucose_mg ?? "",
      post_meal_blood_glucose_mmol: prev.blood_glucose_mmol ?? "",
      post_meal_blood_glucose_mmol_points: prev.blood_glucose_mmol_points ?? "",
      blood_glucose_mg: "",
      blood_glucose_mmol: "",
      blood_glucose_mmol_points: "",
    }));
  }, [value, switchValue, setValue]);
  const activeGlucoseFields = switchValue === "fasting"
    ? { mg: "blood_glucose_mg", mmolWhole: "blood_glucose_mmol", mmolPoint: "blood_glucose_mmol_points" } as const
    : { mg: "post_meal_blood_glucose_mg", mmolWhole: "post_meal_blood_glucose_mmol", mmolPoint: "post_meal_blood_glucose_mmol_points" } as const;
  const activeGlucoseEntry = {
    mg: value[activeGlucoseFields.mg],
    mmolWhole: value[activeGlucoseFields.mmolWhole],
    mmolPoint: value[activeGlucoseFields.mmolPoint],
  };
  const activeGlucoseSource = switchValue === "fasting" ? glucoseSource : postMealGlucoseSource;
  const setActiveGlucoseSource = (source: GlucoseUnit | null) => {
    (switchValue === "fasting" ? setGlucoseSource : setPostMealGlucoseSource)(source);
  };
  // The same for height, weight and waist: the unit each was last ENTERED in (typed or chosen on a wheel). The other unit is
  // shown as a conversion of it (see heightEntryForUnit) and is never treated as an entry itself.
  const [heightSource, setHeightSource] = useRouteDraft<HeightUnit | null>(draftKey, "heightSource", null);
  const [weightSource, setWeightSource] = useRouteDraft<WeightUnit | null>(draftKey, "weightSource", null);
  const [waistSource, setWaistSource] = useRouteDraft<WaistUnit | null>(draftKey, "waistSource", null);
  const [pickerRefreshKey, setPickerRefreshKey] = React.useState(0);
  useDiscardDraftWhenRouteRemoved(navigation, draftKey, ASSESSMENT_DRAFT_GROUP);
  // True once the questions were started from this form. The entries stay until a new assessment is started on it: coming
  // back to the one just submitted - from the questions, or with the browser's Back button - finds them again, while
  // opening the form afresh (the mobile drawer keeps one form) starts empty, as it always has.
  const [submitted, setSubmitted] = useRouteDraft(draftKey, "submitted", false);
  // The identity of this assessment, kept with the form's other drafts (so a resize or a refresh keeps it). It is made when the
  // questions are started and the report saved for it is addressed by it, so going Back and forward again saves nothing new.
  // Starting a NEW assessment on this form (below) clears it; the next one gets its own.
  const [assessmentSessionId, setAssessmentSessionId] = useRouteDraft<string | null>(draftKey, ASSESSMENT_SESSION_FIELD, null);
  const latestRef = React.useRef({ submitted, params: route.params });
  latestRef.current = { submitted, params: route.params };
  React.useEffect(
    () =>
      navigation.addListener("focus", () => {
        const { submitted: wasSubmitted, params } = latestRef.current;
        if (!wasSubmitted) return;
        latestRef.current.submitted = false;
        setSubmitted(false);
        if (arrivedByHistory() || params?.resumeFromQuestions) return;
        setAssessmentSessionId(null);
        setStep(1);
        setSelectedAge("");
        setGlucoseSource(null);
        setPostMealGlucoseSource(null);
        setHeightSource(null);
        setWeightSource(null);
        setWaistSource(null);
        setValue(createInitialFormValues());
        setStepError(null);
        setPopup(true);
      }),
    [navigation]
  );
  // The resume payload already applied, so the same params are not applied twice while they are
  // being cleared. This used to be a once-only flag: the second time the user came back from the
  // questions to the same form (always the same form on the mobile drawer, and on a desktop stack
  // since Back now returns to it), the answers were not restored and the form showed an empty step 1.
  const appliedResumeParamsRef = React.useRef<unknown>(null);

  const refreshPickersFromInput = () => {
    setPickerRefreshKey((prev) => prev + 1);
  };
  const refreshPickerIfValid = (nextValue: string, options: string[]) => {
    if (options.includes(nextValue)) {
      refreshPickersFromInput();
    }
  };

  // The newest entries, brought up to date by every wheel write at the moment it is made. A wheel can report twice before this
  // screen has rendered again (a quick drag away and back on a slow phone). Judging the second report against the last render
  // would still see the old entry, treat the report as the wheel placing itself and drop it, leaving the wheel on one number
  // and the field on another.
  const latestValue = React.useRef(value);
  latestValue.current = value;

  /**
   * Writes a number the person put a wheel on into its own field, and only that field. `restingLabel` is the number the wheel
   * is placed on when it cannot show the entry (see shouldAcceptWheelValue): a report of it is then the wheel placing itself,
   * not a choice. Returns false when nothing was written.
   */
  const writeWheelEntry = (field: FormField, label: string, options: readonly string[], restingLabel: string | null): boolean => {
    const next = applyWheelEntry(latestValue.current, field, label, options, restingLabel);
    if (next === null) return false;
    latestValue.current = next;
    setValue((prev) => ({ ...prev, [field]: label }));
    if (stepError) setStepError(null);
    return true;
  };

  React.useEffect(() => {
    const resumePayload = route.params;
    if (
      appliedResumeParamsRef.current === resumePayload ||
      !resumePayload?.resumeFromQuestions ||
      !resumePayload?.prefill
    ) {
      return;
    }
    appliedResumeParamsRef.current = resumePayload;
    setSubmitted(false);

    const prefill = resumePayload.prefill;
    const isImperialHeight = prefill.selectedHeightUnit === "ft in";
    const isImperialWeight = prefill.selectedWeightUnit === "Lb";
    // "5.10" is 5 ft 10 in (what is left of the dot is feet, what is right of it inches), never 5.1 feet.
    const { feet: heightFt, inches: heightIn } = isImperialHeight
      ? feetInchesFromHeightValue(prefill.heightValue || "")
      : { feet: "", inches: "" };
    const resumeGlucoseUnit: GlucoseUnit = prefill.selectedGlucoseUnit === "mmol/L" ? "mmol/L" : "mg/dL";
    const legacyGlucoseFields = prefill.fasting === false
      ? { mg: "", mmolWhole: "", mmolPoint: "" }
      : {
          mg: prefill.bloodGlucose_mg ?? "",
          mmolWhole: prefill.bloodGlucose_mmol ?? "",
          mmolPoint: prefill.blood_glucose_mmol_points ?? "",
        };
    const legacyPostMealFields = prefill.fasting === false
      ? {
          mg: prefill.bloodGlucose_mg ?? "",
          mmolWhole: prefill.bloodGlucose_mmol ?? "",
          mmolPoint: prefill.blood_glucose_mmol_points ?? "",
        }
      : { mg: "", mmolWhole: "", mmolPoint: "" };
    const glucoseFieldsForResume = (raw: string | undefined, fallback: { mg: string; mmolWhole: string; mmolPoint: string }) => {
      if (raw === undefined) return fallback;
      if (resumeGlucoseUnit === "mg/dL") return { mg: raw, mmolWhole: "", mmolPoint: "" };
      const [mmolWhole, mmolPoint = ""] = raw.split(".");
      return { mg: "", mmolWhole, mmolPoint };
    };
    const fastingGlucose = glucoseFieldsForResume(prefill.bloodGlucoseFasting, legacyGlucoseFields);
    const postMealGlucose = glucoseFieldsForResume(prefill.bloodGlucosePostMeal, legacyPostMealFields);

    setValue((prev) => ({
      ...prev,
      name: prefill.name ?? prev.name,
      age: prefill.age ?? prev.age,
      gender: prefill.gender ?? prev.gender,
      height_Ft: isImperialHeight ? heightFt : "",
      height_In: isImperialHeight ? heightIn : "",
      height_Cm: !isImperialHeight ? prefill.heightValue ?? "" : "",
      weight_Lb: isImperialWeight ? prefill.weightValue ?? "" : "",
      weight_Kg: !isImperialWeight ? prefill.weightValue ?? "" : "",
      blood_pressure_sys: prefill.bloodPressureSys ?? prev.blood_pressure_sys,
      blood_pressure_dia: prefill.bloodPressureDia ?? prev.blood_pressure_dia,
      blood_glucose_mg: fastingGlucose.mg,
      blood_glucose_mmol: fastingGlucose.mmolWhole,
      blood_glucose_mmol_points: fastingGlucose.mmolPoint,
      post_meal_blood_glucose_mg: postMealGlucose.mg,
      post_meal_blood_glucose_mmol: postMealGlucose.mmolWhole,
      post_meal_blood_glucose_mmol_points: postMealGlucose.mmolPoint,
      ...restoreWaistCircumference(prev, prefill),
    }));

    setSelectedAge(prefill.age ?? "");
    if (prefill.selectedHeightUnit) setSelectedHeightUnit(prefill.selectedHeightUnit);
    if (prefill.selectedWeightUnit) setSelectedWeightUnit(prefill.selectedWeightUnit);
    if (prefill.selectedWaistUnit) setSelectedWaistUnit(prefill.selectedWaistUnit);
    if (prefill.selectedGlucoseUnit) setSelectedGlucoseUnit(prefill.selectedGlucoseUnit);
    // What comes back is what was entered, in the unit that was selected when the form was left.
    const resumedGlucoseSource: GlucoseUnit = prefill.selectedGlucoseUnit === "mmol/L" ? "mmol/L" : "mg/dL";
    setGlucoseSource(fastingGlucose.mg || fastingGlucose.mmolWhole || fastingGlucose.mmolPoint ? resumedGlucoseSource : null);
    setPostMealGlucoseSource(postMealGlucose.mg || postMealGlucose.mmolWhole || postMealGlucose.mmolPoint ? resumedGlucoseSource : null);
    setHeightSource(isImperialHeight ? "ft in" : "cm");
    setWeightSource(isImperialWeight ? "Lb" : "Kg");
    setWaistSource(prefill.selectedWaistUnit === "cm" ? "cm" : "In");
    // "postMeals" is the toggle's own second option. "nonFasting" matched neither option, so the
    // toggle showed nothing selected after coming back from the questions (submitting was unaffected:
    // anything but "fasting" counts as post-meal).
    setSwitchValue(prefill.fasting === false ? "postMeals" : "fasting");
    setPopup(false);
    setStepError(null);
    setStep(resumePayload.resumeStep ?? 8);
    navigation.setParams({
      resumeFromQuestions: false,
      resumeStep: undefined,
      prefill: undefined,
    });
  }, [route.params]);
  // const [selected, setSelectedWaistUnit] = React.useState("In");

  const ageOptions = AGE_OPTIONS;
  const heightOptions = Array.from({ length: 8 }, (_, i) => i.toString());
  const heightOptionsInCm = Array.from({ length: 110 }, (_, i) =>
    (i + 120).toString()
  );
  const heightOptionsInInches = Array.from({ length: 12 }, (_, i) =>
    i.toString()
  );
  const weightOptionsInLb = Array.from({ length: 230 }, (_, i) =>
    (i + 90).toString()
  );
  // const weightOptionsInLbPoints = Array.from({ length: 11 }, (_, i) =>
  //   i.toString()
  // );
  const weightOptionsInKg = Array.from({ length: 150 }, (_, i) =>
    (i + 40).toString()
  );
  // const weightOptionsInKgbPoints = Array.from({ length: 11 }, (_, i) =>
  //   i.toString()
  // );
  const waistOptionsIn = Array.from({ length: 60 }, (_, i) => i.toString());
  const waistOptionsInPoints = Array.from({ length: 11 }, (_, i) =>
    i.toString()
  );
  const waistOptionsCm = Array.from({ length: 300 }, (_, i) => i.toString());
  const waistOptionsCmPoints = Array.from({ length: 11 }, (_, i) =>
    i.toString()
  );
  const bloodPressureOptionsSystolic = SYSTOLIC_OPTIONS;
  const bloodPressureOptionsDiastolic = DIASTOLIC_OPTIONS;
  const bloodGlucoseMgOptions = GLUCOSE_MG_OPTIONS;
  // The whole-number wheel for mmol/L used to be the mg/dL list (50-199), which has no 5 or 6 or 7 - a real mmol/L reading
  // could only be typed, never picked.
  const bloodGlucoseMmolOptions = GLUCOSE_MMOL_WHOLE_OPTIONS;
  const bloodGlucoseMmolPointsOptions = GLUCOSE_MMOL_POINT_OPTIONS;
  const questions =
    step == 1
      ? "whatIsYourName"
      : step == 2
        ? "whatIsYourAge"
        : step == 3
          ? "whatIsYourGender"
          : step == 4
            ? "whatIsYourHeight"
            : step == 5
              ? "whatIsYourWeight"
              : step == 6
                ? "whatIsYourWaistCircumference"
                : step == 7
                  ? "whatIsYourBloodPressure"
                  : "whatIsYourBloodGlucose";

  const validateAgeValue = (rawAge: string): ValidationError | null => validateAge(rawAge);

  const validateStep = (targetStep: number): ValidationError | null => {
    if (targetStep === 1) {
      if (!value.name.trim()) return { key: "validation.fieldRequired", fieldKey: "Is_Name" };
      if (!isValidName(value.name)) return { key: "validation.nameInvalid" };
      return null;
    }

    if (targetStep === 2) {
      return validateAgeValue(value.age);
    }

    if (targetStep === 3) {
      if (!value.gender.trim()) return { key: "validation.fieldRequired", fieldKey: "gender" };
      return null;
    }

    if (targetStep === 4) {
      return selectedHeightUnit === "cm"
        ? validateMeasurement(value.height_Cm, "height")
        : validateHeightFtIn(value.height_Ft, value.height_In);
    }

    if (targetStep === 5) {
      return validateMeasurement(selectedWeightUnit === "Lb" ? value.weight_Lb : value.weight_Kg, "weight");
    }

    if (targetStep === 6) {
      return validateWaist(selectedWaistUnit === "In" ? value.waist_Circumference_In : value.waist_Circumference_Cm);
    }

    if (targetStep === 7) {
      // Each number is judged on its own range. These are the limits of what can be recorded, not healthy ranges.
      return validateBloodPressure(value.blood_pressure_sys, value.blood_pressure_dia);
    }

    if (targetStep === 8) {
      return validateGlucose(selectedGlucoseUnit === "mmol/L" ? "mmol/L" : "mg/dL", activeGlucoseEntry);
    }

    return null;
  };

  const getValidationMessage = (error: ValidationError) =>
    t(error.key, {
      ...error.values,
      ...(error.fieldKey ? { field: t(error.fieldKey) } : {}),
    });

  const validationMessage = stepError
    ? getValidationMessage(stepError)
    : null;

  const showValidationError = (error: ValidationError) => {
    const message = getValidationMessage(error);
    setStepError(error);
    Alert.alert(t("validation.title"), message, [{ text: t("Fs_Close") }]);
  };

  /**
   * Switching glucose units shows the reading that was entered in the other unit, converted (mg/dL = mmol/L x 18, one
   * decimal place for mmol/L). The converted number is only displayed: the original stays as entered, so switching back
   * returns exactly what was typed instead of a round-tripped, re-rounded value.
   */
  const handleGlucoseUnitChange = (unit: string) => {
    const target: GlucoseUnit = unit === "mmol/L" ? "mmol/L" : "mg/dL";
    if (target === selectedGlucoseUnit) return;

    const currentUnit: GlucoseUnit = selectedGlucoseUnit === "mmol/L" ? "mmol/L" : "mg/dL";
    const fastingEntry = {
      mg: value.blood_glucose_mg,
      mmolWhole: value.blood_glucose_mmol,
      mmolPoint: value.blood_glucose_mmol_points,
    };
    const postMealEntry = {
      mg: value.post_meal_blood_glucose_mg,
      mmolWhole: value.post_meal_blood_glucose_mmol,
      mmolPoint: value.post_meal_blood_glucose_mmol_points,
    };
    const convertEntry = (entry: typeof fastingEntry, source: GlucoseUnit | null) => {
      const hasValue = Boolean(entry.mg || entry.mmolWhole || entry.mmolPoint);
      const resolvedSource = source ?? (hasValue ? currentUnit : null);
      return {
        source: resolvedSource,
        entry: glucoseEntryForUnit(target, entry, resolvedSource),
      };
    };
    const fasting = convertEntry(fastingEntry, glucoseSource);
    const postMeal = convertEntry(postMealEntry, postMealGlucoseSource);
    setValue((prev) => ({
      ...prev,
      blood_glucose_mg: fasting.entry.mg,
      blood_glucose_mmol: fasting.entry.mmolWhole,
      blood_glucose_mmol_points: fasting.entry.mmolPoint,
      post_meal_blood_glucose_mg: postMeal.entry.mg,
      post_meal_blood_glucose_mmol: postMeal.entry.mmolWhole,
      post_meal_blood_glucose_mmol_points: postMeal.entry.mmolPoint,
    }));
    if (glucoseSource === null && fasting.source !== null) setGlucoseSource(fasting.source);
    if (postMealGlucoseSource === null && postMeal.source !== null) setPostMealGlucoseSource(postMeal.source);
    setSelectedGlucoseUnit(target);
    if (stepError) setStepError(null);
  };

  /**
   * Switching height, weight or waist units shows what was entered in the other unit (the same rules as the glucose switch).
   * The unit last entered in is the source: the other unit is derived from it, shown, and never counted as an entry, so
   * switching back returns exactly what was entered. Nothing is invented: with nothing entered, or an entry that cannot be
   * converted, both units stay as they are.
   */
  const handleHeightUnitChange = (unit: string) => {
    const next = switchHeightUnit(
      {
        unit: selectedHeightUnit === "cm" ? "cm" : "ft in",
        source: heightSource,
        entry: { feet: value.height_Ft, inches: value.height_In, cm: value.height_Cm },
      },
      unit === "cm" ? "cm" : "ft in"
    );
    setValue((prev) => ({ ...prev, height_Ft: next.entry.feet, height_In: next.entry.inches, height_Cm: next.entry.cm }));
    setHeightSource(next.source);
    setSelectedHeightUnit(next.unit);
    if (stepError) setStepError(null);
  };

  const handleWeightUnitChange = (unit: string) => {
    const next = switchWeightUnit(
      { unit: selectedWeightUnit === "Kg" ? "Kg" : "Lb", source: weightSource, entry: { lb: value.weight_Lb, kg: value.weight_Kg } },
      unit === "Kg" ? "Kg" : "Lb"
    );
    setValue((prev) => ({ ...prev, weight_Lb: next.entry.lb, weight_Kg: next.entry.kg }));
    setWeightSource(next.source);
    setSelectedWeightUnit(next.unit);
    if (stepError) setStepError(null);
  };

  const handleWaistUnitChange = (unit: string) => {
    const next = switchWaistUnit(
      {
        unit: selectedWaistUnit === "cm" ? "cm" : "In",
        source: waistSource,
        entry: { inches: value.waist_Circumference_In, cm: value.waist_Circumference_Cm },
      },
      unit === "cm" ? "cm" : "In"
    );
    setValue((prev) => ({ ...prev, waist_Circumference_In: next.entry.inches, waist_Circumference_Cm: next.entry.cm }));
    setWaistSource(next.source);
    setSelectedWaistUnit(next.unit);
    if (stepError) setStepError(null);
  };

  const renderItem = () => {
    if (step == 1) {
      return (
        <>
          <CustomInput
            title="whatIsYourName"
            placeHolder={t("enterName")}
            value={value.name}
            onChangeText={(val) => {
              setValue((prev) => ({ ...prev, name: val }));
              if (stepError) setStepError(null);
            }}
          ></CustomInput>
        </>
      );
    } else if (step == 2) {
      return (
        <>
          <CustomInput
            title="whatIsYourAge"
            placeHolder={t("age")}
            value={value.age}
            type={"numeric"}
            onChangeText={(val) => {
              // Up to three digits: "100" is a valid age, and a two-digit cap made it impossible to type.
              const normalized = sanitizeWholeNumber(val, AGE_MAX_DIGITS);
              setValue((prev) => ({ ...prev, age: normalized }));
              setSelectedAge(normalized);
              if (ageOptions.includes(normalized)) {
                refreshPickersFromInput();
              }
              if (stepError) setStepError(null);
            }}
          ></CustomInput>
          <MeasurementWheel
            key={`age-picker-${pickerRefreshKey}`}
            value={value.age}
            width={"100%"} // Use device width
            height={300}
            initialSelectedIndex={
              value.age && ageOptions.includes(value.age)
                ? ageOptions.indexOf(value.age)
                : ageOptions.indexOf("25")
            }
            items={ageOptions.map((age) => ({ label: age, value: age }))}
            onChange={({ item }) => {
              // Only real wheel movement writes: a remount reports where it was placed, which must not replace a typed age.
              if (!writeWheelEntry("age", item.label, ageOptions, "25")) return;
              setSelectedAge(item.label);
            }}
            renderItem={(props) => {
              return (
                <View
                  style={{
                    backgroundColor:
                      props.label == value.age ? "#f4f6f9" : "#ffffff",
                    width: "100%",
                    borderRadius: 99999,
                  }}
                >
                  <Text
                    style={[
                      styles.text,
                      {
                        fontSize: props.fontSize,
                        color: "#284374",
                        textAlign: props.textAlign,
                      },
                    ]}
                  >
                    {props.label}
                  </Text>
                </View>
              );
            }}
          />
          {/* The Health Age table has no row above its last age, so the two age figures cannot be calculated there. Say
              so up front; the assessment itself still completes. */}
          {isBeyondHealthAgeTable(Number(value.age)) ? (
            <Text style={[styles.stepNoteText, textAlign()]}>{t("healthAgeBeyondTable", { max: HEALTH_AGE_TABLE_MAX_AGE })}</Text>
          ) : null}
        </>
      );
    } else if (step == 3) {
      return (
        <>
          {/* <CustomInput
            title={questions}
            placeHolder="Enter Name"
            value={value}
            onChangeText={(val) => setValue(val)}
          ></CustomInput> */}
          <Font
            style={{ fontSize: 18, fontWeight: "400", marginBottom: 60 }}
            text={questions}
          ></Font>
          <View
            style={{
              // Was a fixed height: 300 around 136px-tall cards, leaving ~164px of
              // dead whitespace below them on every screen size. Sizing to content
              // removes the gap without changing how the cards themselves look.
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "flex-start",
              gap: 10,
              width: "100%",
            }}
          >
            <TouchableOpacity
              onPress={() => {
                setValue((prev) => ({ ...prev, gender: "male" }));
                if (stepError) setStepError(null);
              }}
              style={{
                borderWidth: 1,
                borderColor: value.gender == "male" ? "#284374" : "#F2F5F9",
                borderRadius: 14,
                flex: 1,
                maxWidth: 180,
                minWidth: 120,
                minHeight: 136, // grows with large text instead of clipping it
                flexDirection: "column",
                justifyContent: "center",
                gap: 5,
                alignItems: "center",
              }}
            >
              <Image
                source={icons.male}
                style={{ width: 48, height: 48 }}
              ></Image>
              <Font text="male" style={{ fontWeight: "500" }}></Font>
              <View style={{ position: "absolute", top: 10, ...startEnd({ end: 10 }) }}>
                <CheckBox
                  value={value.gender == "male" ? true : false}
                ></CheckBox>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setValue((prev) => ({ ...prev, gender: "female" }));
                if (stepError) setStepError(null);
              }}
              style={{
                borderWidth: 1,
                borderColor: value.gender == "female" ? "#284374" : "#F2F5F9",
                borderRadius: 14,
                flex: 1,
                maxWidth: 180,
                minWidth: 120,
                minHeight: 136, // grows with large text instead of clipping it
                flexDirection: "column",
                justifyContent: "center",
                gap: 5,
                alignItems: "center",
              }}
            >
              <Image
                source={icons.female}
                style={{ width: 48, height: 48 }}
              ></Image>
              <Font text="female" style={{ fontWeight: "500" }}></Font>
              <View style={{ position: "absolute", top: 10, ...startEnd({ end: 10 }) }}>
                <CheckBox
                  value={value.gender == "female" ? true : false}
                ></CheckBox>
              </View>
            </TouchableOpacity>
          </View>
        </>
      );
    } else if (step == 4) {
      return (
        <>
          <View
            style={{ flexDirection: "row", justifyContent: "center", gap: 10 }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                width: "100%",
              }}
            >
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  width: "100%",
                  gap: 10,
                }}
              >
                <Font
                  style={{ fontSize: 16, fontWeight: 400 }}
                  text={questions}
                ></Font>
                {selectedHeightUnit == "cm" ? (
                  <View
                    style={{
                      borderWidth: 1,
                      borderColor: "#dfe9f0",
                      borderRadius: 99999,
                    }}
                  >
                    <TextInput
                      value={value.height_Cm}
                      keyboardType="numeric"
                      placeholder={"cm"}
                      placeholderTextColor={"#b2b2b2"}
                      onChangeText={(val) => {
                        if (stepError) setStepError(null);
                        setValue((prev) => ({ ...prev, height_Cm: val }));
                        setHeightSource("cm");
                        refreshPickerIfValid(val, heightOptionsInCm);
                      }}
                      style={[{ padding: 10 }]}
                    />
                  </View>
                ) : (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.height_Ft !== "" ? value.height_Ft : ""}
                        placeholder={"Ft"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        maxLength={1}
                        onChangeText={(val) => {
                          if (/^\d?$/.test(val)) {
                            if (stepError) setStepError(null);
                            setValue((prev) => ({ ...prev, height_Ft: val }));
                            setHeightSource("ft in");
                            refreshPickerIfValid(val, heightOptions);
                          }
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.height_In !== "" ? value.height_In : ""}
                        placeholder={"In"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        maxLength={2} // Allow up to two digits
                        onChangeText={(val) => {
                          if (/^\d{0,2}$/.test(val)) {
                            if (stepError) setStepError(null);
                            setValue((prev) => ({ ...prev, height_In: val }));
                            setHeightSource("ft in");
                            refreshPickerIfValid(val, heightOptionsInInches);
                          }
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                  </View>
                )}
              </View>
            </View>
          </View>

          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            {selectedHeightUnit == "cm" ? (
              <>
                <MeasurementWheel
                  // Key must not depend on value, otherwise the picker remounts on every change (web resets to 0).
                  key={`heightCm-picker-${selectedHeightUnit}-${pickerRefreshKey}`}
                  value={value.height_Cm}
                  width={fullPickerWidth}
                  height={300}
                  initialSelectedIndex={(() => {
                    const idx =
                      value.height_Cm && heightOptionsInCm.includes(value.height_Cm)
                        ? heightOptionsInCm.indexOf(value.height_Cm)
                        : heightOptionsInCm.indexOf("170");
                    return idx >= 0 ? idx : 0;
                  })()}
                  // initialSelectedIndex={heightOptionsInCm.indexOf("170")}
                  items={heightOptionsInCm.map((age) => ({
                    label: age,
                    value: age,
                  }))}
                  onChange={({ item }) => {
                    // Whatever the wheel was last put on is the entry: this wheel and the box above it are one field.
                    if (writeWheelEntry("height_Cm", item.label, heightOptionsInCm, null)) setHeightSource("cm");
                  }}
                  renderItem={(props) => {
                    return (
                      <View
                        style={{
                          backgroundColor:
                            props.label == value.height_Cm
                              ? "#f4f6f9"
                              : "#ffffff",
                          width: "100%",
                          borderRadius: 99999,
                        }}
                      >
                        <Font
                          text={props.label}
                          style={{
                            fontSize: props.fontSize,
                            color: "#284374",
                            textAlign: props.textAlign,
                          }}
                        ></Font>
                      </View>
                    );
                  }}
                />
              </>
            ) : (
              <>
                <MeasurementWheel
                  // Key must not depend on value, otherwise the picker remounts on every change (web resets to 0).
                  key={`heightFt-picker-${selectedHeightUnit}-${pickerRefreshKey}`}
                  value={value.height_Ft}
                  // width={Dimensions.get("window").width} // Use device width
                  // height={300}
                  // initialSelectedIndex={
                  //   selectedWeightUnit == "Lb"
                  //     ? weightOptionsInLb.indexOf("120")
                  //     : weightOptionsInKg.indexOf("54")
                  // }
                  initialSelectedIndex={(() => {
                    const idx =
                      value.height_Ft && heightOptions.includes(value.height_Ft)
                        ? heightOptions.indexOf(value.height_Ft)
                        : heightOptions.indexOf("5");
                    return idx >= 0 ? idx : 0;
                  })()}
                  width={"50%"}
                  height={300}
                  // initialSelectedIndex={5} // Default to age 18 (index 17)
                  items={heightOptions.map((age) => ({
                    label: age,
                    value: age,
                  }))}
                  onChange={({ item }) => {
                    // Feet only. Inches are a separate field with a separate wheel: choosing one never fills in the other.
                    if (writeWheelEntry("height_Ft", item.label, heightOptions, null)) setHeightSource("ft in");
                  }}
                  renderItem={(props) => {
                    return (
                      <View
                        style={{
                          backgroundColor:
                            props.label == value.height_Ft
                              ? "#f4f6f9"
                              : "#ffffff",
                          width: "100%",
                          borderRadius: 99999,
                        }}
                      >
                        <Font
                          text={props.label + "' "}
                          style={{
                            fontSize: props.fontSize,
                            color: "#284374",
                            textAlign: props.textAlign,
                          }}
                        ></Font>
                      </View>
                    );
                  }}
                />
                <MeasurementWheel
                  // Key must not depend on value, otherwise the picker remounts on every change (web resets to 0).
                  key={`heightIn-picker-${selectedHeightUnit}-${pickerRefreshKey}`}
                  value={value.height_In}
                  width={"50%"}
                  height={300}
                  // initialSelectedIndex={6} // Default to age 18 (index 17)
                  initialSelectedIndex={(() => {
                    const idx =
                      value.height_In && heightOptionsInInches.includes(value.height_In)
                        ? heightOptionsInInches.indexOf(value.height_In)
                        : heightOptionsInInches.indexOf("5");
                    return idx >= 0 ? idx : 0;
                  })()}
                  items={heightOptionsInInches.map((age) => ({
                    label: age,
                    value: age,
                  }))}
                  onChange={({ item }) => {
                    if (writeWheelEntry("height_In", item.label, heightOptionsInInches, null)) setHeightSource("ft in");
                  }}
                  renderItem={(props) => {
                    return (
                      <View
                        style={{
                          backgroundColor:
                            props.label == value.height_In
                              ? "#f4f6f9"
                              : "#ffffff",
                          width: "100%",
                          borderRadius: 99999,
                        }}
                      >
                        <Font
                          text={props.label + `"`}
                          fontFamily="poppins"
                          style={{
                            fontSize: props.fontSize,
                            color: "#284374",
                            textAlign: props.textAlign,
                          }}
                        ></Font>
                      </View>
                    );
                  }}
                />
              </>
            )}
          </View>
          <View style={{ flexDirection: "row", justifyContent: "center" }}>
            <Switch
              title1="ft in"
              title2="cm"
              style={{ width: "40%" }}
              setValue={handleHeightUnitChange}
              value={selectedHeightUnit}
            ></Switch>
          </View>
        </>
      );
    } else if (step == 5) {
      return (
        <>
          {/* weight  */}
          <View
            style={{ flexDirection: "row", justifyContent: "center", gap: 10 }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                width: "100%",
              }}
            >
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  width: "100%",
                  gap: 10,
                }}
              >
                <Font
                  style={{ fontSize: 16, fontWeight: 400 }}
                  text={questions}
                ></Font>
                {selectedWeightUnit == "Lb" ? (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.weight_Lb}
                        placeholder={"lb"}
                        keyboardType="numeric"
                        placeholderTextColor={"#b2b2b2"}
                        onChangeText={(val) => {
                          if (stepError) setStepError(null);
                          setValue((prev) => ({ ...prev, weight_Lb: val }));
                          setWeightSource("Lb");
                          refreshPickerIfValid(val, weightOptionsInLb);
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                    {/* <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.weight_Lb_points}
                        placeholder={"lb point"}
                        placeholderTextColor={"#b2b2b2"}
                        onChangeText={(val) =>
                          setValue((prev) => ({
                            ...prev,
                            weight_Lb_points: val,
                          }))
                        } // Now correctly typed
                        style={[{ padding: 10 }]}
                      />
                    </View> */}
                  </View>
                ) : (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.weight_Kg}
                        placeholder={"kg"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        // maxLength={1}
                        onChangeText={(val) => {
                          if (stepError) setStepError(null);
                          setValue((prev) => ({ ...prev, weight_Kg: val }));
                          setWeightSource("Kg");
                          refreshPickerIfValid(val, weightOptionsInKg);
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                    {/* <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.weight_Kg_points}
                        placeholder={"g"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        maxLength={1} // Restricts input to a single digit
                        onChangeText={(val) => {
                          // Allows only a single digit (0-9)
                          setValue((prev) => ({
                            ...prev,
                            weight_Kg_points: val,
                          }));
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View> */}
                  </View>
                )}
              </View>
            </View>
          </View>

          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <>
              {/* {console.log(
                "Height options:",
                weightOptionsInLb,
                weightOptionsInKg
              )}
              {console.log(
                "Index of weight in lb and kg:",
                weightOptionsInLb.indexOf("120"),
                weightOptionsInKg.indexOf("54")
              )} */}
              <MeasurementWheel
                key={`weight-picker-${selectedWeightUnit}-${pickerRefreshKey}`}
                value={selectedWeightUnit == "Lb" ? value.weight_Lb : value.weight_Kg}
                width={fullPickerWidth}
                height={300}
                // initialSelectedIndex={
                //   selectedWeightUnit == "Lb"
                //     ? weightOptionsInLb.indexOf("120")
                //     : weightOptionsInKg.indexOf("54")
                // }
                initialSelectedIndex={
                  selectedWeightUnit == "Lb"
                    ? value.weight_Lb &&
                      weightOptionsInLb.includes(value.weight_Lb)
                      ? weightOptionsInLb.indexOf(value.weight_Lb)
                      : weightOptionsInLb.indexOf("120")
                    : value.weight_Kg &&
                      weightOptionsInKg.includes(value.weight_Kg)
                      ? weightOptionsInKg.indexOf(value.weight_Kg)
                      : weightOptionsInKg.indexOf("54")
                }
                items={
                  selectedWeightUnit == "Lb"
                    ? weightOptionsInLb.map((age) => ({
                      label: age,
                      value: age,
                    }))
                    : weightOptionsInKg.map((age) => ({
                      label: age,
                      value: age,
                    }))
                }
                onChange={({ item }) => {
                  const pounds = selectedWeightUnit == "Lb";
                  if (writeWheelEntry(pounds ? "weight_Lb" : "weight_Kg", item.label, pounds ? weightOptionsInLb : weightOptionsInKg, null)) {
                    setWeightSource(pounds ? "Lb" : "Kg");
                  }
                }}
                renderItem={(props) => {
                  return (
                    <View
                      style={{
                        backgroundColor:
                          props.label ==
                            (selectedWeightUnit == "Lb"
                              ? value.weight_Lb
                              : value.weight_Kg)
                            ? "#f4f6f9"
                            : "#ffffff",
                        width: "100%",
                        borderRadius: 99999,
                      }}
                    >
                      <Font
                        text={props.label}
                        style={{
                          fontSize: props.fontSize,
                          color: "#284374",
                          textAlign: props.textAlign,
                        }}
                      ></Font>
                    </View>
                  );
                }}
              />

              {/* <WheelPickerExpo
                width={"50%"}
                height={300}
                // initialSelectedIndex={4} // Default to age 18 (index 17)
                items={
                  selectedWeightUnit == "Lb"
                    ? weightOptionsInLbPoints.map((age) => ({
                        label: age,
                        value: age,
                      }))
                    : weightOptionsInKgbPoints.map((age) => ({
                        label: age,
                        value: age,
                      }))
                }
                onChange={({ item }) =>
                  selectedWeightUnit == "Lb"
                    ? setValue((prev) => ({
                        ...prev,
                        weight_Lb_points: item.label,
                      }))
                    : setValue((prev) => ({
                        ...prev,
                        weight_Kg_points: item.label,
                      }))
                }
                renderItem={(props) => {
                  return (
                    <View
                      style={{
                        backgroundColor:
                          props.label ==
                          (selectedWeightUnit == "Lb"
                            ? value.weight_Lb_points
                            : value.weight_Kg_points)
                            ? "#f4f6f9"
                            : "#ffffff",
                        width: "100%",
                        borderRadius: 99999,
                      }}
                    >
                      <Font
                        text={props.label}
                        fontFamily="poppins"
                        style={{
                          fontSize: props.fontSize,
                          color: "#284374",
                          textAlign: props.textAlign,
                        }}
                      ></Font>
                    </View>
                  );
                }}
              /> */}
            </>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "center" }}>
            <Switch
              title1="Lb"
              title2="Kg"
              style={{ width: "40%" }}
              setValue={handleWeightUnitChange}
              value={selectedWeightUnit}
            ></Switch>
          </View>
        </>
      );
    } else if (step == 6) {
      return (
        <>
          {/* waist circumference  */}
          <View
            style={{ flexDirection: "row", justifyContent: "center", gap: 10 }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                width: "100%",
              }}
            >
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  width: "100%",
                  gap: 10,
                }}
              >
                <Font
                  style={{ fontSize: 16, fontWeight: 400 }}
                  text={questions}
                ></Font>
                {selectedWaistUnit == "In" ? (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.waist_Circumference_In}
                        placeholder={"In"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric"
                        onChangeText={(val) => {
                          if (stepError) setStepError(null);
                          setValue((prev) => ({
                            ...prev,
                            waist_Circumference_In: val,
                          }));
                          setWaistSource("In");
                          refreshPickerIfValid(val, waistOptionsIn);
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                  </View>
                ) : (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.waist_Circumference_Cm}
                        placeholder={"cm"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        // maxLength={1}
                        onChangeText={(val) => {
                          if (stepError) setStepError(null);
                          setValue((prev) => ({
                            ...prev,
                            waist_Circumference_Cm: val,
                          }));
                          setWaistSource("cm");
                          refreshPickerIfValid(val, waistOptionsCm);
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                    {/* <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={value.waist_Circumference_Cm_points}
                        placeholder={"point"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        maxLength={1} // Restricts input to a single digit
                        onChangeText={(val) => {
                          // Allows only a single digit (0-9)
                          setValue((prev) => ({
                            ...prev,
                            waist_Circumference_Cm_points: val,
                          }));
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View> */}
                  </View>
                )}
              </View>
            </View>
          </View>
          {/* <CustomInput
            title={questions}
            placeHolder="Waist"
            value={
              selectedWaistUnit == "In"
                ? value.waist_Circumference_In +
                  (value.waist_Circumference_In ? ` . ` : "") +
                  value.waist_Circumference_In_points
                : value.waist_Circumference_Cm +
                  (value.waist_Circumference_Cm ? ` . ` : "") +
                  value.waist_Circumference_Cm_points
            }
            // onChangeText={(val) => setValue((prev) => ({ ...prev, name: val }))}
          ></CustomInput> */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <>
              <MeasurementWheel
                key={`waist-picker-${selectedWaistUnit}-${pickerRefreshKey}`}
                value={selectedWaistUnit == "In" ? value.waist_Circumference_In : value.waist_Circumference_Cm}
                width={fullPickerWidth}
                height={300}
                initialSelectedIndex={
                  selectedWaistUnit == "In"
                    ? value.waist_Circumference_In &&
                      waistOptionsIn.includes(value.waist_Circumference_In)
                      ? waistOptionsIn.indexOf(value.waist_Circumference_In)
                      : waistOptionsIn.indexOf("32")
                    : value.waist_Circumference_Cm &&
                      waistOptionsCm.includes(value.waist_Circumference_Cm)
                      ? waistOptionsCm.indexOf(value.waist_Circumference_Cm)
                      : waistOptionsCm.indexOf("81") // 32 inches ≈ 81 cm
                }
                items={
                  selectedWaistUnit == "In"
                    ? waistOptionsIn.map((age) => ({ label: age, value: age }))
                    : waistOptionsCm.map((age) => ({ label: age, value: age }))
                }
                onChange={({ item }) => {
                  const inches = selectedWaistUnit == "In";
                  const field = inches ? "waist_Circumference_In" : "waist_Circumference_Cm";
                  // A remount reports where the wheel was placed, which must not replace a typed value such as 37.5 or 62.
                  if (writeWheelEntry(field, item.label, inches ? waistOptionsIn : waistOptionsCm, inches ? "32" : "81")) {
                    setWaistSource(inches ? "In" : "cm");
                  }
                }}
                renderItem={(props) => {
                  return (
                    <View
                      style={{
                        backgroundColor:
                          props.label ==
                            (selectedWaistUnit == "In"
                              ? value.waist_Circumference_In
                              : value.waist_Circumference_Cm)
                            ? "#f4f6f9"
                            : "#ffffff",
                        width: "100%",
                        borderRadius: 99999,
                      }}
                    >
                      <Font
                        text={props.label}
                        style={{
                          fontSize: props.fontSize,
                          color: "#284374",
                          textAlign: props.textAlign,
                        }}
                      ></Font>
                    </View>
                  );
                }}
              />
            </>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "center" }}>
            <Switch
              title1="In"
              title2="cm"
              style={{ width: "40%" }}
              setValue={handleWaistUnitChange}
              value={selectedWaistUnit}
            ></Switch>
          </View>
        </>
      );
    } else if (step == 7) {
      return (
        <>
          {/* blood pressure  */}
          <View
            style={{ flexDirection: "row", justifyContent: "center", gap: 10 }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                width: "100%",
              }}
            >
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  width: "100%",
                  gap: 10,
                }}
              >
                <Font
                  style={{ fontSize: 16, fontWeight: 400 }}
                  text={questions}
                ></Font>

                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "center",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <View
                    style={{
                      borderWidth: 1,
                      borderColor: "#dfe9f0",
                      borderRadius: 99999,
                      flex: 1,
                    }}
                  >
                    <TextInput
                      value={value.blood_pressure_sys}
                      placeholder={"Sys"}
                      keyboardType="numeric"
                      placeholderTextColor={"#b2b2b2"}
                      onChangeText={(val) => {
                        // Digits only: a reading is a whole number of mmHg, never negative or fractional.
                        const reading = sanitizeWholeNumber(val, BLOOD_PRESSURE_MAX_DIGITS);
                        setValue((prev) => ({
                          ...prev,
                          blood_pressure_sys: reading,
                        }));
                        refreshPickerIfValid(reading, bloodPressureOptionsSystolic);
                        if (stepError) setStepError(null);
                      }}
                      style={[{ padding: 10 }]}
                    />
                  </View>
                  <View
                    style={{
                      borderWidth: 1,
                      borderColor: "#dfe9f0",
                      borderRadius: 99999,
                      flex: 1,
                    }}
                  >
                    <TextInput
                      value={value.blood_pressure_dia}
                      placeholder={"Dia"}
                      keyboardType="numeric"
                      placeholderTextColor={"#b2b2b2"}
                      onChangeText={(val) => {
                        const reading = sanitizeWholeNumber(val, BLOOD_PRESSURE_MAX_DIGITS);
                        setValue((prev) => ({
                          ...prev,
                          blood_pressure_dia: reading,
                        }));
                        refreshPickerIfValid(reading, bloodPressureOptionsDiastolic);
                        if (stepError) setStepError(null);
                      }}
                      style={[{ padding: 10 }]}
                    />
                  </View>
                </View>
              </View>
            </View>
          </View>
          {/* <CustomInput
            title={questions}
            placeHolder="Blood pressure"
            value={
              value.blood_pressure_sys +
              (value.blood_pressure_sys ? ` / ` : "") +
              value.blood_pressure_dia
            }
            // onChangeText={(val) => setValue((prev) => ({ ...prev, name: val }))}
          ></CustomInput> */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <>
              {/* {console.log(
                bloodPressureOptionsSystolic,
                bloodPressureOptionsSystolic.indexOf("120")
              )} */}
              {/* {console.log(bloodPressureOptionsDiastolic,bloodPressureOptionsDiastolic.indexOf("80"))} */}
              <MeasurementWheel
                key={`bp-sys-picker-${pickerRefreshKey}`}
                value={value.blood_pressure_sys}
                width={"50%"}
                height={300}
                initialSelectedIndex={
                  value.blood_pressure_sys &&
                    bloodPressureOptionsSystolic.includes(value.blood_pressure_sys)
                    ? bloodPressureOptionsSystolic.indexOf(value.blood_pressure_sys)
                    : bloodPressureOptionsSystolic.indexOf("120")
                }
                items={bloodPressureOptionsSystolic.map((age) => ({
                  label: age,
                  value: age,
                }))}
                onChange={({ item }) => {
                  // Systolic only: the diastolic wheel and box are left exactly as they are.
                  writeWheelEntry("blood_pressure_sys", item.label, bloodPressureOptionsSystolic, "120");
                }}
                renderItem={(props) => {
                  return (
                    <View
                      style={{
                        backgroundColor:
                          props.label == value.blood_pressure_sys
                            ? "#f4f6f9"
                            : "#ffffff",
                        width: "100%",
                        borderRadius: 99999,
                      }}
                    >
                      <Font
                        text={props.label}
                        style={{
                          fontSize: props.fontSize,
                          color: "#284374",
                          textAlign: props.textAlign,
                        }}
                      ></Font>
                    </View>
                  );
                }}
              />
              <Font
                text={"/"}
                style={{
                  fontSize: 36,
                  fontWeight: 500,
                  color: "#284374",
                }}
              ></Font>
              <MeasurementWheel
                key={`bp-dia-picker-${pickerRefreshKey}`}
                value={value.blood_pressure_dia}
                width={"50%"}
                height={300}
                initialSelectedIndex={bloodPressureOptionsDiastolic.indexOf(
                  value.blood_pressure_dia &&
                    bloodPressureOptionsDiastolic.includes(value.blood_pressure_dia)
                    ? value.blood_pressure_dia
                    : "80"
                )}
                items={bloodPressureOptionsDiastolic.map((age) => ({
                  label: age,
                  value: age,
                }))}
                onChange={({ item }) => {
                  writeWheelEntry("blood_pressure_dia", item.label, bloodPressureOptionsDiastolic, "80");
                }}
                renderItem={(props) => {
                  return (
                    <View
                      style={{
                        backgroundColor:
                          props.label == value.blood_pressure_dia
                            ? "#f4f6f9"
                            : "#ffffff",
                        width: "100%",
                        borderRadius: 99999,
                      }}
                    >
                      <Font
                        text={props.label}
                        fontFamily="poppins"
                        style={{
                          fontSize: props.fontSize,
                          color: "#284374",
                          textAlign: props.textAlign,
                        }}
                      ></Font>
                    </View>
                  );
                }}
              />
            </>
          </View>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              width: "100%",
            }}
          >
            <View
              style={{
                width: "50%",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Font text="systolic"></Font>
            </View>
            <View
              style={{
                width: "50%",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Font text="diastolic"></Font>
            </View>
          </View>
        </>
      );
    } else if (step == 8) {
      return (
        <>
          {/* blood glucose  */}
          <View
            style={{ flexDirection: "row", justifyContent: "center", gap: 10 }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                width: "100%",
              }}
            >
              <View
                style={{
                  flexDirection: "column",
                  justifyContent: "center",
                  width: "100%",
                  gap: 10,
                }}
              >
                <Font
                  style={{ fontSize: 16, fontWeight: 400 }}
                  text={questions}
                ></Font>
                <Switch
                  title1={"fasting"}
                  title2={"postMeals"}
                  switchColor={["#284375", "#284375"]}
                  setValue={setSwitchValue}
                  value={switchValue}
                  style={{ width: "60%" }}
                ></Switch>
                {selectedGlucoseUnit == "mg/dL" ? (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={activeGlucoseEntry.mg}
                        placeholder={"mg/dL"}
                        keyboardType="numeric"
                        placeholderTextColor={"#b2b2b2"}
                        onChangeText={(val) => {
                          const reading = sanitizeWholeNumber(val, GLUCOSE_MG_DL_MAX_DIGITS);
                          setValue((prev) => ({ ...prev, [activeGlucoseFields.mg]: reading }));
                          setActiveGlucoseSource("mg/dL");
                          refreshPickerIfValid(reading, bloodGlucoseMgOptions);
                          if (stepError) setStepError(null);
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                  </View>
                ) : (
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={activeGlucoseEntry.mmolWhole}
                        placeholder={"mmol"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        onChangeText={(val) => {
                          const whole = sanitizeWholeNumber(val, GLUCOSE_MMOL_WHOLE_MAX_DIGITS);
                          setValue((prev) => ({ ...prev, [activeGlucoseFields.mmolWhole]: whole }));
                          setActiveGlucoseSource("mmol/L");
                          refreshPickerIfValid(whole, bloodGlucoseMmolOptions);
                          if (stepError) setStepError(null);
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                    <View
                      style={{
                        borderWidth: 1,
                        borderColor: "#dfe9f0",
                        borderRadius: 99999,
                        flex: 1,
                      }}
                    >
                      <TextInput
                        value={activeGlucoseEntry.mmolPoint}
                        placeholder={"point"}
                        placeholderTextColor={"#b2b2b2"}
                        keyboardType="numeric" // Ensures only number keyboard
                        maxLength={1} // Restricts input to a single digit
                        onChangeText={(val) => {
                          // Allows only a single digit (0-9)
                          const point = sanitizeSingleDigit(val);
                          setValue((prev) => ({ ...prev, [activeGlucoseFields.mmolPoint]: point }));
                          setActiveGlucoseSource("mmol/L");
                          refreshPickerIfValid(point, bloodGlucoseMmolPointsOptions);
                          if (stepError) setStepError(null);
                        }}
                        style={[{ padding: 10 }]}
                      />
                    </View>
                  </View>
                )}
              </View>
            </View>
          </View>
          {/* <CustomInput
            toggleSwitch={true}
            title1={""}
            title2={"Post Meal"}
            switchColor={["#284375", "#284375"]}
            switchValue={switchValue}
            setSwitchValue={setSwitchValue}
            title={questions}
            placeHolder="Blood glucose level"
            value={
              selectedGlucoseUnit == "mg/dL"
                ? activeGlucoseEntry.mg
                : activeGlucoseEntry.mmolWhole +
                  (activeGlucoseEntry.mmolWhole ? ` . ` : "") +
                  activeGlucoseEntry.mmolPoint
            }
            // onChangeText={(val) => setValue((prev) => ({ ...prev, name: val }))}
          ></CustomInput> */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <>
              <MeasurementWheel
                key={`glucose-picker-${selectedGlucoseUnit}-${pickerRefreshKey}`}
                value={selectedGlucoseUnit == "mg/dL" ? activeGlucoseEntry.mg : activeGlucoseEntry.mmolWhole}
                width={selectedGlucoseUnit == "mg/dL" ? "100%" : "50%"}
                height={300}
                initialSelectedIndex={
                  selectedGlucoseUnit == "mg/dL"
                    ? activeGlucoseEntry.mg && bloodGlucoseMgOptions.includes(activeGlucoseEntry.mg)
                      ? bloodGlucoseMgOptions.indexOf(activeGlucoseEntry.mg)
                      : bloodGlucoseMgOptions.indexOf("100")
                    : activeGlucoseEntry.mmolWhole && bloodGlucoseMmolOptions.includes(activeGlucoseEntry.mmolWhole)
                      ? bloodGlucoseMmolOptions.indexOf(activeGlucoseEntry.mmolWhole)
                      : bloodGlucoseMmolOptions.indexOf("5")
                }
                items={
                  selectedGlucoseUnit == "mg/dL"
                    ? bloodGlucoseMgOptions.map((age) => ({ label: age, value: age }))
                    : bloodGlucoseMmolOptions.map((age) => ({ label: age, value: age }))
                }
                onChange={({ item }) => {
                  // The wheel also reports the position it was opened at. That is not something the person entered, so
                  // it must not turn a converted value into an "entered" one (which would make a round trip drift), nor
                  // replace a typed reading the wheel cannot show.
                  const isMg = selectedGlucoseUnit == "mg/dL";
                  const accepted = isMg
                    ? writeWheelEntry(activeGlucoseFields.mg, item.label, bloodGlucoseMgOptions, "100")
                    : writeWheelEntry(activeGlucoseFields.mmolWhole, item.label, bloodGlucoseMmolOptions, "5");
                  if (accepted) setActiveGlucoseSource(isMg ? "mg/dL" : "mmol/L");
                }}
                renderItem={(props) => {
                  return (
                    <View
                      style={{
                        backgroundColor:
                          props.label ==
                            (selectedGlucoseUnit == "mg/dL"
                              ? activeGlucoseEntry.mg
                              : activeGlucoseEntry.mmolWhole)
                            ? "#f4f6f9"
                            : "#ffffff",
                        width: "100%",
                        borderRadius: 99999,
                      }}
                    >
                      <Font
                        text={props.label}
                        style={{
                          fontSize: props.fontSize,
                          color: "#284374",
                          textAlign: props.textAlign,
                        }}
                      ></Font>
                    </View>
                  );
                }}
              />
              {selectedGlucoseUnit == "mmol/L" && (
                <>
                  <Font
                    text={"."}
                    style={{
                      fontSize: 36,
                      fontWeight: 500,
                      color: "#284374",
                    }}
                  ></Font>
                  <MeasurementWheel
                    key={`glucosemmolPoints-picker-${selectedGlucoseUnit}-${pickerRefreshKey}`}
                    value={activeGlucoseEntry.mmolPoint}
                    width={"50%"}
                    height={300}
                    initialSelectedIndex={
                      activeGlucoseEntry.mmolPoint &&
                        bloodGlucoseMmolPointsOptions.includes(activeGlucoseEntry.mmolPoint)
                        ? bloodGlucoseMmolPointsOptions.indexOf(activeGlucoseEntry.mmolPoint)
                        : 4
                    }
                    items={bloodGlucoseMmolPointsOptions.map((age) => ({
                      label: age,
                      value: age,
                    }))}
                    onChange={({ item }) => {
                      // The decimal digit only: the whole-number wheel keeps whatever it holds, including nothing.
                      if (writeWheelEntry(activeGlucoseFields.mmolPoint, item.label, bloodGlucoseMmolPointsOptions, "4")) setActiveGlucoseSource("mmol/L");
                    }}
                    renderItem={(props) => {
                      return (
                        <View
                          style={{
                            backgroundColor:
                              props.label == activeGlucoseEntry.mmolPoint
                                ? "#f4f6f9"
                                : "#ffffff",
                            width: "100%",
                            borderRadius: 99999,
                          }}
                        >
                          <Font
                            text={props.label}
                            fontFamily="poppins"
                            style={{
                              fontSize: props.fontSize,
                              color: "#284374",
                              textAlign: props.textAlign,
                            }}
                          ></Font>
                        </View>
                      );
                    }}
                  />
                </>
              )}
            </>
          </View>
          <View style={{ flexDirection: "row", justifyContent: "center" }}>
            <Switch
              title1="mg/dL"
              title2="mmol/L"
              style={{ width: "50%" }}
              setValue={handleGlucoseUnitChange}
              value={selectedGlucoseUnit}
            ></Switch>
          </View>
        </>
      );
    }
  };

  // const handleNextStep = () => {
  //   if (step >= 1 && step < 8) {
  //     setPopup(false);
  //     setStep(step + 1);
  //   } else {
  //     if (value.name == "" || value.age == "" || value.gender == "") {
  //       alert("Please Enter all the required fields ");
  //       return;
  //     }

  //     const bloodPressureStatus = checkBloodPressureStatus(
  //       parseInt(value.blood_pressure_sys),
  //       parseInt(value.blood_pressure_dia)
  //     );

  //     const bloodGlucoseStatus = checkGlucoseLevel(
  //       selectedGlucoseUnit == "mg/dL"
  //         ? parseInt(value.blood_glucose_mg)
  //         : parseFloat(
  //             value.blood_glucose_mmol +
  //               "." +
  //               value.blood_glucose_mmol_points
  //           ),
  //       selectedGlucoseUnit == "mg/dL" ? "mg/dL" : "mmol/L",
  //       switchValue == "" ? true : false
  //     );

  //     navigation.navigate("QuestionsScreen", {
  //       name: value.name,
  //       height: selectedHeightUnit == "ft in"
  //         ? value.height_Ft + " Ft  " + value.height_In + "In"
  //         : value.height_Cm + "cm",
  //       age: value.age,
  //       gender: value.gender,
  //       weight: selectedWeightUnit == "lb"
  //         ? value.weight_Lb + value.weight_Lb_points + "Lb"
  //         : value.weight_Kg + value.weight_Kg_points + "Kg",
  //       bloodGlucose: bloodGlucoseStatus,
  //       bloodPressure: bloodPressureStatus,
  //       fasting: switchValue == "" ? true : false,
  //     });

  //     // Reset form after navigation
  //     setStep(1);
  //     setSelectedAge("");
  //     setValue({
  //       name: "",
  //       age: "",
  //       gender: "",
  //       height_Ft: "",
  //       height_In: "",
  //       height_Cm: "",
  //       weight_Kg: "",
  //       weight_Lb: "",
  //       weight_Lb_points: "",
  //       weight_Kg_points: "",
  //       waist_Circumference_In: "",
  //       waist_Circumference_In_points: "",
  //       waist_Circumference_Cm: "",
  //       waist_Circumference_Cm_points: "",
  //       blood_pressure_sys: "",
  //       blood_pressure_dia: "",
  //       blood_glucose_mg: "",
  //       blood_glucose_mmol: "",
  //       blood_glucose_mmol_points: "",
  //     });
  //   }
  // };

  function checkBloodPressureStatus(
    systolic: number,
    diastolic: number
  ): string {
    // Normal blood pressure ranges

    const isNormal =
      systolic >= 90 && systolic < 120 && diastolic >= 60 && diastolic < 80;

    if (isNormal) {
      return `${t("normalBp")} (${systolic}/${diastolic})`;
    } else {
      return (
        `${t("MaintainBp")} (${systolic}/${diastolic}). ` + `${t("bpRange")}`
      );
    }
  }

  function checkGlucoseLevel(
    glucoseValue: number,
    unit: "mg/dL" | "mmol/L",
    isFasting: boolean
  ): string {
    // Convert mmol/L to mg/dL for consistent comparison if needed
    const valueMgDl = unit === "mmol/L" ? glucoseValue * 18 : glucoseValue;

    let isNormal = false;
    let normalRange = "";

    if (isFasting) {
      //  glucose standards
      isNormal = valueMgDl >= 70 && valueMgDl < 100;
      normalRange = unit === "mg/dL" ? "70-99 mg/dL" : "3.9-5.5 mmol/L";
    } else {
      // Post-meal glucose standards (2 hours after eating)
      isNormal = valueMgDl >= 70 && valueMgDl < 140;
      normalRange = unit === "mg/dL" ? "70-139 mg/dL" : "3.9-7.7 mmol/L";
    }

    const formattedValue =
      unit === "mg/dL" ? `${glucoseValue} mg/dL` : `${glucoseValue} mmol/L`;

    if (isNormal) {
      return `${t("normalGlucoseLevel")} (${formattedValue})`;
    } else {
      return (
        `${t("maintainGlucoseLevel")} (${formattedValue}). ` +
        `${t("normalRangeGlucose")} ${normalRange} ${t("for")} ${isFasting ? `${t("fasting")}` : `${t("postMeal")}`
        } ${t("test")}.`
      );
    }
  }

  const dismissKeyboard = () => {
    Keyboard.dismiss();
  };

  return (
    <KeyboardAvoidingView
      style={styles.keyboardWrap}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 24 : 0}
    >
      <View style={[styles.container, isWebDesktop ? styles.webContainer : null]}>
      <View style={[styles.contentWrap, isWebDesktop ? styles.webContentWrap : null]}>
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
        <View
          style={[
            {
              flexDirection: "row",
              width: "100%",
              gap: 4,
              justifyContent: "center",
              marginVertical: 20,
            },
            isWebDesktop ? { marginTop: 28, marginBottom: 18 } : null,
          ]}
        >
          {[1, 2, 3, 4, 5, 6, 7, 8].map((e, i) => (
            <View
              key={i}
              style={{
                backgroundColor: step >= e ? "#2C2E33" : "#D2DAEE",
                height: 4,
                width: 29,
                borderRadius: 99999,
              }}
            />
          ))}
        </View>

        {popup ? (
          <View
            style={[
              {
                width: "100%",
                flexDirection: "row",
                justifyContent: "center",
              },
              isWebDesktop ? { justifyContent: "flex-start" } : null,
            ]}
          >
            <View
              style={[
                {
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 10,
                  backgroundColor: "#DFE9F0",
                  borderRadius: 16,
                  paddingVertical: 14,
                  paddingHorizontal: 14,
                  width: "100%",
                  maxWidth: 329,
                },
                isWebDesktop ? { maxWidth: "100%", borderRadius: 18 } : null,
              ]}
            >
              <Image source={icons.bulb} style={{ width: 16, height: 16 }} />
              <View style={{ flex: 1, paddingEnd: 18 }}>
                <Font text="getStarted" style={{ fontSize: 13, fontWeight: 400 }} />
              </View>
              <TouchableOpacity
                onPress={() => setPopup(false)}
                // 24px is too small to hit reliably on a phone: hitSlop makes it ~44px; the label
                // gives screen readers (and keyboard users on desktop) a name for the icon.
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={t("Fs_Close")}
                style={{
                  position: "absolute",
                  top: 8,
                  ...startEnd({ end: 10 }),
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "rgba(255,255,255,0.45)",
                }}
              >
                <Image source={icons.close} style={{ width: 20, height: 20 }} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        <View style={{ width: "100%", marginVertical: isWebDesktop ? 12 : 20 }}>
          <View style={{ width: "100%", marginVertical: isWebDesktop ? 8 : 20 }}>
            <Image source={icons.healthAgeLogo} style={{ width: 24, height: 42 }} />
          </View>
          {renderItem()}
          {stepError ? (
            <Text style={[styles.stepErrorText, textAlign()]}>
              {validationMessage}
            </Text>
          ) : null}
        </View>
        </ScrollView>

        <View
          style={[
            styles.navRow,
            isWebDesktop ? styles.webBottomRow : null,
            // This paddingBottom always wins (last entry in the array), which was
            // silently discarding webBottomRow's own paddingBottom: 26 on desktop web.
            // Picking the base per-platform instead of a hardcoded 8 keeps both intents.
            { paddingBottom: (isWebDesktop ? 26 : 8) + insets.bottom },
          ]}
        >
          <TouchableOpacity
            onPress={() => {
              dismissKeyboard();
              if (step > 1 && step <= 8) {
                setStep(step - 1);
              } else {
                setPopup(true);
                if (isWebDesktop) {
                  goHome();
                  return;
                }
                confirmExit();
              }
            }}
            style={[
              styles.navBtn,
              isWebDesktop ? styles.webNavBtn : null,
            ]}
          >
            <Image source={icons.Arrow} style={[{ width: 10, height: 16 }, flipIcon()]} />
            <Font
              style={{
                color: "#0C9FD5",
                ...(isWebDesktop ? styles.webNavText : styles.navText),
              }}
              text={step > 1 && step <= 8 ? "back" : "home"}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              dismissKeyboard();
              if (step >= 1 && step < 8) {
                setPopup(false);
                const currentStepError = validateStep(step);
                if (currentStepError) {
                  showValidationError(currentStepError);
                  return;
                }
                setStepError(null);
                setStep((prev) => Math.min(prev + 1, 8));
              } else {
                for (let stepIndex = 1; stepIndex <= 8; stepIndex += 1) {
                  const requiredStepError = validateStep(stepIndex);
                  if (requiredStepError) {
                    setStep(stepIndex);
                    showValidationError(requiredStepError);
                    return;
                  }
                }
                setStepError(null);
                if (!assessmentSessionId) setAssessmentSessionId(newAssessmentSessionId());
                setSubmitted(true);
                navigation.navigate("QuestionsScreen", {
                  assessmentKey: draftKey,
                  name: value.name,
                  height:
                    selectedHeightUnit == "ft in"
                      ? value.height_Ft + " ft " + value.height_In + " in"
                      : normalizeMeasurement(value.height_Cm) + " cm",
                  age: value.age,
                  gender: value.gender,
                  weight:
                    selectedWeightUnit == "Lb"
                      ? normalizeMeasurement(value.weight_Lb) + " lb"
                      : normalizeMeasurement(value.weight_Kg) + " kg",
                  bloodGlucose:
                    selectedGlucoseUnit == "mg/dL"
                      ? activeGlucoseEntry.mg
                      : activeGlucoseEntry.mmolWhole + "." + activeGlucoseEntry.mmolPoint,
                  bloodGlucoseFasting:
                    selectedGlucoseUnit == "mg/dL"
                      ? value.blood_glucose_mg
                      : [value.blood_glucose_mmol, value.blood_glucose_mmol_points].filter(Boolean).join("."),
                  bloodGlucosePostMeal:
                    selectedGlucoseUnit == "mg/dL"
                      ? value.post_meal_blood_glucose_mg
                      : [value.post_meal_blood_glucose_mmol, value.post_meal_blood_glucose_mmol_points].filter(Boolean).join("."),
                  bloodPressure: value.blood_pressure_sys + "/" + value.blood_pressure_dia,
                  bloodPressureSys: value.blood_pressure_sys,
                  bloodPressureDia: value.blood_pressure_dia,
                  bloodGlucose_mg: activeGlucoseEntry.mg ? activeGlucoseEntry.mg : "",
                  bloodGlucose_mmol: activeGlucoseEntry.mmolWhole,
                  blood_glucose_mmol_points: activeGlucoseEntry.mmolPoint,
                  selectedGlucoseUnit: selectedGlucoseUnit,
                  // The unit goes last: after a resume `value` also holds a unit, which is stale once the switch is used.
                  ...waistCircumferenceResumeFields({
                    ...value,
                    waist_Circumference_In: normalizeMeasurement(value.waist_Circumference_In),
                    waist_Circumference_Cm: normalizeMeasurement(value.waist_Circumference_Cm),
                    selectedWaistUnit,
                  }),
                  fasting: switchValue == "fasting" ? true : false,
                  selectedHeightUnit: selectedHeightUnit,
                  selectedWeightUnit: selectedWeightUnit,
                  heightValue:
                    selectedHeightUnit == "ft in"
                      ? heightValueFromFeetInches(value.height_Ft, value.height_In)
                      : normalizeMeasurement(value.height_Cm),
                  weightValue: normalizeMeasurement(selectedWeightUnit == "Lb" ? value.weight_Lb : value.weight_Kg),
                });
              }
            }}
            style={[
              styles.navBtn,
              isWebDesktop ? styles.webNavBtn : null,
            ]}
          >
            <Font
              style={{
                color: "#0C9FD5",
                ...(isWebDesktop ? styles.webNavText : styles.navText),
              }}
              text={step >= 1 && step < 8 ? "next" : "start"}
            />
            <Image source={icons.Arrow} style={{ width: 10, height: 16, ...forwardIcon() }} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
    <Modal
      transparent
      visible={showExitConfirm}
      animationType="fade"
      onRequestClose={() => setShowExitConfirm(false)}
    >
      <View style={styles.exitConfirmOverlay}>
        <View style={styles.exitConfirmCard}>
          <Font text="leavePage" style={styles.exitConfirmTitle} />
          <Font text="leavePageConfirmation" style={styles.exitConfirmMessage} />
          <View style={styles.exitConfirmActions}>
            <TouchableOpacity
              style={styles.exitConfirmCancelBtn}
              onPress={() => setShowExitConfirm(false)}
            >
              <Font text="Hs_Cancel" style={styles.exitConfirmCancelText} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.exitConfirmHomeBtn}
              onPress={() => {
                setShowExitConfirm(false);
                goHome();
              }}
            >
              <Font text="home" style={styles.exitConfirmHomeText} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
    </KeyboardAvoidingView>
  );
};

export default HealthAgeTest;

const styles = StyleSheet.create({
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
  keyboardWrap: {
    flex: 1,
    backgroundColor: "#FFFFFF",
  },
  webContainer: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 24,
    paddingVertical: 0,
  },
  contentWrap: {
    flex: 1,
    width: "100%",
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  webContentWrap: {
    maxWidth: 560,
    alignSelf: "center",
    paddingTop: 22,
    paddingBottom: 14,
  },
  navRow: {
    width: "100%",
    position: "static",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 8,
    marginTop: "auto",
  },
  navBtn: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    // minHeight, not height: the label must not be clipped at large accessibility text sizes,
    // and 44 is the minimum comfortable touch target.
    paddingHorizontal: 16,
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#0C9FD5",
    borderRadius: 999,
    minWidth: 112,
  },
  navText: {
    fontWeight: "500",
    fontSize: 15,
  },
  webBottomRow: {
    paddingBottom: 26,
    paddingHorizontal: 6,
  },
  webNavBtn: {
    minWidth: 112,
    minHeight: 40, // desktop (mouse); still grows with large text
    borderWidth: 1,
    borderColor: "#0C9FD5",
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 0,
  },
  webNavText: {
    fontSize: 15,
  },
  stepErrorText: {
    marginTop: 8,
    color: "#B42318",
    fontSize: 13,
    fontWeight: "600",
  },
  stepNoteText: {
    marginTop: 8,
    color: "#475467",
    fontSize: 13,
    lineHeight: 18,
  },
  exitConfirmOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  exitConfirmCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
  },
  exitConfirmTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: "#1F2A44",
    marginBottom: 8,
  },
  exitConfirmMessage: {
    fontSize: 14,
    color: "#475569",
    lineHeight: 20,
  },
  exitConfirmActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10,
    marginTop: 20,
  },
  exitConfirmCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
  exitConfirmCancelText: {
    color: "#64748B",
    fontWeight: "600",
    fontSize: 14,
  },
  exitConfirmHomeBtn: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: "#0C9FD5",
  },
  exitConfirmHomeText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
  itemContainer: {
    justifyContent: "center",
    alignItems: "center",
    padding: 10,
  },
  selectedItemContainer: {
    backgroundColor: "#007bff", // Background color for the selected item
    borderRadius: 10, // Rounded corners for the selected item
  },
  itemText: {
    fontSize: 18,
    color: "#000",
  },
  selectedItemText: {
    color: "#fff", // Text color for the selected item
  },

  text: {
    fontSize: 20,
    fontWeight: "bold",
  },
});
