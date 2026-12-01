/**
 * Opens Stripe pages (Checkout to subscribe, the billing portal to manage) in the user's default
 * browser when the web app runs inside the Windows / macOS desktop app (Electron).
 *
 * Why: the desktop window may only show the app's own pages, so the web flow's
 * `window.location.assign(stripeUrl)` was blocked there - silently, with nothing opening. The
 * desktop app instead exposes a narrow `window.healthAgeDesktop.billing` bridge (electron/preload.cjs)
 * whose main-process side only opens a Stripe URL of the right kind (electron/billing.cjs). In a
 * normal browser there is no bridge and the unchanged same-window redirect is used.
 */

type DesktopBillingResult = { ok: true } | { ok: false; code?: string };

type DesktopBillingBridge = {
  openCheckout: (url: string) => Promise<DesktopBillingResult>;
  openPortal: (url: string) => Promise<DesktopBillingResult>;
};

export type BillingPageKind = "checkout" | "portal";

export const EXTERNAL_BILLING_OPEN_FAILED = "EXTERNAL_BILLING_OPEN_FAILED";

/** The desktop app could not open the Stripe page in the browser. Nothing was started or charged. */
export class ExternalBillingOpenError extends Error {
  readonly code = EXTERNAL_BILLING_OPEN_FAILED;

  constructor(message = "The Stripe page could not be opened in the browser.") {
    super(message);
    this.name = "ExternalBillingOpenError";
  }
}

export const isExternalBillingOpenError = (error: unknown): error is ExternalBillingOpenError =>
  error instanceof ExternalBillingOpenError ||
  (typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === EXTERNAL_BILLING_OPEN_FAILED);

const getDesktopBilling = (): DesktopBillingBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { billing?: DesktopBillingBridge } }).healthAgeDesktop?.billing;

/** True inside the Windows / macOS desktop app, which can open Stripe in the user's browser. */
export const isDesktopBillingAvailable = (): boolean => getDesktopBilling() !== undefined;

// The main process answers as soon as the operating system has been handed the link. A call that
// never answers must not leave the Subscribe button on "Processing..." for good.
const OPEN_TIMEOUT_MS = 15_000;

/**
 * Desktop app: opens `url` in the user's default browser and resolves true. Throws
 * ExternalBillingOpenError if it could not be opened (the URL was refused, the system could not
 * start a browser, or the call timed out). Browser: resolves false without doing anything, so the
 * caller falls back to its normal redirect.
 */
export const openBillingPageInDesktopBrowser = async (
  kind: BillingPageKind,
  url: string
): Promise<boolean> => {
  const bridge = getDesktopBilling();
  if (!bridge) {
    return false;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const request = kind === "checkout" ? bridge.openCheckout(url) : bridge.openPortal(url);
    const result = await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ExternalBillingOpenError("Timed out opening the browser.")), OPEN_TIMEOUT_MS);
      }),
    ]);
    if (!result || result.ok !== true) {
      throw new ExternalBillingOpenError();
    }
    return true;
  } catch (error) {
    if (isExternalBillingOpenError(error)) {
      throw error;
    }
    throw new ExternalBillingOpenError();
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
};
