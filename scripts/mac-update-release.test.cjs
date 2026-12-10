// Run with: node --test scripts/mac-update-release.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const yaml = require("js-yaml");
const { readRelease, writeFeed } = require("./prepare-mac-update-feed.cjs");
const { dependencyTree } = require("./stage-electron-runtime-deps.cjs");

/** A folder shaped like the output of `npm run dist:mac:release`, with small stand-in packages. */
function buildFolder({ version = "1.0.7", archs = ["x64", "arm64"] } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "healthage-feed-"));
  const files = [];
  for (const arch of archs) {
    for (const ext of ["zip", "dmg"]) {
      const url = `Health-Age-${version}-${arch}.${ext}`;
      const bytes = Buffer.from(url);
      fs.writeFileSync(path.join(directory, url), bytes);
      if (ext === "zip") fs.writeFileSync(path.join(directory, `${url}.blockmap`), "map");
      files.push({ url, sha512: crypto.createHash("sha512").update(bytes).digest("base64"), size: bytes.length });
    }
  }
  fs.writeFileSync(path.join(directory, "latest-mac.yml"), yaml.dump({ version, files, releaseDate: "2026-12-10T00:00:00.000Z" }));
  return directory;
}

test("a complete build becomes an upload folder with both zips and no DMGs", (t) => {
  const directory = buildFolder();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const feed = writeFeed(directory, readRelease(directory, "1.0.7"));

  assert.deepEqual(fs.readdirSync(feed).sort(), [
    "Health-Age-1.0.7-arm64.zip",
    "Health-Age-1.0.7-arm64.zip.blockmap",
    "Health-Age-1.0.7-x64.zip",
    "Health-Age-1.0.7-x64.zip.blockmap",
    "latest-mac.yml",
  ]);
  const metadata = yaml.load(fs.readFileSync(path.join(feed, "latest-mac.yml"), "utf8"));
  assert.equal(metadata.version, "1.0.7");
  assert.deepEqual(metadata.files.map((file) => file.url), ["Health-Age-1.0.7-x64.zip", "Health-Age-1.0.7-arm64.zip"]);
});

test("a build that would break updates is refused", (t) => {
  const folders = [];
  t.after(() => folders.forEach((folder) => fs.rmSync(folder, { recursive: true, force: true })));
  const made = (options) => {
    const folder = buildFolder(options);
    folders.push(folder);
    return folder;
  };

  assert.throws(() => readRelease(made({ archs: ["arm64"] }), "1.0.7"), /one Apple Silicon \(arm64\) zip and one Intel/);
  assert.throws(() => readRelease(made({ version: "1.0.5" }), "1.0.7"), /package\.json says 1\.0\.7/);

  const altered = made();
  fs.writeFileSync(path.join(altered, "Health-Age-1.0.7-x64.zip"), "Health-Age-1.0.7-x64.ziP");
  assert.throws(() => readRelease(altered, "1.0.7"), /does not match its checksum/);

  const noMap = made();
  fs.rmSync(path.join(noMap, "Health-Age-1.0.7-arm64.zip.blockmap"));
  assert.throws(() => readRelease(noMap, "1.0.7"), /blockmap is missing/);

  const testBuild = made();
  fs.writeFileSync(path.join(testBuild, "builder-effective-config.yaml"), "extraMetadata:\n  healthAgeUpdateTestFeed: http://127.0.0.1:8765/\n");
  assert.throws(() => readRelease(testBuild, "1.0.7"), /TEST build/);
});

test("the macOS package gets electron-updater with everything it needs", () => {
  const staged = dependencyTree("electron-updater").map((name) => name.replaceAll("\\", "/"));
  for (const name of ["electron-updater", "builder-util-runtime", "js-yaml", "tiny-typed-emitter", "debug"]) {
    assert.ok(staged.includes(name), name);
  }
});
