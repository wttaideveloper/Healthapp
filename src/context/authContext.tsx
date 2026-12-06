import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { AUTH_STORAGE_KEY } from "../components/utils/authStorageKey";
import { endSessionRequests, resumeSessionRequests, setUnauthorizedHandler } from "../components/utils/api";
import { globalErrors } from "../components/utils/globalErrors";
import {
  AuthCheckFailure,
  classifyAuthCheckError,
  isTokenLocallyExpired,
} from "../components/utils/authValidation";
import {
  AuthUser,
  SignInInput,
  SignInResult,
  SignUpInput,
  SignUpResult,
  authService,
} from "../components/utils/authService";

/**
 * Whether the session held on this device has been confirmed by the server. Kept SEPARATE from the
 * session itself so a cached session is never mistaken for a validated one:
 *   signed-out  no session stored
 *   checking    a stored session is being validated against the server
 *   verified    the server confirmed it (fresh sign-in, or a successful /auth/me)
 *   unverified  a session is stored but the server could not confirm it right now (offline, busy,
 *               unexpected response). It is KEPT, not erased, and re-checked; only a 401 ends it.
 */
export type AuthStatus = "signed-out" | "checking" | "verified" | "unverified";

type AuthContextValue = {
  user: AuthUser | null;
  accessToken: string | null;
  /** A session is stored on this device. Not the same as verified: see `isSessionVerified`. */
  isAuthenticated: boolean;
  /** The server has confirmed the stored session. False while checking or unverified. */
  isSessionVerified: boolean;
  authStatus: AuthStatus;
  /** Why the last check could not confirm the session (only while `authStatus` is "unverified"). */
  authCheckFailure: AuthCheckFailure | null;
  /** Validates the stored session again. Safe to call at any time; does nothing without a session. */
  retryAuthValidation: () => Promise<void>;
  isHydrated: boolean;
  isLoading: boolean;
  pendingVerificationEmail: string | null;
  useMockAuth: boolean;
  signIn: (input: SignInInput) => Promise<SignInResult>;
  signUp: (input: SignUpInput) => Promise<SignUpResult>;
  verifyEmail: (code: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  signOut: () => Promise<void>;
};

// Re-check timings (milliseconds). An UNVERIFIED session is retried often so it recovers on its own;
// a VERIFIED one is re-checked rarely so a revoked or expired session is noticed without a restart.
const UNVERIFIED_RECHECK_INTERVAL_MS = 60_000;
const UNVERIFIED_FOREGROUND_MIN_GAP_MS = 15_000;
const VERIFIED_RECHECK_INTERVAL_MS = 30 * 60_000;
const VERIFIED_FOREGROUND_MIN_GAP_MS = 5 * 60_000;
// Several requests can be rejected with 401 at once; they trigger one re-check.
const UNAUTHORIZED_RECHECK_MIN_GAP_MS = 5_000;

type StoredAuthState = {
  accessToken: string;
  user: AuthUser;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [pendingVerificationPassword, setPendingVerificationPassword] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>("signed-out");
  const [authCheckFailure, setAuthCheckFailure] = useState<AuthCheckFailure | null>(null);

  // The session this device holds right now (React state and storage), or null. It is updated
  // SYNCHRONOUSLY, and every asynchronous step compares the token it started with against it before
  // changing anything. So a request or timer that belongs to an older session (one that was signed
  // out, or replaced by a new sign-in) can never restore that session, clear the new one, or mark it
  // verified or unverified.
  const sessionRef = useRef<{ token: string; user: AuthUser } | null>(null);

  // Identifies the latest session event (a validation, a sign-in, a sign-out). A validation that
  // finishes after a newer event is discarded as well.
  const sessionEventRef = useRef(0);
  const validationInFlightRef = useRef(false);
  const lastValidationAtRef = useRef(0);
  const lastUnauthorizedCheckAtRef = useRef(0);

  // Writes to the stored session run one at a time, and each one that REPLACES the session bumps
  // the event BEFORE it writes. A slow validation's "refresh the stored profile" write is queued
  // behind a newer sign-in/out and re-checks the event when its turn comes, so it can never land
  // last and put an old account's session back into storage (storage is also where History reads
  // the current account from).
  const sessionWriteChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const runSessionWrite = <T,>(task: () => Promise<T>): Promise<T> => {
    const run = sessionWriteChainRef.current.then(task, task);
    sessionWriteChainRef.current = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const persistSession = async (nextUser: AuthUser, nextToken: string) => {
    const payload: StoredAuthState = {
      user: nextUser,
      accessToken: nextToken,
    };

    // A different token replacing the current one ends the old session's requests too (another account
    // signing in must not receive, or act on, what the previous account's calls were still fetching).
    const replacedToken = sessionRef.current?.token;
    await runSessionWrite(async () => {
      sessionEventRef.current += 1;
      await AsyncStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
    });
    if (replacedToken && replacedToken !== nextToken) endSessionRequests(replacedToken);
    resumeSessionRequests(nextToken);
    sessionRef.current = { token: nextToken, user: nextUser };
    setUser(nextUser);
    setAccessToken(nextToken);
    // The server has just issued this token to this person, so it is verified.
    setAuthCheckFailure(null);
    setAuthStatus("verified");
  };

  // Ends the session on this device. Only the stored session is removed: reports, groups and every
  // other piece of local data are untouched (they belong to the account, not to the session).
  const clearSession = async () => {
    // Synchronously and FIRST: from this instant no scheduled or in-flight check may act on the old
    // session, even before the storage write below has finished.
    const endedToken = sessionRef.current?.token;
    sessionRef.current = null;
    // Still synchronously: the old session's requests that are in flight are cancelled, and any later call
    // with its token is refused (utils/api.ts), so nothing can reach the server as the previous user, or
    // fail "in the background" after the person has signed out.
    endSessionRequests(endedToken);
    globalErrors.sessionEnded();
    await runSessionWrite(async () => {
      sessionEventRef.current += 1;
      await AsyncStorage.removeItem(AUTH_STORAGE_KEY);
    });
    setUser(null);
    setAccessToken(null);
    setAuthCheckFailure(null);
    setAuthStatus("signed-out");
  };

  /**
   * Asks the server whether a stored session is still valid, and records the answer.
   *   confirmed          -> verified (and the stored profile is refreshed)
   *   401                -> the session really is over: it is cleared (the only answer that does)
   *   anything else      -> the stored session is KEPT and marked unverified with a reason; it is
   *                         never reported as verified and never erased on an uncertain answer
   * See utils/authValidation.ts for the exact rule and why 403 / 5xx / odd responses are not "invalid".
   *
   * `quiet` is for background checks: the status is not flipped to "checking" while it runs, so a
   * verified session does not flicker. It is a no-op if `token` is no longer the current session.
   */
  const validateStoredSession = useCallback(
    async (token: string, cachedUser: AuthUser, options: { quiet?: boolean } = {}) => {
      if (sessionRef.current?.token !== token) {
        return; // this check was meant for a session that is gone or has been replaced
      }
      if (validationInFlightRef.current) {
        return;
      }
      validationInFlightRef.current = true;
      lastValidationAtRef.current = Date.now();
      const event = ++sessionEventRef.current;
      if (!options.quiet) {
        setAuthStatus("checking");
      }

      const isStale = () => event !== sessionEventRef.current || sessionRef.current?.token !== token;

      try {
        let resolvedUser: AuthUser;
        try {
          resolvedUser = await authService.me(token);
        } catch (error) {
          if (isStale()) return;

          const { sessionInvalid, failure } = classifyAuthCheckError(error);
          if (sessionInvalid) {
            console.warn("Auth session rejected by the server, clearing session:", error);
            await clearSession();
            return;
          }

          // Inconclusive. If the token's own expiry has passed on this device say so, because the
          // person will almost certainly have to sign in again as soon as the server is reachable;
          // the server's answer, not the device clock, still decides.
          const reportedFailure: AuthCheckFailure = isTokenLocallyExpired(token) ? "expired" : failure;
          console.warn(
            `Auth session could not be verified (${reportedFailure}); keeping the stored session:`,
            error
          );
          sessionRef.current = { token, user: sessionRef.current?.user ?? cachedUser };
          setAccessToken(token);
          setUser(sessionRef.current.user);
          setAuthCheckFailure(reportedFailure);
          setAuthStatus("unverified");
          return;
        }

        if (isStale()) return;

        // Confirmed. Refreshing the stored profile is best effort: failing to save it must not turn
        // a confirmed session into anything else.
        try {
          await runSessionWrite(async () => {
            // Re-checked when this write's turn comes: a sign-in/out that happened meanwhile wins.
            if (isStale()) return;
            await AsyncStorage.setItem(
              AUTH_STORAGE_KEY,
              JSON.stringify({ accessToken: token, user: resolvedUser } as StoredAuthState)
            );
          });
        } catch (error) {
          console.warn("Could not refresh the stored profile:", error);
        }
        if (isStale()) return;

        sessionRef.current = { token, user: resolvedUser };
        setAccessToken(token);
        setUser(resolvedUser);
        setAuthCheckFailure(null);
        setAuthStatus("verified");
      } finally {
        validationInFlightRef.current = false;
      }
    },
    // clearSession and runSessionWrite only use refs and stable state setters, so this callback can
    // stay stable.
    []
  );

  useEffect(() => {
    const hydrateAuth = async () => {
      try {
        const rawState = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
        if (!rawState) {
          return;
        }

        const parsed = JSON.parse(rawState) as StoredAuthState;

        if (!parsed?.accessToken || !parsed?.user) {
          await clearSession();
          return;
        }

        sessionRef.current = { token: parsed.accessToken, user: parsed.user };
        await validateStoredSession(parsed.accessToken, parsed.user);
      } catch (error) {
        console.error("Failed to hydrate auth state:", error);
      } finally {
        setIsHydrated(true);
      }
    };

    hydrateAuth();
  }, []);

  // Explicit retry (the "Try again" button): shows "checking" while it runs.
  const retryAuthValidation = useCallback(async () => {
    const session = sessionRef.current;
    if (!session) {
      return;
    }
    await validateStoredSession(session.token, session.user);
  }, [validateStoredSession]);

  // Background re-check (timers, foreground, a 401 elsewhere): same rule, but quiet.
  const revalidateInBackground = useCallback(() => {
    const session = sessionRef.current;
    if (!session) {
      return;
    }
    // Nobody awaits a background check, so a failure inside it (a storage error while clearing the session) is
    // logged here instead of surfacing as an unhandled rejection.
    validateStoredSession(session.token, session.user, { quiet: true }).catch((error) => {
      console.warn("Background session check failed:", error);
    });
  }, [validateStoredSession]);

  // Centralised 401 handling: ANY authenticated API request that the server rejects with 401 (see
  // setUnauthorizedHandler in utils/api.ts) leads here. It does not trust that single answer: it
  // re-validates the session against /auth/me, which clears it only on a 401 of its own. A rejection
  // that belongs to an older session (a different token) is ignored. Local reports and groups are
  // never touched.
  useEffect(() => {
    setUnauthorizedHandler((rejectedToken) => {
      const session = sessionRef.current;
      if (!session || session.token !== rejectedToken) {
        return;
      }
      const now = Date.now();
      if (now - lastUnauthorizedCheckAtRef.current < UNAUTHORIZED_RECHECK_MIN_GAP_MS) {
        return;
      }
      lastUnauthorizedCheckAtRef.current = now;
      revalidateInBackground();
    });
    return () => setUnauthorizedHandler(null);
  }, [revalidateInBackground]);

  // Lets the global error policy (utils/globalErrors.ts) ask, at any instant, whether somebody is signed in.
  // It reads the same synchronous reference every check here trusts, not React state, which is a render
  // behind a sign-out: a background failure arriving in that gap is still recognised as "after sign-out".
  useEffect(() => {
    globalErrors.setSignedInProbe(() => sessionRef.current !== null);
    return () => globalErrors.setSignedInProbe(null);
  }, []);

  // Keep the session honest for as long as the app stays open: re-check when the app returns to the
  // foreground (a laptop that was asleep, a phone that left a dead zone) and on a timer. A verified
  // session is re-checked rarely so a revoked or expired one is noticed without a restart; an
  // unverified one is retried often so it recovers on its own. A 401 ends it; anything else leaves it
  // as it is.
  useEffect(() => {
    if (authStatus !== "verified" && authStatus !== "unverified") {
      return;
    }

    const unverified = authStatus === "unverified";
    const minGapMs = unverified ? UNVERIFIED_FOREGROUND_MIN_GAP_MS : VERIFIED_FOREGROUND_MIN_GAP_MS;
    const intervalMs = unverified ? UNVERIFIED_RECHECK_INTERVAL_MS : VERIFIED_RECHECK_INTERVAL_MS;

    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      if (Date.now() - lastValidationAtRef.current < minGapMs) return;
      revalidateInBackground();
    });
    const timer = setInterval(revalidateInBackground, intervalMs);

    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [authStatus, revalidateInBackground]);

  const signIn = async (input: SignInInput): Promise<SignInResult> => {
    setIsLoading(true);

    try {
      const result = await authService.signIn(input);

      if (result.status === "needs_verification") {
        setPendingVerificationEmail(result.email);
        setPendingVerificationPassword(input.password);
        await clearSession();
        return result;
      }

      await persistSession(result.user, result.session.accessToken);
      setPendingVerificationEmail(null);
      setPendingVerificationPassword(null);
      return result;
    } finally {
      setIsLoading(false);
    }
  };

  const signUp = async (input: SignUpInput): Promise<SignUpResult> => {
    setIsLoading(true);

    try {
      const result = await authService.signUp(input);
      if (result.status === "needs_verification") {
        setPendingVerificationEmail(result.email);
        setPendingVerificationPassword(input.password);
        await clearSession();
        return result;
      }

      await persistSession(result.user, result.session.accessToken);
      setPendingVerificationEmail(null);
      setPendingVerificationPassword(null);
      return result;
    } finally {
      setIsLoading(false);
    }
  };

  const verifyEmail = async (code: string): Promise<void> => {
    if (!pendingVerificationEmail || !pendingVerificationPassword) {
      throw new Error("No pending verification email found");
    }

    setIsLoading(true);

    try {
      await authService.verifyEmail({
        email: pendingVerificationEmail,
        code,
      });

      try {
        const signInResult = await authService.signIn({
          email: pendingVerificationEmail,
          password: pendingVerificationPassword,
        });

        if (signInResult.status !== "authenticated") {
          throw new Error("Verification completed. Please sign in manually.");
        }

        await persistSession(signInResult.user, signInResult.session.accessToken);
        setPendingVerificationEmail(null);
        setPendingVerificationPassword(null);
      } catch {
        setPendingVerificationEmail(null);
        setPendingVerificationPassword(null);
        throw new Error("Verification completed. Please sign in with your password.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const resendVerification = async () => {
    if (!pendingVerificationEmail) {
      throw new Error("No pending verification email found");
    }

    setIsLoading(true);
    try {
      await authService.resendVerification(pendingVerificationEmail);
    } finally {
      setIsLoading(false);
    }
  };

  const signOut = async () => {
    setIsLoading(true);
    try {
      await clearSession();
      setPendingVerificationEmail(null);
      setPendingVerificationPassword(null);
    } finally {
      setIsLoading(false);
    }
  };

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      accessToken,
      isAuthenticated: Boolean(user && accessToken),
      isSessionVerified: authStatus === "verified",
      authStatus,
      authCheckFailure,
      retryAuthValidation,
      isHydrated,
      isLoading,
      pendingVerificationEmail,
      useMockAuth: authService.useMock,
      signIn,
      signUp,
      verifyEmail,
      resendVerification,
      signOut,
    }),
    [
      user,
      accessToken,
      authStatus,
      authCheckFailure,
      retryAuthValidation,
      isHydrated,
      isLoading,
      pendingVerificationEmail,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
};
