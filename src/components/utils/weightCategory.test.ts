// Run with: node --test src/components/utils/weightCategory.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bmiCategory, bmiFromMeasurements, calculateBMI } from "./BmiCalculation.ts";
import { formatAgeResult } from "./ageResult.ts";
import {
  answerFromBmiCategory,
  chooseAnswer,
  isOptionSelected,
  isQuestionAnswered,
  withBmiAnswer,
  type AssessmentAnswer,
} from "./weightCategory.ts";

const Q = 8; // the "How is your weight?" question id
/** What the screen does: the existing calculateBMI's category, as the weight question's answer (null when there is no BMI). */
const bmiWeightAnswer = (
  questionId: number,
  weight: Parameters<typeof calculateBMI>[0],
  weightUnit: Parameters<typeof calculateBMI>[1],
  height: Parameters<typeof calculateBMI>[2],
  heightUnit: Parameters<typeof calculateBMI>[3]
) => answerFromBmiCategory(questionId, calculateBMI(weight, weightUnit, height, heightUnit));
const OPTIONS = [
  { text: "severelyOverweight", points: 0 },
  { text: "moderatelyOverweight", points: 0 },
  { text: "underweight", points: 0 },
  { text: "healthyWeight", points: 1 },
];
const other = (id: number): AssessmentAnswer => ({ questionId: id, text: `answer-${id}`, points: 1 });
/** What the weight question shows: which of its options (if any) is selected. */
const shown = (answers: AssessmentAnswer[]) => OPTIONS.filter((o) => isOptionSelected(answers, Q, o.text)).map((o) => o.text);
/** The BMI answer for a weight in kg and a height in cm (the form's metric entries). */
const forMetric = (kg: string, cm: string) => bmiWeightAnswer(Q, kg, "Kg", cm, "cm");

/* ------------------------------------------------------------------ nothing is selected before it is reached */

test("before the weight question is reached nothing is answered or selected for it", () => {
  const initial: AssessmentAnswer[] = []; // the screen's starting answers
  assert.deepEqual(shown(initial), []);
  for (const option of OPTIONS) assert.equal(isOptionSelected(initial, Q, option.text), false, option.text);
  assert.equal(isQuestionAnswered(initial, Q), false);
});

test("an unanswered weight question stays unanswered while the other questions change", () => {
  let answers = [1, 2, 3, 4, 5, 6, 7].map(other);
  answers = chooseAnswer(answers, 2, { text: "rarelyNever", points: 1 });
  answers = chooseAnswer(answers, 7, { text: "fiveMoreDaysWeek", points: 1 });
  assert.deepEqual(shown(answers), []);
  assert.equal(isQuestionAnswered(answers, Q), false);
});

/* ---------------------------------------------------------------- the BMI category becomes the answer */

test("the answer is the BMI category of the entered height and weight, in the app's CDC bands", () => {
  // 175 cm: 50 kg is BMI 16.3, 70 kg is 22.9, 80 kg is 26.1, 95 kg is 31.0
  assert.deepEqual(forMetric("50", "175"), { questionId: Q, text: "underweight", points: 0 });
  assert.deepEqual(forMetric("70", "175"), { questionId: Q, text: "healthyWeight", points: 1 });
  assert.deepEqual(forMetric("80", "175"), { questionId: Q, text: "moderatelyOverweight", points: 0 });
  assert.deepEqual(forMetric("95", "175"), { questionId: Q, text: "severelyOverweight", points: 0 });
});

test("the band edges follow the existing thresholds exactly: 18.5, 25 and 30 start the next category", () => {
  // At 100 cm the BMI is the weight in kg, so these are BMI 18.49, 18.5, 24.99, 25, 29.99 and 30.
  assert.equal(forMetric("18.49", "100")?.text, "underweight");
  assert.equal(forMetric("18.5", "100")?.text, "healthyWeight");
  assert.equal(forMetric("24.99", "100")?.text, "healthyWeight");
  assert.equal(forMetric("25", "100")?.text, "moderatelyOverweight");
  assert.equal(forMetric("29.99", "100")?.text, "moderatelyOverweight");
  assert.equal(forMetric("30", "100")?.text, "severelyOverweight");
});

