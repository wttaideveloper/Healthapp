import test from "node:test";
import assert from "node:assert/strict";

process.env.EXPO_PUBLIC_API_BASE_URL = "https://healthage.test/api/v1";
const { apiRequest, setUnauthorizedHandler } = await import("./api.ts");

test("403 does not invoke the shared unauthorized-session handler", async () => {
  const originalFetch = globalThis.fetch;
  let unauthorizedCalls = 0;
  const originalWarn = console.warn;
  try {
    setUnauthorizedHandler(() => { unauthorizedCalls += 1; });
    console.warn = () => undefined;
    globalThis.fetch = async () => new Response(JSON.stringify({
      error: { code: "FORBIDDEN", message: "Premium access is required for this operation" },
    }), { status: 403, headers: { "Content-Type": "application/json" } });

    await assert.rejects(
      apiRequest("/report-sync/changes", { method: "GET" }, "valid-session-token"),
      (error: unknown) => error instanceof Error && (error as Error & { status?: number }).status === 403
    );
    assert.equal(unauthorizedCalls, 0);
  } finally {
    setUnauthorizedHandler(null);
    globalThis.fetch = originalFetch;
    console.warn = originalWarn;
  }
});
