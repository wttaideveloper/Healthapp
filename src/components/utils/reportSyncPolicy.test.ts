import test from "node:test";
import assert from "node:assert/strict";
import {
  canUploadReportMutation,
  classifyReportSyncFailure,
  hasPremiumAccessForAccount,
  isSubscriptionCacheForAccount,
  isCurrentReportSyncSession,
  shouldPullFullReportFeed,
  shouldRetryReportSyncFailure,
} from "./reportSyncPolicy.ts";
import type { ReportSyncMutation } from "./reportSyncTypes.ts";

const createReport: ReportSyncMutation = {
  type: "report.create", mutationId: "m1", id: "r1", userName: "A", title: "Today",
  answers: [], reportData: {}, date: "2026-12-02",
};
const updateReport: ReportSyncMutation = {
  type: "report.update", mutationId: "m2", id: "r1", expectedVersion: 1, changes: { title: "Changed" },
};
const deleteReport: ReportSyncMutation = {
  type: "report.delete", mutationId: "m3", id: "r1", expectedVersion: 1,
};
const groupCreate: ReportSyncMutation = {
  type: "group.create", mutationId: "m4", id: "g1", name: "Group", description: "",
};

test("free accounts skip premium history while preserving today's report creates", () => {
  assert.equal(shouldPullFullReportFeed(false), false);
  assert.equal(canUploadReportMutation(false, createReport), true);
  assert.equal(canUploadReportMutation(false, updateReport), false);
  assert.equal(canUploadReportMutation(false, deleteReport), true);
  assert.equal(canUploadReportMutation(false, groupCreate), true);
});

test("active individual and workspace entitlements use normal full sync", () => {
  for (const entitlement of [
    { source: "individual", accessGranted: true },
    { source: "workspace", accessGranted: true },
  ]) {
    assert.equal(shouldPullFullReportFeed(entitlement.accessGranted), true, entitlement.source);
    assert.equal(canUploadReportMutation(entitlement.accessGranted, updateReport), true, entitlement.source);
  }
});

test("expired or inactive subscriptions are treated as free access", () => {
  const accessGrantedByAuthoritativeService = false;
  assert.equal(shouldPullFullReportFeed(accessGrantedByAuthoritativeService), false);
  assert.equal(canUploadReportMutation(accessGrantedByAuthoritativeService, updateReport), false);
});

test("entitlement 403 is not classified as offline or retryable", () => {
  const failure = classifyReportSyncFailure({ status: 403, message: "Premium access is required for this operation" });
  assert.equal(failure, "premium_required");
  assert.equal(shouldRetryReportSyncFailure(failure), false);
  const other403 = classifyReportSyncFailure({ status: 403, message: "The free plan allows three assessments per UTC day" });
  assert.equal(other403, "forbidden");
  assert.equal(shouldRetryReportSyncFailure(other403), false);
});

test("offline and temporary API failures remain distinct from entitlement restrictions", () => {
  const offline = classifyReportSyncFailure({ isNetworkError: true });
  const temporaryApiFailure = classifyReportSyncFailure({ status: 503 });
  assert.equal(offline, "offline");
  assert.equal(shouldRetryReportSyncFailure(offline), true);
  assert.equal(temporaryApiFailure, "retry");
  assert.equal(shouldRetryReportSyncFailure(temporaryApiFailure), true);
  assert.equal(classifyReportSyncFailure({ status: 429 }), "retry");
  assert.equal(classifyReportSyncFailure({ status: 400 }), "non_retryable");
});

test("account changes and entitlement changes invalidate the prior sync session", () => {
  const prior = { accountId: "account-a", accessToken: "token-a", generation: 4 };
  assert.equal(isCurrentReportSyncSession(prior, prior), true);
  assert.equal(isCurrentReportSyncSession(prior, { accountId: "account-b", accessToken: "token-b", generation: 5 }), false);
  assert.equal(isCurrentReportSyncSession(prior, { accountId: "account-a", accessToken: "token-a", generation: 5 }), false);
  assert.equal(hasPremiumAccessForAccount("account-a", "account-b", true), false);
  assert.equal(hasPremiumAccessForAccount("account-b", "account-b", true), true);
  assert.equal(isSubscriptionCacheForAccount("account-a", "account-b"), false);
  assert.equal(isSubscriptionCacheForAccount("account-b", "account-b"), true);
  assert.equal(isSubscriptionCacheForAccount(undefined, "account-b"), false);
});
