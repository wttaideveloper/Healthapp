// Run with: node --test src/navigation/shellRoutes.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  desktopStateFromMobile,
  isShellSwitchAction,
  markShellSwitch,
  mobileStateFromDesktop,
} from "./shellRoutes.ts";

const drawerWith = (focusName: string, extra: Record<string, unknown>[] = []) => ({
  index: 0,
  routes: [
    {
      name: "Drawer",
      key: "Drawer-1",
      state: {
        index: 1 + extra.length,
        routes: [{ name: "Main", key: "Main-d" }, ...extra, { name: focusName, key: `${focusName}-k`, params: { a: 1 } }],
      },
    },
  ],
});

test("mobile -> desktop: Home (or no state yet) opens Home only", () => {
  assert.deepEqual(desktopStateFromMobile(undefined), { index: 0, routes: [{ name: "Main" }] });
  const home = { index: 0, routes: [{ name: "Drawer", state: { index: 0, routes: [{ name: "Main" }] } }] };
  assert.deepEqual(desktopStateFromMobile(home), { index: 0, routes: [{ name: "Main" }] });
});

test("mobile -> desktop: a drawer screen reopens with the same key and params above Home", () => {
  assert.deepEqual(desktopStateFromMobile(drawerWith("HistoryScreen")), {
    index: 1,
    routes: [{ name: "Main" }, { name: "HistoryScreen", key: "HistoryScreen-k", params: { a: 1 } }],
  });
});

test("mobile -> desktop: an assessment step brings the earlier steps, in order, with their keys", () => {
  const mobile = drawerWith("InterestScreen", [
    { name: "QuestionsScreen", key: "Q-k" },
    { name: "healthAgeTest", key: "F-k" },
  ]);
  const desktop = desktopStateFromMobile(mobile);
  assert.deepEqual(
    desktop.routes.map((route) => [route.name, route.key]),
    [
      ["Main", undefined],
      ["healthAgeTest", "F-k"],
      ["QuestionsScreen", "Q-k"],
      ["InterestScreen", "InterestScreen-k"],
    ]
  );
  assert.equal(desktop.index, 3);
});

test("mobile -> desktop: bottom tabs map to their desktop screens", () => {
  const onTab = (tab: string) => ({
    routes: [{ name: "Drawer", state: { index: 0, routes: [{ name: "Main", state: { index: 0, routes: [{ name: tab }] } }] } }],
  });
  assert.deepEqual(desktopStateFromMobile(onTab("Purchase")).routes.map((r) => r.name), ["Main", "Purchase"]);
  assert.deepEqual(desktopStateFromMobile(onTab("History")).routes.map((r) => r.name), ["Main", "HistoryScreen"]);
  assert.deepEqual(desktopStateFromMobile(onTab("Account")).routes.map((r) => r.name), ["Main", "Account"]);
  assert.deepEqual(desktopStateFromMobile(onTab("Home")).routes.map((r) => r.name), ["Main"]);
});

test("mobile -> desktop: a tab screen keeps its route key (its draft comes along)", () => {
  const mobile = {
    routes: [{ name: "Drawer", state: { index: 0, routes: [{ name: "Main", state: { index: 1, routes: [{ name: "Home", key: "Home-k" }, { name: "History", key: "History-k" }] } }] } }],
  };
  assert.equal(desktopStateFromMobile(mobile).routes[1].key, "History-k");
});

test("desktop -> mobile: the open screen goes inside the drawer (Home reachable), keeping keys", () => {
  const desktop = {
    index: 2,
    routes: [
      { name: "Main", key: "Main-w" },
      { name: "healthAgeTest", key: "F-k", params: { p: 1 } },
      { name: "QuestionsScreen", key: "Q-k", params: { q: 1 } },
    ],
  };
  const mobile = mobileStateFromDesktop(desktop);
  assert.equal(mobile.routes.length, 1);
  assert.equal(mobile.routes[0].name, "Drawer");
  const drawer = mobile.routes[0].state!;
  assert.deepEqual(
    drawer.routes.map((route) => [route.name, route.key]),
    [
      ["Main", undefined],
      ["healthAgeTest", "F-k"],
      ["QuestionsScreen", "Q-k"],
    ]
  );
  assert.equal(drawer.routes[drawer.index!].name, "QuestionsScreen");
});

test("desktop -> mobile: Home on top (even above older screens) gives the drawer on Home", () => {
  const desktop = {
    index: 2,
    routes: [{ name: "Main" }, { name: "healthAgeTest", key: "F-k" }, { name: "Main", key: "Main-2" }],
  };
  assert.deepEqual(mobileStateFromDesktop(desktop), { index: 0, routes: [{ name: "Drawer" }] });
});

test("desktop -> mobile: repeated screens keep only the latest entry, which is focused", () => {
  const desktop = {
    index: 3,
    routes: [
      { name: "Main" },
      { name: "healthAgeTest", key: "old" },
      { name: "Purchase", key: "P" },
      { name: "healthAgeTest", key: "new" },
    ],
  };
  const drawer = mobileStateFromDesktop(desktop).routes[0].state!;
  assert.deepEqual(drawer.routes.map((route) => route.key ?? route.name), ["Main", "P", "new"]);
  assert.equal(drawer.routes[drawer.index!].key, "new");
});

test("desktop -> mobile: checkout result pages (no mobile equivalent) open Home", () => {
  assert.deepEqual(
    mobileStateFromDesktop({ routes: [{ name: "Main" }, { name: "success" }] }),
    { index: 0, routes: [{ name: "Drawer" }] }
  );
});

test("shell-switch mark survives spreading, as React Navigation does when dispatching", () => {
  const marked = markShellSwitch({ type: "RESET", payload: {} });
  assert.equal(isShellSwitchAction({ ...marked, source: "x" }), true);
  assert.equal(isShellSwitchAction({ type: "RESET", payload: {} }), false);
  assert.equal(isShellSwitchAction(undefined), false);
});

test("desktop -> mobile: the desktop Account screen reopens as the Account tab, keeping its key", () => {
  const mobile = mobileStateFromDesktop({
    index: 1,
    routes: [{ name: "Main" }, { name: "Account", key: "Account-k" }],
  });
  const drawer = mobile.routes[0].state!;
  const main = drawer.routes[drawer.index!];
  assert.equal(main.name, "Main");
  const tab = main.state!.routes[main.state!.index!];
  assert.equal(tab.name, "Account");
  assert.equal(tab.key, "Account-k");
});