test("it is the existing BMI calculation and category mapping, not a second copy of them", () => {
  // Over a wide sweep the answer is exactly what calculateBMI / bmiCategory say, for the same inputs.
  const seen = new Set<string>();
  for (let kg = 35; kg <= 160; kg += 0.5) {
    const weight = String(kg);
    const answer = forMetric(weight, "170");
    const bmi = bmiFromMeasurements(weight, "Kg", "170", "cm");
    assert.ok(answer && bmi !== null, weight);
    assert.deepEqual(answer, { questionId: Q, ...bmiCategory(bmi) }, `${weight} kg`);
    assert.deepEqual(answer, { questionId: Q, ...calculateBMI(weight, "Kg", "170", "cm")! }, `${weight} kg`);
    seen.add(answer.text);
  }
  // Every category it can return is one of the four options of the question, with the points the option carries.
  assert.deepEqual([...seen].sort(), OPTIONS.map((o) => o.text).sort());
  for (const option of OPTIONS) {
    const found = [forMetric("50", "175"), forMetric("70", "175"), forMetric("80", "175"), forMetric("95", "175")].find((a) => a?.text === option.text);
    assert.equal(found?.points, option.points, option.text);
  }
});

test("it works in either unit system, and mixed", () => {
  assert.equal(bmiWeightAnswer(Q, "154", "Lb", "5.9", "ft in")?.text, "healthyWeight"); // 154 lb, 5 ft 9 in
  assert.equal(bmiWeightAnswer(Q, "154", "Lb", "175", "cm")?.text, "healthyWeight");
  assert.equal(bmiWeightAnswer(Q, "70", "Kg", "5.9", "ft in")?.text, "healthyWeight");
  assert.equal(bmiWeightAnswer(Q, "210", "Lb", "5.9", "ft in")?.text, "severelyOverweight");
  assert.equal(bmiWeightAnswer(Q, "68.5", "Kg", "165.5", "cm")?.text, "moderatelyOverweight"); // decimals are not truncated: BMI 25.01
});

test("Healthy weight is never a fallback or a default: other measurements give other categories", () => {
  const categories = new Set(["50", "70", "80", "95"].map((kg) => forMetric(kg, "175")?.text));
  assert.equal(categories.size, 4, "four different measurements, four different categories");
  assert.notEqual(forMetric("95", "175")?.text, "healthyWeight");
  assert.notEqual(forMetric("50", "175")?.text, "healthyWeight");
});

test("no usable height or weight gives no answer at all (nothing is guessed)", () => {
  assert.equal(forMetric("", "175"), null);
  assert.equal(forMetric("70", ""), null);
  assert.equal(forMetric("0", "175"), null);
  assert.equal(forMetric("70", "0"), null);
  assert.equal(forMetric("abc", "175"), null);
  assert.equal(bmiWeightAnswer(Q, undefined, undefined, undefined, undefined), null);
  assert.equal(bmiWeightAnswer(Q, null, "Kg", null, "cm"), null);
  assert.equal(bmiWeightAnswer(Q, "70", "stone", "175", "cm"), null, "an unknown unit");
  assert.equal(bmiWeightAnswer(Q, "70", "Kg", "5.12", "ft in"), null, "12 inches is not a height");
});

/* ---------------------------------------------------------------------------------- it is selected */

test("applying it shows exactly that one option as selected, and counts as answered", () => {
  const reached = [1, 2, 3, 4, 5, 6, 7].map(other);
  for (const [kg, expected] of [["50", "underweight"], ["70", "healthyWeight"], ["80", "moderatelyOverweight"], ["95", "severelyOverweight"]] as const) {
    const answers = withBmiAnswer(reached, forMetric(kg, "175")!);
    assert.deepEqual(shown(answers), [expected], kg);
    assert.equal(isQuestionAnswered(answers, Q), true);
    assert.equal(answers.filter((a) => a.questionId === Q).length, 1, "exactly one weight answer");
  }
});

