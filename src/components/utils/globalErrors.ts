// What the app does with an error that nothing caught: tell the kinds apart, decide what (if anything) the
// person sees, and keep the diagnostics. Pure TypeScript with no imports so it can be tested on its own
// (node --test src/components/utils/globalErrors.test.ts); App.tsx wires it to the browser.
//
// Why it exists: App.tsx used to turn EVERY window "error" and "unhandledrejection" into a permanent
// full-screen crash message, whenever it happened. A request that failed in the background after
// Sign Out, a cancelled request, a 401 from an old session or a font that did not load therefore
// drew "App crashed on startup" (later "Something went wrong !") over a working app, and nothing
// ever removed it. Only two things are still allowed to take over the screen: a failure while the app
// is STARTING, and an error thrown while React renders (the ErrorBoundary). Everything else is
// either expected, so it is ignored, or it is logged and, when it matters, announced by a small
// notice that leaves the app usable.

/** What an uncaught error turned out to be. */
export type GlobalErrorKind =
  /** Browser noise that is not a fault (a ResizeObserver loop notice). */
  | "benign"
  /** A request that was cancelled on purpose (the session it belonged to ended, a navigation). */
  | "cancelled"
  /** The server refused the credential (401/403). The session layer owns what happens next. */
  | "auth"
  /** The network could not be reached, or the request timed out or failed to load. Recoverable. */
  | "network"
  /** The server answered, but not with success. */
  | "api"
  /** Anything else: a programming error or an unknown rejection. */
  | "unexpected";

/** Where it was seen. */
export type GlobalErrorSource = "window-error" | "unhandled-rejection" | "render";

/** `starting` until the app has shown its first screen, `running` after. */
export type GlobalErrorPhase = "starting" | "running";

/**
 * fatal   the full-screen "something went wrong" screen
 * notice  a small dismissible notice; the app stays usable
 * none    nothing is shown
 */
export type GlobalErrorPresentation = "fatal" | "notice" | "none";

