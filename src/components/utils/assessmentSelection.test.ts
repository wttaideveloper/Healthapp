// Run with: node --test src/components/utils/assessmentSelection.test.ts
//
// The assessment's wheels used to draw a stand-in number (5 ft, 5 in, 170 cm, 120/80 ...) as the selected one while the form
// held nothing, so the screen looked answered and Next refused it. These tests pin the rules that fix it:
//   - a wheel with nothing stored is a placeholder, and is never recorded as a measurement;
//   - a number the person chose is stored at once, in its own field only, and what the wheel shows is what is stored;
//   - Next judges what is stored, and says which part is missing;
//   - going back, reloading and switching units keep the same measurement and invent nothing.
//
// React Native screens cannot be rendered here, so the wheels are driven through the very functions the app composes
// (createWheelIntent, wheelSelection, confirmableItem, applyWheelEntry, the validators, the unit switches), and source checks
// fail if the screen or MeasurementWheel stop using them.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bmiFromMeasurements } from "./BmiCalculation.ts";
import {
  ageOptions,
  applyWheelEntry,
  cmToFeetInches,
  cmToInches,
  diastolicOptions,
  feetInchesFromHeightValue,
  feetInchesToCm,
  glucoseMgOptions,
  heightValueFromFeetInches,
  inchesToCm,
  kgToLb,
  lbToKg,
  mmolPointOptions,
  mmolWholeOptions,
  switchHeightUnit,
  switchWaistUnit,
  switchWeightUnit,
  systolicOptions,
  validateAge,
  validateBloodPressure,
  validateGlucoseMg,
  validateGlucoseMmol,
  validateHeightFtIn,
  validateMeasurement,
  validateWaist,
  type HeightEntry,
  type UnitState,
  type HeightUnit,
  type WaistEntry,
  type WaistUnit,
  type WeightEntry,
  type WeightUnit,
} from "./assessmentRanges.ts";
import { confirmableItem, createWheelIntent, wheelSelection } from "./wheelIntent.ts";

/* ----------------------------------------------------------------------------------------------- the wheels */

type Form = Record<string, string>;
/** Same lists as the screen (a source check below fails if they drift). */
const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => String(from + i));
const FEET = range(0, 8);
const INCHES = range(0, 12);
const CM = range(120, 110);
const LB = range(90, 230);
const KG = range(40, 150);
const WAIST_IN = range(0, 60);
const WAIST_CM = range(0, 300);

type Spec = {
  field: string;
  options: readonly string[];
  /** The number the wheel is placed on when it holds nothing (the screen's hard-coded resting number). */
  resting: string;
  /** Whether the screen also ignores a report of the resting number once something is stored (shouldAcceptWheelValue). */
  guarded: boolean;
};

const SPECS: Spec[] = [
  { field: "age", options: ageOptions(), resting: "25", guarded: true },
  { field: "height_Ft", options: FEET, resting: "5", guarded: false },
  { field: "height_In", options: INCHES, resting: "5", guarded: false },
  { field: "height_Cm", options: CM, resting: "170", guarded: false },
  { field: "weight_Lb", options: LB, resting: "120", guarded: false },
  { field: "weight_Kg", options: KG, resting: "54", guarded: false },
  { field: "waist_Circumference_In", options: WAIST_IN, resting: "32", guarded: true },
  { field: "waist_Circumference_Cm", options: WAIST_CM, resting: "81", guarded: true },
  { field: "blood_pressure_sys", options: systolicOptions(), resting: "120", guarded: true },
  { field: "blood_pressure_dia", options: diastolicOptions(), resting: "80", guarded: true },
  { field: "blood_glucose_mg", options: glucoseMgOptions(), resting: "100", guarded: true },
  { field: "blood_glucose_mmol", options: mmolWholeOptions(), resting: "5", guarded: true },
  { field: "blood_glucose_mmol_points", options: mmolPointOptions(), resting: "4", guarded: true },
];
const spec = (field: string): Spec => {
  const found = SPECS.find((candidate) => candidate.field === field);
  assert.ok(found, `no wheel for ${field}`);
  return found;
};

const blankForm = (): Form => Object.fromEntries(SPECS.map((wheel) => [wheel.field, ""]));
const holder = (form: Form = blankForm()) => ({ current: form });

