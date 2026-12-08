// Pure navigation-state rules for switching between DrawerNavigator's two shells. No React /
// React Native imports so it can be unit tested.
//
// Why this exists: the desktop shell (WebNavigator: one stack with a top navbar) and the mobile
// shell (a Stack whose "Drawer" route holds a Drawer + bottom tabs) are different navigators.
// Crossing the width breakpoint (shellBreakpoints.ts) unmounts one and mounts the other, and the
// new navigator only keeps routes it registers under the same name at its own level. Without help:
// - mobile -> desktop: everything lives inside the "Drawer" route, which the desktop stack does not
//   have, so the user was always thrown back to Home;
// - desktop -> mobile: the open screen survived at the Stack level, outside the drawer, where Home
//   and the drawer menu cannot be reached (navigate("Main") had nowhere to go).
// These functions describe where the open screen belongs in the other shell. Route keys are kept,
// so screen drafts (components/utils/screenDraft.ts) find their in-progress values again.

export type ShellRoute = {
  name: string;
  key?: string;
  params?: object;
  state?: ShellState;
};

export type ShellState = {
  index?: number;
  routes: ShellRoute[];
};

/** Screens registered in WebNavigator's stack. Keep in sync with DrawerNavigator.tsx. */
export const DESKTOP_SHELL_ROUTES: readonly string[] = [
  "Main",
  "success",
  "cancel",
  "Purchase",
  "HistoryScreen",
  "AboutAppScreen",
  "ReportSettings",
  "PrintScreen",
  "healthAgeTest",
  "QuestionsScreen",
  "InterestScreen",
  "ReportScreen",
  "GroupDetailsScreen",
  "FilterScreen",
  "Account",
];

/** Screens registered in the mobile shell's drawer (DrawerScreens). Keep in sync with DrawerNavigator.tsx. */
export const MOBILE_DRAWER_ROUTES: readonly string[] = [
  "Main",
  "Profile",
  "Purchase",
  "HistoryScreen",
  "GroupDetailsScreen",
  "healthAgeTest",
  "QuestionsScreen",
  "InterestScreen",
  "ReportScreen",
  "ReportSettings",
  "AboutAppScreen",
  "PrintScreen",
  "FilterScreen",
];

/** The assessment screens, in the order the desktop stack pushes them. */
const ASSESSMENT_FLOW = ["healthAgeTest", "QuestionsScreen", "InterestScreen"];

/** Mobile bottom tabs that have their own desktop screen. Home opens on Home. */
const TAB_TO_DESKTOP_ROUTE: Record<string, string> = {
  Purchase: "Purchase",
  History: "HistoryScreen",
  About: "AboutAppScreen",
  Account: "Account",
};

/**
 * Desktop screens that exist on mobile only as a bottom tab (inside the drawer's Main route),
 * not as a drawer screen.
 */
const DESKTOP_TO_TAB_ROUTE: Record<string, string> = {
  AboutAppScreen: "About",
  Account: "Account",
};

/**
 * The focused child route. A stack without an index focuses its last route; a drawer or tab
 * state without one focuses its first (the same defaults React Navigation rehydrates with).
 */
const focusedRoute = (
  state: ShellState | undefined,
  whenNoIndex: "last" | "first"
): ShellRoute | undefined => {
  if (!state?.routes?.length) return undefined;
  const index =
    typeof state.index === "number"
      ? state.index
      : whenNoIndex === "last"
        ? state.routes.length - 1
        : 0;
  return state.routes[index];
};

/** Name, key and params only: nested state belongs to the old shell's navigators. */
const carry = (route: ShellRoute): ShellRoute => ({
  name: route.name,
  ...(route.key ? { key: route.key } : null),
  ...(route.params !== undefined ? { params: route.params } : null),
});

// A new object each time: it ends up stored in navigation state.
const homeOnlyDesktop = (): ShellState => ({ index: 0, routes: [{ name: "Main" }] });

/**
 * Desktop stack state for what is open in the mobile shell. Home (or a screen the desktop shell
 * does not have) gives a plain Home stack. An assessment screen also brings the earlier assessment
 * screens, in order, so Back inside the flow works as it does in a desktop-started assessment.
 */
