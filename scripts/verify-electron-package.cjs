"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const asar = require("@electron/asar");

const outputDirectory = path.resolve(process.argv[2] || "release/win-unpacked");
const archivePath = path.join(outputDirectory, "resources", "app.asar");
const executablePath = path.join(outputDirectory, "Health Age.exe");
const archiveEntries = new Set(asar.listPackage(archivePath));

// These are pdf-lib@1.17.1's complete production dependency tree from package-lock.json.
const requiredFiles = [
  "electron/node_modules/pdf-lib/package.json",
  "electron/node_modules/@pdf-lib/standard-fonts/package.json",
  "electron/node_modules/@pdf-lib/upng/package.json",
  "electron/node_modules/pako/package.json",
  "electron/node_modules/pdf-lib/node_modules/tslib/package.json",
];
const normalizedEntries = [...archiveEntries].map((entry) => entry.replace(/^[/\\]/, "").replaceAll("\\", "/"));

for (const file of requiredFiles) {
  assert.ok(normalizedEntries.includes(file), `app.asar is missing ${file}`);
}
assert.ok(
  !normalizedEntries.some((entry) => /^node_modules\/(expo|react-native)\//.test(entry)),
  "app.asar unexpectedly contains root Expo or React Native dependencies"
);

// Every file of the web build must be packaged. electron-builder silently drops folders named "node_modules", and Expo puts
// the icon fonts and navigation images in dist/assets/node_modules/: without them the app shows empty boxes instead of icons.
const distDirectory = path.resolve(__dirname, "..", "dist");
const packaged = new Set(normalizedEntries);
const notPackaged = fs
  .readdirSync(distDirectory, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => `dist/${path.relative(distDirectory, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/")}`)
  .filter((file) => !packaged.has(file));
assert.equal(notPackaged.length, 0, `app.asar is missing ${notPackaged.length} web build file(s), for example ${notPackaged.slice(0, 3).join(", ")}`);

// Resolve from the packaged main-process module path using Electron's ASAR-aware Node runtime.
const resolveCheck = [
  "const { createRequire } = require('node:module');",
  "const path = require('node:path');",
  "const appPath = path.join(process.resourcesPath, 'app.asar');",
  "const appRequire = createRequire(path.join(appPath, 'electron', 'main.cjs'));",
  "if (typeof appRequire('pdf-lib').PDFDocument.create !== 'function') throw new Error('pdf-lib API unavailable');",
  "console.log(appRequire.resolve('pdf-lib'));",
].join(" ");

const result = spawnSync(executablePath, ["-e", resolveCheck], {
  cwd: outputDirectory,
  encoding: "utf8",
  env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
});

assert.equal(
  result.status,
  0,
  `Packaged Electron could not resolve pdf-lib.\n${result.stderr || result.stdout}`
);
assert.match(result.stdout, /app\.asar[\\/]electron[\\/]node_modules[\\/]pdf-lib[\\/]cjs[\\/]index\.js/);

console.log(`Verified ${archivePath}`);
console.log(`pdf-lib runtime resolution: ${result.stdout.trim()}`);
