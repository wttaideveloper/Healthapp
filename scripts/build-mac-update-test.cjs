"use strict";

// Builds a signed TEST copy of the macOS app that updates from a server on the same Mac
// (scripts/serve-update-feed.cjs), never from production. It has its own name, app id and data
// folder, so it cannot touch a real Health Age installation.
//
//   npm run dist:mac:update-test -- 1.0.90     the copy you install
//   npm run dist:mac:update-test -- 1.0.91     the update it should find
//
// macOS only, with a Developer ID certificate: macOS refuses to update an unsigned app.

const { TEST_FEED_METADATA_KEY } = require("../electron/updateFeed.cjs");

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version || "")) {
  console.error("Usage: npm run dist:mac:update-test -- <version, for example 1.0.90>");
  process.exit(1);
}

const { build, Platform, Arch } = require("electron-builder");
const PRODUCT_NAME = "Health Age Update Test";

build({
  targets: Platform.MAC.createTarget(["dmg", "zip"], Arch.x64, Arch.arm64),
  publish: "never",
  config: {
    directories: { output: `release-mac-test/${version}` },
    appId: "com.wtt.healthage.updatetest",
    productName: PRODUCT_NAME,
    extraMetadata: {
      name: "healthage-update-test",
      productName: PRODUCT_NAME,
      version,
      [TEST_FEED_METADATA_KEY]: "http://127.0.0.1:8765/",
    },
    // Notarization is not needed to run a build on the Mac that made it.
    mac: { notarize: false },
  },
}).then(
  () => console.log(`\nTest build ${version} is in release-mac-test/${version}`),
  (error) => {
    console.error(error.message);
    process.exit(1);
  }
);
