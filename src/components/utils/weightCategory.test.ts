// Run with: node --test src/components/utils/weightCategory.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bmiCategory, calculateBMI } from "./BmiCalculation.ts";
import { formatAgeResult } from "./ageResult.ts";
import { chooseAnswer, isOptionSelected, isQuestionAnswered, type AssessmentAnswer } from "./weightCategory.ts";

const Q = 8; // the "How is your weight?" question id
const OPTIONS = [
  { text: "severelyOverweight", points: 0 },
  { text: "moderatelyOverweight", points: 0 },
  { text: "underweight", points: 0 },
  { text: "healthyWeight", points: 1 },
];
const other = (id: number): AssessmentAnswer => ({ questionId: id, text: `answer-${id}`, points: 1 });
/** What the weight question shows: which of its options (if any) is selected. */
const shown = (answers: AssessmentAnswer[]) => OPTIONS.filter((o) => isOptionSelected(answers, Q, o.text)).map((o) => o.text);

/* ------------------------------------------------------------------------ nothing selected at first */

test("initially no weight category is selected, and the question is not answered", () => {
  const initial: AssessmentAnswer[] = []; // the screen's starting answers
  assert.deepEqual(shown(initial), []);
  for (const option of OPTIONS) assert.equal(isOptionSelected(initial, Q, option.text), false, option.text);
  assert.equal(isQuestionAnswered(initial, Q), false);
});

test("no option shows selected styling on first load, even after every other question is answered", () => {
  const everythingElse = [1, 2, 3, 4, 5, 6, 7].map(other); // questions 1-7 answered, as when the weight question opens
  assert.deepEqual(shown(everythingElse), []);
  assert.equal(isQuestionAnswered(everythingElse, Q), false);
});

test("Healthy weight is not a fallback: an empty selection stays empty", () => {
  // Re-evaluating the state any number of times (a re-render) never produces an answer by itself.
  const answers: AssessmentAnswer[] = [other(1), other(7)];
  for (let i = 0; i < 5; i += 1) {
    assert.deepEqual(shown(answers), []);
    assert.equal(isOptionSelected(answers, Q, "healthyWeight"), false);
  }
  assert.equal(answers.length, 2, "nothing was added for the weight question");
});

/* ------------------------------------------------------------------------------------- selecting */

test("tapping each option selects that option, and only that one", () => {
  for (const option of OPTIONS) {
    const answers = chooseAnswer([], Q, option);
    assert.deepEqual(shown(answers), [option.text], option.text);
    assert.equal(isQuestionAnswered(answers, Q), true);
  }
});

test("tapping another option moves the selection to it, from any starting option", () => {
  for (const start of OPTIONS) {
    for (const target of OPTIONS) {
      const before = chooseAnswer([], Q, start);
      const after = chooseAnswer(before, Q, target);
      assert.deepEqual(shown(after), [target.text], `${start.text} -> ${target.text}`);
      assert.equal(after.filter((a) => a.questionId === Q).length, 1, "exactly one weight answer");
    }
  }
});

test("a chosen option keeps its points (only healthy weight scores one) and the stored shape is unchanged", () => {
  for (const option of OPTIONS) {
    const [answer] = chooseAnswer([], Q, option);
    assert.deepEqual(answer, { questionId: Q, text: option.text, points: option.points });
    assert.deepEqual(Object.keys(answer).sort(), ["points", "questionId", "text"]);
  }
  assert.equal(OPTIONS.filter((o) => o.points === 1).length, 1);
});

test("choosing the weight answer leaves every other question's answer untouched", () => {
  const before = [other(1), other(2), other(9), other(12)];
  const after = chooseAnswer(before, Q, OPTIONS[0]);
  for (const answer of before) assert.ok(after.some((a) => a.questionId === answer.questionId && a.text === answer.text));
  assert.equal(after.length, before.length + 1);
});

/* ------------------------------------------------------------------------- Back and Next persistence */