/** One wheel as MeasurementWheel and the screen drive it. */
function mountWheel(wheel: Spec, form: { current: Form }) {
  const intent = createWheelIntent();
  const restingIndex = wheel.options.includes(form.current[wheel.field]!) ? wheel.options.indexOf(form.current[wheel.field]!) : wheel.options.indexOf(wheel.resting);
  const items = wheel.options.map((label) => ({ label }));
  const selection = () => wheelSelection(form.current[wheel.field]!, wheel.options);
  const write = (label: string) => {
    const next = applyWheelEntry(form.current, wheel.field, label, wheel.options, wheel.guarded ? wheel.resting : null);
    if (next) form.current = next;
    return next !== null;
  };
  return {
    restingIndex,
    selection,
    /** What the library reports: its own placement, or wherever the wheel is scrolled. Recorded only after a gesture. */
    report(index: number) {
      if (intent.accepts({ index, restingIndex, screenReader: false, ageMs: 10_000 })) write(wheel.options[index]!);
    },
    /** A finger, mouse wheel or key on the wheel. */
    touch: () => intent.gesture(),
    /** A tap or click on the wheel. */
    tap() {
      intent.gesture();
      const confirmed = confirmableItem(selection(), items, restingIndex);
      if (confirmed) write(confirmed.item.label);
    },
  };
}

test("every wheel starts blank: the number it rests on is a placeholder, not an entry", () => {
  for (const wheel of SPECS) {
    const form = holder();
    const mounted = mountWheel(wheel, form);
    assert.ok(wheel.options.includes(wheel.resting), `${wheel.field}: the resting number is on the wheel`);
    assert.equal(mounted.selection(), "empty", `${wheel.field} is not drawn as selected`);
    // The library reports its own placement (and every position it passes while being built): none of it is recorded.
    for (let index = 0; index < wheel.options.length; index += 37) mounted.report(index);
    mounted.report(mounted.restingIndex);
    assert.deepEqual(form.current, blankForm(), `${wheel.field}: nothing was written without a gesture`);
  }
});

test("the resting numbers are never recorded as 5 ft 5 in, 170 cm, 68 kg or any other default", () => {
  const form = holder();
  for (const wheel of SPECS) mountWheel(wheel, form).report(0);
  assert.deepEqual(form.current, blankForm());
  // Next on a blank form is refused at every question, whatever the wheels display.
  assert.notEqual(validateAge(form.current.age!), null);
  assert.notEqual(validateHeightFtIn(form.current.height_Ft!, form.current.height_In!), null);
  assert.notEqual(validateMeasurement(form.current.height_Cm!, "height"), null);
  assert.notEqual(validateMeasurement(form.current.weight_Lb!, "weight"), null);
  assert.notEqual(validateMeasurement(form.current.weight_Kg!, "weight"), null);
  assert.notEqual(validateWaist(form.current.waist_Circumference_In!), null);
  assert.notEqual(validateBloodPressure(form.current.blood_pressure_sys!, form.current.blood_pressure_dia!), null);
  assert.notEqual(validateGlucoseMg(form.current.blood_glucose_mg!), null);
  assert.notEqual(validateGlucoseMmol(form.current.blood_glucose_mmol!, form.current.blood_glucose_mmol_points!), null);
});

/* --------------------------------------------------------------------------------- the reported height screen */

test("height: the wheel shows 5 ft 5 in, Next without a choice is refused, and each part is asked for by name", () => {
  const form = holder();
  const feet = mountWheel(spec("height_Ft"), form);
  const inches = mountWheel(spec("height_In"), form);

  // What the person sees: both wheels resting on 5, both drawn as unconfirmed.
  assert.equal(spec("height_Ft").options[feet.restingIndex], "5");
  assert.equal(spec("height_In").options[inches.restingIndex], "5");
  assert.equal(feet.selection(), "empty");
  assert.equal(inches.selection(), "empty");
  assert.deepEqual(validateHeightFtIn(form.current.height_Ft!, form.current.height_In!), { key: "validation.heightFtInRequired" });

  // Tapping the highlighted feet records the feet and ONLY the feet; the message now names the inches.
  feet.tap();
  assert.equal(form.current.height_Ft, "5");
  assert.equal(form.current.height_In, "", "choosing feet does not initialise inches");
  assert.equal(feet.selection(), "selected");
  assert.equal(inches.selection(), "empty");
  assert.deepEqual(validateHeightFtIn(form.current.height_Ft!, form.current.height_In!), { key: "validation.heightInchesRequired" });

  // Tapping the highlighted inches completes it: 5 ft 5 in, stored as "5.5" (feet.inches), which is 165.1 cm.
  inches.tap();
  assert.equal(form.current.height_In, "5");
  assert.equal(validateHeightFtIn(form.current.height_Ft!, form.current.height_In!), null);
  assert.equal(heightValueFromFeetInches(form.current.height_Ft!, form.current.height_In!), "5.5");
  assert.equal(feetInchesToCm(form.current.height_Ft!, form.current.height_In!), "165.1");
});