export function desktopStateFromMobile(mobile: ShellState | undefined): ShellState {
  const top = focusedRoute(mobile, "last");
  if (!top) return homeOnlyDesktop();

  let drawer: ShellState | undefined;
  let leaf: ShellRoute | undefined = top;

  if (top.name === "Drawer") {
    drawer = top.state;
    leaf = focusedRoute(drawer, "first");
    if (leaf?.name === "Main") {
      const tab = focusedRoute(leaf.state, "first");
      const target = tab ? TAB_TO_DESKTOP_ROUTE[tab.name] : undefined;
      // The tab's key comes along so the screen's draft (e.g. History search and selection) does too.
      return target && tab
        ? { index: 1, routes: [{ name: "Main" }, { name: target, ...(tab.key ? { key: tab.key } : null) }] }
        : homeOnlyDesktop();
    }
  }

  if (!leaf || leaf.name === "Main" || !DESKTOP_SHELL_ROUTES.includes(leaf.name)) {
    return homeOnlyDesktop();
  }

  const routes: ShellRoute[] = [{ name: "Main" }];
  const flowPosition = ASSESSMENT_FLOW.indexOf(leaf.name);
  if (flowPosition > 0 && drawer) {
    for (const earlierName of ASSESSMENT_FLOW.slice(0, flowPosition)) {
      const earlier = drawer.routes.find((route) => route.name === earlierName);
      if (earlier?.key) routes.push(carry(earlier));
    }
  }
  routes.push(carry(leaf));

  return { index: routes.length - 1, routes };
}

/**
 * Mobile Stack state for what is open in the desktop shell: everything goes inside the "Drawer"
 * route, where the mobile shell keeps its screens, so Home, Back and the drawer menu work. The
 * drawer holds each screen once, so for repeated names the latest desktop entry wins. Home (or a
 * screen the drawer does not have) gives the drawer on Home.
 */
export function mobileStateFromDesktop(desktop: ShellState | undefined): ShellState {
  const leaf = focusedRoute(desktop, "last");
  const homeOnly: ShellState = { index: 0, routes: [{ name: "Drawer" }] };
  const tab = leaf ? DESKTOP_TO_TAB_ROUTE[leaf.name] : undefined;
  if (leaf && tab) {
    // Open the drawer on Home's tabs with that tab focused, keeping the screen's key.
    return {
      index: 0,
      routes: [
        {
          name: "Drawer",
          state: {
            index: 0,
            routes: [{ name: "Main", state: { index: 0, routes: [{ ...carry(leaf), name: tab }] } }],
          },
        },
      ],
    };
  }
  if (!leaf || leaf.name === "Main" || !MOBILE_DRAWER_ROUTES.includes(leaf.name)) {
    return homeOnly;
  }

  const drawerRoutes: ShellRoute[] = [{ name: "Main" }];
  for (const route of desktop?.routes ?? []) {
    if (route.name === "Main" || !MOBILE_DRAWER_ROUTES.includes(route.name)) continue;
    const sameName = drawerRoutes.findIndex((existing) => existing.name === route.name);
    if (sameName >= 0) drawerRoutes.splice(sameName, 1);
    drawerRoutes.push(carry(route));
  }

  const focusedIndex = drawerRoutes.findIndex((route) => route.name === leaf.name);
  return {
    index: 0,
    routes: [{ name: "Drawer", state: { index: Math.max(focusedIndex, 0), routes: drawerRoutes } }],
  };
}

/**
 * Marks the reset that moves screens into the other shell. Screens are removed from the old
 * navigator and recreated (same route keys) in the new one; screenDraft's removal listener uses
 * this mark to tell that apart from the user really leaving a screen.
 */
const SHELL_SWITCH_MARK = "__healthAgeShellSwitch";

export const markShellSwitch = <A extends object>(action: A): A =>
  ({ ...action, [SHELL_SWITCH_MARK]: true }) as A;

export const isShellSwitchAction = (action: unknown): boolean =>
  Boolean(action && typeof action === "object" && (action as Record<string, unknown>)[SHELL_SWITCH_MARK]);
