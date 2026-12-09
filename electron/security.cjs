"use strict";

// Security policy for the desktop shell, kept in one place and free of Electron imports so it can be
// read (and unit-tested) on its own. main.cjs applies it to the window, the session and the local
// static server.

// ------------------------------------------------------------------------------------------------
// External links
//
// The app only ever needs to open web pages (legal/support/medical-source links, Stripe Checkout and
// the billing portal) and mail links. Anything else (file:, smb:, javascript:, data:, custom
// protocol handlers registered by other programs, ...) is refused: handing an arbitrary URL to the
// operating system can launch other applications.
// ------------------------------------------------------------------------------------------------

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["https:", "mailto:"]);

/**
 * Returns the normalised URL string when `rawUrl` may be opened outside the app, otherwise null.
 *  - only https: and mailto:;
 *  - https: must name a host and must not embed credentials (user:pass@host looks like one site and
 *    is another).
 */
function getAllowedExternalUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > 4096) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol)) return null;
  if (parsed.protocol === "https:") {
    if (!parsed.hostname || parsed.username || parsed.password) return null;
  }
  return parsed.toString();
}

/** Update links are always HTTPS, while still applying the shared external URL validation. */
function getAllowedUpdateDownloadUrl(rawUrl) {
  const allowed = getAllowedExternalUrl(rawUrl);
  if (!allowed) return null;
  try {
    return new URL(allowed).protocol === "https:" ? allowed : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------------------------------------
// Stripe pages opened in the user's browser
//
// Stripe Checkout (subscribe) and the Stripe billing portal (manage) must open in the user's own
// browser, never inside the app window. The renderer asks the main process to open the page the
// backend returned (electron/billing.cjs); this is the ONLY thing that request may open. It is
// deliberately narrower than getAllowedExternalUrl above: one exact Stripe host per kind, https on
// the default port, no credentials. Stripe Checkout URLs end in a very long "#fid..." fragment, so
// the length cap here is far higher than the 4096 used for ordinary links (a Checkout URL over 4096
// characters was being refused, silently).
// ------------------------------------------------------------------------------------------------

const STRIPE_BILLING_HOSTS = Object.freeze({
  checkout: "checkout.stripe.com",
  portal: "billing.stripe.com",
});

const MAX_STRIPE_BILLING_URL_LENGTH = 16384;

/**
 * Returns the normalised URL when `rawUrl` is a Stripe page of the given `kind` ("checkout" or
 * "portal") that may be opened in the browser, otherwise null.
 */
function getAllowedStripeBillingUrl(kind, rawUrl) {
  const expectedHost =
    typeof kind === "string" && Object.prototype.hasOwnProperty.call(STRIPE_BILLING_HOSTS, kind)
      ? STRIPE_BILLING_HOSTS[kind]
      : undefined;
  if (!expectedHost) return null;
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > MAX_STRIPE_BILLING_URL_LENGTH) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.hostname !== expectedHost) return null;
  if (parsed.port !== "") return null;
  if (parsed.username || parsed.password) return null;
  return parsed.toString();
}

// ------------------------------------------------------------------------------------------------
// Navigation
//
// The window may only ever show the app's own origin. A link or redirect to anywhere else is
// blocked inside the window; if it is a normal web link it is offered to the user's browser instead.
// ------------------------------------------------------------------------------------------------

/** True when `rawUrl` is on `appOrigin` (for example "http://127.0.0.1:28719"). */
function isAppOriginUrl(rawUrl, appOrigin) {
  if (!appOrigin || typeof rawUrl !== "string") return false;
  try {
    return new URL(rawUrl).origin === appOrigin;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------------------------------------
// Permissions
//
// The app uses no camera, microphone, location, notification, USB/HID or similar capability. By
// default Electron grants every permission request, so everything is denied except what the app
// genuinely needs, and only for its own origin.
// ------------------------------------------------------------------------------------------------

const ALLOWED_PERMISSIONS = new Set(["clipboard-sanitized-write"]);

function isPermissionAllowed(permission, requestingUrl, appOrigin) {
  return ALLOWED_PERMISSIONS.has(permission) && isAppOriginUrl(requestingUrl, appOrigin);
}

// ------------------------------------------------------------------------------------------------
// Response headers for the local static server
//
// The exported Expo web app is a static bundle: one same-origin script, inline <style> elements
// created by react-native-web, same-origin fonts and images, data:/blob: URLs for the report logo and
// generated PDFs, and https calls to the Health Age API. Nothing else is needed, so nothing else is
// allowed.
//
//  script-src 'self'      no inline scripts and no eval. (The bundle's only `eval` is a Node-only
//                         branch of the uuid helper that is never reached in a browser.)
//  style-src 'unsafe-inline'  required by react-native-web, which injects <style> text.
//  connect-src            the API is https; loopback http is allowed so a local API still works.
//  frame-ancestors/X-Frame-Options  the app is never framed.
// ------------------------------------------------------------------------------------------------

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data: https: http://localhost:* http://127.0.0.1:*",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = Object.freeze({
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=(), payment=()",
});

module.exports = {
  ALLOWED_EXTERNAL_PROTOCOLS,
  ALLOWED_PERMISSIONS,
  CONTENT_SECURITY_POLICY,
  SECURITY_HEADERS,
  STRIPE_BILLING_HOSTS,
  getAllowedExternalUrl,
  getAllowedUpdateDownloadUrl,
  getAllowedStripeBillingUrl,
  isAppOriginUrl,
  isPermissionAllowed,
};
