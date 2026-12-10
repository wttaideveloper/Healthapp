"use strict";

// Run with: node --test electron/dialogs.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const { DIALOG_SHOW_CHANNEL, createDialogQueue, handleDialogRequest } = require("./dialogs.cjs");

/** A message box that records what it was asked to show and answers with `response`. */
const messageBox = (response) => {
  const shown = [];
  return { shown, show: async (options) => (shown.push(options), { response }) };
};

test("an alert shows the message with a single OK button", async () => {
  const box = messageBox(0);
  const result = await handleDialogRequest({ isTrusted: true, request: { kind: "alert", message: "Saved" }, showMessageBox: box.show });
  assert.equal(result.ok, true);
  assert.equal(box.shown.length, 1);
  assert.equal(box.shown[0].message, "Saved");
  assert.deepEqual(box.shown[0].buttons, ["OK"]);
});

test("a confirmation is true only for OK; Cancel, Escape and the close button are 'no'", async () => {
  for (const [response, confirmed] of [[0, true], [1, false]]) {
    const box = messageBox(response);
    const result = await handleDialogRequest({ isTrusted: true, request: { kind: "confirm", message: "Delete?" }, showMessageBox: box.show });
    assert.deepEqual(result, { ok: true, confirmed });
    assert.deepEqual(box.shown[0].buttons, ["OK", "Cancel"]);
    assert.equal(box.shown[0].cancelId, 1, "closing the box counts as Cancel");
  }
});

test("a sender that is not the app's own page, or a malformed request, shows nothing", async () => {
  const box = messageBox(0);
  const refused = [
    { isTrusted: false, request: { kind: "confirm", message: "x" } },
    ...[null, undefined, "confirm", {}, { kind: "confirm" }, { kind: "confirm", message: 7 }, { kind: "other", message: "x" }].map(
      (request) => ({ isTrusted: true, request })
    ),
  ];
  for (const input of refused) {
    assert.deepEqual(await handleDialogRequest({ ...input, showMessageBox: box.show }), { ok: false, confirmed: false });
  }
  assert.equal(box.shown.length, 0);
});

test("a very long message is shortened, and a box that cannot be shown is a 'no', not a crash", async () => {
  const box = messageBox(0);
  await handleDialogRequest({ isTrusted: true, request: { kind: "alert", message: "a".repeat(10000) }, showMessageBox: box.show });
  assert.equal(box.shown[0].message.length, 4000);

  const result = await handleDialogRequest({
    isTrusted: true,
    request: { kind: "confirm", message: "x" },
    showMessageBox: async () => { throw new Error("no window"); },
    warn: () => undefined,
  });
  assert.deepEqual(result, { ok: false, confirmed: false });
});

test("message boxes are shown one at a time, and a failed one does not block the next", async () => {
  const enqueue = createDialogQueue();
  const events = [];
  let closeFirst;
  const first = enqueue(() => new Promise((resolve, reject) => { events.push("first opened"); closeFirst = reject; }));
  const second = enqueue(async () => { events.push("second opened"); return 2; });

  await new Promise(setImmediate);
  assert.deepEqual(events, ["first opened"]);
  closeFirst(new Error("boom"));
  await assert.rejects(first, /boom/);
  assert.equal(await second, 2);
  assert.deepEqual(events, ["first opened", "second opened"]);
});

/** Loads preload.cjs as Electron would on `platform`, and returns what it gives the page. */
function loadPreload(platform) {
  const invoked = [];
  let exposed;
  const electron = {
    contextBridge: { exposeInMainWorld: (_name, api) => { exposed = api; } },
    ipcRenderer: { invoke: async (channel, payload) => (invoked.push([channel, payload]), { ok: true, confirmed: true }) },
  };
  const originalLoad = Module._load;
  const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");
  const file = path.join(__dirname, "preload.cjs");
  try {
    Module._load = function (request, ...rest) {
      return request === "electron" ? electron : originalLoad.call(this, request, ...rest);
    };
    Object.defineProperty(process, "platform", { ...originalPlatform, value: platform });
    delete require.cache[file];
    require(file);
  } finally {
    Module._load = originalLoad;
    Object.defineProperty(process, "platform", originalPlatform);
    delete require.cache[file];
  }
  return { exposed, invoked };
}

test("on Windows the page gets a dialog bridge that reaches the main-process channel", async () => {
  const { exposed, invoked } = loadPreload("win32");
  assert.equal(await exposed.dialog.alert("Hello"), undefined);
  assert.equal(await exposed.dialog.confirm("Sure?"), true);
  assert.deepEqual(invoked, [
    [DIALOG_SHOW_CHANNEL, { kind: "alert", message: "Hello" }],
    [DIALOG_SHOW_CHANNEL, { kind: "confirm", message: "Sure?" }],
  ]);
});

test("on macOS and Linux the page keeps its own dialogs, and the other bridges are unchanged", () => {
  for (const platform of ["darwin", "linux"]) {
    const { exposed } = loadPreload(platform);
    assert.equal(exposed.dialog, undefined);
    assert.equal(typeof exposed.billing.openCheckout, "function");
  }
});

test("the main process registers the dialog channel", () => {
  const main = fs.readFileSync(path.join(__dirname, "main.cjs"), "utf8");
  assert.match(main, /registerDialogIpc\(\{/);
});
