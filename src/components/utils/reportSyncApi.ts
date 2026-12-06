import { apiRequest, ApiError } from "./api";
import type { PullResponse, PushResponse, ReportSyncMutation } from "./reportSyncTypes";

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const isCursor = (value: unknown): value is string =>
  typeof value === "string" && /^\d{1,19}$/.test(value);

/** A whole number of at least 1 (a version). A type guard: `Number.isInteger` alone does not tell the compiler it is a number. */
const isVersion = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1;

export const pushReportMutations = async (
  accessToken: string,
  mutations: ReportSyncMutation[]
): Promise<PushResponse> => {
  const payload = await apiRequest<unknown>(
    "/report-sync/mutations",
    { method: "POST", body: JSON.stringify({ mutations }) },
    accessToken
  );
  if (!isObject(payload) || !Array.isArray(payload.results) || payload.results.length !== mutations.length) {
    throw new ApiError("The report sync service returned an unexpected response.", { isInvalidResponse: true });
  }
  const expectedById = new Map(mutations.map((mutation) => [mutation.mutationId, mutation]));
  const seenIds = new Set<string>();
  for (const result of payload.results) {
    const expected = isObject(result) && typeof result.mutationId === "string"
      ? expectedById.get(result.mutationId)
      : undefined;
    if (
      !isObject(result) ||
      typeof result.mutationId !== "string" ||
      !expected ||
      seenIds.has(result.mutationId) ||
      !isVersion(result.version) ||
      result.type !== expected.type ||
      typeof result.entityId !== "string" ||
      typeof result.deleted !== "boolean" ||
      typeof result.replayed !== "boolean" ||
      !isCursor(result.changeSequence)
    ) {
      throw new ApiError("The report sync service returned an unexpected response.", { isInvalidResponse: true });
    }
    seenIds.add(result.mutationId);
  }
  return payload as PushResponse;
};

export const pullReportChanges = async (
  accessToken: string,
  cursor: string,
  limit = 100
): Promise<PullResponse> => {
  const payload = await apiRequest<unknown>(
    `/report-sync/changes?cursor=${encodeURIComponent(cursor)}&limit=${limit}`,
    { method: "GET" },
    accessToken
  );
  if (
    !isObject(payload) ||
    !Array.isArray(payload.changes) ||
    !isCursor(payload.nextCursor) ||
    typeof payload.hasMore !== "boolean"
  ) {
    throw new ApiError("The report sync service returned an unexpected response.", { isInvalidResponse: true });
  }
  for (const change of payload.changes) {
    if (
      !isObject(change) ||
      !["report", "group", "relationship"].includes(String(change.kind)) ||
      !isObject(change.data) ||
      !isVersion(change.data.version) ||
      !isCursor(change.data.changeSequence)
    ) {
      throw new ApiError("The report sync service returned an unexpected response.", { isInvalidResponse: true });
    }
    if (change.kind === "report" && (
      typeof change.data.id !== "string" ||
      typeof change.data.userName !== "string" ||
      !(typeof change.data.userEmail === "string" || change.data.userEmail === null) ||
      typeof change.data.title !== "string" ||
      !Array.isArray(change.data.answers) ||
      !change.data.answers.every((answer) =>
        isObject(answer) && Number.isInteger(answer.questionId) &&
        typeof answer.text === "string" && typeof answer.points === "number"
      ) ||
      !isObject(change.data.reportData) ||
      typeof change.data.date !== "string" ||
      typeof change.data.createdAt !== "string" ||
      typeof change.data.updatedAt !== "string" ||
      !(typeof change.data.deletedAt === "string" || change.data.deletedAt === null)
    )) {
      throw new ApiError("The report sync service returned an unexpected response.", { isInvalidResponse: true });
    }
    if (change.kind === "group" && (
      typeof change.data.id !== "string" || typeof change.data.name !== "string" ||
      typeof change.data.description !== "string" || typeof change.data.createdAt !== "string" ||
      typeof change.data.updatedAt !== "string" ||
      !(typeof change.data.deletedAt === "string" || change.data.deletedAt === null)
    )) {
      throw new ApiError("The report sync service returned an unexpected response.", { isInvalidResponse: true });
    }
    if (change.kind === "relationship" && (
      typeof change.data.reportId !== "string" || typeof change.data.groupId !== "string" ||
      typeof change.data.createdAt !== "string" || typeof change.data.updatedAt !== "string" ||
      !(typeof change.data.deletedAt === "string" || change.data.deletedAt === null)
    )) {
      throw new ApiError("The report sync service returned an unexpected response.", { isInvalidResponse: true });
    }
  }
  return payload as PullResponse;
};