test("the stored shape is unchanged, and only 'healthy weight' scores a point", () => {
  for (const option of OPTIONS) {
    const kg = { severelyOverweight: "95", moderatelyOverweight: "80", underweight: "50", healthyWeight: "70" }[option.text]!;
    const answer = forMetric(kg, "175")!;
    assert.deepEqual(answer, { questionId: Q, text: option.text, points: option.points });
    assert.deepEqual(Object.keys(answer).sort(), ["points", "questionId", "text"]);
  }
  assert.equal(OPTIONS.filter((o) => o.points === 1).length, 1);
});

test("applying it leaves every other question's answer untouched", () => {
  const before = [other(1), other(2), other(9), other(12)];
  const after = withBmiAnswer(before, forMetric("70", "175")!);
  for (const answer of before) assert.ok(after.some((a) => a.questionId === answer.questionId && a.text === answer.text));
  assert.equal(after.length, before.length + 1);
});

/* ----------------------------------------------------------------- it follows height and weight changes */

test("when the height or weight is edited the selection moves to the new category, with no leftover", () => {
  let answers = withBmiAnswer([1, 2, 3, 4, 5, 6, 7].map(other), forMetric("70", "175")!);
  assert.deepEqual(shown(answers), ["healthyWeight"]);

  answers = withBmiAnswer(answers, forMetric("95", "175")!); // heavier
  assert.deepEqual(shown(answers), ["severelyOverweight"]);
  assert.equal(answers.filter((a) => a.questionId === Q).length, 1);

  answers = withBmiAnswer(answers, forMetric("95", "200")!); // taller, same weight: BMI 23.8
  assert.deepEqual(shown(answers), ["healthyWeight"]);

  answers = withBmiAnswer(answers, bmiWeightAnswer(Q, "110", "Lb", "5.5", "ft in")!); // lighter, other units: BMI 18.1
  assert.deepEqual(shown(answers), ["underweight"]);
  assert.equal(answers.length, 8, "still one answer for the weight question and the seven before it");
});

test("a stale or duplicated weight answer is replaced by the current one", () => {
  const stale = [other(1), { questionId: Q, text: "underweight", points: 0 }, { questionId: Q, text: "healthyWeight", points: 1 }];
  const fixed = withBmiAnswer(stale, forMetric("95", "175")!);
  assert.deepEqual(shown(fixed), ["severelyOverweight"]);
  assert.equal(fixed.filter((a) => a.questionId === Q).length, 1);
});

test("when nothing changes the very same array comes back, so nothing is rewritten or re-rendered", () => {
  const answers = withBmiAnswer([1, 2, 3].map(other), forMetric("70", "175")!);
  for (let i = 0; i < 5; i += 1) assert.equal(withBmiAnswer(answers, forMetric("70", "175")!), answers);
  assert.notEqual(withBmiAnswer(answers, forMetric("95", "175")!), answers, "a different category does change it");
});

/* ------------------------------------------------------------------------- Back and Next persistence */

test("the selection persists while the person goes on and back through other questions", () => {
  // Navigation only changes which question is shown; answers are a separate list. Answer the weight question, go on and
  // answer more, go back: the weight answer is exactly as it was.
  let answers = withBmiAnswer([1, 2, 3, 4, 5, 6, 7].map(other), forMetric("80", "175")!);
  answers = chooseAnswer(answers, 9, { text: "everyday", points: 1 });
  answers = chooseAnswer(answers, 10, { text: "neverUsed", points: 1 });
  assert.deepEqual(shown(answers), ["moderatelyOverweight"]);
  // Re-answering an earlier question (going Back and changing it) does not touch the weight answer.
  answers = chooseAnswer(answers, 3, { text: "5+", points: 1 });
  assert.deepEqual(shown(answers), ["moderatelyOverweight"]);
  // And applying the same measurements again (the screen does so on every render) changes nothing.
  assert.equal(withBmiAnswer(answers, forMetric("80", "175")!), answers);
});

/* ------------------------------------------- choosing by hand still works where there is no BMI to use */

test("tapping each option selects that option, and only that one (used when no BMI can be worked out)", () => {
  for (const option of OPTIONS) {
    const answers = chooseAnswer([], Q, option);
    assert.deepEqual(shown(answers), [option.text], option.text);
    assert.equal(isQuestionAnswered(answers, Q), true);
  }
});

