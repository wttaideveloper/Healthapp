// Knowing when a person has come BACK from the store after tapping "Update Now". Pure, so it runs under `node --test`.
//
// Opening the store is not an update. The app only checks again once it has really been left (it went to the background or
// became inactive) and then returned to the foreground. An "active" event on its own, before the app was ever left, is not a
// return.

export type ReturnTracker = {
  /** "Update Now" opened the store and the person has not been verified since. */
  awaiting: boolean;
  /** The app has left the foreground since then. */
  left: boolean;
};

export const idleTracker: ReturnTracker = { awaiting: false, left: false };

/** "Update Now" has just opened the store. */
export const afterStoreOpened = (): ReturnTracker => ({ awaiting: true, left: false });

/**
 * Feeds one AppState change in. `verify` is true exactly once per trip to the store: when the app comes back to the foreground
 * after having left it. Changes that have nothing to do with a pending update leave the tracker alone.
 */
export const onAppStateChange = (tracker: ReturnTracker, next: string): { tracker: ReturnTracker; verify: boolean } => {
  if (!tracker.awaiting) return { tracker, verify: false };
  if (next === "background" || next === "inactive") {
    return { tracker: tracker.left ? tracker : { awaiting: true, left: true }, verify: false };
  }
  if (next === "active" && tracker.left) return { tracker: idleTracker, verify: true };
  return { tracker, verify: false };
};
