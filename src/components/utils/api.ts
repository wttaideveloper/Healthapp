type ApiErrorPayload = {
  error?: {
    code?: string;
    message?: string;
    details?: unknown | null;
  };
  code?: string;
  message?: string;
  detail?: string | Array<{ msg?: string; message?: string }>;
};

export class ApiError extends Error {
  status?: number;
  code?: string;
  details?: unknown;
  isNetworkError: boolean;
  isTimeout: boolean;
  /**
   * The server answered with a success status but not with the expected content (an HTML page from
   * a captive portal or proxy, an empty body, a changed shape). It says nothing about the request
   * itself, so callers must not read it as "the credential was rejected".
   */
  isInvalidResponse: boolean;
  /**
   * The request was cancelled on purpose, because the session it was made for ended (sign-out, or another
   * account signing in). It says nothing about the server or the network, so it is neither a network error
   * nor a timeout, and nobody should report it or retry it.
   */
  isCancelled: boolean;

  constructor(
    message: string,
    options: {
      status?: number;
      code?: string;
      details?: unknown;
      isNetworkError?: boolean;
      isTimeout?: boolean;
      isInvalidResponse?: boolean;
      isCancelled?: boolean;
    } = {}
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.details = options.details;
    this.isNetworkError = Boolean(options.isNetworkError);
    this.isTimeout = Boolean(options.isTimeout);
    this.isInvalidResponse = Boolean(options.isInvalidResponse);
    this.isCancelled = Boolean(options.isCancelled);
  }
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/**
 * Central hook for "the server rejected this credential" (HTTP 401 on a request that carried an
 * access token). The auth provider registers it so every authenticated call, wherever it is made,
 * leads to the same re-validation of the session instead of each caller handling (or ignoring) it.
 *
 * It receives the TOKEN the rejected request used, so the provider can ignore a rejection that
 * belongs to an older session. It is only a signal: it is never awaited and cannot change the
 * error the caller receives. Requests without a token (sign-in, sign-up, password reset) never
 * trigger it, and neither does the validation call itself (`/auth/me`), which would loop.
 */
type UnauthorizedHandler = (accessToken: string) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

export const setUnauthorizedHandler = (handler: UnauthorizedHandler | null): void => {
  unauthorizedHandler = handler;
};

const rawBase = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").trim();
const baseNoSlash = rawBase.replace(/\/$/, "");

// Accept either:
// - EXPO_PUBLIC_API_BASE_URL="https://example.com" (recommended)
// - EXPO_PUBLIC_API_BASE_URL="https://example.com/api/v1"
const API_ROOT =
  baseNoSlash.endsWith("/api/v1") || baseNoSlash.endsWith("/api/v1/")
    ? baseNoSlash.replace(/\/$/, "")
    : baseNoSlash
      ? `${baseNoSlash}/api/v1`
      : "";

export const getApiRoot = (): string => API_ROOT;

// ---------------------------------------------------------------------------------------------------------
// A request belongs to the session whose token it carries. When that session ENDS (sign-out, or another
// account signing in) the auth provider calls endSessionRequests(token):
//   - every request of that session that is still in flight is aborted, and fails with an ApiError whose
//     `isCancelled` is true (not "network", not "timeout"), so nobody reports or retries it;
//   - any later request with that token is refused before it is sent, so a timer, retry or effect that
//     still holds the old token cannot make an authenticated call as the previous user;
//   - a response that arrives anyway (it was already on its way) is discarded the same way.
// Tokens are kept as short fingerprints, not as the bearer values, so signing out does not leave them here.
// Requests without a token (sign-in, sign-up, password reset, the update check) are unaffected.
// ---------------------------------------------------------------------------------------------------------
const MAX_REMEMBERED_ENDED_SESSIONS = 50;
const endedSessions = new Set<string>();
const inFlightBySession = new Map<string, Set<() => void>>();

const sessionKey = (token: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${token.length}:${(hash >>> 0).toString(16)}`;
};

const cancelledRequest = (): ApiError =>
  new ApiError("The request was cancelled because the session ended.", {
    code: "REQUEST_CANCELLED",
    isCancelled: true,
  });

export const endSessionRequests = (accessToken: string | null | undefined): void => {
  if (!accessToken) return;
  const key = sessionKey(accessToken);
  endedSessions.add(key);
  while (endedSessions.size > MAX_REMEMBERED_ENDED_SESSIONS) {
    const oldest = endedSessions.values().next().value;
    if (oldest === undefined) break;
    endedSessions.delete(oldest);
  }
  const cancels = inFlightBySession.get(key);
  inFlightBySession.delete(key);
  cancels?.forEach((cancel) => {
    try {
      cancel();
    } catch {
      // Cancelling one request must never stop the others from being cancelled.
    }
  });
};

/** A token that signs in (again) is a live session: forget that it ever ended. */
export const resumeSessionRequests = (accessToken: string | null | undefined): void => {
  if (accessToken) endedSessions.delete(sessionKey(accessToken));
};

const isEndedSession = (accessToken: string | null | undefined): boolean =>
  Boolean(accessToken) && endedSessions.has(sessionKey(accessToken as string));

const isAbortError = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === "AbortError" || error.message.toLowerCase().includes("aborted"));

const extractFastApiDetail = (payload: unknown): string | null => {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const detail = (payload as ApiErrorPayload).detail;
  if (typeof detail === "string" && detail.trim()) {
    return detail.trim();
  }

  if (Array.isArray(detail)) {
    const messages = detail
      .map((entry) => entry?.msg ?? entry?.message ?? "")
      .map((value) => value.trim())
      .filter(Boolean);
    if (messages.length) {
      return messages.join(". ");
    }
  }

  return null;
};

const toUserFacingHttpError = (status: number, serverMessage: string | null): string => {
  if (status === 401 || status === 403) {
    return serverMessage?.trim() || "Invalid email or password.";
  }

  if (status === 404) {
    return serverMessage?.trim() || "The requested service is unavailable. Please try again later.";
  }

  if (status >= 500) {
    return "The server is temporarily unavailable. Please try again in a moment.";
  }

  if (serverMessage?.trim()) {
    return serverMessage.trim();
  }

  return `Request failed (${status}). Please try again.`;
};

/** One request: fetch, timeout, error mapping. Session ownership is handled by apiRequest below. */
const sendRequest = async <T>(
  path: string,
  options: RequestInit,
  accessToken: string | null | undefined,
  controller: AbortController
): Promise<T> => {
  if (!API_ROOT) {
    console.error("[API] Missing EXPO_PUBLIC_API_BASE_URL");
    throw new ApiError(
      "Sign-in is temporarily unavailable. Please try again later.",
      { status: 503 }
    );
  }

  const headers = new Headers(options.headers ?? {});
  // Avoid triggering CORS preflight for simple GET/HEAD requests when no body is sent.
  // We only set Content-Type when a body is present (POST/PATCH/PUT with JSON).
  if (options.body != null) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  const normalizedPath = (() => {
    const p = path.trim() || "/";
    const withSlash = p.startsWith("/") ? p : `/${p}`;
    return withSlash.startsWith("/api/v1") ? withSlash.slice("/api/v1".length) || "/" : withSlash;
  })();

  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${API_ROOT}${normalizedPath}`, {
      ...options,
      headers,
      signal: controller.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw new ApiError("Request timed out. Please check your connection and try again.", {
        isNetworkError: true,
        isTimeout: true,
      });
    }

    console.warn("[API] Network request failed:", error);
    throw new ApiError("Unable to reach the server. Please check your internet connection and try again.", {
      isNetworkError: true,
    });
  } finally {
    clearTimeout(timeoutId);
  }

  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    const serverMessage =
      (payload as ApiErrorPayload | null)?.error?.message ??
      (typeof (payload as ApiErrorPayload | null)?.message === "string"
        ? (payload as ApiErrorPayload).message
        : null) ??
      extractFastApiDetail(payload);

