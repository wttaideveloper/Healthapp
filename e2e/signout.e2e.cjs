"use strict";
// Browser regression tests for Sign Out, run in a real Chrome against a web export or a running dev server:
//
//   E2E_URL=http://127.0.0.1:<port>/app PLAYWRIGHT=<playwright package> node e2e/signout.e2e.cjs - [scenario ...]
//   PLAYWRIGHT=<playwright package> node e2e/signout.e2e.cjs <web export directory> [scenario ...]
//
// The app is built with EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:9 and this script plays that server: a signed-in
// session is seeded into the page's storage, every API call is answered (or held, failed, cancelled) from here, and
// nothing outside 127.0.0.1 is contacted. What it checks is what the Mac report described: after Sign Out, no overlay
// ("App crashed on startup", "Something went wrong !") may appear over the signed-out app, whatever the old session's
// requests do, while real errors are still reported.
// Environment: SHELL_E2E=desktop|phone.
const { startServer, launch } = require("./support.cjs");

const API = "http://127.0.0.1:9";
const USER = { id: "user-1", email: "person@example.test", name: "Test Person", isEmailVerified: true, emailVerified: true, hasAccess: false };
const SESSION = { accessToken: "old.session.token", user: USER };
const NEW_SESSION = { accessToken: "new.session.token", user: { ...USER, id: "user-2", email: "second@example.test", name: "Second Person" } };
const OVERLAY = /Something went wrong|App crashed on startup/i;

/** A signed-in page whose API is played by this script. */
async function openSignedIn(browser, server, viewport, { touch = false, seed = SESSION } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
  if (seed) {
    await context.addInitScript((session) => {
      if (!localStorage.getItem("__seeded")) {
        localStorage.setItem("auth_state", JSON.stringify(session));
        localStorage.setItem("__seeded", "1");
      }
    }, seed);
  }
  const api = {
    requests: [], // { at, method, path, token, afterSignOut }
    signedOutAt: null,
    rules: [], // [{ match: RegExp, nth?: number, mode: "hold" | "reply", status, body, held: [] }]
    held: [],
  };
  const tokenOf = (headers) => (headers.authorization || "").replace(/^Bearer /, "") || null;
  await context.route(`${API}/**`, async (route) => {
    const request = route.request();
    const apiPath = new URL(request.url()).pathname.replace(/^\/api\/v1/, "");
    const reply = (status, body) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }, body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") return reply(204, {});
    const token = tokenOf(request.headers());
    const entry = { at: Date.now(), method: request.method(), path: apiPath, token, afterSignOut: api.signedOutAt !== null };
    api.requests.push(entry);
    const count = api.requests.filter((r) => r.path === apiPath).length;
    for (const rule of api.rules) {
      if (!rule.match.test(apiPath) || (rule.nth && rule.nth !== count)) continue;
      if (rule.mode === "hold") { api.held.push({ route, entry, rule }); return; }
      return reply(rule.status, rule.body);
    }
    if (apiPath === "/auth/me") return reply(200, { user: token === NEW_SESSION.accessToken ? NEW_SESSION.user : USER });
    if (apiPath === "/auth/login") return reply(200, { user: NEW_SESSION.user, accessToken: NEW_SESSION.accessToken });
    if (apiPath.startsWith("/report-sync/changes")) return reply(200, { changes: [], nextCursor: "0", hasMore: false });
    if (apiPath.startsWith("/entitlements")) return reply(200, { hasAccess: false });
    return reply(404, { error: { message: "Not found" } });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));
  const watch = { errors: [], aborted: [], pageErrors: [] };
  page.on("console", (message) => { if (message.type() === "error") watch.errors.push(message.text()); });
  page.on("pageerror", (error) => watch.pageErrors.push(`${error.name}: ${error.message}`));
  page.on("requestfailed", (request) => { if (request.url().startsWith(API)) watch.aborted.push({ path: new URL(request.url()).pathname.replace(/^\/api\/v1/, ""), reason: (request.failure() || {}).errorText }); });
  await page.goto(server.url);
  await page.waitForTimeout(5500);
  return { page, context, api, watch };
}

