"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const sourceModules = path.join(root, "node_modules");
const runtimeModules = path.join(root, "electron", "node_modules");

// pdf-lib@1.17.1's locked production dependency tree. Expo and React Native packages are not
// needed by the Electron main process and are deliberately not staged.
const packages = [
  "pdf-lib",
  "@pdf-lib/standard-fonts",
  "@pdf-lib/upng",
  "pako",
];

for (const packageName of packages) {
  const source = path.join(sourceModules, packageName);
  const destination = path.join(runtimeModules, packageName);
  if (!fs.existsSync(path.join(source, "package.json"))) {
    throw new Error(`Required Electron runtime dependency is missing: ${source}`);
  }
  fs.cpSync(source, destination, { recursive: true, force: true });
}

console.log(`Staged pdf-lib runtime dependencies in ${runtimeModules}`);