test("height: choosing a different number, or one part only, leaves the other part exactly as it was", () => {
  const form = holder();
  const feet = mountWheel(spec("height_Ft"), form);
  const inches = mountWheel(spec("height_In"), form);
  feet.touch();
  feet.report(6); // scrolled to 6 ft
  assert.equal(form.current.height_Ft, "6");
  assert.equal(form.current.height_In, "", "the inches wheel is still unconfirmed");
  assert.deepEqual(validateHeightFtIn(form.current.height_Ft!, form.current.height_In!), { key: "validation.heightInchesRequired" });
  inches.touch();
  inches.report(2);
  assert.equal(heightValueFromFeetInches(form.current.height_Ft!, form.current.height_In!), "6.2");
  assert.equal(validateHeightFtIn("6", "2"), null);
  // Inches first, feet missing: the message names the feet.
  assert.deepEqual(validateHeightFtIn("", "2"), { key: "validation.heightFeetRequired" });
});

/* ------------------------------------------------------------------------------------------ every wheel */

test("tapping the highlighted number selects exactly that number, in its own field only", () => {
  for (const wheel of SPECS) {
    const form = holder();
    const mounted = mountWheel(wheel, form);
    mounted.tap();
    const expected = blankForm();
    expected[wheel.field] = wheel.resting;
    assert.deepEqual(form.current, expected, `${wheel.field}: only this field holds the number`);
    assert.equal(mounted.selection(), "selected", `${wheel.field}: now drawn as selected`);
    mounted.tap();
    assert.deepEqual(form.current, expected, `${wheel.field}: tapping again changes nothing`);
  }
});

test("scrolling to a different number stores that number at once and never the resting one", () => {
  for (const wheel of SPECS) {
    const form = holder();
    const mounted = mountWheel(wheel, form);
    const target = mounted.restingIndex + 3 < wheel.options.length ? mounted.restingIndex + 3 : mounted.restingIndex - 3;
    mounted.touch();
    mounted.report(target);
    const expected = blankForm();
    expected[wheel.field] = wheel.options[target]!;
    assert.deepEqual(form.current, expected, `${wheel.field}`);
    assert.notEqual(form.current[wheel.field], wheel.resting);
  }
});

test("a number the wheel cannot show (165.5 cm, 340 lb, 37.5 in) is never replaced by tapping the wheel", () => {
  const typed: Record<string, string> = { height_Cm: "165.5", weight_Lb: "340", weight_Kg: "68.5", waist_Circumference_In: "37.5", blood_pressure_sys: "301", blood_glucose_mg: "19" };
  for (const [field, text] of Object.entries(typed)) {
    const wheel = spec(field);
    const form = holder({ ...blankForm(), [field]: text });
    const mounted = mountWheel(wheel, form);
    assert.equal(mounted.selection(), "offWheel", `${field}: drawn as not selected, since the wheel is resting on a stand-in`);
    mounted.tap();
    assert.equal(form.current[field], text, `${field}: still ${text}`);
  }
});

test("a wheel being rebuilt after another box was typed in records nothing", () => {
  const form = holder({ ...blankForm(), blood_pressure_sys: "135", blood_pressure_dia: "88" });
  for (const field of ["blood_pressure_sys", "blood_pressure_dia"]) {
    const mounted = mountWheel(spec(field), form);
    for (let index = 0; index < spec(field).options.length; index += 11) mounted.report(index);
  }
  assert.equal(form.current.blood_pressure_sys, "135");
  assert.equal(form.current.blood_pressure_dia, "88");
});

