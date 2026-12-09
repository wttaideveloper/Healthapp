"use strict";
// Browser regression tests for signing in and signing up, and for the navigation that follows them, run in a real
// Chrome against a web export:
//
//   PLAYWRIGHT=<playwright package> node e2e/signin.e2e.cjs <web export directory> [scenario ...]
//   E2E_MOCK_EXPORT=<mock-auth export directory>   also runs the verification-code scenario (see below)
//   SHELL_E2E=desktop|phone                        runs one layout only
//
// What this guards: signing in (or up) must always end on Home. It used to fail for the FIRST sign-in in a process that
// started with nothing stored: the root navigator's `key` contained a "phase" derived from the live signed-in state, so
// the sign-in itself remounted the navigator, and the screen's own `navigation.replace("InitialScreen")` was overwritten
// by the remounted navigator. The person stayed on Sign In, signed in, with an emptied form. Every scenario below that
// starts from "fresh" storage reproduces that situation.
//
// The app must be built with EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:9; this script plays that server (nothing else is
// contacted: every other host is blocked) and every credential and token here is made up. Metro caches the inlined
// EXPO_PUBLIC_ values, so give the export its own cache (a private TEMP directory) or build with --clear.
//
// The verification-code scenario needs the app built with EXPO_PUBLIC_USE_MOCK_AUTH=true: the real backend has no
// email-verification endpoint (authService.verifyEmail), so only the mock mode can complete that flow.
const { startServer, launch } = require("./support.cjs");

const API = "http://127.0.0.1:9";
const RETURNING = { language: "en", onboarding_completed: "true" }; // what any later launch has already stored
const PASSWORD = "correct horse battery";
const MOCK_CODE = "123456"; // the mock-auth verification code (authService.ts)
const AUTH_ROUTE = /\/(signin|signup|verify-email|forgot-password)\/?$/i;

const userFor = (email) => ({ id: `id-${email}`, email, name: email.split("@")[0], isEmailVerified: true, emailVerified: true, hasAccess: false });
const tokenFor = (email) => `token.for.${email}`;
const emailOf = (token) => ((token || "").startsWith("token.for.") ? token.slice("token.for.".length) : null);

/** A fresh browser profile (nothing stored) or a returning one (`seed` put into localStorage once, before the app starts). */
async function openApp(browser, server, { shell, seed = {} }) {
  const phone = shell === "phone";
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 }, hasTouch: phone, isMobile: phone });
  if (Object.keys(seed).length) {
    await context.addInitScript((entries) => {
      if (!sessionStorage.getItem("__seeded")) {
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
        sessionStorage.setItem("__seeded", "1");
      }
    }, seed);
  }
  // login / register: "ok" answers as the real server does, "invalid" is a 401, "offline" is a failed request;
  // register "verify" answers that the email must be verified first.
  const api = { requests: [], login: "ok", register: "ok" };
  const origin = new URL(server.url).origin;
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.protocol === "data:" || url.protocol === "blob:" || url.origin === origin) return route.continue();
    if (url.origin !== API) return route.abort(); // nothing outside this script's two servers is ever contacted
    const reply = (status, body) => route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") return reply(204, {});
    const apiPath = url.pathname.replace(/^\/api\/v1/, "");
    const token = (request.headers().authorization || "").replace(/^Bearer /, "") || null;
    api.requests.push({ at: Date.now(), method: request.method(), path: apiPath, token });
    let body = {};
    try { body = JSON.parse(request.postData() || "{}"); } catch { /* not JSON */ }
    if (apiPath === "/auth/login") {
      if (api.login === "offline") return route.abort("failed");
      if (api.login === "invalid") return reply(401, { error: { message: "Invalid email or password" } });
      return reply(200, { user: userFor(body.email), accessToken: tokenFor(body.email) });
    }
    if (apiPath === "/auth/register") {
      if (api.register === "verify") return reply(200, { status: "needs_verification", email: body.email });
      return reply(200, { user: userFor(body.email), accessToken: tokenFor(body.email) });
    }
    if (apiPath === "/auth/me") return reply(200, { user: userFor(emailOf(token) || "unknown@example.test") });
    if (apiPath.startsWith("/report-sync/changes")) return reply(200, { changes: [], nextCursor: "0", hasMore: false });
    if (apiPath.startsWith("/entitlements")) return reply(200, { hasAccess: false });
    return reply(404, { error: { message: "Not found" } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
  const watch = { pageErrors: [] };
  page.on("pageerror", (error) => watch.pageErrors.push(`${error.name}: ${error.message}`));
  await page.goto(server.url);
  await page.waitForTimeout(4000);
  return { page, context, api, watch, shell };
}

const text = (page) => page.evaluate(() => document.body.innerText);
const pathOf = (page) => new URL(page.url()).pathname;
const session = (page) => page.evaluate(() => { try { return JSON.parse(localStorage.getItem("auth_state") || "null"); } catch { return null; } });
const passwordShown = async (page) => (await page.locator("input[type=password]:visible").count()) > 0;
const emailBox = (page) => page.locator('input[placeholder="you@example.com"]:visible').last();
const passwordBox = (page) => page.locator("input[type=password]:visible").last();

/** Clicks an element whose own text matches, that is on screen and is what a click at its centre would actually hit. */
async function click(page, pattern, { pick = "last" } = {}) {
  const all = page.getByText(pattern);
  await all.first().waitFor({ state: "attached", timeout: 15000 });
  const count = await all.count();
  const order = Array.from({ length: count }, (_, i) => (pick === "first" ? i : count - 1 - i));
  for (const index of order) {
    const item = all.nth(index);
    const reachable = await item.evaluate((element) => {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) return false;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return Boolean(hit) && (element.contains(hit) || hit.contains(element));
    }).catch(() => false);
    if (reachable) { await item.click(); await page.waitForTimeout(500); return true; }
  }
  return false;
}

