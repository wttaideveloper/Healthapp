// Run with: node --test src/components/utils/globalErrors.test.ts
// What the app does with an error nothing caught: which kind it is, what the person sees, what is logged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  classifyGlobalError,
  createGlobalErrorState,
  decideGlobalError,
  describeGlobalError,
  type GlobalErrorKind,
  type GlobalErrorPhase,
  type GlobalErrorSource,
} from "./globalErrors.ts";

const root = fileURLToPath(new URL("../../..", import.meta.url));

/** The shapes api.ts and the browser really produce, without importing either. */
const apiError = (fields: Record<string, unknown>) =>
  Object.assign(new Error("api"), { name: "ApiError", isNetworkError: false, isTimeout: false, isCancelled: false, ...fields });
const domException = (name: string, message: string) => new DOMException(message, name);

/** Silences and records console output while `run` executes. */
const withConsole = <T>(run: () => T): { result: T; warns: unknown[][]; errors: unknown[][] } => {
  const warns: unknown[][] = [];
  const errors: unknown[][] = [];
  const original = { warn: console.warn, error: console.error };
  console.warn = (...args: unknown[]) => void warns.push(args);
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    return { result: run(), warns, errors };
  } finally {
    console.warn = original.warn;
    console.error = original.error;
  }
};

test("classification: each kind of uncaught value is told apart", () => {
  const cases: Array<[string, unknown, GlobalErrorKind]> = [
    // The exact error from the Mac report: a DOMException named NetworkError, which browsers raise for a failed font or resource load.
    ["NetworkError DOMException (the reported text)", domException("NetworkError", "A network error occurred."), "network"],
    ["same text as a plain string", "A network error occurred.", "network"],
    ["fetch failure in Chromium", new TypeError("Failed to fetch"), "network"],
    ["fetch failure in WebKit", new TypeError("Load failed"), "network"],
    ["fetch failure in Firefox", new TypeError("NetworkError when attempting to fetch resource."), "network"],
    ["React Native fetch failure", new TypeError("Network request failed"), "network"],
    ["ApiError, server unreachable", apiError({ isNetworkError: true }), "network"],
    ["ApiError, timed out", apiError({ isNetworkError: true, isTimeout: true }), "network"],
    ["ApiError, 401", apiError({ status: 401 }), "auth"],
    ["ApiError, 403", apiError({ status: 403 }), "auth"],
    ["ApiError, 500", apiError({ status: 500 }), "api"],
    ["ApiError, unexpected body", apiError({ isInvalidResponse: true }), "api"],
    ["ApiError cancelled by sign-out", apiError({ isCancelled: true }), "cancelled"],
    ["AbortError DOMException", domException("AbortError", "signal is aborted without reason"), "cancelled"],
    ["ResizeObserver notice", "ResizeObserver loop completed with undelivered notifications.", "benign"],
    ["ResizeObserver notice (older wording)", new Error("ResizeObserver loop limit exceeded"), "benign"],
    ["a programming error", new TypeError("Cannot read properties of undefined (reading 'id')"), "unexpected"],
    ["an unknown rejection value", { code: 42 }, "unexpected"],
    ["undefined", undefined, "unexpected"],
    ["a different message that merely mentions the network", new Error("The network error occurred in module X"), "unexpected"],
  ];
  for (const [label, reason, expected] of cases) {
    assert.equal(classifyGlobalError(reason), expected, label);
  }
});

test("cancelled wins over network: a cancelled ApiError is never reported as a network failure", () => {
  assert.equal(classifyGlobalError(apiError({ isCancelled: true, isNetworkError: true })), "cancelled");
});

type Row = { kind: GlobalErrorKind; source?: GlobalErrorSource; phase: GlobalErrorPhase; signedIn: boolean };
const decide = (row: Row) => decideGlobalError({ source: "unhandled-rejection", ...row });

test("decision: expected conditions never show anything, at any time, signed in or not", () => {
  for (const kind of ["benign", "cancelled", "auth"] as const) {
    for (const phase of ["starting", "running"] as const) {
      for (const signedIn of [true, false]) {
        assert.equal(decide({ kind, phase, signedIn }).presentation, "none", `${kind} ${phase} ${signedIn}`);
      }
    }
  }
});

