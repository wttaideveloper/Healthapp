// Run with: node --test electron/updaterService.test.cjs
// The update state machine against a stand-in for electron-updater, so every path (including the
// failures) can be driven step by step.
const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { classifyUpdateError, createUpdaterService } = require("./updaterService.cjs");
const { PRODUCTION_UPDATE_FEED_URL } = require("./updateFeed.cjs");

const SHA = `${"A".repeat(86)}==`;
const release = (version, url = `Health-Age-${version}-arm64.zip`) => ({
  isUpdateAvailable: true,
  updateInfo: { version, files: [{ url, sha512: SHA }] },
});
const settle = () => new Promise((resolve) => setImmediate(resolve));
const failure = (message, code) => Object.assign(new Error(message), { code });

function setup(options = {}) {
  const updater = new EventEmitter();
  updater.calls = { check: 0, download: 0, install: 0 };
  updater.answer = async () => release("1.0.7");
  updater.checkForUpdates = () => {
    updater.calls.check += 1;
    return updater.answer();
  };
  updater.downloadUpdate = (token) => {
    updater.calls.download += 1;
    return new Promise((resolve, reject) => {
      updater.finishDownload = () => resolve([]);
      updater.failDownload = reject;
      token.onCancel = () => reject(new Error("cancelled"));
    });
  };
  updater.quitAndInstall = () => {
    updater.calls.install += 1;
  };

  const seen = [];
  const service = createUpdaterService({
    updater,
    feedUrl: PRODUCTION_UPDATE_FEED_URL,
    currentVersion: "1.0.6",
    createCancellationToken: () => ({
      cancelled: false,
      cancel() {
        this.cancelled = true;
        this.onCancel?.();
      },
    }),
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    ...options,
  });
  service.subscribe((state) => seen.push(state.status));
  return { updater, service, seen };
}

async function downloaded(context) {
  await context.service.download();
  await settle();
  context.updater.finishDownload();
  await settle();
  assert.equal(context.service.getState().status, "downloaded");
}

test("nothing is downloaded or installed on its own", () => {
  const { updater, service } = setup();
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.allowDowngrade, false);
  assert.deepEqual(service.getState(), {
    status: "idle",
    currentVersion: "1.0.6",
    latestVersion: null,
    progressPercent: null,
    error: null,
  });
});

test("a newer version is offered with both version numbers, and is not downloaded", async () => {
  const { updater, service, seen } = setup();
  const state = await service.check();
  assert.equal(state.status, "available");
  assert.equal(state.currentVersion, "1.0.6");
  assert.equal(state.latestVersion, "1.0.7");
  assert.deepEqual(seen, ["checking", "available"]);
  assert.equal(updater.calls.download, 0);
});

test("no newer version: up to date", async () => {
  const { updater, service } = setup();
  updater.answer = async () => ({ isUpdateAvailable: false, updateInfo: { version: "1.0.6" } });
  assert.equal((await service.check({ manual: true })).status, "up-to-date");
});

test("a background check that fails says nothing; a manual one explains", async () => {
  const { updater, service } = setup();
  updater.answer = async () => {
    throw failure("net::ERR_INTERNET_DISCONNECTED");
  };
  assert.equal((await service.check()).status, "idle");

  const state = await service.check({ manual: true });
  assert.equal(state.status, "error");
  assert.deepEqual(state.error, { code: "network", stage: "check" });
});

test("two checks at once ask the server once, and a manual one joining still hears of a failure", async () => {
  const { updater, service } = setup();
  updater.answer = async () => {
    throw failure("404", "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND");
  };
  const [first, second] = await Promise.all([service.check(), service.check({ manual: true })]);
  assert.equal(updater.calls.check, 1);
  assert.equal(first, second);
  assert.deepEqual(second.error, { code: "server", stage: "check" });
});

test("update information that points anywhere else is refused and never downloaded", async () => {
  const { updater, service } = setup();
  updater.answer = async () => release("1.0.7", "https://evil.example/Health-Age-1.0.7-arm64.zip");
  const state = await service.download();
  assert.deepEqual(state.error, { code: "invalid-metadata", stage: "check" });
  assert.equal(updater.calls.download, 0);
});

test("download reports real progress, then waits for the person to install", async () => {
  const context = setup();
  const { updater, service } = context;
  await service.check();
  assert.equal((await service.download()).status, "downloading");
  await settle();

  updater.emit("download-progress", { percent: 41.8 });
  assert.equal(service.getState().progressPercent, 41);

  updater.finishDownload();
  await settle();
  assert.equal(service.getState().status, "downloaded");
  assert.equal(service.getState().progressPercent, null);
  assert.equal(updater.calls.install, 0);
});

