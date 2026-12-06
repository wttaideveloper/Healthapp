// Run with: node --test src/components/utils/apiSessionEnd.test.ts
// A request belongs to the session whose token it carries: when that session ends (sign-out, another account
// signing in) its requests in flight are cancelled, later ones are refused, and its answers are discarded.
import test from "node:test";
import assert from "node:assert/strict";

process.env.EXPO_PUBLIC_API_BASE_URL = "https://healthage.test/api/v1";
const { apiRequest, ApiError, endSessionRequests, resumeSessionRequests, setUnauthorizedHandler } = await import("./api.ts");
const { classifyGlobalError } = await import("./globalErrors.ts");

type FetchCall = { url: string; signal: AbortSignal; authorization: string | null };

/** A fetch whose answers the test controls; it honours the abort signal like a real one. */
const controllableFetch = () => {
  const calls: FetchCall[] = [];
  const pending: Array<{ respond: (response: Response) => void; fail: (error: unknown) => void }> = [];
  const fetchImpl = (input: unknown, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const headers = new Headers(init?.headers);
      const signal = init?.signal as AbortSignal;
      calls.push({ url: String(input), signal, authorization: headers.get("Authorization") });
      signal.addEventListener("abort", () => reject(new DOMException("signal is aborted without reason", "AbortError")));
      pending.push({ respond: resolve, fail: reject });
    });
  return { calls, pending, fetchImpl: fetchImpl as unknown as typeof fetch };
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const withEnvironment = async (run: (fake: ReturnType<typeof controllableFetch>) => Promise<void>) => {
  const originalFetch = globalThis.fetch;
  const originalWarn = console.warn;
  const fake = controllableFetch();
  globalThis.fetch = fake.fetchImpl;
  console.warn = () => undefined;
  try {
    await run(fake);
  } finally {
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
    setUnauthorizedHandler(null);
  }
};

const isCancelled = (error: unknown) =>
  error instanceof ApiError && error.isCancelled && !error.isNetworkError && !error.isTimeout && error.code === "REQUEST_CANCELLED";

test("B / a request in flight is aborted when its session ends, and fails as cancelled (not network, not timeout)", async () => {
  await withEnvironment(async (fake) => {
    const request = apiRequest("/entitlements/me", { method: "GET" }, "token-b-1");
    const settled = assert.rejects(request, isCancelled);
    assert.equal(fake.calls.length, 1);
    assert.equal(fake.calls[0].signal.aborted, false);

    endSessionRequests("token-b-1");

    assert.equal(fake.calls[0].signal.aborted, true, "the real request was aborted, not just ignored");
    await settled;
  });
});

test("B / a cancelled request is classified as expected, so the global handler shows nothing for it", async () => {
  await withEnvironment(async (fake) => {
    const request = apiRequest("/report-sync/changes", { method: "GET" }, "token-b-2");
    endSessionRequests("token-b-2");
    const error = await request.catch((caught: unknown) => caught);
    assert.equal(classifyGlobalError(error), "cancelled");
    assert.equal(fake.calls.length, 1);
  });
});

test("every request of the ended session is cancelled, and only that session's", async () => {
  await withEnvironment(async (fake) => {
    const first = apiRequest("/a", {}, "token-multi-old");
    const second = apiRequest("/b", {}, "token-multi-old");
    const other = apiRequest("/c", {}, "token-multi-new");
    const anonymous = apiRequest("/app-version/web");
    const checks = [assert.rejects(first, isCancelled), assert.rejects(second, isCancelled)];

    endSessionRequests("token-multi-old");
    await Promise.all(checks);

    assert.deepEqual(fake.calls.map((call) => call.signal.aborted), [true, true, false, false]);
    fake.pending[2].respond(json(200, { ok: "other" }));
    fake.pending[3].respond(json(200, { ok: "anonymous" }));
    assert.deepEqual(await other, { ok: "other" });
    assert.deepEqual(await anonymous, { ok: "anonymous" });
  });
});

test("D / after the session ended, no request can be made with its token: nothing reaches the server", async () => {
  await withEnvironment(async (fake) => {
    endSessionRequests("token-d");
    await assert.rejects(apiRequest("/auth/me", { method: "GET" }, "token-d"), isCancelled);
    await assert.rejects(apiRequest("/report-sync/mutations", { method: "POST", body: "{}" }, "token-d"), isCancelled);
    assert.equal(fake.calls.length, 0, "fetch was never called with the old session's credential");
  });
});