export type GlobalErrorDecision = {
  kind: GlobalErrorKind;
  presentation: GlobalErrorPresentation;
  /** How loudly it is written to the console. Failures are never swallowed silently except expected ones. */
  log: "none" | "warn" | "error";
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;

const nameOf = (value: unknown): string => {
  const name = asRecord(value)?.name;
  return typeof name === "string" ? name : "";
};

const messageOf = (value: unknown): string => {
  if (typeof value === "string") return value;
  const message = asRecord(value)?.message;
  return typeof message === "string" ? message : "";
};

const BENIGN_MESSAGE = /^ResizeObserver loop (limit exceeded|completed with undelivered notifications)/i;
// What browsers say when a request or a resource could not be fetched. Chromium names a failed font or
// resource load a "NetworkError" DOMException with exactly "A network error occurred."; fetch() itself says
// "Failed to fetch" (Chromium), "Load failed" (WebKit) or "NetworkError when attempting to fetch resource."
// (Firefox); React Native says "Network request failed".
const NETWORK_MESSAGE =
  /^(a network error occurred|failed to fetch|load failed|network request failed|networkerror when attempting to fetch resource)\.?$/i;

/** Works on anything that was thrown or rejected: Error objects, DOMExceptions, strings, plain values. */
export const classifyGlobalError = (reason: unknown): GlobalErrorKind => {
  const message = messageOf(reason).trim();
  if (BENIGN_MESSAGE.test(message)) return "benign";

  const record = asRecord(reason);
  const name = nameOf(reason);

  if (name === "AbortError" || record?.isCancelled === true) return "cancelled";

  if (name === "ApiError") {
    const status = record?.status;
    if (status === 401 || status === 403) return "auth";
    if (record?.isNetworkError === true || record?.isTimeout === true) return "network";
    return "api";
  }

  if (name === "NetworkError" || NETWORK_MESSAGE.test(message)) return "network";

  return "unexpected";
};

/** What to do about it. `signedIn` is whether an account is signed in at this very moment. */
export const decideGlobalError = (input: {
  kind: GlobalErrorKind;
  source: GlobalErrorSource;
  phase: GlobalErrorPhase;
  signedIn: boolean;
}): GlobalErrorDecision => {
  const { kind, source, phase, signedIn } = input;

  // React could not render: nothing sensible can be shown in its place.
  if (source === "render") return { kind, presentation: "fatal", log: "error" };

  switch (kind) {
    case "benign":
    case "cancelled":
    case "auth":
      // Expected. The API layer has already recorded a 401, and a cancellation is not a failure.
      return { kind, presentation: "none", log: "none" };
    case "api":
      return { kind, presentation: "none", log: "warn" };
    case "network":
      // A request that was still running when the person signed out belongs to nobody any more: nothing to
      // announce. While signed in the person may care, and can carry on meanwhile.
      return { kind, presentation: signedIn ? "notice" : "none", log: "warn" };
    case "unexpected":
      return { kind, presentation: phase === "starting" ? "fatal" : "notice", log: "error" };
  }
};

/** Text for developers: the stack when there is one. Never shown to people in a release build (FatalError). */
export const describeGlobalError = (reason: unknown): string => {
  const record = asRecord(reason);
  const stack = record?.stack;
  if (typeof stack === "string" && stack) return stack;
  const message = messageOf(reason);
  if (message) return message;
  try {
    return String(reason);
  } catch {
    return "Unknown error";
  }
};

export type GlobalErrorNotice = Readonly<{ id: number; kind: GlobalErrorKind }>;
export type GlobalErrorSnapshot = Readonly<{
  /** Set only for a failure while starting or a render error. Never cleared: the page has to be started again. */
  fatal: string | null;
  notice: GlobalErrorNotice | null;
}>;

/** One instance per app (below), and a fresh one per test. */
export const createGlobalErrorState = () => {
  let phase: GlobalErrorPhase = "starting";
  let signedInProbe: (() => boolean) | null = null;
  let noticeId = 0;
  let snapshot: GlobalErrorSnapshot = { fatal: null, notice: null };
  const listeners = new Set<() => void>();

  const publish = (next: GlobalErrorSnapshot) => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };

  const isSignedIn = (): boolean => {
    try {
      return signedInProbe ? signedInProbe() : false;
    } catch {
      return false;
    }
  };

  return {
    getSnapshot: (): GlobalErrorSnapshot => snapshot,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getPhase: (): GlobalErrorPhase => phase,

    /** The first screen is up: from here on an unexpected error is no longer a start-up failure. */
    markRunning: (): void => {
      phase = "running";
    },

    /** Lets the policy ask whether anybody is signed in right now (the session's own, synchronous answer). */
    setSignedInProbe: (probe: (() => boolean) | null): void => {
      signedInProbe = probe;
    },

    /** The signed-in account ended: a notice about a request that belonged to it is stale. */
    sessionEnded: (): void => {
      if (snapshot.notice && snapshot.notice.kind === "network") publish({ ...snapshot, notice: null });
    },

    dismissNotice: (): void => {
      if (snapshot.notice) publish({ ...snapshot, notice: null });
    },

    /**
     * Records an error nothing caught and does what the policy says. Returns the decision. Logging goes
     * through console.warn / console.error with the error itself and fixed text only (logPrivacy.test.ts).
     */
    report: (error: unknown, source: GlobalErrorSource): GlobalErrorDecision => {
      const decision = decideGlobalError({
        kind: classifyGlobalError(error),
        source,
        phase,
        signedIn: isSignedIn(),
      });

      if (decision.log === "error") console.error("Unhandled error:", error);
      else if (decision.log === "warn") console.warn("Background failure, the app carries on:", error);

      if (decision.presentation === "fatal") {
        // The first fatal error is the cause; later ones are usually its consequences.
        if (snapshot.fatal === null) publish({ ...snapshot, fatal: describeGlobalError(error) });
      } else if (decision.presentation === "notice") {
        noticeId += 1;
        publish({ ...snapshot, notice: { id: noticeId, kind: decision.kind } });
      }
      return decision;
    },
  };
};

export const globalErrors = createGlobalErrorState();
