"use strict";
// Browser regression tests: one completed assessment is ONE saved report, however many times the Interests step is
// run again (Back from the report and Next, a double tap, a refresh); a new assessment still
// gets a report of its own. Run like assessment.e2e.cjs:
//
//   PLAYWRIGHT=<path to a playwright package> node e2e/duplicateReport.e2e.cjs <web export directory> [scenario ...]
//
// The reports are counted where the web build keeps History (localStorage "web_reports"), so nothing but the page is read.
const { run, helpers: h } = require("./support.cjs");

// The last question's first answer (support.cjs FIRST_ANSWERS) is "No interest"; this is another of its answers.
const LAST_QUESTION_OTHER_ANSWER = "Deeply spiritual";
const MEASURES = { height: { cm: "165.5" }, weight: { kg: "68.5" }, waist: { in: "37.5" } };

const storedReports = (page) =>
  page.evaluate(() => { try { return JSON.parse(localStorage.getItem("web_reports") || "[]"); } catch { return null; } });
const reportCount = async (page) => (await storedReports(page))?.length ?? -1;

/** Fills the form, answers every question and gets to the Interests step, with an interest chosen and the name step shown. */
async function reachInterestsName(page, { interest = "Improving Mental Performance", answerFrom = 0 } = {}) {
  await h.fillForm(page, MEASURES);
  await h.answerQuestions(page, answerFrom, 12);
  await h.tap(page, interest); await h.forward(page);
}

const onReport = async (page) => /Back to Interests/.test(await h.bodyText(page));

/** Presses "Show Report" on the name step and waits for the report. */
async function showReport(page) {
  await h.tap(page, "Show Report");
  await h.settle(page, 2500);
}

/** From the report: Back to Interests, and (as the person would) Next/Show Report again. */
async function backToInterestsAndShowAgain(page) {
  await h.tap(page, "Back to Interests");
  await h.settle(page, 1200);
}

async function expectCount(page, problems, label, expected) {
  const count = await reportCount(page);
  if (count !== expected) problems.push(`${label}: expected ${expected} saved report(s), found ${count}`);
}

