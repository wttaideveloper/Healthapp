"use strict";
// Shared driver for the browser regression tests: a static server for a web export, and the form's gestures.
const fs = require("fs");
const http = require("http");
const path = require("path");

const { chromium } = require(process.env.PLAYWRIGHT || "playwright");

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".xlsx": "application/octet-stream" };

/** Serves the export under /app, the way production does. */
function startServer(root, port) {
  const directory = path.resolve(root);
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, "http://x").pathname).replace(/^\/app(?=\/|$)/, "") || "/";
    let file = path.join(directory, pathname);
    if (!file.startsWith(directory) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(directory, "index.html");
    response.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${port}/app`, close: () => server.close() })));
}

const launch = () => chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });

async function openPage(browser, server, viewport, { touch = false } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  // The app's API is answered with "not found"; everything else outside this server is blocked.
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "data:" || url.protocol === "blob:" || url.origin === new URL(server.url).origin) return route.continue();
    if (url.hostname === "127.0.0.1") return route.fulfill({ status: 404, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" }, contentType: "application/json", body: "{}" });
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
  await page.goto(server.url);
  await page.waitForTimeout(3500);
  return { context, page };
}

const settle = (page, ms = 900) => page.waitForTimeout(ms);
const screen = (page) => new URL(page.url()).pathname.split("/").pop();
const bodyText = (page) => page.evaluate(() => document.body.innerText);

/** Clicks the last visible element whose own text is exactly `label` (the screen on top is last in the DOM). */
async function tap(page, label) {
  const all = page.getByText(label, { exact: true });
  await all.first().waitFor({ state: "attached" });
  for (let i = (await all.count()) - 1; i >= 0; i--) {
    const item = all.nth(i);
    if (!(await item.isVisible()) || !(await item.boundingBox())) continue;
    await item.scrollIntoViewIfNeeded();
    await item.click();
    await page.waitForTimeout(350);
    return;
  }
  throw new Error(`no visible "${label}"`);
}

const visibleInputs = (page) => page.locator("input:visible");
const values = (page) => page.evaluate(() => [...document.querySelectorAll("input")].filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth; }).map((i) => i.value));
const box = (page, placeholder) => page.locator(`input[placeholder="${placeholder}"]:visible`).last();
async function type(page, placeholder, text) { await box(page, placeholder).fill(text); await page.waitForTimeout(120); }
async function typeSlowly(page, placeholder, text) { const field = box(page, placeholder); await field.click(); await page.keyboard.press("Control+A"); await page.keyboard.type(text, { delay: Number(process.env.TYPE_DELAY || 90) }); }
const forward = async (page) => { await tap(page, "Next"); await settle(page, 500); };
const back = async (page) => { await tap(page, "Back"); await settle(page, 500); };
const start = async (page) => { await tap(page, "Start your assessment now"); await settle(page, 1200); };
const name = async (page) => { await visibleInputs(page).last().fill("Priya Raman"); await forward(page); };
const restart = async (page) => { await page.goto(page.url().replace(/\/app.*$/, "/app")); await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.reload(); await page.waitForTimeout(3500); };

/** Which of the eight form steps is on screen, told apart by its boxes. */
async function signature(page) {
  const found = await page.evaluate(() => [...document.querySelectorAll("input")].filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth; }).map((i) => i.placeholder).join(","));
  const step = found === "Ft,In" || found === "cm" && /height/i.test(await bodyText(page)) ? "height" : found;
  const text = await bodyText(page);
  const question = (text.match(/What is your [^?\n]+\?/g) || []).pop() || found;
  return { step: question, boxes: step };
}

async function enterHeight(page, height) {
  if (height.cm !== undefined) { await tap(page, "cm"); await settle(page, 500); await type(page, "cm", height.cm); }
  else { await type(page, "Ft", height.ft); await type(page, "In", height.in); }
}
async function enterWeight(page, weight) {
  if (weight.kg !== undefined) { await tap(page, "Kg"); await settle(page, 500); await type(page, "kg", weight.kg); }
  else await type(page, "lb", weight.lb);
}
async function enterWaist(page, waist) {
  if (waist.cm !== undefined) { await tap(page, "cm"); await settle(page, 500); await type(page, "cm", waist.cm); }
  else await type(page, "In", waist.in);
}

const DEFAULT_ENTRY = { height: { ft: "5", in: "5" }, weight: { lb: "150" }, waist: { in: "37" } };

async function fillUpToBloodPressure(page, entry = DEFAULT_ENTRY) {
  await start(page); await name(page);
  await type(page, "Age", "52"); await settle(page, 400); await forward(page);
  await tap(page, "Female"); await forward(page);
  await settle(page, 400); await enterHeight(page, entry.height); await settle(page, 400); await forward(page);
  await settle(page, 400); await enterWeight(page, entry.weight); await settle(page, 400); await forward(page);
  await settle(page, 400); await enterWaist(page, entry.waist); await settle(page, 600);
}

async function fillForm(page, entry = DEFAULT_ENTRY, { stopBeforeStart = false } = {}) {
  await fillUpToBloodPressure(page, entry);
  await forward(page);
  await type(page, "Sys", "135"); await type(page, "Dia", "88"); await settle(page, 600); await forward(page);
  await type(page, "mg/dL", "142"); await settle(page, 600);
  if (!stopBeforeStart) { await tap(page, "Start"); await settle(page, 1500); }
}

function expectedValues(entry) {
  const joined = (value) => (value.cm !== undefined ? value.cm : value.kg !== undefined ? value.kg : value.lb !== undefined ? value.lb : value.ft !== undefined ? `${value.ft}/${value.in}` : value.in);
  return { age: "52", height: joined(entry.height), weight: joined(entry.weight), waist: joined(entry.waist), bloodPressure: "135/88", glucose: "142" };
}

/** From the last step: Back to the name reading each step, then Next to the end reading each step again. */
async function walkBackAndForward(page) {
  const order = ["name", "age", "gender", "height", "weight", "waist", "bloodPressure", "glucose"];
  const seen = { "after Back": {}, "after Next": {} };
  const read = async (index, pass) => { await settle(page, 700); if (index !== 0 && index !== 2) seen[pass][order[index]] = (await values(page)).join("/"); };
  await read(7, "after Back");
  for (let index = 6; index >= 0; index--) { await back(page); await read(index, "after Back"); }
  for (let index = 1; index <= 7; index++) { await forward(page); await read(index, "after Next"); }
  return seen;
}

/** The on-screen rectangle of the nth wheel of the current step (wheels are the 300 px tall scrollers). */
async function wheelBox(page, index) {
  const found = await page.evaluate((n) => {
    const wheels = [...document.querySelectorAll("div")].filter((d) => d.clientHeight === 300 && d.scrollHeight > 600 && d.getBoundingClientRect().width > 0 && d.getBoundingClientRect().right > 0 && d.getBoundingClientRect().left < innerWidth);
    const wheel = wheels[n];
    if (!wheel) return null;
    wheel.scrollIntoView({ block: "center" });
    const r = wheel.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, index);
  if (!found) throw new Error(`wheel ${index} not found`);
  await page.waitForTimeout(300);
  return found;
}

async function scrollWheel(page, index, rows, shell) {
  const r = await wheelBox(page, index);
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  if (shell === "phone") {
    // A finger dragged upwards, sent as real touch events (synthesizeScrollGesture does nothing in headless Chrome).
    const session = await page.context().newCDPSession(page);
    const at = (offset) => [{ x: Math.round(x), y: Math.round(y - offset) }];
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
    for (let i = 1; i <= 12; i++) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at((rows * 60 * i) / 12) });
      await page.waitForTimeout(40);
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    for (let i = 0; i < rows; i++) { await page.mouse.wheel(0, 60); await page.waitForTimeout(350); }
  }
  await page.waitForTimeout(900);
}

/** Every wheel of the current step reports its first item without anyone touching it, as a rebuilt wheel does on a slow device. */
async function wheelsReportTheirFirstItem(page) {
  await page.evaluate(() => {
    for (const wheel of document.querySelectorAll("div")) {
      if (wheel.clientHeight === 300 && wheel.scrollHeight > 600 && wheel.getBoundingClientRect().width > 0) wheel.scrollTop = 0;
    }
  });
  await page.waitForTimeout(900);
}

async function tapWheelCentre(page, index, shell) {
  const r = await wheelBox(page, index);
  const x = r.x + r.width / 2, y = r.y + r.height / 2;
  if (shell === "phone") await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  await page.waitForTimeout(900);
}

async function throttle(page, rate) {
  if (rate > 1) await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate });
}

/** The first option of each of the twelve lifestyle questions, as shown in English. */
const FIRST_ANSWERS = ["Less than 2 days per week", "Several times a day", "0-2", "None", "0-2", "3 or more times per week", "Rarely", "Severely overweight", "2 or fewer days per week", "Currently use", "15+ (men) or 8+ (women)", "No interest"];

/** Answers questions `from` .. `to` (zero based), pressing Next after each. */
async function answerQuestions(page, from, to) {
  for (let index = from; index < to; index++) { await tap(page, FIRST_ANSWERS[index]); await forward(page); }
}

/** The question currently on screen. */
const question = async (page) => ((await bodyText(page)).match(/[^\n]+\?/g) || []).pop() || "";

/** Presses Next without choosing anything for as long as that advances: how many answers are still there. */
async function nextWithoutChoosing(page, limit) {
  let advanced = 0;
  while (advanced < limit && screen(page) === "QuestionsScreen") {
    const before = await question(page);
    await forward(page);
    if (screen(page) === "QuestionsScreen" && (await question(page)) === before) break;
    advanced++;
  }
  return advanced;
}

async function reload(page) { await page.reload(); await page.waitForTimeout(4000); }

/** Runs scenarios in the desktop and phone layouts against the web export named on the command line. */
function run(scenarios, file) {
  (async () => {
    const [build, ...wanted] = process.argv.slice(2);
    if (!build) { console.error(`usage: node ${file} <web export directory> [scenario ...]`); process.exit(2); }
    // E2E_URL: test against a dev server that is already running (http://127.0.0.1:<port>/app) instead of a web export.
    const server = process.env.E2E_URL ? { url: process.env.E2E_URL, close: () => {} } : await startServer(build, Number(process.env.PORT_E2E || 4791));
    const browser = await launch();
    let failed = 0, ran = 0;
    const shells = [["desktop", { width: 1280, height: 900 }], ["phone", { width: 390, height: 844 }]]
      .filter(([name]) => !process.env.SHELL_E2E || process.env.SHELL_E2E === name);
    for (const [shell, viewport] of shells) {
      for (const [name, scenario] of Object.entries(scenarios)) {
        if (wanted.length && !wanted.includes(name)) continue;
        const { page, context } = await openPage(browser, server, viewport, { touch: shell === "phone" });
        const problems = []; // what was found before a scenario gave up is still reported
        try { await scenario(page, { shell, viewport, browser, server, problems }); }
        catch (error) { problems.push(`could not finish: ${String(error.message).split(/\r?\n/)[0].slice(0, 300)}`); }
        finally { await context.close(); }
        ran++; if (problems.length) failed++;
        console.log(`${problems.length ? "FAIL" : "pass"}  ${shell}  ${name}`);
        for (const problem of problems.slice(0, 12)) console.log(`      - ${problem}`);
      }
    }
    await browser.close(); server.close();
    console.log(`${ran - failed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  })();
}

module.exports = {
  startServer, launch, openPage, run,
  helpers: { settle, screen, bodyText, tap, values, type, typeSlowly, forward, back, start, name, restart, signature, fillUpToBloodPressure, fillForm, expectedValues, walkBackAndForward, scrollWheel, tapWheelCentre, wheelsReportTheirFirstItem, throttle, box, answerQuestions, question, nextWithoutChoosing, reload },
};