test("decision: a network failure after sign-out shows nothing; while signed in it is a notice, never full-screen", () => {
  assert.equal(decide({ kind: "network", phase: "running", signedIn: false }).presentation, "none");
  assert.equal(decide({ kind: "network", phase: "running", signedIn: true }).presentation, "notice");
  // not even during start-up: a recoverable condition is not a crash
  assert.equal(decide({ kind: "network", phase: "starting", signedIn: true }).presentation, "notice");
  assert.equal(decide({ kind: "network", phase: "starting", signedIn: false }).presentation, "none");
  // still written to the console either way
  assert.equal(decide({ kind: "network", phase: "running", signedIn: false }).log, "warn");
});

test("decision: an unexpected error is fatal only while the app is starting, and always logged as an error", () => {
  assert.equal(decide({ kind: "unexpected", phase: "starting", signedIn: false }).presentation, "fatal");
  assert.equal(decide({ kind: "unexpected", phase: "running", signedIn: true }).presentation, "notice");
  // a programming error is reported even when nobody is signed in
  assert.equal(decide({ kind: "unexpected", phase: "running", signedIn: false }).presentation, "notice");
  assert.equal(decide({ kind: "unexpected", phase: "running", signedIn: false }).log, "error");
});

test("decision: an error thrown while React renders is always the full-screen error", () => {
  for (const kind of ["benign", "cancelled", "auth", "network", "api", "unexpected"] as const) {
    for (const phase of ["starting", "running"] as const) {
      const decision = decideGlobalError({ kind, source: "render", phase, signedIn: true });
      assert.equal(decision.presentation, "fatal", `${kind} ${phase}`);
      assert.equal(decision.log, "error");
    }
  }
});

test("A / sign-out: the reported crash is no longer shown once the app is running", () => {
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => false); // signed out
  state.markRunning();
  const { warns, errors } = withConsole(() =>
    state.report(domException("NetworkError", "A network error occurred."), "unhandled-rejection")
  );
  assert.deepEqual(state.getSnapshot(), { fatal: null, notice: null });
  assert.equal(errors.length, 0);
  assert.equal(warns.length, 1, "still recorded, as a warning");
});

test("B / a request cancelled by sign-out, or failing after it, shows nothing and logs nothing alarming", () => {
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => false);
  state.markRunning();
  const { warns, errors } = withConsole(() => {
    state.report(apiError({ isCancelled: true }), "unhandled-rejection");
    state.report(domException("AbortError", "The user aborted a request."), "unhandled-rejection");
    state.report(apiError({ isNetworkError: true }), "unhandled-rejection");
    state.report(new TypeError("Failed to fetch"), "window-error");
  });
  assert.deepEqual(state.getSnapshot(), { fatal: null, notice: null });
  assert.equal(errors.length, 0);
  assert.equal(warns.length, 2, "only the two real network failures were logged");
});

test("C / a 401 from the old session while signed out shows nothing", () => {
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => false);
  state.markRunning();
  const { warns, errors } = withConsole(() => state.report(apiError({ status: 401 }), "unhandled-rejection"));
  assert.deepEqual(state.getSnapshot(), { fatal: null, notice: null });
  assert.equal(warns.length + errors.length, 0);
});

test("start-up failure: an unexpected error before the first screen is the full-screen error, with its details, and stays", () => {
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => false);
  const failure = new Error("bundle exploded");
  withConsole(() => state.report(failure, "window-error"));
  assert.equal(state.getSnapshot().fatal, failure.stack);
  // a later, different error does not replace the cause
  withConsole(() => state.report(new Error("consequence"), "window-error"));
  assert.equal(state.getSnapshot().fatal, failure.stack);
});

test("E / an unexpected error after start-up is logged as an error and announced by a notice, not by the full-screen error", () => {
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => true);
  state.markRunning();
  const problem = new TypeError("Cannot read properties of undefined (reading 'id')");
  const { errors } = withConsole(() => state.report(problem, "window-error"));
  assert.equal(state.getSnapshot().fatal, null);
  assert.equal(state.getSnapshot().notice?.kind, "unexpected");
  assert.equal(errors.length, 1);
  assert.equal(errors[0][1], problem, "the error itself is logged, for diagnostics");
});

