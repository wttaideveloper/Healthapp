// Run with: node --test electron/updaterSecurity.test.cjs
// What the updater trusts, who may talk to it, what the preload bridge exposes, and the packaging
// settings it depends on.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const {
  PRODUCTION_UPDATE_FEED_URL: FEED,
  TEST_FEED_METADATA_KEY,
  findUpdateInfoProblem,
  isUrlInFeed,
  resolveUpdateFeedUrl,
} = require("./updateFeed.cjs");
const {
  UPDATER_CHANNELS,
  findInstallBlocker,
  isUpdaterSupported,
  redactLogMessage,
  registerUpdaterHandlers,
} = require("./updaterIpc.cjs");

const SHA = `${"A".repeat(86)}==`;
const info = (files, version = "1.0.7") => ({ version, files });

test("updates come from the official https folder", () => {
  assert.equal(FEED, "https://healthage.healthexporesources.com/download/updates/mac/");
  assert.equal(resolveUpdateFeedUrl({}), FEED);
});

test("only a loopback address can replace the feed, for test builds", () => {
  const local = "http://127.0.0.1:8765/";
  assert.equal(resolveUpdateFeedUrl({ [TEST_FEED_METADATA_KEY]: local }), local);
  for (const refused of ["https://evil.example/", "http://192.168.1.5/", "http://127.0.0.1.evil.example/", "file:///tmp/", 7]) {
    assert.equal(resolveUpdateFeedUrl({ [TEST_FEED_METADATA_KEY]: refused }), FEED, String(refused));
  }
});

test("only addresses inside the update folder are trusted", () => {
  assert.ok(isUrlInFeed(`${FEED}latest-mac.yml?noCache=abc`, FEED));
  assert.ok(isUrlInFeed(`${FEED}Health-Age-1.0.7-arm64.zip.blockmap`, FEED));
  for (const url of [
    "http://healthage.healthexporesources.com/download/updates/mac/a.zip",
    "https://healthage.healthexporesources.com.evil.example/download/updates/mac/a.zip",
    "https://healthage.healthexporesources.com:8443/download/updates/mac/a.zip",
    "https://user:pass@healthage.healthexporesources.com/download/updates/mac/a.zip",
    "https://healthage.healthexporesources.com/download/updates/mac/../../a.zip",
    "https://healthage.healthexporesources.com/download/downloads/a.zip",
    "not a url",
  ]) {
    assert.equal(isUrlInFeed(url, FEED), false, url);
  }
});

test("update information is checked before anything is downloaded", () => {
  const zip = { url: "Health-Age-1.0.7-arm64.zip", sha512: SHA };
  assert.equal(findUpdateInfoProblem(info([zip]), FEED), null);
  const bad = [
    null,
    info([zip], "latest"),
    info([]),
    info([{ ...zip, url: "https://evil.example/a.zip" }]),
    info([{ ...zip, url: "//evil.example/a.zip" }]),
    info([{ ...zip, url: "../../a.zip" }]),
    info([{ ...zip, sha512: undefined }]),
    info([{ ...zip, sha512: "abc" }]),
    info([{ url: "Health-Age-1.0.7-arm64.dmg", sha512: SHA }]),
  ];
  for (const value of bad) assert.notEqual(findUpdateInfoProblem(value, FEED), null, JSON.stringify(value));
});

test("only the packaged macOS app updates itself", () => {
  assert.ok(isUpdaterSupported({ platform: "darwin", isPackaged: true }));
  assert.equal(isUpdaterSupported({ platform: "darwin", isPackaged: false }), false);
  assert.equal(isUpdaterSupported({ platform: "darwin", isPackaged: true, mas: true }), false);
  assert.equal(isUpdaterSupported({ platform: "win32", isPackaged: true }), false);
});

test("a copy on a read-only volume cannot be replaced", () => {
  const readOnly = () => {
    throw Object.assign(new Error("read-only"), { code: "EROFS" });
  };
  const noPermission = () => {
    throw Object.assign(new Error("denied"), { code: "EACCES" });
  };
  const exec = (folder) => `${folder}/Health Age.app/Contents/MacOS/Health Age`;
  assert.equal(findInstallBlocker({ execPath: exec("/private/var/folders/x/AppTranslocation/y/d"), accessSync: () => {} }), "location");
  assert.equal(findInstallBlocker({ execPath: exec("/Volumes/Health Age"), accessSync: readOnly }), "location");
  assert.equal(findInstallBlocker({ execPath: exec("/Applications"), accessSync: () => {} }), null);
  assert.equal(findInstallBlocker({ execPath: exec("/Applications"), accessSync: noPermission }), null);
});

test("the log carries no home folder path and no credentials", () => {
  const text = redactLogMessage("/Users/jane/Library/Caches/x Authorization: Basic c2VjcmV0", "/Users/jane");
  assert.equal(text, "~/Library/Caches/x Authorization: Basic [removed]");
});