const scenarios = {
  // The reported bug: report, Back to Interests, the same interest again, report again.
  async backAndSelectSameInterestAgainSavesNoSecondReport(page, { problems }) {
    await reachInterestsName(page);
    await showReport(page);
    if (!(await onReport(page))) problems.push(`the first Show Report did not open the report (${h.screen(page)})`);
    await expectCount(page, problems, "after the first report", 1);
    const first = (await storedReports(page))?.[0]?.id;

    for (let again = 1; again <= 3; again++) {
      await backToInterestsAndShowAgain(page);
      if (h.screen(page) !== "InterestScreen") problems.push(`Back to Interests opened ${h.screen(page)} (round ${again})`);
      await showReport(page);
      if (!(await onReport(page))) problems.push(`round ${again}: the report did not open again (${h.screen(page)})`);
      await expectCount(page, problems, `after returning ${again} time(s)`, 1);
    }
    const reports = await storedReports(page);
    if (reports?.length === 1 && reports[0].id !== first) problems.push("the saved report was replaced by another one with a different id");
  },

  // Pressing the button twice in quick succession (and a burst of taps) still saves once.
  async doubleTapSavesOnce(page, { problems }) {
    await reachInterestsName(page);
    const button = page.getByText("Show Report", { exact: true }).last();
    await button.waitFor({ state: "visible" });
    await button.dblclick();
    await h.settle(page, 3000);
    await expectCount(page, problems, "after a double tap", 1);
    if (!(await onReport(page))) problems.push(`a double tap did not end on the report (${h.screen(page)})`);
    await backToInterestsAndShowAgain(page);
    const again = page.getByText("Show Report", { exact: true }).last();
    await again.waitFor({ state: "visible" });
    await again.click({ clickCount: 3, delay: 10 });
    await h.settle(page, 3000);
    await expectCount(page, problems, "after a burst of taps on the second visit", 1);
  },

  // A refresh keeps the assessment's identity: running the Interests step again afterwards still finds the one report.
  async refreshThenReturnSavesNoSecondReport(page, { problems }) {
    await reachInterestsName(page);
    await showReport(page);
    await expectCount(page, problems, "after the report", 1);
    await h.reload(page);
    if (await onReport(page)) {
      await backToInterestsAndShowAgain(page);
      if (h.screen(page) === "InterestScreen") await showReport(page);
    } else if (h.screen(page) === "InterestScreen") {
      await showReport(page);
    } else {
      problems.push(`after the refresh the app was on ${h.screen(page)}, not the report or the interests`);
    }
    await expectCount(page, problems, "after refresh and returning", 1);
  },

  // A new assessment is a new report, and the first one is left as it was.
  async aNewAssessmentGetsItsOwnReport(page, { problems }) {
    await reachInterestsName(page);
    await showReport(page);
    await expectCount(page, problems, "after the first assessment", 1);
    const first = JSON.stringify((await storedReports(page))?.[0]);

    await h.tap(page, "Home"); await h.settle(page, 1500);
    await reachInterestsName(page);
    await showReport(page);
    if (!(await onReport(page))) problems.push(`the second assessment did not open its report (${h.screen(page)})`);
    await expectCount(page, problems, "after the second assessment", 2);
    const ids = new Set((await storedReports(page))?.map((report) => report.id));
    if (ids.size !== 2) problems.push("the two assessments do not have two different report ids");
    if (!(await storedReports(page))?.some((report) => JSON.stringify(report) === first)) problems.push("the first report was changed by the second assessment");

    // ... and going Back in the second one still adds nothing.
    await backToInterestsAndShowAgain(page);
    await showReport(page);
    await expectCount(page, problems, "after returning in the second assessment", 2);
  },


  // Changing the answers of the SAME assessment brings its one report up to date; it does not add another.
  async changedAnswersUpdateTheSameReport(page, { problems }) {
    await reachInterestsName(page);
    await showReport(page);
    const before = (await storedReports(page))?.[0];
    await backToInterestsAndShowAgain(page);
    await h.back(page); // the name step -> the interests
    await h.back(page); // the interests -> the last question
    if (h.screen(page) !== "QuestionsScreen") { problems.push(`Back from the interests opened ${h.screen(page)}`); return; }
    await h.tap(page, LAST_QUESTION_OTHER_ANSWER); await h.forward(page);
    if (h.screen(page) !== "InterestScreen") { problems.push(`the last answer did not lead to the interests (${h.screen(page)})`); return; }
    await h.forward(page); // the interest chosen earlier is still chosen: on to the name step
    await showReport(page);
    if (!(await onReport(page))) problems.push(`the changed assessment did not open its report (${h.screen(page)})`);
    await expectCount(page, problems, "after changing an answer", 1);
    const after = (await storedReports(page))?.[0];
    if (!before || !after) return;
    if (before.id !== after.id) problems.push("the same assessment ended up under a different report id");
    if (before.answers === after.answers) problems.push("the report still holds the old answers after they were changed");
    if (before.created_at !== after.created_at) problems.push("the report's creation time changed: it was replaced, not updated");
  },

  // At the free daily limit (3 of 3) the report just made can still be reopened: it is not a new report.
  async atTheDailyLimitTheSavedReportStillOpens(page, { problems }) {
    for (let assessment = 0; assessment < 3; assessment++) {
      if (assessment) { await h.tap(page, "Home"); await h.settle(page, 1500); }
      await reachInterestsName(page);
      await showReport(page);
    }
    await expectCount(page, problems, "after three assessments", 3);
    await backToInterestsAndShowAgain(page);
    await showReport(page);
    if (!(await onReport(page))) problems.push(`at 3 of 3 the saved report could not be reopened (${h.screen(page)}): ${(await h.bodyText(page)).slice(0, 120)}`);
    await expectCount(page, problems, "after reopening at the limit", 3);
  },
};

/**
 * A signed-in browser whose API is played by this script (the app must be built with EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:9):
 * it answers every report mutation as the real service does and records each `report.create` it is asked to make.
 */