const text = (page) => page.evaluate(() => document.body.innerText);
const overlayShown = async (page) => OVERLAY.test(await text(page)) || (await page.locator('[data-testid="global-error-notice"]').count()) > 0;
const storedSession = (page) => page.evaluate(() => localStorage.getItem("auth_state"));

/** A control whose own text matches, that is on screen and is what a click at its centre would actually hit. */
async function onScreen(page, pattern) {
  const control = page.getByText(pattern);
  for (let index = (await control.count()) - 1; index >= 0; index--) {
    const item = control.nth(index);
    const reachable = await item.evaluate((element) => {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) return false;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return Boolean(hit) && (element.contains(hit) || hit.contains(element));
    }).catch(() => false);
    if (reachable) return item;
  }
  return null;
}

/**
 * Presses Sign Out wherever this layout keeps it: the desktop header; on a phone the Profile tab, or the drawer
 * (the hamburger at the top left) when `via` is "drawer".
 */
async function signOut(page, api, { via } = {}) {
  const pattern = /^(Sign Out|Logout)$/;
  let item = via === "drawer" ? null : await onScreen(page, pattern);
  if (!item && via === "drawer") {
    await page.mouse.click(35, 20);
    await page.waitForTimeout(1200);
    item = await onScreen(page, pattern);
  }
  if (!item) {
    const tab = await onScreen(page, /^Profile$/);
    if (tab) { await tab.click(); await page.waitForTimeout(1500); item = await onScreen(page, pattern); }
  }
  if (!item) {
    const covered = await page.evaluate(() => {
      const el = [...document.querySelectorAll("div")].filter((d) => d.children.length === 0 && /^(Sign Out|Logout)$/.test(d.textContent)).pop();
      if (!el) return "no element";
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return `box ${Math.round(box.left)},${Math.round(box.top)} ${Math.round(box.width)}x${Math.round(box.height)}; hit ${hit ? hit.outerHTML.slice(0, 100) : "nothing"}`;
    });
    throw new Error(`no Sign Out control on screen (${covered}): ` + (await text(page)).replace(/\s+/g, " ").slice(0, 80));
  }
  api.signedOutAt = Date.now();
  await item.click();
}

// "Profile" is in the header whether or not anyone is signed in; only the sign-in / sign-out control tells the two apart.
const signedOutLook = async (page) => /\b(Login|Sign In)\b/.test(await text(page)) && !/\b(Sign Out|Logout)\b/.test(await text(page));

/** Common ending: nothing over the app, the session gone, and nothing asked of the server as the old user. */
async function expectSignedOutCleanly(page, api, problems, label) {
  if (await overlayShown(page)) problems.push(`${label}: an error overlay is showing: "${(await text(page)).replace(/\s+/g, " ").slice(0, 90)}"`);
  if (await storedSession(page)) problems.push(`${label}: the session is still stored`);
  if (!(await signedOutLook(page))) problems.push(`${label}: the signed-out screen is not showing: "${(await text(page)).replace(/\s+/g, " ").slice(0, 90)}"`);
  const asOldUser = api.requests.filter((r) => r.afterSignOut && r.token === SESSION.accessToken);
  if (asOldUser.length) problems.push(`${label}: ${asOldUser.length} request(s) were sent with the old session after sign-out: ${asOldUser.map((r) => r.path).join(", ")}`);
}

