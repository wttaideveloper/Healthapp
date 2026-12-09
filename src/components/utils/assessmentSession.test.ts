// Run with: node --test src/components/utils/assessmentSession.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import {
  announceReportsRemoved,
  ASSESSMENT_SESSION_FIELD,
  assessmentReportId,
  isAssessmentSessionId,
  newAssessmentSessionId,
  storedReportHoldsContent,
} from "./assessmentSession.ts";

// screenDraft.ts imports its neighbours without a file extension, as the bundler expects.
register(
  "data:text/javascript," +
    encodeURIComponent(
      "export async function resolve(specifier, context, next) {" +
        " if (specifier.startsWith('.') && !/[.](ts|tsx|js|cjs|mjs|json)$/.test(specifier)) {" +
        " try { return await next(specifier + '.ts', context); } catch {} }" +
        " return next(specifier, context); }"
    )
);
const store = await import("./screenDraft.ts");

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// What the backend accepts as a client record id (report-sync.schema.ts).
const BACKEND_RECORD_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

test("a new assessment session id is usable and practically unique", () => {
  const ids = new Set(Array.from({ length: 2000 }, () => newAssessmentSessionId()));
  assert.equal(ids.size, 2000);
  for (const id of ids) assert.equal(isAssessmentSessionId(id), true, id);
});

test("a session id made from the lowest and highest random draws is still usable", () => {
  for (const draw of [0, 0.5, 0.999999999999]) {
    assert.equal(isAssessmentSessionId(newAssessmentSessionId(0, () => draw)), true, String(draw));
    assert.equal(isAssessmentSessionId(newAssessmentSessionId(Date.now(), () => draw)), true, String(draw));
  }
});

test("only a well-formed session id is accepted", () => {
  for (const bad of [undefined, null, 5, {}, "", "short", "a b c d e f g h", "../etc/passwd", "x".repeat(65), "_leading-underscore-12345"]) {
    assert.equal(isAssessmentSessionId(bad), false, String(bad));
    assert.equal(assessmentReportId(bad, "owner"), null, String(bad));
  }
});

test("the same session and owner always give the same report id, so a repeated save addresses one record", () => {
  const session = newAssessmentSessionId();
  const first = assessmentReportId(session, "account-1");
  assert.ok(first);
  assert.equal(assessmentReportId(session, "account-1"), first);
  assert.equal(assessmentReportId(session, "account-1"), first);
});

test("a different session, or a different owner, gets its own report id", () => {
  const a = newAssessmentSessionId();
  const b = newAssessmentSessionId();
  assert.notEqual(assessmentReportId(a, "account-1"), assessmentReportId(b, "account-1"), "two assessments, two reports");
  assert.notEqual(assessmentReportId(a, "account-1"), assessmentReportId(a, "account-2"), "two accounts, two reports");
  assert.notEqual(assessmentReportId(a, "guest"), assessmentReportId(a, "account-1"), "a guest's record is not the account's");
});

test("a report id is a record id the backend accepts, within its length limit", () => {
  for (const owner of ["guest", "7d82985f-8b34-4e5c-a828-8473060705e7", "owner with spaces and ünïcode"]) {
    const id = assessmentReportId(newAssessmentSessionId(), owner);
    assert.ok(id);
    assert.match(id, BACKEND_RECORD_ID);
    assert.ok(id.length <= 128, String(id.length));
  }
});

const incoming = {
  userName: "Dana",
  userEmail: null,
  title: "Report",
  answers: [{ questionId: 1, text: "a", points: 2 }],
  reportData: { name: "Dana", age: "52", healthAge: 47, nested: { b: 1, a: [1, 2, { y: 1, x: 2 }] } },
};
const stored = {
  user_name: "Dana",
  user_email: "",
  title: "Report",
  answers: JSON.stringify(incoming.answers),
  report_data: JSON.stringify(incoming.reportData),
};

test("saved content is recognised as the same content, whatever the order of its fields", () => {
  assert.equal(storedReportHoldsContent(stored, incoming), true);
  const reordered = { ...stored, report_data: JSON.stringify({ nested: { a: [1, 2, { x: 2, y: 1 }], b: 1 }, healthAge: 47, age: "52", name: "Dana" }) };
  assert.equal(storedReportHoldsContent(reordered, incoming), true, "a report that came back from the server may list its fields differently");
});

test("a field that is undefined is the same as one that is absent (JSON drops it)", () => {
  assert.equal(storedReportHoldsContent(stored, { ...incoming, reportData: { ...incoming.reportData, bloodGlucosePostMeal: undefined } }), true);
});

test("changed name, answers or report data is not the same content", () => {
  assert.equal(storedReportHoldsContent(stored, { ...incoming, userName: "Dane" }), false);
  assert.equal(storedReportHoldsContent(stored, { ...incoming, answers: [{ questionId: 1, text: "a", points: 3 }] }), false);
  assert.equal(storedReportHoldsContent(stored, { ...incoming, reportData: { ...incoming.reportData, healthAge: 48 } }), false);
  assert.equal(storedReportHoldsContent(stored, { ...incoming, answers: [] }), false);
});

