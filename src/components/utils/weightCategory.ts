/**
 * Answers to the lifestyle questions, including "How is your weight?".
 *
 * Eleven of the twelve questions are answered by the person tapping an option. "How is your weight?" is the exception, as it
 * always was: it is classified from the height and weight they entered in the form, by the app's one BMI calculation and
 * its CDC categories (calculateBMI in BmiCalculation.ts: under 18.5, 18.5 to under 25, 25 to under 30, 30 and over). The
 * screen asks calculateBMI; this module only turns its category into the stored answer. That answer is worked out again from
 * the current measurements every time, so it follows them when they are edited, and it is never a fixed default: when no
 * BMI can be worked out (no usable height or weight) there is no answer to suggest, and the person chooses one themselves.
 *
 * (A short-lived version of the app left this question with nothing selected; before that it was classified from BMI.)
 *
 * The stored answers keep the shape they always had ({ questionId, text, points }): nothing that saves, syncs or reports
 * them changes.
 *
 * No imports on purpose: like the other tested helpers, this runs under plain `node --test`.
 */

export type AssessmentAnswer = { questionId: number; text: string; points: number };

export type AnswerOption = { text: string; points: number };

/** The person picks an option. Replaces any earlier answer to that question; every other answer is left as it was. */
export function chooseAnswer(answers: AssessmentAnswer[], questionId: number, option: AnswerOption): AssessmentAnswer[] {
  const rest = answers.filter((answer) => answer.questionId !== questionId);
  return [...rest, { questionId, text: option.text, points: option.points }];
}

/** True when this exact option is the person's answer to the question. False for every option of an unanswered question. */
export function isOptionSelected(answers: AssessmentAnswer[], questionId: number, text: string): boolean {
  return answers.some((answer) => answer.questionId === questionId && answer.text === text);
}

/** Whether the person has answered the question. A question that is not answered cannot be passed. */
export function isQuestionAnswered(answers: AssessmentAnswer[], questionId: number): boolean {
  return answers.some((answer) => answer.questionId === questionId);
}

/**
 * The answer the person's own BMI gives to "How is your weight?": `category` is what calculateBMI returned for their weight
 * and height (in the units they were entered in), with that category's points (only "healthyWeight" scores). null when it
 * returned null - height and weight did not give a BMI, so nothing is guessed and no category is a fallback.
 */
export function answerFromBmiCategory(questionId: number, category: AnswerOption | null | undefined): AssessmentAnswer | null {
  return category ? { questionId, text: category.text, points: category.points } : null;
}

/**
 * The answers with the weight question's answer set to `bmiAnswer`, replacing whatever it was (an earlier category from
 * different measurements included); every other answer is left as it was. When the weight question already has exactly that
 * answer the SAME array comes back, so callers can tell "nothing to change" with `===` and never write or re-render for it.
 */
export function withBmiAnswer(answers: AssessmentAnswer[], bmiAnswer: AssessmentAnswer): AssessmentAnswer[] {
  const current = answers.filter((answer) => answer.questionId === bmiAnswer.questionId);
  if (current.length === 1 && current[0].text === bmiAnswer.text && current[0].points === bmiAnswer.points) return answers;
  return chooseAnswer(answers, bmiAnswer.questionId, bmiAnswer);
}
