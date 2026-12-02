/**
 * Health Age and Potential Age come from a lookup table that only covers some ages (see HEALTH_AGE_TABLE_MAX_AGE). For an
 * age the table has no row for the calculation returns null. That must read as "not available" on the report - never as
 * the word "null", an empty box, or a number that was not calculated.
 */
export function formatAgeResult(value: number | string | null | undefined, unavailableText: string): string {
  if (value === null || value === undefined) return unavailableText;
  const text = String(value).trim();
  if (text === "" || text === "null" || text === "undefined" || text === "NaN") return unavailableText;
  return text;
}
