"use strict";

// Opens Stripe Checkout / the Stripe billing portal in the user's default browser.
//
// Why this exists: the app window may only show the app's own origin (see main.cjs
// guardNavigation), so the old approach - the page navigating itself to checkout.stripe.com - was
// blocked, silently, and nothing ever opened. The page now asks the main process instead, through
// one fixed preload bridge (electron/preload.cjs `billing`), and gets a clear success/failure back.
//
// The renderer cannot reach shell.openExternal with an arbitrary URL: the request is reduced to
// { kind, url }, only the app's own page may send it (trust.cjs), and the URL must be a Stripe page
// of exactly that kind (security.cjs getAllowedStripeBillingUrl: https, the exact host, default
// port, no credentials). Anything else is refused.

const { createSenderTrustCheck } = require("./trust.cjs");
const { getAllowedStripeBillingUrl } = require("./security.cjs");

const BILLING_OPEN_CHANNEL = "healthage:billing:open";

/**
 * Pure request handler (no Electron imports of its own) so the rules can be exercised without
 * Electron: returns { ok: true } after handing the URL to `openExternal`, or { ok: false, code }.
 *  - "unsupported": the sender is not the app's own page;
 *  - "invalid-url": not an allowed Stripe URL for that kind;
 *  - "open-failed": the operating system could not open the browser.
 */
async function handleBillingOpenRequest({ isTrusted, request, openExternal, warn = console.warn }) {
  if (!isTrusted) {
    return { ok: false, code: "unsupported" };
  }

  const kind = request && typeof request === "object" ? request.kind : undefined;
  const url = request && typeof request === "object" ? request.url : undefined;
  const allowed = getAllowedStripeBillingUrl(kind, url);
  if (!allowed) {
    // Never log the URL itself: a Checkout URL identifies a payment session.
    warn("[billing] refused a request to open an unexpected URL");
    return { ok: false, code: "invalid-url" };
  }

  try {
    await openExternal(allowed);
    return { ok: true };
  } catch (error) {
    warn("[billing] could not open the browser:", error && error.message);
    return { ok: false, code: "open-failed" };
  }
}

function registerBillingIpc({ getMainWindow, getAppOrigin }) {
  // Required here, not at the top, so handleBillingOpenRequest stays loadable (and testable)
  // outside Electron.
  const { ipcMain, shell } = require("electron");
  const isTrustedSender = createSenderTrustCheck({ getMainWindow, getAppOrigin });

  ipcMain.handle(BILLING_OPEN_CHANNEL, (event, request) =>
    handleBillingOpenRequest({
      isTrusted: isTrustedSender(event),
      request,
      openExternal: (url) => shell.openExternal(url),
    })
  );
}

module.exports = { BILLING_OPEN_CHANNEL, handleBillingOpenRequest, registerBillingIpc };
