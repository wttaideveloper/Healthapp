"use strict";

// Checks what `npm run dist:mac:release` built and copies exactly the files to upload into
// <build folder>/update-feed/. It uploads nothing. It stops rather than let a half-built, unsigned,
// un-notarized or test release be published.
//
//   node scripts/prepare-mac-update-feed.cjs release-mac
//
// The signature checks need macOS. --skip-signature-checks exists for testing this script; never
// publish its output.

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const yaml = require("js-yaml");
const { PRODUCTION_UPDATE_FEED_URL, TEST_FEED_METADATA_KEY } = require("../electron/updateFeed.cjs");

const METADATA_FILE = "latest-mac.yml";
const APP_FOLDERS = ["mac", "mac-arm64"]; // electron-builder's folders for x64 and arm64

const fail = (message) => {
  throw new Error(message);
};

const sha512 = (file) => crypto.createHash("sha512").update(fs.readFileSync(file)).digest("base64");

/** The metadata and its two zip entries, after checking each against the file on disk. */
function readRelease(directory, expectedVersion) {
  const metadataPath = path.join(directory, METADATA_FILE);
  if (!fs.existsSync(metadataPath)) fail(`${metadataPath} does not exist. Run: npm run dist:mac:release`);

  const effectiveConfig = path.join(directory, "builder-effective-config.yaml");
  if (fs.existsSync(effectiveConfig) && fs.readFileSync(effectiveConfig, "utf8").includes(TEST_FEED_METADATA_KEY)) {
    fail("This folder holds a TEST build that updates from a local server. It must not be published.");
  }

  const metadata = yaml.load(fs.readFileSync(metadataPath, "utf8"));
  if (!metadata || metadata.version !== expectedVersion) {
    fail(`${METADATA_FILE} is for version ${metadata && metadata.version}, but package.json says ${expectedVersion}.`);
  }

  const zips = (metadata.files || []).filter((file) => String(file.url).endsWith(".zip"));
  const arm64 = zips.filter((file) => file.url.includes("arm64"));
  const x64 = zips.filter((file) => !file.url.includes("arm64"));
  if (arm64.length !== 1 || x64.length !== 1) {
    fail(
      `${METADATA_FILE} must list one Apple Silicon (arm64) zip and one Intel (x64) zip, but lists ` +
        `${arm64.length} and ${x64.length}. Build both in one run: npm run dist:mac:release`
    );
  }

  for (const entry of [...x64, ...arm64]) {
    // A plain file name: no folder, no other server, and nothing a web server would need escaping.
    if (!/^[A-Za-z0-9._-]+$/.test(entry.url)) fail(`Unexpected file name in ${METADATA_FILE}: ${entry.url}`);
    if (!entry.url.includes(expectedVersion)) fail(`${entry.url} does not carry the version ${expectedVersion}.`);
    const file = path.join(directory, entry.url);
    if (!fs.existsSync(file)) fail(`${entry.url} is missing.`);
    if (fs.statSync(file).size !== entry.size) fail(`${entry.url} is not the size ${METADATA_FILE} records.`);
    if (sha512(file) !== entry.sha512) fail(`${entry.url} does not match its checksum in ${METADATA_FILE}.`);
    if (!fs.existsSync(`${file}.blockmap`)) fail(`${entry.url}.blockmap is missing.`);
  }

  return { metadata, zips: [x64[0], arm64[0]] };
}

/** Developer ID signed, notarized and pointing at the official feed: for both built apps. */
function verifyMacApps(directory) {
  const run = (command, args) => {
    const result = spawnSync(command, args, { encoding: "utf8" });
    const output = `${result.stdout || ""}${result.stderr || ""}`;
    if (result.status !== 0) fail(`"${command} ${args.join(" ")}" failed:\n${output}`);
    return output;
  };

  for (const folder of APP_FOLDERS) {
    const folderPath = path.join(directory, folder);
    const name = fs.existsSync(folderPath) && fs.readdirSync(folderPath).find((entry) => entry.endsWith(".app"));
    if (!name) fail(`No built app in ${folderPath}.`);
    const app = path.join(folderPath, name);

    run("codesign", ["--verify", "--deep", "--strict", app]);
    if (!/Authority=Developer ID Application/.test(run("codesign", ["-dv", "--verbose=4", app]))) {
      fail(`${app} is not signed with a Developer ID Application certificate.`);
    }
    // Fails when notarization was skipped, which electron-builder only warns about.
    run("xcrun", ["stapler", "validate", app]);

    const updateConfig = path.join(app, "Contents", "Resources", "app-update.yml");
    if (!fs.existsSync(updateConfig) || !fs.readFileSync(updateConfig, "utf8").includes(PRODUCTION_UPDATE_FEED_URL)) {
      fail(`${app} is not configured to update from ${PRODUCTION_UPDATE_FEED_URL}`);
    }
    console.log(`Verified signature and notarization: ${app}`);
  }
}

/** Writes <directory>/update-feed/ with the metadata, the two zips and their blockmaps. */
function writeFeed(directory, { metadata, zips }) {
  const feedDirectory = path.join(directory, "update-feed");
  fs.rmSync(feedDirectory, { recursive: true, force: true });
  fs.mkdirSync(feedDirectory, { recursive: true });
  for (const { url } of zips) {
    for (const name of [url, `${url}.blockmap`]) {
      fs.copyFileSync(path.join(directory, name), path.join(feedDirectory, name));
    }
  }
  // The updater installs from the zips only; the DMGs stay on the download page.
  const published = { ...metadata, files: zips, path: zips[0].url, sha512: zips[0].sha512 };
  fs.writeFileSync(path.join(feedDirectory, METADATA_FILE), yaml.dump(published, { lineWidth: -1 }));
  return feedDirectory;
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const directory = path.resolve(args.find((arg) => !arg.startsWith("--")) || "release-mac");
    const release = readRelease(directory, require("../package.json").version);

    if (args.includes("--skip-signature-checks")) {
      console.warn("WARNING: signatures were NOT checked. Do not publish this output.");
    } else if (process.platform !== "darwin") {
      fail("The signature and notarization checks need macOS.");
    } else {
      verifyMacApps(directory);
    }

    const feedDirectory = writeFeed(directory, release);
    console.log(`\nUpdate ${release.metadata.version} is ready in ${feedDirectory}`);
    console.log(`Upload to ${PRODUCTION_UPDATE_FEED_URL} in this order:`);
    for (const { url } of release.zips) console.log(`  ${url}\n  ${url}.blockmap`);
    console.log(`  ${METADATA_FILE}   <- last: this is what makes the update visible`);
  } catch (error) {
    console.error(`Not ready to publish: ${error.message}`);
    process.exit(1);
  }
}

module.exports = { readRelease, writeFeed };
