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

/**
 * A package and everything it needs at run time, as paths below node_modules. Each dependency is
 * resolved the way Node does it (nearest node_modules first), so copying the same paths gives the
 * packaged app the same versions.
 */
function dependencyTree(packageName, modulesDirectory = sourceModules) {
  const found = new Set();
  const visit = (name, fromDirectory) => {
    let directory = fromDirectory;
    let packageDirectory = null;
    while (directory.startsWith(path.dirname(modulesDirectory))) {
      const candidate = path.join(directory, "node_modules", name);
      if (fs.existsSync(path.join(candidate, "package.json"))) {
        packageDirectory = candidate;
        break;
      }
      const parent = path.dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
    if (!packageDirectory) throw new Error(`Required Electron runtime dependency is missing: ${name}`);

    const relative = path.relative(modulesDirectory, packageDirectory);
    if (found.has(relative)) return;
    found.add(relative);
    const manifest = JSON.parse(fs.readFileSync(path.join(packageDirectory, "package.json"), "utf8"));
    for (const dependency of Object.keys(manifest.dependencies || {})) visit(dependency, packageDirectory);
  };
  visit(packageName, path.dirname(modulesDirectory));
  return [...found];
}

function stage({ withUpdater }) {
  // Only the macOS build updates itself, so only its build carries electron-updater.
  const wanted = withUpdater ? [...new Set([...packages, ...dependencyTree("electron-updater")])] : packages;

  for (const packageName of wanted) {
    const source = path.join(sourceModules, packageName);
    const destination = path.join(runtimeModules, packageName);
    if (!fs.existsSync(path.join(source, "package.json"))) {
      throw new Error(`Required Electron runtime dependency is missing: ${source}`);
    }
    fs.cpSync(source, destination, { recursive: true, force: true });
  }

  console.log(`Staged ${wanted.length} runtime packages in ${runtimeModules}`);
}

if (require.main === module) {
  stage({ withUpdater: process.argv.includes("--with-updater") });
}

module.exports = { dependencyTree };