test("changing one field never initialises or overwrites another, on every question", () => {
  const pairs: [string, string][] = [
    ["height_Ft", "height_In"], ["height_In", "height_Ft"],
    ["blood_pressure_sys", "blood_pressure_dia"], ["blood_pressure_dia", "blood_pressure_sys"],
    ["blood_glucose_mmol", "blood_glucose_mmol_points"], ["blood_glucose_mmol_points", "blood_glucose_mmol"],
    ["weight_Lb", "weight_Kg"], ["waist_Circumference_In", "waist_Circumference_Cm"], ["blood_glucose_mg", "blood_glucose_mmol"],
  ];
  for (const [changed, other] of pairs) {
    const form = holder({ ...blankForm(), [other]: "" });
    const mounted = mountWheel(spec(changed), form);
    mounted.tap();
    mounted.touch();
    mounted.report(mounted.restingIndex + 2);
    assert.equal(form.current[other], "", `${changed} did not fill in ${other}`);
  }
  // And a field that holds an answer keeps it while its neighbour is changed.
  const form = holder({ ...blankForm(), blood_pressure_sys: "135" });
  const diastolic = mountWheel(spec("blood_pressure_dia"), form);
  diastolic.tap();
  assert.equal(form.current.blood_pressure_sys, "135");
  assert.equal(form.current.blood_pressure_dia, "80");
});

/* ---------------------------------------------------------------------------------- rapid interactions */

test("rapid dragging: whatever the wheel was last put on is what is stored", () => {
  // A seeded walk, so a failure can be replayed: 300 positions in a row, as fast as the wheel can report them.
  let seed = 20260612;
  const next = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  for (const wheel of SPECS) {
    const form = holder();
    const mounted = mountWheel(wheel, form);
    mounted.touch();
    let last = 0;
    for (let step = 0; step < 300; step++) {
      last = Math.floor(next() * wheel.options.length);
      mounted.report(last);
    }
    assert.equal(form.current[wheel.field], wheel.options[last], `${wheel.field}: stored what the wheel shows`);
    assert.equal(mounted.selection(), "selected");
  }
});

test("a drag away and straight back is judged against the newest entry, not the last render", () => {
  const wheel = spec("blood_pressure_sys");
  const settled = { ...blankForm(), blood_pressure_sys: "120" }; // the entry the last render saw
  // Away to 121 and back to 120 before the screen renders again.
  const away = applyWheelEntry(settled, wheel.field, "121", wheel.options, wheel.resting);
  assert.equal(away?.blood_pressure_sys, "121");
  assert.equal(applyWheelEntry(away!, wheel.field, "120", wheel.options, wheel.resting)?.blood_pressure_sys, "120", "newest entries: the return is kept");
  // What the old code did: the second report against the stale entry looks like the wheel placing itself and is dropped.
  assert.equal(applyWheelEntry(settled, wheel.field, "120", wheel.options, wheel.resting), null, "stale entries would drop it");
});

/* -------------------------------------------------------------------------- Back, Next, drafts and reload */

test("going back, refreshing and reloading restore the stored selection, drawn as selected", () => {
  const stored: Form = {
    ...blankForm(), age: "52", height_Ft: "6", height_In: "2", weight_Kg: "68", blood_pressure_sys: "135", blood_pressure_dia: "88",
    blood_glucose_mmol: "7", blood_glucose_mmol_points: "0",
  };
  // A draft is kept as JSON (sessionStorage mirror, route draft): it must come back identical.
  const restored: Form = JSON.parse(JSON.stringify(stored));
  assert.deepEqual(restored, stored);
  for (const wheel of SPECS) {
    const form = holder(restored);
    const mounted = mountWheel(wheel, form);
    const entry = stored[wheel.field]!;
    if (entry === "") {
      assert.equal(mounted.selection(), "empty", `${wheel.field}: nothing was chosen, nothing is shown as chosen`);
      assert.equal(wheel.options[mounted.restingIndex], wheel.resting);
    } else {
      assert.equal(mounted.selection(), "selected", `${wheel.field}`);
      assert.equal(wheel.options[mounted.restingIndex], entry, `${wheel.field}: the wheel is placed on the stored number`);
    }
    for (let index = 0; index < wheel.options.length; index += 29) mounted.report(index);
  }
  assert.deepEqual(restored, stored, "re-mounting the wheels recorded nothing");
});

/* -------------------------------------------------------------------------------- validation messages */

