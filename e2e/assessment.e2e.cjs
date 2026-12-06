"use strict";
// Browser regression tests for the assessment form, run against a web export in a real Chrome.
//
//   npx expo export --platform web --output-dir <dir>        (set EXPO_PUBLIC_API_BASE_URL to a dead local port)
//   PLAYWRIGHT=<path to a playwright package> node e2e/assessment.e2e.cjs <dir> [scenario ...]
//
// Playwright is deliberately not a dependency of the app. Nothing outside this machine is contacted.
// Environment: TRIALS (default 20), CPU_RATE (default 6), SHELL_E2E=desktop|phone (default both), TYPE_DELAY (ms per key; default fills at once).
const { openPage, run, helpers: h } = require("./support.cjs");

const TRIALS = Number(process.env.TRIALS || 20);
const CPU_RATE = Number(process.env.CPU_RATE || 6);

const scenarios = {
  // Typed measurements must come back unchanged after walking Back to the start and Next to the end.
  async typedMeasurementsSurviveBackAndNext(page, { problems }) {
    const cases = [
      { label: "decimal metric", height: { cm: "165.5" }, weight: { kg: "68.5" }, waist: { cm: "112" } },
      { label: "outside every wheel", height: { cm: "112" }, weight: { lb: "340" }, waist: { in: "62" } },
      { label: "imperial on the wheels", height: { ft: "6", in: "2" }, weight: { kg: "37" }, waist: { in: "37.5" } },
    ];
    for (const [index, entry] of cases.entries()) {
      if (index) await h.restart(page);
      await h.fillForm(page, entry, { stopBeforeStart: true });
      const expected = h.expectedValues(entry);
      const seen = await h.walkBackAndForward(page);
      for (const [pass, values] of Object.entries(seen)) {
        for (const step of ["height", "weight", "waist", "age", "bloodPressure", "glucose"]) {
          if (values[step] !== undefined && values[step] !== expected[step]) problems.push(`${entry.label}: ${step} ${expected[step]} -> ${values[step]} (${pass})`);
        }
      }
    }
  },

  // A wheel resting on its starting position is not a measurement.
  async untouchedFieldsAreNotRecorded(page, { problems }) {
    await h.start(page);
    await h.name(page);
    const steps = [
      ["age", () => h.type(page, "Age", "52")],
      ["gender", () => h.tap(page, "Female")],
      ["height", async () => { await h.type(page, "Ft", "5"); await h.type(page, "In", "5"); }],
      ["weight", () => h.type(page, "lb", "150")],
      ["waist", () => h.type(page, "In", "37")],
      ["bloodPressure", async () => { await h.type(page, "Sys", "135"); await h.type(page, "Dia", "88"); }],
      ["glucose", () => h.type(page, "mg/dL", "142")],
    ];
    for (const [step, enter] of steps) {
      await h.settle(page);
      const shown = (await h.values(page)).filter(Boolean);
      if (shown.length) problems.push(`${step}: already filled with ${shown.join("/")} before the person did anything`);
      const last = step === "glucose"; // its button is "Start", which opens the questions
      const next = async () => (last ? (await h.tap(page, "Start"), await h.settle(page, 900)) : await h.forward(page));
      const before = await h.signature(page);
      await next();
      if ((await h.signature(page)).step !== before.step || h.screen(page) === "QuestionsScreen") {
        problems.push(`${step}: accepted without any entry`);
        await h.back(page);
      }
      await enter();
      await h.settle(page, 400);
      await next();
      if (last && h.screen(page) !== "QuestionsScreen") problems.push("a complete form did not open the questions");
    }
  },

  // Switching units shows the same measurement in the other unit, never destroys the one that was entered, and with nothing
  // entered invents nothing.
  async unitSwitchKeepsWhatWasEntered(page, { problems }) {
    await h.start(page);
    await h.name(page);
    await h.type(page, "Age", "52"); await h.forward(page);
    await h.tap(page, "Female"); await h.forward(page);
    await h.tap(page, "cm"); await h.settle(page);
    const empty = (await h.values(page)).join("/");
    if (empty !== "") problems.push(`switching to cm with nothing entered invented ${empty}`);
    await h.tap(page, "ft in"); await h.settle(page);
    await h.type(page, "Ft", "6"); await h.type(page, "In", "2"); await h.settle(page);
    await h.tap(page, "cm"); await h.settle(page);
    const metric = (await h.values(page)).join("/");
    if (metric !== "187.96") problems.push(`switching 6 ft 2 in to cm: expected 187.96, got "${metric}"`);
    await h.type(page, "cm", "188"); await h.settle(page);
    await h.tap(page, "ft in"); await h.settle(page);
    const imperial = (await h.values(page)).join("/");
    if (imperial !== "6/2") problems.push(`switching back to ft in: expected 6/2, got ${imperial}`);
    await h.tap(page, "cm"); await h.settle(page);
    const again = (await h.values(page)).join("/");
    if (again !== "188") problems.push(`switching to cm again: expected 188, got ${again}`);
  },

  // Values that cannot be a measurement are refused, with the typed text left as it was.
  async impossibleMeasurementsAreRefused(page, { problems }) {
    await h.start(page);
    await h.name(page);
    await h.type(page, "Age", "52"); await h.forward(page);
    await h.tap(page, "Female"); await h.forward(page);
    const refused = async (label, fields) => {
      for (const [placeholder, text] of fields) await h.type(page, placeholder, text);
      await h.settle(page, 400);
      const before = await h.signature(page);
      await h.forward(page);
      const after = await h.signature(page);
      if (after.step !== before.step) { problems.push(`${label} was accepted`); await h.back(page); return; }
      const kept = await h.values(page);
      const typed = fields.map(([, text]) => text);
      if (kept.join("|") !== typed.join("|")) problems.push(`${label}: typed text changed to ${kept.join("|")}`);
      if (!/must|required|enter|invalid/i.test(await h.bodyText(page))) problems.push(`${label}: no message shown`);
    };
    await refused("height 0 ft 0 in", [["Ft", "0"], ["In", "0"]]);
    await refused("height 5 ft 13 in", [["Ft", "5"], ["In", "13"]]);
    await h.tap(page, "cm"); await h.settle(page);
    for (const text of ["-5", "abc", "0", "1.2.3"]) await refused(`height "${text}" cm`, [["cm", text]]);
    await h.type(page, "cm", "165,5"); await h.settle(page, 400); await h.forward(page);
    for (const text of ["-5", "abc lb", "0"]) await refused(`weight "${text}" lb`, [["lb", text]]);
    await h.type(page, "lb", "150"); await h.settle(page, 400); await h.forward(page);
    for (const text of ["0", "-2", "wide"]) await refused(`waist "${text}"`, [["In", text]]);
  },

  // The same report a rebuilt wheel sends on a slow device, sent on purpose: it must never replace what was typed.
  async wheelPlacingItselfIsNotAnEntry(page, { problems }) {
    await h.fillUpToBloodPressure(page, { height: { cm: "165.5" }, weight: { kg: "68.5" }, waist: { in: "37" } });
    await h.forward(page);
    await h.type(page, "Sys", "135"); await h.type(page, "Dia", "88"); await h.settle(page, 1200);
    await h.wheelsReportTheirFirstItem(page);
    const pressure = (await h.values(page)).join("/");
    if (pressure !== "135/88") problems.push(`blood pressure 135/88 became ${pressure}`);
    await h.back(page); await h.back(page); await h.settle(page, 1200);
    for (const [step, expected] of [["weight", "68.5"], ["height", "165.5"]]) {
      if (step === "height") { await h.back(page); await h.settle(page, 1200); }
      await h.wheelsReportTheirFirstItem(page);
      const got = (await h.values(page)).join("/");
      if (got !== expected) problems.push(`${step} ${expected} became ${got}`);
    }
  },

  // The wheels themselves must still work: by scrolling, by tapping a number, and by tapping the resting number.
  async wheelsStillSelect(page, { shell, problems }) {
    await h.start(page);
    await h.name(page);
    await h.settle(page, 1200);
    await h.tapWheelCentre(page, 0, shell);
    let age = (await h.values(page))[0];
    if (age !== "25") problems.push(`tapping the resting number: expected 25, got "${age}"`);
    await h.scrollWheel(page, 0, 3, shell);
    age = (await h.values(page))[0];
    if (!(Number(age) > 25)) problems.push(`scrolling the wheel: expected more than 25, got "${age}"`);
    await h.type(page, "Age", "60"); await h.settle(page, 1200);
    age = (await h.values(page))[0];
    if (age !== "60") problems.push(`after typing 60 the field shows "${age}"`);
    await h.scrollWheel(page, 0, 2, shell);
    age = (await h.values(page))[0];
    if (!(Number(age) > 60)) problems.push(`scrolling after typing: expected more than 60, got "${age}"`);
    await h.forward(page); await h.tap(page, "Female"); await h.forward(page);
    await h.settle(page, 1200);
    await h.scrollWheel(page, 0, 1, shell); await h.scrollWheel(page, 1, 2, shell);
    const height = await h.values(page);
    if (!height[0] || !height[1]) problems.push(`height wheels did not fill both boxes: "${height.join("/")}"`);
  },

  // Typed blood pressure must survive a slow device. This reproduced 50/30 in 4 of 6 trials before the fix.
  async bloodPressureSurvivesSlowDevice(_page, { browser, server, viewport, problems }) {
    let wrong = 0;
    for (let trial = 0; trial < TRIALS; trial++) {
      const { page, context } = await openPage(browser, server, viewport);
      try {
        await h.fillUpToBloodPressure(page);
        await h.throttle(page, CPU_RATE);
        await h.forward(page);
        const mode = process.env.TYPE_DELAY ? "type" : "fill";
        if (mode === "fill") { await h.type(page, "Sys", "135"); await h.type(page, "Dia", "88"); }
        else { await h.typeSlowly(page, "Sys", "135"); await h.typeSlowly(page, "Dia", "88"); }
        await page.waitForTimeout(Math.max(3000, CPU_RATE * 450));
        const got = (await h.values(page)).join("/");
        if (got !== "135/88") { wrong++; problems.push(`trial ${trial + 1}: ${got}`); }
      } finally { await context.close(); }
    }
    console.log(`      blood pressure at ${CPU_RATE}x: ${wrong} of ${TRIALS} overwritten`);
  },
};

run(scenarios, "e2e/assessment.e2e.cjs");