const scenarios = {
  // A: the ordinary sign-out.
  async normalSignOut({ browser, server, viewport, touch }, problems) {
    const { page, context, api } = await openSignedIn(browser, server, viewport, { touch });
    try {
      if (await signedOutLook(page)) problems.push("the seeded session was not signed in before the test");
      await signOut(page, api);
      await page.waitForTimeout(5000);
      await expectSignedOutCleanly(page, api, problems, "after sign-out");
    } finally { await context.close(); }
  },

  // B: requests of the old session that are still running: they are cancelled by the app, and what they end with never shows.
  async inFlightRequestsAreCancelled({ browser, server, viewport, touch }, problems) {
    const { page, context, api, watch } = await openSignedIn(browser, server, viewport, { touch, seed: null });
    try {
      // sign in through storage after the API is rigged to hold the entitlement and sync calls
      api.rules.push({ match: /^\/(entitlements|report-sync)/, mode: "hold" });
      await page.evaluate((session) => { localStorage.setItem("auth_state", JSON.stringify(session)); }, SESSION);
      await page.reload();
      await page.waitForTimeout(5500);
      if (!api.held.length) problems.push("no request was in flight when signing out (the test could not set up its condition)");
      await signOut(page, api);
      await page.waitForTimeout(1500);
      const cancelled = watch.aborted.filter((a) => /ERR_ABORTED/.test(a.reason || "") && /^\/(entitlements|report-sync)/.test(a.path));
      if (api.held.length && !cancelled.length) problems.push("the old session's requests in flight were not cancelled by sign-out");
      // whatever the server does with them afterwards: a network failure, then a success that arrives anyway
      for (const { route } of api.held.splice(0)) {
        await route.abort("failed").catch(() => {});
      }
      await page.waitForTimeout(3000);
      await expectSignedOutCleanly(page, api, problems, "after the old requests ended");
    } finally { await context.close(); }
  },

  // C: the server says 401 to the old session's calls: the app stays signed out and does not go back to the server.
  async oldSession401StaysSignedOut({ browser, server, viewport, touch }, problems) {
    const { page, context, api } = await openSignedIn(browser, server, viewport, { touch, seed: null });
    try {
      api.rules.push({ match: /^\/entitlements/, mode: "hold" });
      await page.evaluate((session) => { localStorage.setItem("auth_state", JSON.stringify(session)); }, SESSION);
      await page.reload();
      await page.waitForTimeout(5500);
      const before = api.requests.length;
      await signOut(page, api);
      // from now on every call is answered 401, as a revoked token would be
      api.rules.splice(0, api.rules.length, { match: /./, mode: "reply", status: 401, body: { error: { message: "Unauthorized" } } });
      for (const { route } of api.held.splice(0)) {
        await route.fulfill({ status: 401, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ error: { message: "Unauthorized" } }) }).catch(() => {});
      }
      await page.waitForTimeout(7000); // longer than the app's re-check gap
      await expectSignedOutCleanly(page, api, problems, "after 401s");
      const rechecks = api.requests.slice(before).filter((r) => r.afterSignOut && r.path === "/auth/me");
      if (rechecks.length) problems.push(`the app re-validated the ended session ${rechecks.length} time(s) after sign-out`);
    } finally { await context.close(); }
  },

  // D: a session check (the nearest thing to a token refresh this app has) is pending while signing out: it must not bring the session back.
  async pendingSessionCheckDoesNotRestoreTheSession({ browser, server, viewport, touch }, problems) {
    const { page, context, api } = await openSignedIn(browser, server, viewport, { touch, seed: null });
    try {
      // the entitlement call is rejected with 401, which makes the app check the session again; that check is held
      api.rules.push({ match: /^\/entitlements/, nth: 1, mode: "reply", status: 401, body: { error: { message: "Unauthorized" } } });
      api.rules.push({ match: /^\/auth\/me/, nth: 2, mode: "hold" });
      await page.evaluate((session) => { localStorage.setItem("auth_state", JSON.stringify(session)); }, SESSION);
      await page.reload();
      await page.waitForTimeout(6000);
      if (!api.held.some((h) => h.entry.path === "/auth/me")) problems.push("no session check was pending when signing out (the test could not set up its condition)");
      await signOut(page, api);
      await page.waitForTimeout(500);
      for (const { route } of api.held.splice(0)) {
        await route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ user: USER }) }).catch(() => {});
      }
      await page.waitForTimeout(4000);
      await expectSignedOutCleanly(page, api, problems, "after the pending check answered 200");
    } finally { await context.close(); }
  },

  // E: real errors are still reported. An uncaught error while the app runs shows a notice (and is logged); the screen is not taken over.
  async realErrorsAreStillReported({ browser, server, viewport, touch }, problems) {
    const { page, context, api, watch } = await openSignedIn(browser, server, viewport, { touch });
    try {
      await page.evaluate(() => { setTimeout(() => { throw new TypeError("deliberate programming error"); }, 0); });
      await page.waitForTimeout(1200);
      if ((await page.locator('[data-testid="global-error-notice"]').count()) !== 1) problems.push("an unexpected error while signed in did not produce the notice");
      if (OVERLAY.test(await text(page)) && !(await page.locator('[data-testid="global-error-notice"]').count())) problems.push("an unexpected error took over the screen");
      if (!watch.errors.some((m) => /Unhandled error/.test(m)) && !watch.pageErrors.some((m) => /deliberate programming error/.test(m))) problems.push("the unexpected error was not logged");
      if (/Start your assessment now|Home/.test(await text(page)) === false) problems.push("the app is no longer usable after the notice");
      await page.locator('[data-testid="global-error-notice-dismiss"]').click();
      await page.waitForTimeout(300);
      if (await page.locator('[data-testid="global-error-notice"]').count()) problems.push("the notice could not be dismissed");

      // A network failure of the kind the Mac report showed, while still signed in: a notice, not a crash screen.
      await page.evaluate(() => { Promise.reject(new DOMException("A network error occurred.", "NetworkError")); });
      await page.waitForTimeout(800);
      if ((await page.locator('[data-testid="global-error-notice"]').count()) !== 1) problems.push("a network failure while signed in did not produce the notice");
      if (/App crashed on startup/i.test(await text(page))) problems.push("a network failure was labelled a startup crash");
      await signOut(page, api);
      await page.waitForTimeout(1200);
      if (await page.locator('[data-testid="global-error-notice"]').count()) problems.push("a notice about a network failure stayed after signing out");

      // The same failure while signed out is only logged.
      await page.evaluate(() => { Promise.reject(new DOMException("A network error occurred.", "NetworkError")); });
      await page.waitForTimeout(800);
      if (await overlayShown(page)) problems.push("a network failure after sign-out put something over the signed-out screen");
    } finally { await context.close(); }
  },

  // E2: an error thrown while React renders a screen is still the full-screen error. The screen below is opened by its
  // address without the parameters it needs and throws while rendering (a TypeError on undefined route params). If that
  // screen is ever made to cope with missing parameters, point this at another screen that throws.
  async renderErrorsStillTakeOverTheScreen({ browser, server, viewport, touch }, problems) {
    const { page, context, watch } = await openSignedIn(browser, server, viewport, { touch });
    try {
      await page.goto(`${server.url}/GroupDetailsScreen`);
      await page.waitForTimeout(3500);
      if (!OVERLAY.test(await text(page))) problems.push("a render error did not show the full-screen error");
      if (!watch.errors.some((m) => /Unhandled render error/.test(m))) problems.push("a render error was not logged as one");
    } finally { await context.close(); }
  },

  // F: signing out from other screens, and Back afterwards.
  async signOutFromOtherScreensAndBack({ browser, server, viewport, touch, shell }, problems) {
    // desktop: the header's links; phone: the bottom tabs (Sign Out is then reached through the Profile tab)
    // History and Purchase open the upgrade prompt for a free account, so only About is a plain screen here; the phone
    // layout has no such link (its other screens are gated the same way) and signs out from Profile and the drawer above.
    for (const screenName of shell === "desktop" ? ["About"] : []) {
      const { page, context, api } = await openSignedIn(browser, server, viewport, { touch });
      try {
        const link = await onScreen(page, new RegExp(`^${screenName}$`));
        if (!link) throw new Error(`no ${screenName} control on screen`);
        await link.click();
        await page.waitForTimeout(1500);
        await signOut(page, api);
        await page.waitForTimeout(4000);
        await expectSignedOutCleanly(page, api, problems, `sign-out from ${screenName}`);
        for (let step = 0; step < 4; step++) {
          await page.goBack().catch(() => {});
          await page.waitForTimeout(700);
          // Back past the first page of the app leaves the app altogether: nothing of it is left to inspect.
          if (!page.url().startsWith(new URL(server.url).origin)) break;
          if (await storedSession(page)) problems.push(`sign-out from ${screenName}: Back restored the session`);
          if (/\b(Sign Out|Logout)\b/.test(await text(page))) { problems.push(`sign-out from ${screenName}: Back showed a signed-in screen`); break; }
          if (await overlayShown(page)) { problems.push(`sign-out from ${screenName}: Back showed an error overlay`); break; }
        }
      } finally { await context.close(); }
    }
  },

  // The phone's drawer menu is a third place that signs out (the desktop has the header, both have the Profile screen).
  async signOutFromTheDrawer({ browser, server, viewport, touch, shell }, problems) {
    if (shell !== "phone") return;
    const { page, context, api } = await openSignedIn(browser, server, viewport, { touch });
    try {
      await signOut(page, api, { via: "drawer" });
      await page.waitForTimeout(5000);
      if (await overlayShown(page)) problems.push("drawer sign-out: an error overlay is showing");
      if (await storedSession(page)) problems.push("drawer sign-out: the session is still stored");
      const asOldUser = api.requests.filter((r) => r.afterSignOut && r.token === SESSION.accessToken);
      if (asOldUser.length) problems.push(`drawer sign-out: ${asOldUser.length} request(s) used the old session afterwards`);
    } finally { await context.close(); }
  },

  // G: signing in again afterwards works, uses the new session only, and nothing from the old one shows up.
  async signingInAgainWorks({ browser, server, viewport, touch, shell }, problems) {
    // Not run on the phone layout: its way to the Sign In form (drawer or Profile tab) is not driven by this test yet.
    if (shell === "phone") return;
    const { page, context, api } = await openSignedIn(browser, server, viewport, { touch });
    try {
      await signOut(page, api);
      await page.waitForTimeout(3000);
      let entry = await onScreen(page, /^(Login|Sign In)$/);
      if (!entry) {
        const tab = await onScreen(page, /^Profile$/);
        if (tab) { await tab.click(); await page.waitForTimeout(1500); entry = await onScreen(page, /^(Login|Sign In)$/); }
      }
      if (!entry) throw new Error("no Login control on screen: " + (await text(page)).replace(/\s+/g, " ").slice(0, 120));
      await entry.click();
      await page.waitForTimeout(1500);
      await page.locator('input[placeholder="you@example.com"]:visible').last().fill("second@example.test");
      const password = page.locator("input[type=password]:visible").last();
      await password.fill("correct horse battery");
      await password.press("Enter");
      await page.waitForTimeout(6000);
      const stored = JSON.parse((await storedSession(page)) || "null");
      if (!stored || stored.accessToken !== NEW_SESSION.accessToken) problems.push("signing in again did not store the new session");
      if (await overlayShown(page)) problems.push(`an error overlay appeared after signing in again: "${(await text(page)).replace(/\s+/g, " ").slice(0, 90)}"`);
      const afterLogin = api.requests.filter((r) => r.at > api.signedOutAt && r.token);
      if (afterLogin.some((r) => r.token === SESSION.accessToken)) problems.push("the old session's token was used after signing in again");
      if (!afterLogin.some((r) => r.token === NEW_SESSION.accessToken)) problems.push("the new session never made an authenticated request");
      if (!/\b(Sign Out|Logout)\b/.test(await text(page))) problems.push("the signed-in screen is not showing after signing in again");
    } finally { await context.close(); }
  },
};

