"use strict";
// Browser regression tests for "How is your weight?": its answer is the BMI category of the height and weight entered in the
// form, selected for the person when they reach the question, and it follows those measurements when they are edited.
//
//   PLAYWRIGHT=<path to a playwright package> node e2e/weight.e2e.cjs <web export directory> [scenario ...]
//
// Run like assessment.e2e.cjs (a web export built with EXPO_PUBLIC_API_BASE_URL pointing at a dead local port; nothing
// outside this machine is contacted). Environment: SHELL_E2E=desktop|phone.
//
// "Selected" is what the person sees: an option is drawn selected when its label is white on the filled button, and
// unselected when it is black on the white one (components/Button.tsx).
const { run, helpers: h } = require("./support.cjs");

const LABELS = ["Severely overweight", "Moderately overweight", "Underweight", "Healthy weight"];
const WEIGHT_QUESTION = "How is your weight?";
const SELECTED_COLOUR = "rgb(255, 255, 255)";

/** The first option of each of the first seven questions, as shown in English (e2e/support.cjs lists all twelve). */
const FIRST_ANSWERS = ["Less than 2 days per week", "Several times a day", "0-2", "None", "0-2", "3 or more times per week", "Rarely"];

/** Which of the four options are drawn selected, with the colour each label really has. */
async function drawn(page) {
  const result = {};
  for (const label of LABELS) {
    const all = page.getByText(label, { exact: true });
    let colour = null;
    for (let i = (await all.count()) - 1; i >= 0 && colour === null; i--) {
      if (await all.nth(i).isVisible()) colour = await all.nth(i).evaluate((node) => getComputedStyle(node).color);
    }
    result[label] = colour;
  }
  return { selected: LABELS.filter((label) => result[label] === SELECTED_COLOUR), colours: result };
}

/** Answers the first seven questions the way a person would (taps the first option, then Next) until the weight question shows. */
async function reachWeightQuestion(page) {
  for (let step = 0; step < 9; step++) {
    if ((await h.question(page)) === WEIGHT_QUESTION) return;
    const before = await h.question(page);
    await h.forward(page); // a question that is already answered (after a return from the form) simply moves on
    if ((await h.question(page)) !== before) continue;
    const index = step < FIRST_ANSWERS.length ? step : 0;
    await h.tap(page, FIRST_ANSWERS[index]);
    await h.forward(page);
  }
  if ((await h.question(page)) !== WEIGHT_QUESTION) throw new Error(`never reached the weight question (on "${await h.question(page)}")`);
}

/** From the questions, Back all the way to the form, and on to the step whose heading matches. */
async function backToFormStep(page, heading) {
  for (let i = 0; i < 12 && h.screen(page) === "QuestionsScreen"; i++) await h.back(page);
  for (let i = 0; i < 8 && !heading.test(await h.bodyText(page)); i++) await h.back(page);
  if (!heading.test(await h.bodyText(page))) throw new Error(`could not get back to ${heading}`);
}

/** From a form step: Next through the remaining steps and Start the questions. */
async function onToQuestions(page, steps) {
  for (let i = 0; i < steps; i++) await h.forward(page);
  await h.tap(page, "Start");
  await h.settle(page, 1500);
}

async function expectSelection(page, problems, label, expected) {
  const { selected, colours } = await drawn(page);
  if (selected.length !== 1 || selected[0] !== expected) {
    problems.push(`${label}: expected only "${expected}" selected, saw ${selected.length ? selected.map((s) => `"${s}"`).join(", ") : "none"} (${JSON.stringify(colours)})`);
  }
}

