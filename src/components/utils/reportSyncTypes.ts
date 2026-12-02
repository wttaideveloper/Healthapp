export type ReportCreateMutation = {
  type: "report.create";
  mutationId: string;
  id: string;
  userName: string;
  userEmail?: string | null;
  title: string;
  answers: Array<{ questionId: number; text: string; points: number }>;
  reportData: Record<string, unknown>;
  date: string;
  createdAt?: string;
};

export type ReportUpdateMutation = {
  type: "report.update";
  mutationId: string;
  id: string;
  expectedVersion: number;
  changes: Partial<Omit<ReportCreateMutation, "type" | "mutationId" | "id" | "createdAt">>;
};

export type ReportDeleteMutation = {
  type: "report.delete";
  mutationId: string;
  id: string;
  expectedVersion: number;
};

export type GroupCreateMutation = {
  type: "group.create";
  mutationId: string;
  id: string;
  name: string;
  description: string;
  createdAt?: string;
};

export type GroupUpdateMutation = {
  type: "group.update";
  mutationId: string;
  id: string;
  expectedVersion: number;
  changes: { name?: string; description?: string };
};

export type GroupDeleteMutation = {
  type: "group.delete";
  mutationId: string;
  id: string;
  expectedVersion: number;
};

export type RelationshipMutation = {
  type: "relationship.put" | "relationship.delete";
  mutationId: string;
  reportId: string;
  groupId: string;
  expectedVersion: number;
};

export type ReportSyncMutation =
  | ReportCreateMutation
  | ReportUpdateMutation
  | ReportDeleteMutation
  | GroupCreateMutation
  | GroupUpdateMutation
  | GroupDeleteMutation
  | RelationshipMutation;

export type MutationResult = {
  mutationId: string;
  type: ReportSyncMutation["type"];
  entityId: string;
  version: number;
  changeSequence: string;
  deleted: boolean;
  replayed: boolean;
};

export type CloudReport = {
  id: string;
  userName: string;
  userEmail: string | null;
  title: string;
  answers: unknown;
  reportData: unknown;
  date: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  changeSequence: string;
};

export type CloudGroup = {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  changeSequence: string;
};

export type CloudRelationship = {
  reportId: string;
  groupId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  version: number;
  changeSequence: string;
};

export type PullChange =
  | { kind: "report"; data: CloudReport }
  | { kind: "group"; data: CloudGroup }
  | { kind: "relationship"; data: CloudRelationship };

export type PullResponse = { changes: PullChange[]; nextCursor: string; hasMore: boolean };
export type PushResponse = { results: MutationResult[] };

export type PendingMutation = {
  accountId: string;
  mutation: ReportSyncMutation;
  state: "pending" | "conflict" | "quarantined";
  attempts: number;
  lastError: string | null;
  serverSnapshot?: PullChange | null;
  createdAt: string;
  updatedAt: string;
};

export type ReportSyncStatus = "idle" | "syncing" | "synced" | "pending" | "offline" | "error" | "conflict" | "premium_required" | "restricted";

export type ReportSyncSnapshot = {
  accountId: string | null;
  status: ReportSyncStatus;
  pendingCount: number;
  conflictCount: number;
  lastSyncedAt: string | null;
  message: string | null;
};