test("each message names the part that needs attention", () => {
  assert.deepEqual(validateBloodPressure("", ""), { key: "validation.fieldRequired", fieldKey: "bloodPressure" });
  assert.deepEqual(validateBloodPressure("", "80"), { key: "validation.systolicRequired" });
  assert.deepEqual(validateBloodPressure("120", ""), { key: "validation.diastolicRequired" });
  assert.equal(validateBloodPressure("120", "80"), null);
  // A wrong systolic is reported before a missing diastolic: the first problem in reading order.
  assert.equal(validateBloodPressure("999", "")?.key, "validation.systolicRange");

  assert.deepEqual(validateGlucoseMmol("", ""), { key: "validation.fieldRequired", fieldKey: "bloodGlucoseLevel" });
  assert.deepEqual(validateGlucoseMmol("", "4"), { key: "validation.glucoseMmolWholeRequired" });
  assert.deepEqual(validateGlucoseMmol("5", ""), { key: "validation.glucoseMmolPointRequired" });
  assert.equal(validateGlucoseMmol("5", "4"), null);

  // The waist message used the question as the field name ("What is your waist circumference? is required.").
  assert.deepEqual(validateWaist(""), { key: "validation.waistRequired" });
  assert.deepEqual(validateWaist("   "), { key: "validation.waistRequired" });
  assert.equal(validateWaist("0")?.key, "validation.measurementInvalid");
  assert.equal(validateWaist("37.5"), null);

  assert.deepEqual(validateHeightFtIn("", ""), { key: "validation.heightFtInRequired" });
  assert.deepEqual(validateMeasurement("", "height"), { key: "validation.fieldRequired", fieldKey: "height" });
});

test("the English message for every new key exists, and every other language falls back to it", () => {
  const source = readFileSync(new URL("../i18n.ts", import.meta.url), "utf8");
  const english = source.slice(source.indexOf("const validationMessages"), source.indexOf("  ta: {", source.indexOf("const validationMessages")));
  for (const key of ["heightFeetRequired", "heightInchesRequired", "waistRequired", "systolicRequired", "diastolicRequired", "glucoseMmolWholeRequired", "glucoseMmolPointRequired"]) {
    assert.match(english, new RegExp(`\\b${key}: "[^"]+"`), key);
  }
  assert.match(source, /\.\.\.defaultValidationMessages,/, "other languages start from the English table");
});

/* ------------------------------------------------------------------------------------ height conversion */

test("height conversion: feet and inches to centimetres, exactly", () => {
  const cases: [string, string, string][] = [
    ["5", "5", "165.1"], ["5", "6", "167.64"], ["5", "0", "152.4"], ["6", "0", "182.88"], ["5", "11", "180.34"],
    ["6", "2", "187.96"], ["0", "1", "2.54"], ["4", "10", "147.32"], ["7", "11", "241.3"],
  ];
  for (const [feet, inches, cm] of cases) assert.equal(feetInchesToCm(feet, inches), cm, `${feet} ft ${inches} in`);
  for (const [feet, inches] of [["", "5"], ["5", ""], ["5", "12"], ["0", "0"], ["x", "1"], ["5", "1.5"], ["-1", "2"]]) {
    assert.equal(feetInchesToCm(feet!, inches!), null, `${feet}/${inches}`);
  }
});

test("height conversion: centimetres to feet and whole inches, to the nearest inch", () => {
  const cases: [string, string, string][] = [
    ["170", "5", "7"], ["165.5", "5", "5"], ["165.1", "5", "5"], ["167.64", "5", "6"], ["152.4", "5", "0"], ["182.88", "6", "0"],
    ["182", "6", "0"], // 71.65 in rounds up into the next foot
    ["180.3", "5", "11"], ["120", "3", "11"], ["229", "7", "6"],
  ];
  for (const [cm, feet, inches] of cases) assert.deepEqual(cmToFeetInches(cm), { feet, inches }, `${cm} cm`);
  for (const bad of ["", "0", "-5", "abc", "1.2.3", "400", "0.5"]) assert.equal(cmToFeetInches(bad), null, `"${bad}"`);
});

