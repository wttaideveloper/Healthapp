import React from "react";

import { getDesktopUpdateSnapshot, subscribeDesktopUpdate } from "./desktopUpdater";

/** The in-app update's current state, kept up to date. `state` is null outside the macOS desktop app. */
export const useDesktopUpdate = () =>
  React.useSyncExternalStore(subscribeDesktopUpdate, getDesktopUpdateSnapshot, getDesktopUpdateSnapshot);