async function openSignedIn(browser, server, shell, email, { premium = false } = {}) {
  const phone = shell === "phone";
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: phone, isMobile: phone });
  const user = { id: `id-${email}`, email, name: email.split("@")[0], isEmailVerified: true, emailVerified: true, hasAccess: premium };
  const seed = { language: "en", onboarding_completed: "true", auth_state: JSON.stringify({ user, accessToken: `token.for.${email}` }) };
  // Only a fresh profile is seeded, so a later change to the stored account (below) is not undone by a reload or a new tab.
  await context.addInitScript((entries) => {
    if (localStorage.getItem("onboarding_completed") === null) {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }
  }, seed);
  const api = { creates: [], updates: [], other: [], rejected: [] };
  const deleted = new Set(); // the service keeps a deleted report's id for good
  const origin = new URL(server.url).origin;
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  let sequence = 0;
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:" || url.origin === origin) return route.continue();
    if (url.origin !== "http://127.0.0.1:9") return route.abort();
    const reply = (status, body) => route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") return reply(204, {});
    const apiPath = url.pathname.replace(/^\/api\/v1/, "");
    if (apiPath === "/auth/me") return reply(200, { user });
    if (apiPath.startsWith("/report-sync/changes")) return reply(200, { changes: [], nextCursor: "0", hasMore: false });
    if (apiPath.startsWith("/entitlements")) {
      return reply(200, premium
        ? { hasAccess: true, source: "individual_stripe", providerStatus: "active", autoRenewing: true, expiresAt: "2099-01-01T00:00:00.000Z" }
        : { hasAccess: false });
    }
    if (apiPath === "/report-sync/mutations") {
      const { mutations = [] } = JSON.parse(request.postData() || "{}");
      const reused = mutations.find((mutation) => mutation.type === "report.create" && deleted.has(mutation.id));
      if (reused) { api.rejected.push(reused.id); return reply(409, { error: { code: "CONFLICT", message: "Report id already exists" } }); }
      for (const mutation of mutations) if (mutation.type === "report.delete") deleted.add(mutation.id);
      for (const mutation of mutations) (mutation.type === "report.create" ? api.creates : mutation.type === "report.update" ? api.updates : api.other).push(mutation.id ?? mutation.type);
      return reply(200, { results: mutations.map((mutation) => ({
        mutationId: mutation.mutationId, type: mutation.type, entityId: mutation.id ?? mutation.reportId, version: 1,
        changeSequence: String(++sequence), deleted: false, replayed: false,
      })) });
    }
    return reply(404, { error: { message: "Not found" } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
  await page.goto(server.url);
  await page.waitForTimeout(4500);
  return { page, context, api };
}

const signedInScenarios = {
  // The API sees ONE create for the assessment, however often the Interests step is run again.
  async signedInAccountSendsOneCreateRequest(_guestPage, { browser, server, shell, problems }) {
    const { page, context, api } = await openSignedIn(browser, server, shell, "dana@example.test");
    try {
      await reachInterestsName(page);
      await showReport(page);
      await h.settle(page, 2500);
      for (let again = 0; again < 3; again++) { await backToInterestsAndShowAgain(page); await showReport(page); }
      await h.settle(page, 3500);
      await expectCount(page, problems, "stored after returning three times", 1);
      const stored = await storedReports(page);
      if (stored?.[0] && stored[0].user_id !== "id-dana@example.test") problems.push(`the report belongs to ${stored[0].user_id}, not the signed-in account`);
      if (api.creates.length !== 1) problems.push(`the API was asked to create ${api.creates.length} reports (${api.creates.join(", ")}), expected 1`);
      if (api.updates.length) problems.push(`unchanged content sent ${api.updates.length} update request(s)`);
      const queued = await page.evaluate(() => { try { return JSON.parse(localStorage.getItem("web_report_sync_mutations") || "[]").filter((entry) => entry.mutation.type === "report.create").length; } catch { return -1; } });
      if (queued > 1) problems.push(`${queued} report.create mutations are queued`);
    } finally { await context.close(); }
  },


  // Two accounts on one device each get their own report for their own assessment.
  async differentAccountsEachGetTheirOwnReport(_guestPage, { browser, server, shell, problems }) {
    const { page, context, api } = await openSignedIn(browser, server, shell, "first@example.test");
    try {
      await reachInterestsName(page);
      await showReport(page);
      await h.settle(page, 2500);
      // The other account signs in on this device (a new tab, as a new session of the app), and makes its own assessment.
      await page.evaluate(() => {
        const user = { id: "id-second@example.test", email: "second@example.test", name: "second", isEmailVerified: true, emailVerified: true, hasAccess: false };
        localStorage.setItem("auth_state", JSON.stringify({ user, accessToken: "token.for.second@example.test" }));
      });
      const second = await context.newPage();
      second.setDefaultTimeout(45000);
      second.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
      await second.goto(server.url); await h.settle(second, 4500);
      await reachInterestsName(second);
      await showReport(second);
      await h.settle(second, 3000);
      const reports = (await storedReports(second)) || [];
      const owners = reports.map((report) => report.user_id).sort();
      if (owners.join(",") !== "id-first@example.test,id-second@example.test") problems.push(`expected one report per account, found owners [${owners.join(", ")}]`);
      if (new Set(reports.map((report) => report.id)).size !== reports.length) problems.push("two accounts share a report id");
      // Returning in the second account's assessment adds nothing, and does not touch the first account's report.
      await backToInterestsAndShowAgain(second);
      await showReport(second);
      await expectCount(second, problems, "after the second account returned to its interests", 2);
      if (api.creates.length !== 2) problems.push(`the API was asked to create ${api.creates.length} reports, expected 2`);
    } finally { await context.close(); }
  },

  // A deleted report keeps its id on the server for good. Deleting the assessment's report in History and then running the
  // Interests step again makes a NEW report under a new id (the mock answers 409 to a create that reuses a deleted id).
  async deletingTheReportThenReturningMakesANewReport(_guestPage, { browser, server, shell, problems }) {
    const { page, context, api } = await openSignedIn(browser, server, shell, "pro@example.test", { premium: true });
    try {
      await reachInterestsName(page);
      await showReport(page);
      await h.settle(page, 2500);
      const first = (await storedReports(page))?.[0]?.id;
      if (!first || api.creates.length !== 1) problems.push(`before deleting: ${api.creates.length} create request(s), stored ${first}`);

      await h.tap(page, "History"); await h.settle(page, 2500);
      await h.tap(page, "Select"); await h.settle(page, 800);
      await h.tap(page, "Priya Raman"); await h.settle(page, 800);
      await h.tap(page, "Delete"); await h.settle(page, 1000); // the toolbar button, then the confirmation
      await h.tap(page, "Delete"); await h.settle(page, 2500);
      await expectCount(page, problems, "after deleting the report", 0);

      // Back to the report of the same assessment, then to its interests, and run it again.
      await page.goBack(); await h.settle(page, 2000);
      if (!(await onReport(page))) { problems.push(`browser Back from History did not return to the report (${h.screen(page)})`); return; }
      await backToInterestsAndShowAgain(page);
      await showReport(page);
      await h.settle(page, 3500);
      if (!(await onReport(page))) problems.push(`running the assessment again after deleting its report did not open a report (${h.screen(page)})`);
      const stored = (await storedReports(page)) || [];
      if (stored.length !== 1) problems.push(`expected the one new report, found ${stored.length}`);
      else if (stored[0].id === first) problems.push("the new report reuses the id of the deleted one");
      if (api.creates.length !== 2 || new Set(api.creates).size !== 2) problems.push(`expected two different create requests, saw [${api.creates.join(", ")}]`);
      if (api.rejected.length) problems.push(`the service refused ${api.rejected.length} create request(s) as a reused id: ${api.rejected.join(", ")}`);
      // And returning again still adds nothing.
      await backToInterestsAndShowAgain(page);
      await showReport(page);
      await expectCount(page, problems, "after returning once more", 1);
    } finally { await context.close(); }
  },
};

Object.assign(scenarios, signedInScenarios);
run(scenarios, "e2e/duplicateReport.e2e.cjs");