test("5.5 feet, 5 ft 6 in and 167.64 cm are one height; 5 ft 5 in is 165.1 cm", () => {
  const decimalFeet = 5.5;
  const wholeInches = decimalFeet * 12;
  assert.equal(wholeInches, 66);
  assert.equal(feetInchesToCm("5", "6"), "167.64");
  assert.equal((wholeInches * 2.54).toFixed(2), "167.64");
  assert.deepEqual(cmToFeetInches("167.64"), { feet: "5", inches: "6" });
  assert.equal(feetInchesToCm("5", "5"), "165.1");
});

test("the stored height is feet.inches, never decimal feet: 5.5 is 5 ft 5 in, 5.10 is 5 ft 10 in", () => {
  assert.equal(heightValueFromFeetInches("5", "5"), "5.5");
  assert.equal(heightValueFromFeetInches("5", "10"), "5.10");
  assert.equal(heightValueFromFeetInches("5", "1"), "5.1");
  assert.deepEqual(feetInchesFromHeightValue("5.5"), { feet: "5", inches: "5" });
  assert.deepEqual(feetInchesFromHeightValue("5.10"), { feet: "5", inches: "10" });
  assert.deepEqual(feetInchesFromHeightValue("5.1"), { feet: "5", inches: "1" });
  assert.deepEqual(feetInchesFromHeightValue("6"), { feet: "6", inches: "" });
  // "5.5" read as 5 ft 5 in is 165.1 cm; read as 5.5 feet it would be 167.64 cm. The BMI uses the first.
  const stored = feetInchesFromHeightValue("5.5");
  assert.equal(feetInchesToCm(stored.feet, stored.inches), "165.1");
  const bmi = bmiFromMeasurements("70", "Kg", "5.5", "ft in");
  assert.ok(bmi !== null && Math.abs(bmi - 70 / 1.651 ** 2) < 1e-9, `BMI ${bmi}`);
  assert.ok(bmi !== null && Math.abs(bmi - 70 / 1.6764 ** 2) > 0.1, "not decimal feet");
  // The same BMI whichever unit the height was entered in.
  const metric = bmiFromMeasurements("70", "Kg", "165.1", "cm");
  assert.ok(bmi !== null && metric !== null && Math.abs(bmi - metric) < 1e-9);
  // "5.10" is 5 ft 10 in (177.8 cm); parsed as the number 5.1 it would be 5 ft 1 in (154.94 cm).
  const tenInches = feetInchesFromHeightValue("5.10");
  const oneInch = feetInchesFromHeightValue("5.1");
  assert.equal(feetInchesToCm(tenInches.feet, tenInches.inches), "177.8");
  assert.equal(feetInchesToCm(oneInch.feet, oneInch.inches), "154.94");
});

test("weight and waist conversions keep two decimals and drop trailing zeros", () => {
  assert.equal(lbToKg("150"), "68.04");
  assert.equal(lbToKg("154.5"), "70.08");
  assert.equal(kgToLb("68.5"), "151.02");
  assert.equal(kgToLb("68"), "149.91");
  assert.equal(inchesToCm("37.5"), "95.25");
  assert.equal(inchesToCm("32"), "81.28");
  assert.equal(cmToInches("95.25"), "37.5");
  assert.equal(cmToInches("81.28"), "32");
  for (const bad of ["", "0", "-5", "abc", "1.2.3"]) {
    for (const convert of [lbToKg, kgToLb, inchesToCm, cmToInches]) assert.equal(convert(bad), null, `"${bad}"`);
  }
});

/* -------------------------------------------------------------------------------------- unit switching */

const height = (unit: HeightUnit, source: HeightUnit | null, entry: Partial<HeightEntry>): UnitState<HeightUnit, HeightEntry> => ({
  unit, source, entry: { feet: "", inches: "", cm: "", ...entry },
});