/**
 * Opens the Sign In form the way a person does: the Sign In control on Home (the header on desktop; on a phone the tab,
 * then the Account screen's own button). Works from Home signed out, whatever tab it is on.
 */
async function openSignIn(page, shell) {
  for (let step = 0; step < 3 && !(await passwordShown(page)); step++) {
    const pick = shell === "phone" && step > 0 ? "first" : "last";
    if (!(await click(page, /^\s*Sign In\s*$/, { pick }))) break;
    await page.waitForTimeout(1200);
  }
  if (!(await passwordShown(page))) throw new Error("could not open the Sign In form: " + (await text(page)).replace(/\s+/g, " ").slice(0, 100));
}

/** Submits whichever form is open: the Enter key in the password box, or the form's own button (the text below it). */
async function submit(page, via, label) {
  if (via === "enter") { await passwordBox(page).press("Enter"); return; }
  const box = await passwordBox(page).boundingBox();
  const candidates = page.getByText(label);
  let best = null;
  for (let i = 0; i < (await candidates.count()); i++) {
    const at = await candidates.nth(i).boundingBox();
    if (at && at.y > box.y + box.height && (!best || at.y < best.at.y)) best = { i, at };
  }
  if (!best) throw new Error(`the form's "${label}" button was not found`);
  await candidates.nth(best.i).click();
}

async function signInAs(page, email, via = "enter") {
  await emailBox(page).fill(email);
  await passwordBox(page).fill(PASSWORD);
  await submit(page, via, /^\s*Sign in\s*$/);
}

async function signUpAs(page, shell, { name, email }, via = "enter") {
  await openSignIn(page, shell);
  if (!(await click(page, /^\s*Create account\s*$/))) throw new Error("no Create account control");
  await page.waitForTimeout(1200);
  await page.locator('input[placeholder="Your name"]:visible').last().fill(name);
  await emailBox(page).fill(email);
  await page.locator('input[placeholder="At least 8 characters"]:visible').last().fill(PASSWORD);
  await submit(page, via, /^\s*Sign up and verify\s*$/);
}

/** Home, signed in: no auth form on screen, not on an auth address, and a session stored. */
const atSignedInHome = async (page) => !(await passwordShown(page)) && !AUTH_ROUTE.test(pathOf(page)) && Boolean(await session(page));

async function reachesHome(page, ms = 9000) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await atSignedInHome(page)) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

async function describe(page) {
  const stored = await session(page);
  return `address ${pathOf(page)}, ${(await passwordShown(page)) ? "an auth form is still showing" : "no auth form"}, session ${stored ? "stored for " + (stored.user && stored.user.email) : "not stored"}`;
}

