// Run with: node --test src/components/utils/wheelIntent.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createWheelIntent, SCREEN_READER_SETTLE_MS, TAP_SLOP_PX, type WheelReport } from "./wheelIntent.ts";

const report = (over: Partial<WheelReport> = {}): WheelReport => ({
  index: 0,
  restingIndex: 70,
  screenReader: false,
  ageMs: 5000,
  ...over,
});

test("a wheel nobody has touched records nothing, wherever it says it is", () => {
  const wheel = createWheelIntent();
  // Position 0 is what a rebuilt wheel reports on a slow device (blood pressure 50 / 30); 70 is where it was placed.
  for (const index of [0, 1, 35, 70, 250]) assert.equal(wheel.accepts(report({ index })), false, `position ${index}`);
  assert.equal(wheel.accepts(report({ index: 0, ageMs: 0 })), false);
  assert.equal(wheel.accepts(report({ index: 0, ageMs: 600_000 })), false);
});

test("after a touch, click, mouse wheel or key press on the wheel, its reports are recorded", () => {
  const wheel = createWheelIntent();
  wheel.gesture();
  assert.equal(wheel.accepts(report({ index: 12 })), true);
  assert.equal(wheel.accepts(report({ index: 70 })), true);
});

test("a rebuilt wheel starts again: a gesture on the old one does not carry over", () => {
  const before = createWheelIntent();
  before.gesture();
  assert.equal(createWheelIntent().accepts(report()), false);
});

test("a finger that lifts where it landed is a tap; one that moved is a scroll", () => {
  const wheel = createWheelIntent();
  wheel.touchStart({ x: 100, y: 200 });
  assert.equal(wheel.touchEnd({ x: 103, y: 204 }), true);
  wheel.touchStart({ x: 100, y: 200 });
  assert.equal(wheel.touchEnd({ x: 100, y: 200 + TAP_SLOP_PX + 1 }), false);
  assert.equal(wheel.touchEnd({ x: 100, y: 200 }), false, "no touch is in progress any more");
});

test("a touch counts as using the wheel even when it turns into a scroll", () => {
  const wheel = createWheelIntent();
  wheel.touchStart({ x: 0, y: 0 });
  assert.equal(wheel.accepts(report({ index: 40 })), true);
});

test("screen reader: movement away from the resting position is recorded, the resting position never is", () => {
  const wheel = createWheelIntent();
  assert.equal(wheel.accepts(report({ screenReader: true, index: 71 })), true);
  assert.equal(wheel.accepts(report({ screenReader: true, index: 70 })), false);
});

test("screen reader: reports from a wheel that is still placing itself are ignored", () => {
  const wheel = createWheelIntent();
  assert.equal(wheel.accepts(report({ screenReader: true, index: 0, ageMs: SCREEN_READER_SETTLE_MS - 1 })), false);
  assert.equal(wheel.accepts(report({ screenReader: true, index: 0, ageMs: SCREEN_READER_SETTLE_MS })), true);
});

/* Source guards: the fix only holds while the assessment cannot reach a wheel any other way. */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

test("the assessment uses only MeasurementWheel, never the library wheel directly", () => {
  const screen = withoutComments(read("../../screens/healthAgeTest.tsx"));
  assert.doesNotMatch(screen, /WheelPickerExpo|react-native-wheel-picker-expo/);
  const wheels = screen.match(/<MeasurementWheel\b/g) ?? [];
  assert.equal(wheels.length, 10);
  // Every wheel is given what is stored for its box (it draws a placeholder instead of a selection when that is not a number
  // it has): assessmentSelection.test.ts checks each one.
  assert.doesNotMatch(screen, /\bisEmpty=\{/);
});

test("MeasurementWheel passes a position on only when the gesture memory accepts it", () => {
  const wheel = withoutComments(read("../MeasurementWheel.tsx"));
  assert.match(wheel, /const accepted = intent\.accepts\(/);
  assert.match(wheel, /if \(accepted\) latest\.current\.onChange\?\.\(choice\)/);
});

test("no measurement is filled in before the person enters it", () => {
  const screen = withoutComments(read("../../screens/healthAgeTest.tsx"));
  const start = screen.indexOf("createInitialFormValues");
  assert.ok(start >= 0);
  const initial = screen.slice(start, screen.indexOf("});", start));
  for (const field of ["age", "height_Cm", "height_Ft", "height_In", "weight_Lb", "weight_Kg", "waist_Circumference_In", "waist_Circumference_Cm", "blood_pressure_sys", "blood_pressure_dia", "blood_glucose_mg", "blood_glucose_mmol", "blood_glucose_mmol_points"]) {
    assert.match(initial, new RegExp(`\\b${field}: ""`), `${field} starts empty`);
  }
});

test("switching the height unit shows a conversion of what was entered and never a number of its own", () => {
  const screen = withoutComments(read("../../screens/healthAgeTest.tsx"));
  const start = screen.indexOf("const handleHeightUnitChange");
  assert.ok(start >= 0);
  const handler = screen.slice(start, screen.indexOf("const handleWeightUnitChange", start));
  assert.match(handler, /switchHeightUnit\(/);
  assert.doesNotMatch(handler, /["']\d+(\.\d+)?["']/, "no literal number, so nothing is invented");
  assert.match(screen, /setValue=\{handleHeightUnitChange\}/);
});