test("asking again while downloading or downloaded starts nothing new", async () => {
  const context = setup();
  const { updater, service } = context;
  await service.check();
  await Promise.all([service.download(), service.download(), service.download()]);
  await settle();
  await service.check({ manual: true });
  assert.equal(updater.calls.download, 1);
  assert.equal(updater.calls.check, 1);

  updater.finishDownload();
  await settle();
  await service.download();
  await service.check({ manual: true });
  assert.equal(updater.calls.download, 1);
  assert.equal(updater.calls.check, 1);
  assert.equal(service.getState().status, "downloaded");
});

test("a download can be cancelled, and started again", async () => {
  const context = setup();
  const { updater, service } = context;
  await service.download();
  await settle();
  service.cancel();
  await settle();
  assert.equal(service.getState().status, "cancelled");
  assert.equal(service.getState().latestVersion, "1.0.7");

  await downloaded(context);
  assert.equal(updater.calls.download, 2);
});

test("an interrupted download can be retried, after asking the server again", async () => {
  const context = setup();
  const { updater, service } = context;
  await service.download();
  await settle();
  updater.failDownload(failure("net::ERR_CONNECTION_RESET"));
  await settle();
  assert.deepEqual(service.getState().error, { code: "network", stage: "download" });
  assert.equal(service.getState().latestVersion, "1.0.7");

  await downloaded(context);
  assert.equal(updater.calls.check, 2);
});

test("a package that does not match its checksum is not offered for installing", async () => {
  const { updater, service } = setup();
  await service.download();
  await settle();
  updater.failDownload(failure("sha512 checksum mismatch", "ERR_CHECKSUM_MISMATCH"));
  await settle();
  assert.deepEqual(service.getState().error, { code: "checksum", stage: "download" });
  service.install();
  assert.equal(updater.calls.install, 0);
});

test("install happens only after a download, and only once", async () => {
  const context = setup();
  const { updater, service } = context;
  service.install();
  await service.check();
  service.install();
  assert.equal(updater.calls.install, 0);

  await downloaded(context);
  service.install();
  service.install();
  assert.equal(updater.calls.install, 1);
  assert.equal(service.getState().status, "installing");
});

test("a failed installation is reported and can be tried again", async () => {
  const context = setup();
  const { updater, service } = context;
  await downloaded(context);
  service.install();
  updater.emit("error", new Error("Code signature at URL did not pass validation"));
  assert.deepEqual(service.getState().error, { code: "signature", stage: "install" });

  service.install();
  assert.equal(updater.calls.install, 2);
});

test("an installation that never finishes does not stay on 'Installing'", async () => {
  const context = setup({ installTimeoutMs: 5 });
  await downloaded(context);
  context.service.install();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.deepEqual(context.service.getState().error, { code: "unknown", stage: "install" });
});

test("a copy that cannot be replaced says so before downloading anything", async () => {
  const { updater, service } = setup({ getInstallBlocker: () => "location" });
  const state = await service.download();
  assert.deepEqual(state.error, { code: "location", stage: "download" });
  assert.equal(updater.calls.download, 0);
});

test("an updater error outside installing changes nothing and does not crash", async () => {
  const { updater, service } = setup();
  await service.check();
  updater.emit("error", new Error("stray"));
  assert.equal(service.getState().status, "available");
});

test("errors are sorted into the few things the app can explain", () => {
  const cases = [
    [failure("x", "ERR_CHECKSUM_MISMATCH"), "checksum"],
    [new Error("Cannot update while running on a read-only volume"), "location"],
    [new Error("Could not get code signature for running application"), "signature"],
    [new Error("ENOSPC: no space left on device"), "disk-space"],
    [failure("bad yaml", "ERR_UPDATER_INVALID_UPDATE_INFO"), "invalid-metadata"],
    [new Error("net::ERR_BLOCKED_BY_CLIENT"), "invalid-metadata"],
    [failure("503 Service Unavailable", "HTTP_ERROR_503"), "server"],
    [new Error("net::ERR_NAME_NOT_RESOLVED"), "network"],
    [new Error("connect ECONNREFUSED 127.0.0.1:1"), "network"],
    [new Error("something else"), "unknown"],
  ];
  for (const [error, expected] of cases) assert.equal(classifyUpdateError(error), expected, error.message);
});