test("a saved row that cannot be read is not the same content, so it is brought up to date rather than trusted", () => {
  assert.equal(storedReportHoldsContent({ ...stored, report_data: "{not json" }, incoming), false);
  assert.equal(storedReportHoldsContent({ ...stored, answers: null }, { ...incoming, answers: null }), false);
});

test("the form makes the session, the interests step saves by it and falls back only when it is missing", () => {
  const form = source("../../screens/healthAgeTest.tsx");
  // Made when the questions are started, kept across Back and forward, replaced when a new assessment starts on the form.
  assert.match(form, /useRouteDraft<string \| null>\(draftKey, ASSESSMENT_SESSION_FIELD, null\)/);
  assert.match(form, /if \(!assessmentSessionId\) setAssessmentSessionId\(newAssessmentSessionId\(\)\);\s*setSubmitted\(true\);\s*navigation\.navigate\("QuestionsScreen"/);
  assert.match(form, /if \(arrivedByHistory\(\) \|\| params\?\.resumeFromQuestions\) return;\s*setAssessmentSessionId\(null\);/);

  const interests = source("../../screens/InterestScreen.tsx");
  assert.match(interests, /readDraftField<string \| null>\(route\.params\?\.assessmentKey, ASSESSMENT_SESSION_FIELD\)/);
  assert.match(interests, /if \(isAssessmentSessionId\(sessionId\)\) await saveAssessmentReport\(sessionId, \.\.\.reportArguments\);\s*else await addReport\(ownerId, \.\.\.reportArguments\);/);
  // The only place a report is saved from this screen is that one branch pair.
  assert.equal((interests.match(/\baddReport\(/g) ?? []).length, 1);
  // Saving again is not a new report: it must not be stopped by the daily limit.
  assert.match(interests, /const alreadySaved = await hasAssessmentReport\(readAssessmentSessionId\(\)\);\s*const limitStatus = alreadySaved \? null : await getDailyLimitStatus/);
  assert.equal(ASSESSMENT_SESSION_FIELD, "assessmentSessionId");
});

test("both stores save an assessment once: look up the derived id under the lock, then create, update or keep", () => {
  for (const file of ["reportService.ts", "reportService.web.ts"]) {
    const text = source(`./${file}`);
    const body = text.slice(text.indexOf("saveAssessmentReport = "));
    assert.match(body, /assessmentReportId\(sessionId, ownerId\)/, file);
    assert.match(body, /storedReportHoldsContent\(/, file);
    assert.match(body, /outcome: "created"/, file);
    assert.match(body, /outcome: "updated"/, file);
    assert.match(body, /outcome: "unchanged"/, file);
  }
  // The native check and write share one storage lock, as every other native report write does.
  const native = source("./reportService.ts");
  const save = native.slice(native.indexOf("export const saveAssessmentReport"), native.indexOf("export const hasAssessmentReport"));
  assert.match(save, /withNativeReportStorageLock\(async \(\) => \{/);
});

const sessionOf = (key: string) => new Map(store.snapshotDrafts().drafts).get(key)?.[ASSESSMENT_SESSION_FIELD];

test("deleting an assessment's report gives that assessment a new session, so saving it again makes a new report", () => {
  const first = newAssessmentSessionId();
  const other = newAssessmentSessionId();
  store.restoreDrafts({
    drafts: [
      ["form-1", { [ASSESSMENT_SESSION_FIELD]: first, step: 3 }],
      ["form-2", { [ASSESSMENT_SESSION_FIELD]: other }],
      ["form-3", { step: 1 }],
    ],
    groups: [],
  });
  const deleted = assessmentReportId(first, "account-1")!;

  announceReportsRemoved("account-1", [deleted]);
  const renewed = sessionOf("form-1");
  assert.equal(isAssessmentSessionId(renewed), true);
  assert.notEqual(renewed, first, "the deleted report's id is taken for good: the assessment must not address it again");
  assert.notEqual(assessmentReportId(renewed, "account-1"), deleted);
  assert.equal(new Map(store.snapshotDrafts().drafts).get("form-1")?.step, 3, "the rest of the form is left as it was");
  assert.equal(sessionOf("form-2"), other, "another assessment is not touched");
  assert.equal(sessionOf("form-3"), undefined);
});

test("only the owner's deletion of the report retires the session", () => {
  const session = newAssessmentSessionId();
  store.restoreDrafts({ drafts: [["form-1", { [ASSESSMENT_SESSION_FIELD]: session }]], groups: [] });
  const accountOne = assessmentReportId(session, "account-1")!;

  announceReportsRemoved("account-2", [accountOne]); // someone else's list never matches
  announceReportsRemoved("account-1", ["report_some_other_report"]);
  announceReportsRemoved("account-1", []);
  assert.equal(sessionOf("form-1"), session);
});

test("both stores announce the reports they delete", () => {
  for (const file of ["reportService.ts", "reportService.web.ts"]) {
    const text = source(`./${file}`);
    const body = text.slice(text.indexOf("deleteReports = "));
    assert.match(body.slice(0, body.indexOf("// Function to create a group") > 0 ? body.indexOf("// Function to create a group") : 4000), /announceReportsRemoved\(scope\.ownerId, /, file);
  }
});