function ipcSetup({ withService = true } = {}) {
  const origin = "http://127.0.0.1:28719";
  const sent = [];
  const mainFrame = { url: `${origin}/app/` };
  const webContents = { mainFrame, getURL: () => mainFrame.url, send: (...args) => sent.push(args) };
  const window = { isDestroyed: () => false, webContents };
  const handlers = {};
  const calls = [];
  let publish;
  const service = {
    getState: () => "state",
    check: async (options) => (calls.push(["check", options]), "state"),
    download: async (...args) => (calls.push(["download", args]), "state"),
    cancel: () => "state",
    install: (...args) => (calls.push(["install", args]), "state"),
    subscribe: (listener) => (publish = listener),
  };
  registerUpdaterHandlers({
    ipcMain: { handle: (channel, handler) => (handlers[channel] = handler) },
    service: withService ? service : null,
    getMainWindow: () => window,
    getAppOrigin: () => origin,
  });
  const trusted = { sender: webContents, senderFrame: mainFrame };
  return { handlers, trusted, calls, sent, mainFrame, publish: (state) => publish(state) };
}

test("only the app's own page may use the updater", async () => {
  const { handlers, trusted, calls } = ipcSetup();
  const strangers = [
    { sender: {}, senderFrame: {} },
    { sender: trusted.sender, senderFrame: { url: "http://127.0.0.1:28719/app/" } },
    { sender: trusted.sender, senderFrame: null },
  ];
  for (const channel of ["getState", "check", "download", "cancel", "install"]) {
    for (const event of strangers) {
      assert.deepEqual(await handlers[UPDATER_CHANNELS[channel]](event), { ok: false, code: "unsupported" });
    }
    assert.deepEqual(await handlers[UPDATER_CHANNELS[channel]](trusted), { ok: true, state: "state" });
  }
  assert.equal(calls.length, 3);
});

test("whatever the page sends along is ignored", async () => {
  const { handlers, trusted, calls } = ipcSetup();
  await handlers[UPDATER_CHANNELS.download](trusted, { url: "https://evil.example/a.zip" });
  await handlers[UPDATER_CHANNELS.install](trusted, "/bin/sh");
  assert.deepEqual(calls, [["download", []], ["install", []]]);
});

test("without an updater every request says so", async () => {
  const { handlers, trusted } = ipcSetup({ withService: false });
  assert.deepEqual(await handlers[UPDATER_CHANNELS.check](trusted), { ok: false, code: "unsupported" });
});

test("state changes are sent to the app's own page only", () => {
  const { sent, mainFrame, publish } = ipcSetup();
  publish({ status: "available" });
  mainFrame.url = "https://elsewhere.example/";
  publish({ status: "downloading" });
  assert.deepEqual(sent, [[UPDATER_CHANNELS.state, { status: "available" }]]);
});

function loadPreload(platform) {
  let exposed;
  const invoked = [];
  const listeners = new Map();
  const ipcRenderer = {
    invoke: (...args) => (invoked.push(args), Promise.resolve()),
    on: (channel, listener) => listeners.set(channel, listener),
    removeListener: (channel) => listeners.delete(channel),
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "preload.cjs"), "utf8"), {
    require: () => ({ contextBridge: { exposeInMainWorld: (_name, api) => (exposed = api) }, ipcRenderer }),
    process: { platform },
  });
  return { exposed, invoked, listeners };
}

test("the bridge exists on macOS only, takes no arguments and hides the IPC event", () => {
  assert.equal(loadPreload("win32").exposed.updater, undefined);

  const { exposed, invoked, listeners } = loadPreload("darwin");
  for (const name of ["getState", "check", "download", "cancel", "install"]) exposed.updater[name]("ignored");
  assert.deepEqual(
    invoked.map((args) => [...args]),
    ["getState", "check", "download", "cancel", "install"].map((name) => [UPDATER_CHANNELS[name]])
  );

  const received = [];
  const stop = exposed.updater.onState((...args) => received.push(args));
  listeners.get(UPDATER_CHANNELS.state)({ sender: "secret" }, { status: "available" });
  assert.deepEqual(received, [[{ status: "available" }]]);
  stop();
  assert.equal(listeners.size, 0);
});

test("macOS packaging matches the updater, and Windows packaging publishes nothing new", () => {
  const { build, scripts } = require("../package.json");
  assert.equal(build.mac.publish[0].url, FEED);
  assert.deepEqual(build.mac.target, ["dmg", "zip"]);
  assert.equal(build.mac.hardenedRuntime, true);
  assert.equal(build.mac.notarize, true);
  assert.equal(build.mac.forceCodeSigning, true);
  assert.equal(build.publish, undefined);
  assert.equal(build.win.publish, undefined);
  assert.equal(build.appx.publish, undefined);
  assert.match(scripts["dist:mac:release"], /--mac dmg zip --arm64 --x64/);
});