    const message = toUserFacingHttpError(res.status, serverMessage);
    console.warn(`[API] ${res.status} ${normalizedPath}:`, serverMessage ?? message);

    // A 401 for a session that has already ended is the expected answer to a request that was on its way when
    // the person signed out: it must not start a re-validation of anything.
    if (res.status === 401 && accessToken && normalizedPath !== "/auth/me" && !isEndedSession(accessToken)) {
      try {
        unauthorizedHandler?.(accessToken);
      } catch (handlerError) {
        // A faulty handler must never change what the caller sees.
        console.warn("[API] unauthorized handler failed:", handlerError);
      }
    }

    throw new ApiError(message, {
      status: res.status,
      code: (payload as ApiErrorPayload | null)?.error?.code,
      details: (payload as ApiErrorPayload | null)?.error?.details,
    });
  }

  return payload as T;
};

export const apiRequest = async <T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string | null
): Promise<T> => {
  if (!accessToken) {
    return sendRequest<T>(path, options, accessToken, new AbortController());
  }

  // Refused before it is sent: this token's session has already ended.
  if (isEndedSession(accessToken)) {
    throw cancelledRequest();
  }

  const key = sessionKey(accessToken);
  const controller = new AbortController();
  let cancelledBySession = false;
  const cancel = () => {
    cancelledBySession = true;
    controller.abort();
  };
  let cancels = inFlightBySession.get(key);
  if (!cancels) {
    cancels = new Set();
    inFlightBySession.set(key, cancels);
  }
  cancels.add(cancel);

  try {
    const result = await sendRequest<T>(path, options, accessToken, controller);
    // The answer was already on its way when the session ended: it belongs to nobody now.
    if (cancelledBySession || isEndedSession(accessToken)) throw cancelledRequest();
    return result;
  } catch (error) {
    // Whatever the old session's request failed with (the abort, a 401, a dropped connection), the person
    // signed out first, so the only thing the caller needs to know is that it was cancelled.
    if (cancelledBySession || isEndedSession(accessToken)) throw cancelledRequest();
    throw error;
  } finally {
    const remaining = inFlightBySession.get(key);
    remaining?.delete(cancel);
    if (remaining && remaining.size === 0) inFlightBySession.delete(key);
  }
};
