// Run with: node --test src/navigation/sessionRestore.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  createSessionRestore,
  DRAFTS_STORAGE_KEY,
  MAX_HISTORY_ENTRIES,
  NAVIGATION_STORAGE_KEY,
  restorableState,
} from "./sessionRestore.ts";
import { arrivedByHistory, watchHistoryTraversal } from "./historyTraversal.ts";
import { buildLinkingConfig } from "./linking.ts";

const memory = () => {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
};

const drafts = { drafts: [["form-1", { step: 7 }]] as [string, Record<string, unknown>][], groups: [] as [string, string[]][] };
const state = { index: 0, routes: [{ name: "InitialScreen", key: "i-1" }] };

test("drafts and history entries come back for the same account", () => {
  const store = memory();
  const first = createSessionRestore({ store, accountId: () => "account-a" });
  first.saveDrafts(drafts);
  first.remember("entry-1", "/app/ReportScreen", state);

  const reloaded = createSessionRestore({ store, accountId: () => "account-a" });
  assert.deepEqual(reloaded.loadDrafts(), drafts);
  assert.deepEqual(reloaded.recall("entry-1", "/app/ReportScreen"), state);
  assert.equal(reloaded.restoredFor("account-a"), true);
});

test("another account, or nobody, never receives it: it is destroyed", () => {
  for (const next of ["account-b", null]) {
    const store = memory();
    const first = createSessionRestore({ store, accountId: () => "account-a" });
    first.saveDrafts(drafts);
    first.remember("entry-1", "/app/ReportScreen", state);

    const reloaded = createSessionRestore({ store, accountId: () => next });
    assert.equal(reloaded.loadDrafts(), null);
    assert.equal(reloaded.recall("entry-1", "/app/ReportScreen"), undefined);
    assert.equal(store.items.size, 0);
  }
});

test("a page still open as one account never hands its data to the account another tab signed in as", () => {
  const store = memory();
  let signedIn: string | null = "account-a";
  const open = createSessionRestore({ store, accountId: () => signedIn });
  signedIn = "account-b"; // another tab
  open.saveDrafts(drafts); // this page saves as it closes
  open.remember("entry-1", "/app/ReportScreen", state);

  const reloaded = createSessionRestore({ store, accountId: () => signedIn });
  assert.equal(reloaded.loadDrafts(), null);
  assert.equal(reloaded.recall("entry-1", "/app/ReportScreen"), undefined);
  assert.equal(store.items.size, 0);
});

test("a session that ends after the page loaded is detected", () => {
  const store = memory();
  createSessionRestore({ store, accountId: () => "account-a" }).saveDrafts(drafts);
  const reloaded = createSessionRestore({ store, accountId: () => "account-a" });
  assert.equal(reloaded.restoredFor(null), false);
  assert.equal(reloaded.restoredFor("account-b"), false);
});

test("what a guest entered stays theirs after signing in", () => {
  const store = memory();
  let account: string | null = null;
  const open = createSessionRestore({ store, accountId: () => account });
  account = "account-a";
  open.adopt("account-a"); // the guest signs in on this page
  open.saveDrafts(drafts);
  const reloaded = createSessionRestore({ store, accountId: () => account });
  assert.deepEqual(reloaded.loadDrafts(), drafts);
  assert.equal(reloaded.restoredFor("account-a"), true);
});

test("a history entry is only restored under its own id and address", () => {
  const session = createSessionRestore({ store: memory(), accountId: () => null });
  session.remember("entry-1", "/app/QuestionsScreen", state);
  assert.equal(session.recall("entry-2", "/app/QuestionsScreen"), undefined);
  assert.equal(session.recall("entry-1", "/app/success?session_id=x"), undefined);
});

test("only the most recent history entries are kept", () => {
  const session = createSessionRestore({ store: memory(), accountId: () => null });
  for (let i = 0; i < MAX_HISTORY_ENTRIES + 5; i++) session.remember(`entry-${i}`, "/app", state);
  assert.equal(session.recall("entry-4", "/app"), undefined);
  assert.deepEqual(session.recall("entry-5", "/app"), state);
  assert.deepEqual(session.recall(`entry-${MAX_HISTORY_ENTRIES + 4}`, "/app"), state);
});

test("damaged or unusable storage is ignored, never thrown", () => {
  const store = memory();
  store.setItem(DRAFTS_STORAGE_KEY, "{not json");
  store.setItem(NAVIGATION_STORAGE_KEY, JSON.stringify({ owner: null, data: "nonsense" }));
  const session = createSessionRestore({ store, accountId: () => null });
  assert.equal(session.loadDrafts(), null);
  assert.equal(session.recall("entry-1", "/app"), undefined);

  const full = createSessionRestore({
    store: { ...memory(), setItem: () => { throw new Error("quota"); } },
    accountId: () => null,
  });
  assert.doesNotThrow(() => full.saveDrafts(drafts));
});

test("the restorable state keeps names, keys, params and focus, and nothing a new navigator must decide", () => {
  const live = {
    stale: false, type: "stack", key: "stack-old", routeNames: ["Main", "ReportScreen"], index: 1,
    routes: [
      { name: "Main", key: "m-1", state: { stale: false, key: "tab-old", index: 0, history: [], routes: [{ name: "Home", key: "h-1" }] } },
      { name: "ReportScreen", key: "r-1", params: { reportData: { age: "52" } }, path: "/ReportScreen?x=1" },
    ],
  };
  assert.deepEqual(restorableState(live), {
    index: 1,
    routes: [
      { name: "Main", key: "m-1", state: { index: 0, routes: [{ name: "Home", key: "h-1" }] } },
      { name: "ReportScreen", key: "r-1", params: { reportData: { age: "52" } } },
    ],
  });
  assert.equal(restorableState(undefined), undefined);
  assert.equal(restorableState({ routes: [] }), undefined);
});

test("navigation opens a remembered state before reading anything out of the address", () => {
  const remembered = { routes: [{ name: "InitialScreen", key: "kept" }] };
  const linking = buildLinkingConfig("/app", (path) => (path === "/app/ReportScreen" ? remembered : undefined));
  const parse = linking.getStateFromPath!;
  assert.equal(parse("/app/ReportScreen", linking.config as any), remembered);
  assert.notEqual(parse("/app/about", linking.config as any), remembered);
  assert.ok(parse("/app/about", linking.config as any));
});

test("browser Back / Forward is told apart from actions in the page", () => {
  const listeners = new Map<string, () => void>();
  watchHistoryTraversal({ addEventListener: (type, listener) => void listeners.set(type, listener) });
  assert.equal(arrivedByHistory(), false);
  for (const action of ["pointerdown", "keydown", "click"]) {
    listeners.get("popstate")!();
    assert.equal(arrivedByHistory(), true);
    listeners.get(action)!();
    assert.equal(arrivedByHistory(), false, action);
  }
});