test("tapping another option moves the selection to it, from any starting option", () => {
  for (const start of OPTIONS) {
    for (const target of OPTIONS) {
      const after = chooseAnswer(chooseAnswer([], Q, start), Q, target);
      assert.deepEqual(shown(after), [target.text], `${start.text} -> ${target.text}`);
      assert.equal(after.filter((a) => a.questionId === Q).length, 1, "exactly one weight answer");
    }
  }
});

test("a question must be answered before it can be passed", () => {
  // handleNext refuses to move on while isQuestionAnswered is false (and shows validation.selectOption).
  const answers: AssessmentAnswer[] = [1, 2, 3, 4, 5, 6, 7].map(other);
  assert.equal(isQuestionAnswered(answers, Q), false, "blocked");
  assert.equal(isQuestionAnswered(withBmiAnswer(answers, forMetric("70", "175")!), Q), true, "answered by the BMI");
  assert.equal(isQuestionAnswered(chooseAnswer(answers, Q, OPTIONS[3]), Q), true, "or by a tap");
  assert.equal(isQuestionAnswered([other(7), other(9)], Q), false, "another question's answer does not count");
});

/* ---------------------------------------------------------- guard on the screen itself (source text) */

// These read the screen's source: it cannot be rendered in a plain node test, and the behaviour above only matters if the
// screen really goes through it (the browser test e2e/weight.e2e.cjs drives the real screen).
const screen = readFileSync(new URL("../../screens/QuestionsScreen.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const countOf = (needle: string | RegExp) => (typeof needle === "string" ? screen.split(needle).length - 1 : (screen.match(needle) ?? []).length);

test("screen: the weight answer is the existing calculateBMI's category for the form's own measurements", () => {
  assert.equal(countOf("calculateBMI("), 1, "the one existing BMI calculation, called once");
  assert.match(
    screen,
    /answerFromBmiCategory\(\s*questionsData\[WEIGHT_QUESTION_INDEX\]\.id,\s*calculateBMI\(weightValue, selectedWeightUnit, heightValue, selectedHeightUnit\)\s*\)/
  );
  assert.match(screen, /const \{ weightValue, selectedWeightUnit, heightValue, selectedHeightUnit \} = route\?\.params \?\? \{\}/);
  assert.equal(countOf("withBmiAnswer("), 1);
  // It is redone from the current measurements: they are dependencies of the memo, so an edit recomputes it.
  assert.match(screen, /\[weightValue, selectedWeightUnit, heightValue, selectedHeightUnit\]/);
});

test("screen: no second copy of the BMI maths or thresholds lives in the screen", () => {
  assert.match(screen, /import \{ calculateBMI \} from "\.\.\/components\/utils\/BmiCalculation";/);
  assert.equal(countOf("bmiCategory"), 0, "the category mapping stays in BmiCalculation.ts");
  assert.equal(countOf("bmiFromMeasurements"), 0);
  assert.doesNotMatch(screen, /\b(18\.5|24\.9|24\.99|29\.9|29\.99)\b/, "no BMI thresholds in the screen");
});

test("screen: 'Healthy weight' appears only as one of the four options, never as a fallback", () => {
  assert.equal(countOf("healthyWeight"), 1, "the option table is the only mention");
  assert.equal(countOf("Healthy weight"), 0);
  const block = screen.match(/question: "howIsWeight",\s*options: \[([\s\S]*?)\],\s*\}/)?.[1] ?? "";
  for (const option of OPTIONS) assert.ok(block.includes(`text: "${option.text}", points: ${option.points}`), option.text);
});

test("screen: the question is answered from the BMI once reached, and everything reads that answer", () => {
  assert.match(screen, /bmiAnswer && currentIndex >= WEIGHT_QUESTION_INDEX\s*\?\s*withBmiAnswer\(selectedAnswers, bmiAnswer\)\s*:\s*selectedAnswers/);
  // Stored answers are kept in step by one effect; the tap is the only other writer.
  assert.equal(countOf("setSelectedAnswers("), 2);
  assert.match(screen, /if \(answers !== selectedAnswers\) setSelectedAnswers\(answers\)/);
  assert.equal(countOf("chooseAnswer("), 1);
  // Validation, completion check, score, report hand-over, progress and the selected look all use the derived answers.
  assert.match(screen, /isQuestionAnswered\(answers, currentQuestionId\)/);
  assert.match(screen, /if \(answers\.length !== 12\)/);
  assert.match(screen, /currentIndex \+ 1 !== answers\.length/);
  assert.match(screen, /answers\.reduce\(/);
  assert.match(screen, /answers: answers,/);
  assert.match(screen, /\(answers\.length \/ questionsData\.length\) \* 100/);
  assert.match(screen, /disabled=\{!isOptionSelected\(answers, item\.id, item\.text\)\}/);
  for (const stale of ["selectedAnswers.length", "selectedAnswers.reduce", "answers: selectedAnswers", "isOptionSelected(selectedAnswers"]) {
    assert.equal(countOf(stale), 0, `${stale} would ignore the BMI answer`);
  }
});

test("screen: tapping the weight options is ignored while a BMI answer exists, and works when there is none", () => {
  assert.match(screen, /question === WEIGHT_QUESTION && bmiAnswer\) return;/);
  assert.match(screen, /const handleSelectAnswer = \(/, "the one handler that stores a tapped answer");
  assert.equal(countOf("handleSelectAnswer("), 1, "called from one place: the options' onPress, after the check above");
});

test("screen: Next requires an answer for every question", () => {
  assert.match(screen, /validation\.selectOption/);
});

test("screen: the answers are never written to the console", () => {
  const code = screen.split("\n").filter((line) => !line.trim().startsWith("//"));
  assert.deepEqual(code.filter((line) => /console\./.test(line)), [], "personal measurements and answers must not be logged");
});

test("screen: the CDC source link is still shown for this question", () => {
  assert.match(screen, /getQuestionSourceUrl\(/);
  assert.match(screen, /openSource\(questionSourceUrl\)/);
  const sources = readFileSync(new URL("./medicalSources.ts", import.meta.url), "utf8");
  assert.match(sources, /howIsWeight: "weight"/);
});

/* ------------------------------------------------------------------ BMI calculation (unchanged) */

test("BMI categories follow CDC bands with no gaps between them", () => {
  assert.equal(bmiCategory(17).text, "underweight");
  assert.equal(bmiCategory(18.49).text, "underweight");
  assert.equal(bmiCategory(18.5).text, "healthyWeight");
  assert.equal(bmiCategory(24.9).text, "healthyWeight");
  assert.equal(bmiCategory(24.99).text, "healthyWeight");
  assert.equal(bmiCategory(25).text, "moderatelyOverweight");
  assert.equal(bmiCategory(29.95).text, "moderatelyOverweight");
  assert.equal(bmiCategory(30).text, "severelyOverweight");
});

test("calculateBMI classifies from height and weight in either unit system", () => {
  assert.equal(calculateBMI("70" as never, "Kg", "175", "cm")?.text, "healthyWeight");
  assert.equal(calculateBMI("154" as never, "Lb", "5.9", "ft in")?.text, "healthyWeight");
  assert.equal(calculateBMI("95" as never, "Kg", "175", "cm")?.text, "severelyOverweight");
  assert.equal(calculateBMI("80" as never, "Kg", "175", "cm")?.text, "moderatelyOverweight");
  assert.equal(calculateBMI("50" as never, "Kg", "175", "cm")?.text, "underweight");
  assert.equal(calculateBMI("" as never, "Kg", "175", "cm"), null);
  assert.equal(calculateBMI("70" as never, "Kg", "0", "cm"), null);
});

/* -------------------------------------------------------------------- Health Age not available */

test("a Health Age that could not be calculated reads as not available, never as 'null' or blank", () => {
  assert.equal(formatAgeResult(null, "Not available"), "Not available");
  assert.equal(formatAgeResult(undefined, "Not available"), "Not available");
  assert.equal(formatAgeResult("", "Not available"), "Not available");
  assert.equal(formatAgeResult("null", "Not available"), "Not available");
  assert.equal(formatAgeResult(Number.NaN, "Not available"), "Not available");
  assert.equal(formatAgeResult(52.4, "Not available"), "52.4");
  assert.equal(formatAgeResult("48", "Not available"), "48");
  assert.equal(formatAgeResult(0, "Not available"), "0");
});
