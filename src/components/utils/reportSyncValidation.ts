import type { ReportSyncMutation } from "./reportSyncTypes";

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validId = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= 128 && ID_PATTERN.test(value);

const validDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const validTimestamp = (value: unknown): boolean =>
  value === undefined ||
  (typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && !Number.isNaN(new Date(value).getTime()));

const validEmail = (value: unknown): boolean =>
  value === undefined || value === null ||
  (typeof value === "string" && value.length <= 320 && (value.length === 0 || EMAIL_PATTERN.test(value)));

const validAnswers = (value: unknown): boolean =>
  Array.isArray(value) && value.length <= 500 && value.every((answer) =>
    answer && typeof answer === "object" &&
    Number.isInteger((answer as any).questionId) &&
    typeof (answer as any).text === "string" && (answer as any).text.length <= 5_000 &&
    typeof (answer as any).points === "number" && Number.isFinite((answer as any).points)
  );

const validReportData = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value) &&
  Object.keys(value as Record<string, unknown>).every((key) => key.length <= 100);

const validateReportFields = (value: any, partial: boolean): string | null => {
  if ((!partial || value.userName !== undefined) &&
      (typeof value.userName !== "string" || value.userName.trim().length < 1 || value.userName.trim().length > 200)) {
    return "userName must contain 1 to 200 characters";
  }
  if ((!partial || value.userEmail !== undefined) && !validEmail(value.userEmail)) return "userEmail is invalid or too long";
  if ((!partial || value.title !== undefined) &&
      (typeof value.title !== "string" || value.title.trim().length < 1 || value.title.trim().length > 300)) {
    return "title must contain 1 to 300 characters";
  }
  if ((!partial || value.answers !== undefined) && !validAnswers(value.answers)) return "answers do not match the synchronization schema";
  if ((!partial || value.reportData !== undefined) && !validReportData(value.reportData)) return "reportData must be an object with keys no longer than 100 characters";
  if ((!partial || value.date !== undefined) && !validDate(value.date)) return "date must be a valid YYYY-MM-DD calendar date";
  return null;
};

export const validateReportSyncMutation = (mutation: ReportSyncMutation): string | null => {
  if (!mutation || typeof mutation !== "object") return "mutation is not an object";
  if (typeof mutation.mutationId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(mutation.mutationId)) {
    return "mutationId must be a UUID";
  }

  if (mutation.type === "report.create") {
    if (!validId(mutation.id)) return "report id is invalid";
    return validateReportFields(mutation, false) ?? (!validTimestamp(mutation.createdAt) ? "createdAt must be an offset timestamp" : null);
  }
  if (mutation.type === "report.update") {
    if (!validId(mutation.id)) return "report id is invalid";
    if (!Number.isInteger(mutation.expectedVersion) || mutation.expectedVersion < 1) return "expectedVersion must be positive";
    if (!mutation.changes || Object.keys(mutation.changes).length === 0) return "report changes cannot be empty";
    return validateReportFields(mutation.changes, true);
  }
  if (mutation.type === "report.delete") {
    if (!validId(mutation.id)) return "report id is invalid";
    return Number.isInteger(mutation.expectedVersion) && mutation.expectedVersion > 0 ? null : "expectedVersion must be positive";
  }
  if (mutation.type === "group.create") {
    if (!validId(mutation.id)) return "group id is invalid";
    if (typeof mutation.name !== "string" || mutation.name.trim().length < 1 || mutation.name.trim().length > 120) return "group name must contain 1 to 120 characters";
    if (typeof mutation.description !== "string" || mutation.description.length > 2_000) return "group description is too long";
    return validTimestamp(mutation.createdAt) ? null : "createdAt must be an offset timestamp";
  }
  if (mutation.type === "group.update") {
    if (!validId(mutation.id)) return "group id is invalid";
    if (!Number.isInteger(mutation.expectedVersion) || mutation.expectedVersion < 1) return "expectedVersion must be positive";
    if (!mutation.changes || Object.keys(mutation.changes).length === 0) return "group changes cannot be empty";
    if (mutation.changes.name !== undefined && (mutation.changes.name.trim().length < 1 || mutation.changes.name.trim().length > 120)) return "group name must contain 1 to 120 characters";
    if (mutation.changes.description !== undefined && mutation.changes.description.length > 2_000) return "group description is too long";
    return null;
  }
  if (mutation.type === "group.delete") {
    if (!validId(mutation.id)) return "group id is invalid";
    return Number.isInteger(mutation.expectedVersion) && mutation.expectedVersion > 0 ? null : "expectedVersion must be positive";
  }
  if (!validId(mutation.reportId) || !validId(mutation.groupId)) return "relationship parent id is invalid";
  const minimum = mutation.type === "relationship.put" ? 0 : 1;
  return Number.isInteger(mutation.expectedVersion) && mutation.expectedVersion >= minimum
    ? null
    : `expectedVersion must be at least ${minimum}`;
};
