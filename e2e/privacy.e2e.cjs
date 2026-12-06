"use strict";
// Browser regression tests: nothing a person enters reaches the address bar, the browser history or the console.
//
//   PLAYWRIGHT=<path to a playwright package> node e2e/privacy.e2e.cjs <web export directory> [scenario ...]
const { run, helpers: h } = require("./support.cjs");

// Distinctive enough that they cannot appear in an address or a log message by chance.
const MEASURES = { height: { cm: "165.5" }, weight: { kg: "68.5" }, waist: { in: "37.5" } };
const PERSONAL = /Priya|Raman|165\.5|68\.5|37\.5|135\/88|135%2F88|severalTimesDay|excessiveAlcohol|severelyOverweight|currentlyUse/i;

/** Walks the whole assessment, calling `look` wherever the person would be. */
async function walk(page, look) {
  await h.fillForm(page, MEASURES, { stopBeforeStart: true });
  await look("form");
  await h.tap(page, "Start"); await h.settle(page, 1500);
  await look("first question");
  await h.answerQuestions(page, 0, 12);
  await look("interests");
  await h.tap(page, "Improving Mental Performance"); await h.forward(page);
  await look("your name");
  await h.tap(page, "Show Report"); await h.settle(page, 3000);
  await look("report");
  await h.reload(page);
  await look("report after refresh");
  await page.goBack(); await h.settle(page, 1500);
  await look("after browser Back");
}

const scenarios = {
  async addressesCarryNothingPersonal(page, { problems }) {
    const seen = new Set();
    page.on("framenavigated", (frame) => { if (frame === page.mainFrame()) seen.add(frame.url()); });
    await walk(page, async (where) => {
      const url = page.url();
      seen.add(url);
      if (new URL(url).search) problems.push(`${where}: the address has a query (${new URL(url).pathname.split("/").pop()}?${new URL(url).search.slice(1, 40)}...)`);
    });
    const leaking = [...seen].filter((url) => PERSONAL.test(decodeURIComponent(url.replace(/\+/g, " "))));
    if (leaking.length) problems.push(`${leaking.length} addresses in this visit carried personal values`);
    if (!(await page.evaluate(() => history.length))) problems.push("no history");
  },

  async consoleCarriesNothingPersonal(page, { problems }) {
    const messages = [];
    page.on("console", (message) => {
      messages.push(Promise.all(message.args().map((arg) => arg.jsonValue().then((v) => JSON.stringify(v)).catch(() => ""))).then((args) => `${message.text()} ${args.join(" ")}`));
    });
    await walk(page, async () => {});
    const leaking = (await Promise.all(messages)).filter((text) => PERSONAL.test(text) || /health age|selectedAnswers|bloodPressure|"name"/i.test(text));
    // Only how many and a masked sample: this report must not itself print what leaked.
    if (leaking.length) problems.push(`${leaking.length} console messages carried personal values, e.g. "${leaking[0].replace(PERSONAL, "***").replace(/[0-9]/g, "#").slice(0, 80)}"`);
  },
};

run(scenarios, "e2e/privacy.e2e.cjs");