test("a network notice for a signed-in person disappears when that session ends; an unexpected one does not", () => {
  let signedIn = true;
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => signedIn);
  state.markRunning();
  withConsole(() => state.report(apiError({ isNetworkError: true }), "unhandled-rejection"));
  assert.equal(state.getSnapshot().notice?.kind, "network");
  signedIn = false;
  state.sessionEnded();
  assert.equal(state.getSnapshot().notice, null);

  signedIn = true;
  withConsole(() => state.report(new Error("real bug"), "window-error"));
  signedIn = false;
  state.sessionEnded();
  assert.equal(state.getSnapshot().notice?.kind, "unexpected", "a programming error stays visible");
  state.dismissNotice();
  assert.equal(state.getSnapshot().notice, null);
});

test("the policy asks who is signed in at the moment of the error, so a late failure is judged by the real state", () => {
  let signedIn = true;
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => signedIn);
  state.markRunning();
  signedIn = false; // signed out a moment ago; React has not re-rendered yet
  withConsole(() => state.report(apiError({ isNetworkError: true }), "unhandled-rejection"));
  assert.equal(state.getSnapshot().notice, null);
  // and a throwing or missing probe is treated as signed out, never as a crash
  state.setSignedInProbe(() => {
    throw new Error("probe failed");
  });
  withConsole(() => state.report(apiError({ isNetworkError: true }), "unhandled-rejection"));
  assert.equal(state.getSnapshot().notice, null);
});

test("subscribers are told about every change and can stop listening", () => {
  const state = createGlobalErrorState();
  state.setSignedInProbe(() => true);
  state.markRunning();
  let calls = 0;
  const stop = state.subscribe(() => {
    calls += 1;
  });
  withConsole(() => state.report(new Error("one"), "window-error"));
  assert.equal(calls, 1);
  state.dismissNotice();
  assert.equal(calls, 2);
  stop();
  withConsole(() => state.report(new Error("two"), "window-error"));
  assert.equal(calls, 2);
});

test("describeGlobalError never throws and prefers the stack", () => {
  const error = new Error("boom");
  assert.equal(describeGlobalError(error), error.stack);
  assert.equal(describeGlobalError("plain"), "plain");
  assert.equal(describeGlobalError({ message: "m" }), "m");
  assert.equal(describeGlobalError(undefined), "undefined");
  const hostile = { toString: () => { throw new Error("no"); } };
  assert.equal(describeGlobalError(hostile), "Unknown error");
});

test("wiring: App.tsx hands every window error and rejection to the policy and no longer builds a crash screen from them", () => {
  const app = readFileSync(path.join(root, "App.tsx"), "utf8");
  assert.match(app, /globalErrors\.report\(event\.error \?\? event\.message, "window-error"\)/);
  assert.match(app, /globalErrors\.report\(event\.reason, "unhandled-rejection"\)/);
  assert.doesNotMatch(app, /setFatalError/);
  assert.match(app, /globalErrors\.markRunning\(\)/);
  assert.match(app, /<FatalError details=\{fatalError\}/);
});

test("wiring: render errors still reach the full-screen error and are still logged with their component stack", () => {
  const boundary = readFileSync(path.join(root, "src/components/ErrorBoundary.tsx"), "utf8");
  assert.match(boundary, /getDerivedStateFromError/);
  assert.match(boundary, /console\.error\("Unhandled render error:", error, errorInfo\)/);
  assert.match(boundary, /<FatalError details=/);
});

test("wiring: signing out cancels the old session's requests before anything else can use its token", () => {
  const auth = readFileSync(path.join(root, "src/context/authContext.tsx"), "utf8").replace(/\r\n/g, "\n");
  const clear = auth.slice(auth.indexOf("const clearSession = async"), auth.indexOf("const validateStoredSession"));
  const order = ["sessionRef.current = null;", "endSessionRequests(endedToken);", "globalErrors.sessionEnded();", "await runSessionWrite("].map((part) => clear.indexOf(part));
  assert.ok(order.every((index) => index > -1), `missing step: ${order.join(",")}`);
  assert.deepEqual([...order].sort((a, b) => a - b), order, "steps are in this order");
});