test("C / a 401 that arrives for the ended session does not start a re-validation, and the caller only sees a cancellation", async () => {
  await withEnvironment(async (fake) => {
    let unauthorized = 0;
    setUnauthorizedHandler(() => {
      unauthorized += 1;
    });
    const request = apiRequest("/entitlements/me", { method: "GET" }, "token-c");
    const settled = assert.rejects(request, isCancelled);
    // the server answers 401 at the very moment the person signs out: the answer was already on its way
    endSessionRequests("token-c");
    fake.pending[0].respond(json(401, { error: { message: "Unauthorized" } }));
    await settled;
    assert.equal(unauthorized, 0);
  });
});

test("a success that was already on its way when the session ended is discarded, not delivered to the old caller", async () => {
  await withEnvironment(async (fake) => {
    const request = apiRequest("/entitlements/me", { method: "GET" }, "token-late");
    const settled = assert.rejects(request, isCancelled);
    fake.pending[0].respond(json(200, { hasAccess: true }));
    endSessionRequests("token-late");
    await settled;
  });
});

test("a dropped connection for the ended session is a cancellation, not 'unable to reach the server'", async () => {
  await withEnvironment(async (fake) => {
    const request = apiRequest("/entitlements/me", { method: "GET" }, "token-drop");
    const settled = assert.rejects(request, isCancelled);
    endSessionRequests("token-drop");
    fake.pending[0].fail(new TypeError("Failed to fetch"));
    await settled;
  });
});

test("real failures of a LIVE session are untouched: a 401 still triggers the re-validation, a dropped connection is still a network error", async () => {
  await withEnvironment(async (fake) => {
    let unauthorizedToken: string | null = null;
    setUnauthorizedHandler((token) => {
      unauthorizedToken = token;
    });

    const rejected = apiRequest("/entitlements/me", { method: "GET" }, "token-live");
    fake.pending[0].respond(json(401, { error: { message: "Unauthorized" } }));
    await assert.rejects(rejected, (error: unknown) => error instanceof ApiError && error.status === 401 && !error.isCancelled);
    assert.equal(unauthorizedToken, "token-live");

    const dropped = apiRequest("/entitlements/me", { method: "GET" }, "token-live");
    fake.pending[1].fail(new TypeError("Failed to fetch"));
    await assert.rejects(
      dropped,
      (error: unknown) => error instanceof ApiError && error.isNetworkError && !error.isCancelled && !error.isTimeout
    );
  });
});

test("an old request that finishes does not leave anything behind to be cancelled later", async () => {
  await withEnvironment(async (fake) => {
    const request = apiRequest("/entitlements/me", { method: "GET" }, "token-done");
    fake.pending[0].respond(json(200, { hasAccess: false }));
    assert.deepEqual(await request, { hasAccess: false });
    endSessionRequests("token-done"); // must not throw or abort an already finished request
    assert.equal(fake.calls[0].signal.aborted, false);
  });
});

test("G / signing in again with a token that was ended makes it usable again", async () => {
  await withEnvironment(async (fake) => {
    endSessionRequests("token-g");
    await assert.rejects(apiRequest("/auth/me", {}, "token-g"), isCancelled);
    resumeSessionRequests("token-g");
    const request = apiRequest("/auth/me", {}, "token-g");
    fake.pending[0].respond(json(200, { user: { id: "u" } }));
    assert.deepEqual(await request, { user: { id: "u" } });
    assert.equal(fake.calls[0].authorization, "Bearer token-g");
  });
});

test("ending a session without a token is a no-op", async () => {
  await withEnvironment(async (fake) => {
    endSessionRequests(null);
    endSessionRequests(undefined);
    endSessionRequests("");
    const request = apiRequest("/app-version/web");
    fake.pending[0].respond(json(200, { ok: true }));
    assert.deepEqual(await request, { ok: true });
  });
});

test("the list of ended sessions is bounded", async () => {
  await withEnvironment(async (fake) => {
    for (let index = 0; index < 120; index += 1) endSessionRequests(`token-bound-${index}`);
    // the newest are still refused; the oldest have been forgotten (they are long expired by then)
    await assert.rejects(apiRequest("/x", {}, "token-bound-119"), isCancelled);
    const oldest = apiRequest("/x", {}, "token-bound-0");
    fake.pending[0].respond(json(200, { ok: true }));
    assert.deepEqual(await oldest, { ok: true });
  });
});

test("the ended session's bearer token is not kept: requests are matched by fingerprint", async () => {
  // Observable consequence: a different token with the same length and different text is NOT refused.
  await withEnvironment(async (fake) => {
    endSessionRequests("token-print-AAAA");
    const other = apiRequest("/x", {}, "token-print-BBBB");
    fake.pending[0].respond(json(200, { ok: true }));
    assert.deepEqual(await other, { ok: true });
  });
});
