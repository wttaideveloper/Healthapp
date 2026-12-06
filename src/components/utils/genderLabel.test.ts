// Run with: node --test src/components/utils/genderLabel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { genderLabel } from "./genderLabel.ts";

const hindi: Record<string, string> = { male: "पुरुष", female: "महिला" };
const translate = (key: string) => hindi[key] ?? key;

test("the report prints the gender in the report's language, not the stored key", () => {
  assert.equal(genderLabel("male", translate), "पुरुष");
  assert.equal(genderLabel("female", translate), "महिला");
});

test("nothing recorded is NA, never a blank or the word undefined", () => {
  for (const missing of [undefined, null, "", "   ", 3]) assert.equal(genderLabel(missing, translate), "NA");
});

test("a value the language has no label for is printed as it was stored", () => {
  assert.equal(genderLabel("other", translate), "other");
});

test("the PDF is built from the label, not from the stored key", () => {
  const screen = readFileSync(new URL("../../screens/ReportScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /gender: genderLabel\(reportData\.gender, t\)/);
  assert.doesNotMatch(screen, /gender: String\(userGender/);
});
