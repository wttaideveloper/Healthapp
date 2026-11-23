// How the app interprets a failed attempt to validate a stored session against `GET /auth/me`.
//
// Pure (no React, no storage) so the rule lives in one place and can be tested on its own.
//
// THE RULE: only the server saying "this credential is not valid" ends a stored session. Everything
// else says nothing about the session, so the cached session is KEPT and reported as UNVERIFIED (not
// as validated) until a check succeeds.
//
//   401                                     -> invalid. The backend's `authenticate` hook throws 401,
//                                              and only 401, for a missing/expired/invalid token or a
//                                              disabled account, so this is the one signal that a
//                                              session is really over.
//   403                                     -> NOT invalid. 403 is an authorization answer ("not allowed
//                                              to do this"), issued by role guards; `/auth/me` never
//                                              returns it for a bad token. Seen on this endpoint it can
//                                              only come from something in front of the API (proxy,
//                                              WAF), so it must not log anyone out.
//   network error / timeout                 -> unverified ("offline")
//   408, 429, 5xx                           -> unverified ("server"): busy, rate limited or down
//   200 with an unusable body, other 4xx,
//   anything unrecognised                   -> unverified ("unexpected"): a captive portal, a proxy
//                                              error page, a changed response shape...
//
// Nothing here grants access: the token is still checked by the server on every authenticated
// request, so an unverified session cannot read protected server data, and the app shows that it has
// not been verified (AuthContext `authStatus`).

import { ApiError } from "./api";

/**
 * Why a stored session could not be verified. "expired" is not an answer from the server: it means
 * the check was inconclusive AND the token's own expiry time (`exp`) has passed on this device, so the
 * person will almost certainly have to sign in again once the server can be reached.
 */
export type AuthCheckFailure = "offline" | "server" | "unexpected" | "expired";

export type AuthCheckClassification = {
  /** True only when the server rejected the credential (401). The caller must end the session. */
  sessionInvalid: boolean;
  /** Why the session could not be verified (meaningful when `sessionInvalid` is false). */
  failure: AuthCheckFailure;
};

/**
 * The token's expiry time in milliseconds since the epoch, read from the JWT's `exp` claim, or null
 * when it has none or is not a JWT (legacy tokens, mock tokens). This only READS the claim; it does
 * not verify anything, and the server remains the only authority on whether a token is valid.
 */
export const getTokenExpiryMs = (token: string): number | null => {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || typeof atob !== "function") return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const claims = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof claims.exp === "number" && Number.isFinite(claims.exp) ? claims.exp * 1000 : null;
  } catch {
    return null;
  }
};

/**
 * True when the token's own expiry has passed (allowing a minute of clock difference). A wrong
 * device clock can make this wrong, so it is NEVER used to end a session by itself: it only changes
 * how an inconclusive check is described, and the server's answer always decides.
 */
export const isTokenLocallyExpired = (
  token: string,
  now: number = Date.now(),
  skewMs: number = 60_000
): boolean => {
  const expiry = getTokenExpiryMs(token);
  return expiry !== null && expiry + skewMs <= now;
};

export const classifyAuthCheckError = (error: unknown): AuthCheckClassification => {
  if (!(error instanceof ApiError)) {
    return { sessionInvalid: false, failure: "unexpected" };
  }

  if (error.status === 401) {
    return { sessionInvalid: true, failure: "unexpected" };
  }

  if (error.isNetworkError || error.isTimeout) {
    return { sessionInvalid: false, failure: "offline" };
  }

  if (
    typeof error.status === "number" &&
    (error.status === 408 || error.status === 429 || error.status >= 500)
  ) {
    return { sessionInvalid: false, failure: "server" };
  }

  // 403, other 4xx, and responses that were not a usable user (`isInvalidResponse`).
  return { sessionInvalid: false, failure: "unexpected" };
};