const scenarios = {
  // The category follows the BMI bands, for imperial and metric entries, on both sides of each threshold.
  async eachMeasurementGivesItsCategory(page, { problems }) {
    const cases = [
      { label: "5 ft 5 in, 150 lb (BMI 24.96)", entry: { height: { ft: "5", in: "5" }, weight: { lb: "150" }, waist: { in: "37" } }, expected: "Healthy weight" },
      { label: "5 ft 5 in, 151 lb (BMI 25.13)", entry: { height: { ft: "5", in: "5" }, weight: { lb: "151" }, waist: { in: "37" } }, expected: "Moderately overweight" },
      { label: "175 cm, 50 kg (BMI 16.3)", entry: { height: { cm: "175" }, weight: { kg: "50" }, waist: { cm: "90" } }, expected: "Underweight" },
      { label: "175 cm, 70 kg (BMI 22.9)", entry: { height: { cm: "175" }, weight: { kg: "70" }, waist: { cm: "90" } }, expected: "Healthy weight" },
      { label: "175 cm, 80 kg (BMI 26.1)", entry: { height: { cm: "175" }, weight: { kg: "80" }, waist: { cm: "90" } }, expected: "Moderately overweight" },
      { label: "175 cm, 95 kg (BMI 31.0)", entry: { height: { cm: "175" }, weight: { kg: "95" }, waist: { cm: "100" } }, expected: "Severely overweight" },
    ];
    for (const [index, { label, entry, expected }] of cases.entries()) {
      if (index) await h.restart(page);
      await h.fillForm(page, entry);
      await reachWeightQuestion(page);
      await expectSelection(page, problems, label, expected);
    }
  },

  // The option is selected on the question's first screen, and stays selected through Next and Back.
  async selectionSurvivesNextAndBack(page, { problems }) {
    await h.fillForm(page, { height: { cm: "175" }, weight: { kg: "95" }, waist: { cm: "100" } });
    await reachWeightQuestion(page);
    await expectSelection(page, problems, "on arrival", "Severely overweight");
    await h.forward(page);
    if ((await h.question(page)) === WEIGHT_QUESTION) problems.push("Next did not leave the weight question although it is answered");
    await h.back(page);
    if ((await h.question(page)) !== WEIGHT_QUESTION) problems.push("Back did not return to the weight question");
    await expectSelection(page, problems, "after Next then Back", "Severely overweight");
    await h.back(page); await h.forward(page);
    await expectSelection(page, problems, "after Back then Next", "Severely overweight");
  },

  // The category comes from the measurements: tapping another option does not change it.
  async tappingAnotherOptionChangesNothing(page, { problems }) {
    await h.fillForm(page, { height: { cm: "175" }, weight: { kg: "70" }, waist: { cm: "90" } });
    await reachWeightQuestion(page);
    await expectSelection(page, problems, "on arrival", "Healthy weight");
    for (const other of ["Severely overweight", "Underweight"]) {
      await h.tap(page, other);
      await expectSelection(page, problems, `after tapping "${other}"`, "Healthy weight");
    }
  },

  // Edit the weight in the form and come back: the selection is the new category, not the old one.
  async editingTheWeightUpdatesIt(page, { problems }) {
    await h.fillForm(page, { height: { ft: "5", in: "5" }, weight: { lb: "150" }, waist: { in: "37" } });
    await reachWeightQuestion(page);
    await expectSelection(page, problems, "before the edit", "Healthy weight");
    await backToFormStep(page, /What is your weight\?/);
    await h.type(page, "lb", "260");
    await onToQuestions(page, 3);
    await reachWeightQuestion(page);
    await expectSelection(page, problems, "after raising the weight to 260 lb", "Severely overweight");
    await backToFormStep(page, /What is your weight\?/);
    await h.type(page, "lb", "100");
    await onToQuestions(page, 3);
    await reachWeightQuestion(page);
    await expectSelection(page, problems, "after lowering the weight to 100 lb", "Underweight");
  },

  // Same for the height: a shorter person at the same weight has a higher BMI.
  async editingTheHeightUpdatesIt(page, { problems }) {
    await h.fillForm(page, { height: { ft: "5", in: "5" }, weight: { lb: "150" }, waist: { in: "37" } });
    await reachWeightQuestion(page);
    await expectSelection(page, problems, "before the edit", "Healthy weight");
    await backToFormStep(page, /What is your height\?/);
    await h.type(page, "Ft", "4"); await h.type(page, "In", "6");
    await onToQuestions(page, 4);
    await reachWeightQuestion(page);
    await expectSelection(page, problems, "after shortening to 4 ft 6 in", "Severely overweight");
  },
};

run(scenarios, "e2e/weight.e2e.cjs");