/** Common ending for "must end on Home": the session is stored for `email`, and the server saw exactly one login. */
async function expectHome(app, problems, label, email, { logins = 1 } = {}) {
  const { page, api } = app;
  if (!(await reachesHome(page))) { problems.push(`${label}: did not reach Home (${await describe(page)})`); return false; }
  const stored = await session(page);
  if (!stored || stored.accessToken !== tokenFor(email) && !String(stored.accessToken).startsWith("mock_token_")) problems.push(`${label}: the stored session is not ${email}'s`);
  const made = api.requests.filter((r) => r.path === "/auth/login").length;
  if (logins !== null && made !== logins) problems.push(`${label}: expected ${logins} login request(s), the server saw ${made}`);
  return true;
}

function finish(app, problems) {
  if (app.watch.pageErrors.length) problems.push(`the page raised an error: ${app.watch.pageErrors[0].slice(0, 160)}`);
}

async function signOut(page) {
  const pattern = /^\s*(Sign Out|Logout)\s*$/;
  if (!(await click(page, pattern))) {
    if (await click(page, /^\s*Profile\s*$/)) await page.waitForTimeout(1200);
    if (!(await click(page, pattern))) throw new Error("no Sign Out control on screen");
  }
  await page.waitForTimeout(2500);
}

/** The app's own i18n instance, reached through the bundle's module table, because Sign In has no language picker. */
async function switchLanguage(page, code) {
  const switched = await page.evaluate(async (language) => {
    for (let id = 0; id < 5000; id++) {
      let exported;
      try { exported = __r(id); } catch { continue; }
      const i18n = exported && (exported.default || exported);
      if (i18n && typeof i18n === "object" && typeof i18n.changeLanguage === "function" && typeof i18n.t === "function" && typeof i18n.language === "string") {
        await i18n.changeLanguage(language);
        // what applyDirection (utils/rtl.ts) does on the web
        document.documentElement.dir = ["ar", "fa", "ur", "he"].includes(language) ? "rtl" : "ltr";
        document.documentElement.lang = language;
        return true;
      }
    }
    return false;
  }, code);
  if (!switched) throw new Error("could not reach the app's i18n instance");
  await page.waitForTimeout(1000);
}

