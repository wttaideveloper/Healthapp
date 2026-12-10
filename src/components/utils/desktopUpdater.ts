// The page's side of the in-app update. Only the macOS desktop app provides
// `window.healthAgeDesktop.updater` (electron/preload.cjs); everywhere else the state stays null
// and nothing here does anything. All the real work happens in the main process; this keeps the
// latest state for the screens, and which notice was postponed.
import {
  getDesktopNoticeKey,
  isDesktopUpdateOffered,
  parseDesktopUpdateState,
  type DesktopUpdateState,
} from "./desktopUpdateCore";

type BridgeAnswer = { ok: boolean; state?: unknown } | null;

type DesktopUpdaterBridge = {
  getState: () => Promise<BridgeAnswer>;
  check: () => Promise<BridgeAnswer>;
  download: () => Promise<BridgeAnswer>;
  cancel: () => Promise<BridgeAnswer>;
  install: () => Promise<BridgeAnswer>;
  onState: (listener: (state: unknown) => void) => () => void;
};

export type DesktopUpdateSnapshot = {
  /** null when this app cannot update itself (or has not said yet). */
  state: DesktopUpdateState | null;
  /** Notices postponed in this app session (see getDesktopNoticeKey). */
  dismissedKeys: ReadonlySet<string>;
};

const getBridge = (): DesktopUpdaterBridge | undefined =>
  typeof window === "undefined"
    ? undefined
    : (window as unknown as { healthAgeDesktop?: { updater?: DesktopUpdaterBridge } }).healthAgeDesktop?.updater;

let snapshot: DesktopUpdateSnapshot = { state: null, dismissedKeys: new Set() };
const listeners = new Set<() => void>();
let connected = false;

const publish = (next: DesktopUpdateSnapshot): void => {
  snapshot = next;
  listeners.forEach((listener) => listener());
};

const accept = (value: unknown): DesktopUpdateState | null => {
  const state = parseDesktopUpdateState(value);
  if (state) publish({ ...snapshot, state });
  return state;
};

const connect = (): void => {
  const bridge = getBridge();
  if (connected || !bridge) return;
  connected = true;
  // Listen first, then ask: a change in between cannot be missed.
  bridge.onState(accept);
  void ask("getState");
};

/** One request to the main process. Resolves with the state afterwards, or null; never rejects. */
const ask = async (
  request: "getState" | "check" | "download" | "cancel" | "install"
): Promise<DesktopUpdateState | null> => {
  const bridge = getBridge();
  if (!bridge) return null;
  try {
    const answer = await bridge[request]();
    return answer?.ok ? accept(answer.state) : null;
  } catch (error) {
    console.warn("[DesktopUpdate] request failed:", error instanceof Error ? error.message : String(error));
    return null;
  }
};

export const subscribeDesktopUpdate = (listener: () => void): (() => void) => {
  listeners.add(listener);
  connect();
  return () => {
    listeners.delete(listener);
  };
};

export const getDesktopUpdateSnapshot = (): DesktopUpdateSnapshot => snapshot;

export const checkDesktopUpdate = () => {
  connect();
  return ask("check");
};
export const cancelDesktopUpdate = () => ask("cancel");
export const installDesktopUpdate = () => ask("install");

export const downloadDesktopUpdate = (): Promise<DesktopUpdateState | null> => {
  // Asking for the download brings a postponed notice back, so its progress can be seen.
  const offerKey = getDesktopNoticeKey(snapshot.state);
  if (offerKey && snapshot.dismissedKeys.has(offerKey)) {
    const dismissedKeys = new Set(snapshot.dismissedKeys);
    dismissedKeys.delete(offerKey);
    publish({ ...snapshot, dismissedKeys });
  }
  connect();
  return ask("download");
};

/** "Later": hides the floating notice for the update as it stands now. */
export const dismissDesktopNotice = (): void => {
  const key = getDesktopNoticeKey(snapshot.state);
  if (!key || snapshot.dismissedKeys.has(key)) return;
  publish({ ...snapshot, dismissedKeys: new Set(snapshot.dismissedKeys).add(key) });
};

/**
 * "Update Now" from anywhere in the app. True when the in-app updater has taken it from here; false
 * when it has nothing to offer (not this platform, not on the update server yet, or unreachable), so
 * the caller can open the download page instead.
 */
export const startDesktopUpdate = async (): Promise<boolean> => isDesktopUpdateOffered(await downloadDesktopUpdate());
