"use strict";
// Browser regression tests: an assessment survives refresh and browser Back / Forward, and a report without its data
// cannot be exported. Run like assessment.e2e.cjs:
//
//   PLAYWRIGHT=<path to a playwright package> node e2e/restore.e2e.cjs <web export directory> [scenario ...]
const { openPage, run, helpers: h } = require("./support.cjs");

const MEASURES = { height: { cm: "165.5" }, weight: { kg: "68.5" }, waist: { in: "37.5" } };

async function expectValues(page, problems, label, expected) {
  await h.settle(page, 700);
  const got = (await h.values(page)).join("/");
  if (got !== expected) problems.push(`${label}: expected ${expected}, got "${got}" on ${h.screen(page)}`);
}

/** Fills the form, answers every question and creates the report. */
async function completeAssessment(page) {
  await h.fillForm(page, MEASURES);
  await h.answerQuestions(page, 0, 12);
  await h.tap(page, "Improving Mental Performance"); await h.forward(page);
  await h.tap(page, "Show Report");
  await h.settle(page, 3000);
}

const reportLines = async (page) => (await h.bodyText(page)).split("\n").map((line) => line.trim()).filter(Boolean);
const offersExport = async (page) => /Save pdf|Share Report/i.test(await h.bodyText(page));

const scenarios = {
  async refreshKeepsTheForm(page, { problems }) {
    await h.fillUpToBloodPressure(page, MEASURES);
    await h.forward(page);
    await h.type(page, "Sys", "135"); await h.type(page, "Dia", "88"); await h.settle(page, 900);
    await h.reload(page);
    await expectValues(page, problems, "blood pressure after refresh", "135/88");
    for (const [step, expected] of [["waist", "37.5"], ["weight", "68.5"], ["height", "165.5"]]) {
      await h.back(page);
      await expectValues(page, problems, `${step} after refresh`, expected);
    }
  },

  async refreshKeepsQuestionProgress(page, { problems }) {
    await h.fillForm(page, MEASURES);
    await h.answerQuestions(page, 0, 4);
    const before = await h.question(page);
    await h.reload(page);
    if (h.screen(page) !== "QuestionsScreen") problems.push(`refresh on question 5 opened ${h.screen(page)}`);
    const after = await h.question(page);
    if (after !== before) problems.push(`refresh moved from "${before}" to "${after}"`);
    for (let i = 0; i < 4; i++) await h.back(page);
    const kept = await h.nextWithoutChoosing(page, 4);
    if (kept !== 4) problems.push(`only ${kept} of 4 answers survived the refresh`);
  },

  async browserBackAndForwardKeepAnswers(page, { problems }) {
    await h.fillForm(page, MEASURES);
    await h.answerQuestions(page, 0, 3);
    const before = await h.question(page);
    await page.goBack(); await h.settle(page, 1500);
    await expectValues(page, problems, "form after browser Back", "142");
    await page.goForward(); await h.settle(page, 1500);
    if ((await h.question(page)) !== before) problems.push(`browser Forward showed "${await h.question(page)}" instead of "${before}"`);
    for (let i = 0; i < 3; i++) await h.back(page);
    const kept = await h.nextWithoutChoosing(page, 3);
    if (kept !== 3) problems.push(`only ${kept} of 3 answers survived browser Back and Forward`);
  },

  async browserBackAfterRefreshKeepsAnswers(page, { problems }) {
    await h.fillForm(page, MEASURES);
    await h.answerQuestions(page, 0, 3);
    await h.reload(page);
    await page.goBack(); await h.settle(page, 1500);
    await expectValues(page, problems, "form after refresh and browser Back", "142");
    await page.goForward(); await h.settle(page, 1500);
    for (let i = 0; i < 3; i++) await h.back(page);
    const kept = await h.nextWithoutChoosing(page, 3);
    if (kept !== 3) problems.push(`only ${kept} of 3 answers survived`);
  },

  async answersSurviveGoingBackThroughTheFlow(page, { problems }) {
    await h.fillForm(page, MEASURES);
    await h.answerQuestions(page, 0, 12);
    await h.tap(page, "Improving Mental Performance"); await h.forward(page);
    await h.back(page); // interests, step 1
    await h.back(page); // last question
    for (let i = 0; i < 11; i++) await h.back(page);
    await h.back(page); // the form
    await expectValues(page, problems, "form after going all the way back", "142");
    await h.tap(page, "Start"); await h.settle(page, 1500);
    const kept = await h.nextWithoutChoosing(page, 12);
    if (kept !== 12) problems.push(`only ${kept} of 12 lifestyle answers survived going back to the form`);
    if (h.screen(page) === "InterestScreen") {
      await h.forward(page);
      if (!/name/i.test(await h.bodyText(page)) || !(await h.values(page)).includes("Priya Raman")) problems.push("the chosen interest was forgotten");
    }
  },

  async refreshOnReportKeepsReport(page, { problems }) {
    await completeAssessment(page);
    if (h.screen(page) !== "ReportScreen") { problems.push(`no report: on ${h.screen(page)}`); return; }
    const before = await reportLines(page);
    await h.reload(page);
    await h.settle(page, 1500);
    const after = await reportLines(page);
    if (h.screen(page) !== "ReportScreen") problems.push(`refresh opened ${h.screen(page)}`);
    if (after.some((line) => /\bNA\b/.test(line))) problems.push(`the refreshed report shows NA: ${after.filter((line) => /\bNA\b/.test(line)).slice(0, 4).join(" | ")}`);
    for (const text of ["Priya Raman", "68.5", "135/88"]) {
      if (before.join("\n").includes(text) && !after.join("\n").includes(text)) problems.push(`"${text}" is gone after refresh`);
    }
    if (!(await offersExport(page))) problems.push("the refreshed report cannot be exported");
  },

  // A report address opened without the report behind it (new tab, shared or old link).
  async reportWithoutItsDataOffersNoExport(page, { problems, shell, browser, server, viewport }) {
    const address = shell === "phone" ? "/Drawer/ReportScreen" : "/ReportScreen";
    for (const query of ["", "?reportData=%5Bobject%20Object%5D&answers=%5Bobject%20Object%5D"]) {
      const { page: other, context } = await openPage(browser, server, viewport);
      try {
        await other.goto(server.url + address + query); await other.waitForTimeout(4500);
        if (await offersExport(other)) problems.push(`an empty report offers export (${query ? "old link" : "bare address"})`);
        const text = await h.bodyText(other);
        if (/App crashed|Something went wrong/i.test(text)) problems.push("the empty report crashed the app");
        if (/\bNA\b/.test(text)) problems.push("the empty report prints NA as if it were a result");
      } finally { await context.close(); }
    }
  },

  // What a tab restores after a refresh is only ever shown to the account that made it.
  async anotherAccountNeverSeesARestoredReport(page, { problems }) {
    let me = { status: 200, id: "account-a" };
    const user = (id) => ({ id, email: `${id}@example.com`, name: id, role: "user", emailVerified: true });
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
    await page.route("**/auth/me", (route) =>
      route.request().method() === "OPTIONS"
        ? route.fulfill({ status: 204, headers: cors })
        : route.fulfill({ status: me.status, headers: cors, contentType: "application/json", body: JSON.stringify(me.status === 200 ? { user: user(me.id) } : { message: "expired" }) }));
    const signIn = (id) => page.evaluate((value) => {
      if (value) localStorage.setItem("auth_state", JSON.stringify(value)); else localStorage.removeItem("auth_state");
    }, id ? { accessToken: "test-token", user: user(id) } : null);
    const showsTheReport = async () => /135\/88|68\.5/.test(await h.bodyText(page));

    for (const change of ["another account signed in", "signed out", "session rejected during the refresh"]) {
      await h.restart(page);
      me = { status: 200, id: "account-a" };
      await signIn("account-a"); await h.reload(page);
      await completeAssessment(page);
      await h.reload(page); await h.settle(page, 1000);
      if (!(await showsTheReport())) { problems.push(`${change}: the account's own report did not survive a refresh (${h.screen(page)})`); continue; }
      if (change === "another account signed in") { me = { status: 200, id: "account-b" }; await signIn("account-b"); }
      if (change === "signed out") await signIn(null);
      if (change === "session rejected during the refresh") me = { status: 401, id: "account-a" };
      await h.reload(page); await h.settle(page, 2000);
      if (await showsTheReport()) problems.push(`${change}: the previous account's report is still shown`);
      await page.goBack().catch(() => {}); await h.settle(page, 1500);
      if (/135|68\.5|Priya/.test((await h.values(page)).join(" ") + (await h.bodyText(page)))) problems.push(`${change}: Back reaches the previous account's entries`);
    }
  },

  async questionAndInterestAddressesWithoutDataDoNotCrash(page, { problems, shell, browser, server, viewport }) {
    for (const name of ["QuestionsScreen", "InterestScreen"]) {
      const { page: other, context } = await openPage(browser, server, viewport);
      try {
        await other.goto(server.url + (shell === "phone" ? "/Drawer/" : "/") + name); await other.waitForTimeout(4500);
        const text = await h.bodyText(other);
        if (/App crashed|Something went wrong/i.test(text) || !text.trim()) problems.push(`${name} without data crashed`);
      } finally { await context.close(); }
    }
  },
};

run(scenarios, "e2e/restore.e2e.cjs");