const scenarios = {
  // Fresh storage is the case that used to fail: the person is signed in but left on the Sign In screen.
  async freshSignInWithEnter({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      await openSignIn(app.page, shell);
      await signInAs(app.page, "first@example.test", "enter");
      await expectHome(app, problems, "after signing in with Enter", "first@example.test");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  async freshSignInWithButton({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      await openSignIn(app.page, shell);
      await signInAs(app.page, "first@example.test", "button");
      await expectHome(app, problems, "after signing in with the button", "first@example.test");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  async returningUserSignsIn({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell, seed: RETURNING });
    try {
      await openSignIn(app.page, shell);
      await signInAs(app.page, "returning@example.test", "button");
      await expectHome(app, problems, "returning user after signing in", "returning@example.test");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  // A session that is already stored (the app was closed while signed in) must open on Home, with no auth screen first,
  // and must record that setup is done, so signing out later does not send the person back through first-run setup.
  async restoredSessionOpensHome({ browser, server, shell }, problems) {
    const email = "restored@example.test";
    const app = await openApp(browser, server, { shell, seed: { auth_state: JSON.stringify({ user: userFor(email), accessToken: tokenFor(email) }) } });
    try {
      if (!(await atSignedInHome(app.page))) problems.push(`a stored session did not open Home (${await describe(app.page)})`);
      if (!app.api.requests.some((r) => r.path === "/auth/me" && r.token === tokenFor(email))) problems.push("the stored session was not checked with the server");
      if (app.api.requests.some((r) => r.path === "/auth/login")) problems.push("restoring a session signed in again");
      const marked = await app.page.evaluate(() => localStorage.getItem("onboarding_completed"));
      if (marked !== "true") problems.push(`restoring a session did not record that setup is done (stored: ${marked})`);
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  // Signing up that signs the person straight in goes through the same navigation as signing in.
  async signUpSignsInImmediately({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      await signUpAs(app.page, shell, { name: "New Person", email: "new@example.test" }, "enter");
      if (!(await reachesHome(app.page))) problems.push(`after signing up: did not reach Home (${await describe(app.page)})`);
      const stored = await session(app.page);
      if (stored && stored.accessToken !== tokenFor("new@example.test")) problems.push("the stored session is not the new account's");
      if (app.api.requests.filter((r) => r.path === "/auth/register").length !== 1) problems.push("expected exactly one register request");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  // The backend says the email must be verified first: the person is taken to the code screen and no session is stored.
  async signUpAsksForVerification({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      app.api.register = "verify";
      await signUpAs(app.page, shell, { name: "Needs Code", email: "code@example.test" }, "button");
      await app.page.waitForTimeout(2500);
      const body = await text(app.page);
      if (!/Enter the code sent to code@example\.test/.test(body)) problems.push(`the verification screen is not showing (${await describe(app.page)})`);
      if (await session(app.page)) problems.push("a session was stored before the email was verified");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  async wrongPasswordThenCorrect({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      app.api.login = "invalid";
      await openSignIn(app.page, shell);
      await signInAs(app.page, "first@example.test", "enter");
      await app.page.waitForTimeout(2500);
      if (!(await passwordShown(app.page))) problems.push("left the Sign In form after the server refused the credentials");
      if (!/Invalid email or password/.test(await text(app.page))) problems.push("no \"Invalid email or password\" message");
      if (await session(app.page)) problems.push("a session was stored for refused credentials");
      if ((await emailBox(app.page).inputValue()) !== "first@example.test") problems.push("the typed email was lost after the error");
      // the person corrects it: the same form signs in and arrives on Home
      app.api.login = "ok";
      await passwordBox(app.page).fill(PASSWORD);
      await submit(app.page, "button", /^\s*Sign in\s*$/);
      await expectHome(app, problems, "retrying after the error", "first@example.test", { logins: 2 });
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  async networkFailureThenRetry({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      app.api.login = "offline";
      await openSignIn(app.page, shell);
      await signInAs(app.page, "first@example.test", "button");
      await app.page.waitForTimeout(2500);
      if (!(await passwordShown(app.page))) problems.push("left the Sign In form after a network failure");
      if (!/Unable to connect/.test(await text(app.page))) problems.push("no \"Unable to connect\" message after a network failure");
      if (await session(app.page)) problems.push("a session was stored although the request failed");
      app.api.login = "ok";
      await submit(app.page, "enter");
      await expectHome(app, problems, "retrying once the network is back", "first@example.test", { logins: 2 });
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  // Sign in, sign out, then another account signs in: still lands on Home and nothing of the first account is used.
  async signOutThenAnotherAccountSignsIn({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      await openSignIn(app.page, shell);
      await signInAs(app.page, "first@example.test", "button");
      if (!(await expectHome(app, problems, "first account", "first@example.test"))) return;
      await signOut(app.page);
      if (await session(app.page)) problems.push("the session was still stored after signing out");
      const afterSignOut = app.api.requests.length;
      await openSignIn(app.page, shell);
      await signInAs(app.page, "second@example.test", "enter");
      if (!(await reachesHome(app.page))) { problems.push(`second account did not reach Home (${await describe(app.page)})`); return; }
      const stored = await session(app.page);
      if (!stored || stored.user.email !== "second@example.test" || stored.accessToken !== tokenFor("second@example.test")) problems.push("the stored session is not the second account's");
      if (app.api.requests.slice(afterSignOut).some((r) => r.token === tokenFor("first@example.test"))) problems.push("the first account's token was used after signing in as the second");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  // Sign In has no language picker, so the switch is made on the app's own i18n instance while the form is open: same
  // direction (translations swap in place), then the opposite direction (the root navigator is remounted by design).
  async languageSwitchWhileOnSignIn({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      await openSignIn(app.page, shell);
      await emailBox(app.page).fill("typed@example.test");
      // A DOM mark on the password box tells whether the screen was rebuilt: a remount replaces the element.
      const mark = () => app.page.evaluate(() => { const box = document.querySelector("input[type=password]"); if (box) box.setAttribute("data-e2e-mark", "1"); return Boolean(box); });
      const survives = () => app.page.evaluate(() => document.querySelector("input[type=password][data-e2e-mark]") !== null);
      await mark();
      const before = await text(app.page);
      await switchLanguage(app.page, "es");
      if (!(await passwordShown(app.page))) problems.push("left the Sign In form after switching to Spanish");
      if ((await text(app.page)) === before) problems.push("the screen did not change language");
      if ((await emailBox(app.page).inputValue()) !== "typed@example.test") problems.push("the typed email was lost by a same-direction language switch");
      if (!(await survives())) problems.push("a same-direction switch (English to Spanish) rebuilt the navigator; only a direction change should");
      await switchLanguage(app.page, "he");
      await app.page.waitForTimeout(1200);
      if (!(await passwordShown(app.page))) problems.push(`left the Sign In form after the right-to-left switch (${await describe(app.page)})`);
      if (await survives()) problems.push("switching to a right-to-left language did not rebuild the navigator, which the direction change is meant to do");
      if (AUTH_ROUTE.test(pathOf(app.page)) === false && (await passwordShown(app.page))) problems.push("the address no longer says Sign In");
      // signing in after both switches still ends on Home
      await emailBox(app.page).fill("typed@example.test");
      await passwordBox(app.page).fill(PASSWORD);
      await passwordBox(app.page).press("Enter");
      await expectHome(app, problems, "signing in after the language switches", "typed@example.test");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  // Back after signing in must not bring the Sign In screen back, and neither must going forward again.
  async backAfterSignInDoesNotReturnToSignIn({ browser, server, shell }, problems) {
    const app = await openApp(browser, server, { shell });
    try {
      await openSignIn(app.page, shell);
      await signInAs(app.page, "first@example.test", "button");
      if (!(await expectHome(app, problems, "before pressing Back", "first@example.test"))) return;
      await app.page.goBack().catch(() => {});
      await app.page.waitForTimeout(2000);
      if ((await passwordShown(app.page)) || /\/signin\/?$/i.test(pathOf(app.page))) problems.push(`Back returned to Sign In (${await describe(app.page)})`);
      await app.page.goForward().catch(() => {});
      await app.page.waitForTimeout(2000);
      if ((await passwordShown(app.page)) || /\/signin\/?$/i.test(pathOf(app.page))) problems.push(`Forward returned to Sign In (${await describe(app.page)})`);
      if (!(await session(app.page))) problems.push("the session was lost by navigating Back and Forward");
      finish(app, problems);
    } finally { await app.context.close(); }
  },

  // Needs the mock-auth export (E2E_MOCK_EXPORT): sign up, enter the verification code, and arrive on Home.
  async verificationCodeSignsIn({ browser, mock, shell }, problems) {
    if (!mock) { problems.skipped = "E2E_MOCK_EXPORT is not set"; return; }
    const app = await openApp(browser, mock, { shell });
    try {
      await signUpAs(app.page, shell, { name: "Verified Person", email: "verified@example.test" }, "button");
      await app.page.waitForTimeout(2500);
      if (!/Enter the code sent to verified@example\.test/.test(await text(app.page))) { problems.push(`the verification screen is not showing (${await describe(app.page)})`); return; }
      await app.page.locator("input:visible").last().fill(MOCK_CODE);
      await app.page.locator("input:visible").last().press("Enter");
      if (!(await reachesHome(app.page))) problems.push(`after verifying: did not reach Home (${await describe(app.page)})`);
      finish(app, problems);
    } finally { await app.context.close(); }
  },
};

(async () => {
  const [build, ...wanted] = process.argv.slice(2);
  if (!build) { console.error("usage: node e2e/signin.e2e.cjs <web export directory> [scenario ...]   (E2E_MOCK_EXPORT, SHELL_E2E)"); process.exit(2); }
  const server = await startServer(build, Number(process.env.PORT_E2E || 4793));
  const mock = process.env.E2E_MOCK_EXPORT ? await startServer(process.env.E2E_MOCK_EXPORT, Number(process.env.PORT_E2E || 4793) + 1) : null;
  const browser = await launch();
  let ran = 0, failed = 0, skipped = 0;
  const shells = ["desktop", "phone"].filter((shell) => !process.env.SHELL_E2E || process.env.SHELL_E2E === shell);
  for (const shell of shells) {
    for (const [name, scenario] of Object.entries(scenarios)) {
      if (wanted.length && !wanted.includes(name)) continue;
      const problems = [];
      try { await scenario({ browser, server, mock, shell }, problems); }
      catch (error) { problems.push(`could not finish: ${String(error.message).split(/\r?\n/)[0].slice(0, 300)}`); }
      if (problems.skipped) { skipped++; console.log(`skip  ${shell}  ${name}  (${problems.skipped})`); continue; }
      ran++; if (problems.length) failed++;
      console.log(`${problems.length ? "FAIL" : "pass"}  ${shell}  ${name}`);
      for (const problem of problems.slice(0, 8)) console.log(`      - ${problem}`);
    }
  }
  await browser.close(); server.close(); if (mock) mock.close();
  console.log(`${ran - failed} passed, ${failed} failed${skipped ? `, ${skipped} skipped` : ""}`);
  process.exit(failed ? 1 : 0);
})();