test("the selection persists while the person goes on and back through other questions", () => {
  // Navigation only changes which question is shown; answers are a separate list. Answer the weight question, go on and
  // answer more, go back: the weight answer is exactly as it was.
  let answers = [1, 2, 3, 4, 5, 6, 7].map(other);
  answers = chooseAnswer(answers, Q, OPTIONS[1]);
  answers = chooseAnswer(answers, 9, { text: "everyday", points: 1 });
  answers = chooseAnswer(answers, 10, { text: "neverUsed", points: 1 });
  assert.deepEqual(shown(answers), ["moderatelyOverweight"]);
  // Re-answering an earlier question (going Back and changing it) does not touch the weight answer.
  answers = chooseAnswer(answers, 3, { text: "5+", points: 1 });
  assert.deepEqual(shown(answers), ["moderatelyOverweight"]);
});

test("an unanswered weight question stays unanswered while the other questions change", () => {
  let answers = [1, 2, 3, 4, 5, 6, 7].map(other);
  answers = chooseAnswer(answers, 2, { text: "rarelyNever", points: 1 });
  answers = chooseAnswer(answers, 7, { text: "fiveMoreDaysWeek", points: 1 });
  assert.deepEqual(shown(answers), []);
  assert.equal(isQuestionAnswered(answers, Q), false);
});

/* ---------------------------------------------------------------------------------- mandatory */

test("the question is mandatory: it cannot be passed until an option is chosen", () => {
  // handleNext refuses to move on while isQuestionAnswered is false (and shows validation.selectOption).
  let answers: AssessmentAnswer[] = [1, 2, 3, 4, 5, 6, 7].map(other);
  assert.equal(isQuestionAnswered(answers, Q), false, "blocked");
  answers = chooseAnswer(answers, Q, OPTIONS[3]);
  assert.equal(isQuestionAnswered(answers, Q), true, "allowed once the person has chosen");
});

test("answering a different question does not satisfy the weight question", () => {
  assert.equal(isQuestionAnswered([other(7), other(9)], Q), false);
});

/* ---------------------------------------------------------- guard on the screen itself (source text) */

// These read the screen's source. They exist so that BMI-based pre-selection cannot be quietly reintroduced: the screen
// cannot be rendered in a plain node test, and the behaviour above only matters if the screen really goes through it.
const screen = readFileSync(new URL("../../screens/QuestionsScreen.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const countOf = (needle: string | RegExp) => (typeof needle === "string" ? screen.split(needle).length - 1 : (screen.match(needle) ?? []).length);

test("screen: nothing derives or pre-fills an answer from BMI", () => {
  assert.equal(countOf("BmiCalculation"), 0, "QuestionsScreen must not import the BMI calculation to choose an answer");
  assert.equal(countOf("calculateBMI"), 0);
  assert.equal(countOf("applyWeightSuggestion"), 0);
  assert.equal(countOf("weightBmiHint"), 0);
});

test("screen: an answer is set in exactly one place, the person's tap (handleSelectAnswer -> chooseAnswer)", () => {
  assert.equal(countOf("setSelectedAnswers("), 1, "only handleSelectAnswer may write answers");
  assert.equal(countOf("chooseAnswer("), 1);
  assert.match(screen, /setSelectedAnswers\(\(prev\) => chooseAnswer\(prev, Id, \{ text: selectedOption, points \}\)\)/);
});

test("screen: 'Healthy weight' appears only as one of the four options, never as a fallback", () => {
  assert.equal(countOf("healthyWeight"), 1, "the option table is the only mention");
  assert.equal(countOf("Healthy weight"), 0);
  const block = screen.match(/question: "howIsWeight",\s*options: \[([\s\S]*?)\],\s*\}/)?.[1] ?? "";
  for (const option of OPTIONS) assert.ok(block.includes(`text: "${option.text}", points: ${option.points}`), option.text);
});

test("screen: no option is blocked from being tapped, and Next requires an answer for every question", () => {
  assert.doesNotMatch(screen, /question === "howIsWeight"\s*\)\s*return/, "tapping the weight options must not return early");
  assert.match(screen, /isQuestionAnswered\(selectedAnswers, currentQuestionId\)/);
  assert.match(screen, /validation\.selectOption/);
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

test("calculateBMI still classifies from height and weight in either unit system (it just no longer picks an answer)", () => {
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