test("switching height units keeps the same height and invents nothing", () => {
  // Nothing entered: nothing appears in either unit.
  const blank = switchHeightUnit(height("ft in", null, {}), "cm");
  assert.deepEqual(blank.entry, { feet: "", inches: "", cm: "" });
  assert.equal(blank.source, null);
  assert.deepEqual(switchHeightUnit(blank, "ft in").entry, { feet: "", inches: "", cm: "" });

  // 5 ft 5 in -> 165.1 cm; 5 ft 6 in -> 167.64 cm.
  assert.equal(switchHeightUnit(height("ft in", "ft in", { feet: "5", inches: "5" }), "cm").entry.cm, "165.1");
  const six = switchHeightUnit(height("ft in", "ft in", { feet: "5", inches: "6" }), "cm");
  assert.equal(six.unit, "cm");
  assert.equal(six.entry.cm, "167.64");
  // ... and back: exactly what was entered, not a conversion of the conversion.
  const back = switchHeightUnit(six, "ft in");
  assert.deepEqual(back.entry, { feet: "5", inches: "6", cm: "167.64" });

  // 170 cm -> 5 ft 7 in; 165.5 cm -> 5 ft 5 in, and back it is 165.5 again, not 165.1.
  assert.deepEqual(switchHeightUnit(height("cm", "cm", { cm: "170" }), "ft in").entry, { feet: "5", inches: "7", cm: "170" });
  const metric = switchHeightUnit(height("cm", "cm", { cm: "165.5" }), "ft in");
  assert.deepEqual([metric.entry.feet, metric.entry.inches], ["5", "5"]);
  assert.equal(switchHeightUnit(metric, "cm").entry.cm, "165.5");

  // A source that was never recorded (a resumed draft) is the unit that holds the entry.
  assert.equal(switchHeightUnit(height("cm", null, { cm: "170" }), "ft in").source, "cm");
  // Switching to the unit already shown changes nothing.
  const same = height("cm", "cm", { cm: "170" });
  assert.equal(switchHeightUnit(same, "cm"), same);
});

test("switching height units never wipes what was typed when the other entry cannot be converted", () => {
  // 170 cm typed, then only the feet are chosen in the other unit: half a height has no centimetres.
  const half = height("ft in", "ft in", { feet: "6", cm: "170" });
  assert.equal(switchHeightUnit(half, "cm").entry.cm, "170");
  const unreadable = height("cm", "cm", { cm: "abc", feet: "5", inches: "5" });
  assert.deepEqual([switchHeightUnit(unreadable, "ft in").entry.feet, switchHeightUnit(unreadable, "ft in").entry.inches], ["5", "5"]);
});

test("a number typed after switching becomes the entry, and the other unit follows it", () => {
  const first = switchHeightUnit(height("ft in", "ft in", { feet: "5", inches: "6" }), "cm"); // shows 167.64
  const typed = { ...first, source: "cm" as HeightUnit, entry: { ...first.entry, cm: "175" } }; // the person types 175
  const again = switchHeightUnit(typed, "ft in");
  assert.deepEqual([again.entry.feet, again.entry.inches], ["5", "9"]);
  assert.equal(again.entry.cm, "175");
});

test("switching weight units: 150 lb is 68.04 kg, 68.5 kg is 151.02 lb, and back is exactly what was entered", () => {
  const weight = (unit: WeightUnit, source: WeightUnit | null, entry: Partial<WeightEntry>): UnitState<WeightUnit, WeightEntry> => ({
    unit, source, entry: { lb: "", kg: "", ...entry },
  });
  const blank = switchWeightUnit(weight("Lb", null, {}), "Kg");
  assert.deepEqual(blank.entry, { lb: "", kg: "" });
  const kg = switchWeightUnit(weight("Lb", "Lb", { lb: "150" }), "Kg");
  assert.equal(kg.entry.kg, "68.04");
  assert.equal(switchWeightUnit(kg, "Lb").entry.lb, "150");
  const lb = switchWeightUnit(weight("Kg", "Kg", { kg: "68.5" }), "Lb");
  assert.equal(lb.entry.lb, "151.02");
  assert.equal(switchWeightUnit(lb, "Kg").entry.kg, "68.5");
  assert.equal(validateMeasurement(kg.entry.kg, "weight"), null, "a converted weight is a valid entry");
});

test("switching waist units: 37.5 in is 95.25 cm and back is exactly 37.5", () => {
  const waist = (unit: WaistUnit, source: WaistUnit | null, entry: Partial<WaistEntry>): UnitState<WaistUnit, WaistEntry> => ({
    unit, source, entry: { inches: "", cm: "", ...entry },
  });
  assert.deepEqual(switchWaistUnit(waist("In", null, {}), "cm").entry, { inches: "", cm: "" });
  const cm = switchWaistUnit(waist("In", "In", { inches: "37.5" }), "cm");
  assert.equal(cm.entry.cm, "95.25");
  assert.equal(switchWaistUnit(cm, "In").entry.inches, "37.5");
  assert.equal(validateWaist(cm.entry.cm), null);
});