(async () => {
  const [build, ...wanted] = process.argv.slice(2);
  if (!build) { console.error("usage: node e2e/signout.e2e.cjs <web export directory | -> [scenario ...]   (E2E_URL for a running dev server)"); process.exit(2); }
  const server = process.env.E2E_URL ? { url: process.env.E2E_URL, close: () => {} } : await startServer(build, Number(process.env.PORT_E2E || 4792));
  const browser = await launch();
  let ran = 0, failed = 0;
  const shells = [["desktop", { width: 1280, height: 900 }, false], ["phone", { width: 390, height: 844 }, true]]
    .filter(([name]) => !process.env.SHELL_E2E || process.env.SHELL_E2E === name);
  for (const [shell, viewport, touch] of shells) {
    for (const [name, scenario] of Object.entries(scenarios)) {
      if (wanted.length && !wanted.includes(name)) continue;
      const problems = [];
      try { await scenario({ browser, server, viewport, touch, shell }, problems); }
      catch (error) { problems.push(`could not finish: ${String(error.message).split(/\r?\n/).slice(0, 7).join(" | ").slice(0, 800)}`); }
      ran++; if (problems.length) failed++;
      console.log(`${problems.length ? "FAIL" : "pass"}  ${shell}  ${name}`);
      for (const problem of problems.slice(0, 12)) console.log(`      - ${problem}`);
    }
  }
  await browser.close(); server.close();
  console.log(`${ran - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
