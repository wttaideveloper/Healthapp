// Run with: node --test src/components/utils/assessmentRestore.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { canAskInterests, canAskQuestions, canShowReport } from "./assessmentData.ts";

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

const field = (key: string, name: string) => new Map(store.snapshotDrafts().drafts).get(key)?.[name];
const reset = () => store.restoreDrafts({ drafts: [], groups: [] });

test("answers belong to the form they came from, whichever screen shows them", () => {
  assert.equal(store.assessmentDraftKey("form-1", "questions", "q-1"), store.assessmentDraftKey("form-1", "questions", "q-2"));
  assert.notEqual(store.assessmentDraftKey("form-1", "questions", "q-1"), store.assessmentDraftKey("form-2", "questions", "q-1"));
  assert.equal(store.assessmentDraftKey(undefined, "questions", "q-1"), "q-1");
});

test("leaving the form for good discards its answers with it", () => {
  reset();
  store.writeDraft("form-1", "step", 8);
  store.writeDraft(store.childDraftKey("form-1", "questions"), "currentIndex", 4);
  store.writeDraft("form-10", "step", 2);
  store.discardRouteDraft("form-1");
  assert.deepEqual(store.snapshotDrafts().drafts.map(([key]) => key), ["form-10"]);
});

test("abandoning the assessment, or a shell switch dropping the form, discards the answers too", () => {
  reset();
  store.restoreDrafts({
    drafts: [["form-1", { step: 8 }], [store.childDraftKey("form-1", "interests"), { step: 2 }], ["history-1", { tab: "List" }]],
    groups: [[store.ASSESSMENT_DRAFT_GROUP, ["form-1"]]],
  });
  store.discardRouteDraftGroup(store.ASSESSMENT_DRAFT_GROUP);
  assert.deepEqual(store.snapshotDrafts().drafts.map(([key]) => key), ["history-1"]);

  store.writeDraft(store.childDraftKey("form-1", "questions"), "currentIndex", 4);
  store.pruneRouteDrafts(new Set(["form-1", "history-1"]));
  assert.equal(field(store.childDraftKey("form-1", "questions"), "currentIndex"), 4);
  store.pruneRouteDrafts(new Set(["history-1"]));
  assert.equal(field(store.childDraftKey("form-1", "questions"), "currentIndex"), undefined);
});

test("a snapshot survives being written out and read back", () => {
  reset();
  store.writeDraft("form-1", "value", { age: "52", height_Cm: "165.5" });
  const saved = JSON.parse(JSON.stringify(store.snapshotDrafts()));
  reset();
  store.restoreDrafts(saved);
  assert.deepEqual(field("form-1", "value"), { age: "52", height_Cm: "165.5" });
});

const measurements = { age: "52", heightValue: "165.5", weightValue: "68.5" };

test("questions, interests and reports are only shown with the data they need", () => {
  assert.equal(canAskQuestions(measurements), true);
  assert.equal(canAskInterests({ reportData: measurements, answers: [{ questionId: 1, text: "none", points: 1 }] }), true);
  assert.equal(canShowReport({ reportData: measurements }), true);
  // A report saved to History by an earlier version has the display fields.
  assert.equal(canShowReport({ reportData: { age: 52, height: "5 ft 5 in", weight: "150 lb" } }), true);
});

test("an address opened without its data is not treated as a report", () => {
  for (const params of [undefined, null, {}, { reportData: "[object Object]", answers: "[object Object]" }, { reportData: {} }, { reportData: [] }, { reportData: { age: "52" } }]) {
    assert.equal(canShowReport(params), false, JSON.stringify(params));
    assert.equal(canAskInterests(params), false, JSON.stringify(params));
  }
  assert.equal(canAskInterests({ reportData: measurements, answers: "[object Object]" }), false);
  assert.equal(canAskQuestions({ name: "x" }), false);
});

test("the screens are wired to these rules", () => {
  const read = (name: string) => readFileSync(new URL(`../../screens/${name}.tsx`, import.meta.url), "utf8");
  assert.match(read("QuestionsScreen"), /canAskQuestions\(props\.route\.params\)/);
  assert.match(read("InterestScreen"), /canAskInterests\(props\.route\.params\)/);
  assert.match(read("ReportScreen"), /canShowReport\(props\.route\.params\)/);
  const form = read("healthAgeTest");
  assert.match(form, /assessmentKey: draftKey,/);
  assert.match(form, /setSubmitted\(true\);\s*navigation\.navigate\("QuestionsScreen"/, "starting the questions keeps the entries");
});