/* ------------------------------------------------------------------------------------- source checks */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const screen = () => withoutComments(read("../../screens/healthAgeTest.tsx"));
const wheelSource = () => withoutComments(read("../MeasurementWheel.tsx"));

test("the screen's wheel lists are the ones these tests use", () => {
  const source = screen();
  for (const fragment of [
    "Array.from({ length: 8 }, (_, i) => i.toString())", "Array.from({ length: 12 }, (_, i) =>", "Array.from({ length: 110 }, (_, i) =>", "(i + 120).toString()",
    "Array.from({ length: 230 }, (_, i) =>", "(i + 90).toString()", "Array.from({ length: 150 }, (_, i) =>", "(i + 40).toString()",
    "Array.from({ length: 60 }, (_, i) => i.toString())", "Array.from({ length: 300 }, (_, i) => i.toString())",
  ]) assert.ok(source.includes(fragment), fragment);
});

test("every wheel is told what is stored, so it can say whether anything is selected", () => {
  const source = screen();
  const starts = [...source.matchAll(/<MeasurementWheel\b/g)].map((match) => match.index!);
  assert.equal(starts.length, 10);
  for (const start of starts) {
    const tag = source.slice(start, source.indexOf("items=", start));
    assert.match(tag, /\bvalue=\{/, "a wheel without its stored value");
    assert.doesNotMatch(tag, /\bisEmpty\b/, "the old boolean cannot tell an unshowable entry from a selection");
  }
});

test("every number a wheel reports goes through writeWheelEntry: its own field, newest entries, no stand-in recorded", () => {
  const source = screen();
  assert.doesNotMatch(source, /shouldAcceptWheelValue/, "the acceptance check lives in applyWheelEntry, on the newest entries");
  const lines = source.split("\n").filter((line) => line.includes("item.label"));
  assert.ok(lines.length >= 10, `found ${lines.length} handlers`);
  for (const line of lines) assert.match(line, /writeWheelEntry\(|setSelectedAge\(item\.label\)/, line.trim());
  assert.match(source, /applyWheelEntry\(latestValue\.current,/);
  assert.match(source, /latestValue\.current = next;/);
  assert.match(source, /latestValue\.current = value;/);
});

test("the wheel draws an unconfirmed state without ever recording from it", () => {
  const source = wheelSource();
  assert.match(source, /wheelSelection\(/);
  assert.match(source, /selection !== "selected"/);
  assert.match(source, /testID=\{`wheel-\$\{selection\}`\}/);
  assert.match(source, /pointerEvents="none"/, "the overlay lets every touch through");
  assert.match(source, /confirmableItem\(current\.selection, current\.items, current\.initialSelectedIndex\)/);
  // The only two places the wheel calls onChange: a tap on an empty box, and a report the gesture memory accepted.
  assert.equal((source.match(/\.onChange\?\.\(/g) ?? []).length, 2);
  assert.match(source, /if \(accepted\) latest\.current\.onChange\?\.\(choice\)/);
  assert.match(source, /t\("select"\)/, "the caption is a text that already exists in every language");
});

test("switching units goes through the conversion functions, and Next judges the stored entries", () => {
  const source = screen();
  for (const name of ["switchHeightUnit", "switchWeightUnit", "switchWaistUnit"]) assert.match(source, new RegExp(`${name}\\(`), name);
  for (const handler of ["handleHeightUnitChange", "handleWeightUnitChange", "handleWaistUnitChange"]) assert.match(source, new RegExp(`setValue=\\{${handler}\\}`), handler);
  assert.match(source, /validateHeightFtIn\(value\.height_Ft, value\.height_In\)/);
  assert.match(source, /validateWaist\(selectedWaistUnit === "In"/);
  assert.match(source, /validateBloodPressure\(value\.blood_pressure_sys, value\.blood_pressure_dia\)/);
  assert.match(source, /heightValueFromFeetInches\(value\.height_Ft, value\.height_In\)/);
  // No unit switch writes a number of its own.
  const handlers = source.slice(source.indexOf("const handleHeightUnitChange"), source.indexOf("const renderItem"));
  assert.doesNotMatch(handlers, /["']\d+(\.\d+)?["']/, "a literal number in a unit switch would be an invented value");
});
