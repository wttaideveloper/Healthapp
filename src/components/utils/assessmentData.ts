// Whether an assessment screen was handed what it needs. A screen can be opened without it - an address typed, shared or
// kept from an earlier visit - and must then say so instead of crashing, printing "NA" as if it were a result, or
// offering to export an empty report. Pure, so it is unit tested.

type Fields = Record<string, unknown>;

const asFields = (value: unknown): Fields | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Fields) : null;

const present = (value: unknown): boolean =>
  (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value.trim() !== "");

/** Age, height and weight: the measurements no assessment or saved report is without. */
function hasMeasurements(data: unknown): boolean {
  const fields = asFields(data);
  return (
    fields !== null &&
    present(fields.age) &&
    (present(fields.heightValue) || present(fields.height)) &&
    (present(fields.weightValue) || present(fields.weight))
  );
}

/** The lifestyle questions are opened with the form's measurements as their parameters. */
export const canAskQuestions = (params: unknown): boolean => hasMeasurements(params);

/** The interests step needs the measurements and the answers to make a report from. */
export function canAskInterests(params: unknown): boolean {
  const fields = asFields(params);
  return fields !== null && Array.isArray(fields.answers) && fields.answers.length > 0 && hasMeasurements(fields.reportData);
}

/** A report, new or opened from History, can only be shown and exported when its data is there. */
export const canShowReport = (params: unknown): boolean => hasMeasurements(asFields(params)?.reportData);
