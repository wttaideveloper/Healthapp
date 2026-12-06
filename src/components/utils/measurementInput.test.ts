// Run with: node --test src/components/utils/measurementInput.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeMeasurement, parseMeasurement, validateHeightFtIn, validateMeasurement } from "./assessmentRanges.ts";

const invalid = { key: "validation.measurementInvalid" };

test("text that is not a measurement is refused", () => {
  for (const raw of ["-5", "-0.5", "abc", "abc lb", "12abc", "1e3", "5'11", "1.2.3", "1 000", "Infinity", "NaN", ".", ",", "+5"]) {
    assert.equal(parseMeasurement(raw), null, raw);
    assert.deepEqual(validateMeasurement(raw, "weight"), invalid, raw);
  }
});

test("zero is refused", () => {
  for (const raw of ["0", "0.0", "00", "0,00"]) assert.deepEqual(validateMeasurement(raw, "whatIsYourWaistCircumference"), invalid, raw);
});

test("an empty box asks for the field by name", () => {
  for (const raw of ["", "   "]) assert.deepEqual(validateMeasurement(raw, "height"), { key: "validation.fieldRequired", fieldKey: "height" });
});

test("whole and decimal measurements are accepted exactly as entered", () => {
  const cases: [string, number][] = [["68.5", 68.5], ["68,5", 68.5], ["165.5", 165.5], ["112", 112], ["340", 340], [" 72 ", 72], ["72.", 72], [".5", 0.5], ["98.25", 98.25]];
  for (const [raw, value] of cases) {
    assert.equal(parseMeasurement(raw), value, raw);
    assert.equal(validateMeasurement(raw, "weight"), null, raw);
  }
});

test("a decimal comma is recorded as a decimal point, nothing else changes", () => {
  assert.equal(normalizeMeasurement(" 68,5 "), "68.5");
  assert.equal(normalizeMeasurement("340"), "340");
});

test("feet and inches: whole numbers, inches 0 to 11, together more than nothing", () => {
  for (const [ft, inch] of [["5", "11"], ["6", "0"], ["0", "11"], ["8", "3"]]) assert.equal(validateHeightFtIn(ft!, inch!), null, `${ft}/${inch}`);
  // Nothing chosen asks for the height; one part chosen asks for the other part by name (the old single message sent a
  // person who had already chosen the feet to look for a problem with the feet).
  assert.deepEqual(validateHeightFtIn("", ""), { key: "validation.heightFtInRequired" });
  assert.deepEqual(validateHeightFtIn("", "3"), { key: "validation.heightFeetRequired" });
  assert.deepEqual(validateHeightFtIn("5", ""), { key: "validation.heightInchesRequired" });
  assert.deepEqual(validateHeightFtIn("  ", "3"), { key: "validation.heightFeetRequired" });
  for (const inch of ["12", "40", "-1", "1.5", "x"]) assert.deepEqual(validateHeightFtIn("5", inch), { key: "validation.inchesRange" }, inch);
  for (const ft of ["-5", "5.5", "abc"]) assert.deepEqual(validateHeightFtIn(ft, "2"), invalid, ft);
  assert.deepEqual(validateHeightFtIn("0", "0"), invalid);
});

test("every language has both new messages", () => {
  const source = readFileSync(new URL("../i18n.ts", import.meta.url), "utf8");
  const table = source.slice(source.indexOf("const validationMessages"), source.indexOf("const defaultValidationMessages"));
  const languages = table.match(/^  \w+: \{/gm) ?? [];
  assert.ok(languages.length >= 23, `found ${languages.length}`);
  for (const key of ["measurementInvalid", "inchesRange"]) {
    assert.equal(table.match(new RegExp(`\\b${key}:`, "g"))?.length, languages.length, key);
  }
});
