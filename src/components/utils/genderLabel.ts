/**
 * The gender as a report prints it. The form stores a key ("male", "female"); the screen translates it, and the PDF has to do
 * the same instead of printing the stored key. Nothing recorded means "NA", as everywhere else in the report.
 */
export const genderLabel = (stored: unknown, translate: (key: string) => string): string => {
  const key = typeof stored === "string" ? stored.trim() : "";
  return key ? translate(key) : "NA";
};
