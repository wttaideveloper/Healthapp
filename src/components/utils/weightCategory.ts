/**
 * Answers to the lifestyle questions, including "How is your weight?".
 *
 * Every answer is set by exactly one thing: the person tapping an option. Nothing is ever filled in for them - not from
 * their BMI, not as a "healthy weight" fallback - so a question that has not been answered stays unanswered, shows no
 * selected option, and blocks Next (see isQuestionAnswered) until they choose.
 *
 * (The weight question used to be pre-answered from BMI, and before that its options ignored taps altogether.)
 *
 * The stored answers keep the shape they always had ({ questionId, text, points }): nothing that saves, syncs or reports
 * them changes.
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
