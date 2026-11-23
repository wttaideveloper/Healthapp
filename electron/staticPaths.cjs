"use strict";

// Request-path -> file mapping for the packaged app's local static server (see main.cjs).
//
// WHY THIS EXISTS: the Expo web export is built for the "/app" base path (app.json
// `experiments.baseUrl`), so the exported index.html asks for "/app/_expo/static/js/web/<bundle>.js"
// and "/app/favicon.ico", and the app's own asset URLs start with "/app/assets/...". The files
// themselves sit directly in dist/ ("dist/_expo/...", "dist/favicon.ico", "dist/assets/..."): there
// is no dist/app folder. Mapping "/app/_expo/x.js" literally to "dist/app/_expo/x.js" finds nothing,
// and the old catch-all then answered with index.html, so the browser received HTML where it
// expected JavaScript and the app never started.
//
// The base path is therefore stripped before the request is mapped onto dist/. Requests that are not
// under it ("/", "/index.html", "/_expo/...") still map exactly as before.
//
// Pure functions with no Electron dependency so they can be unit-tested on their own.

const path = require("path");

/** Must match `experiments.baseUrl` in app.json (without a trailing slash). */
const APP_BASE_PATH = "/app";

/**
 * "/app" -> "/", "/app/x" -> "/x"; anything else (including "/application" and "/app.js") is returned
 * unchanged. Only a whole leading path segment equal to the base path is removed.
 */
function stripBasePath(pathname) {
  if (pathname === APP_BASE_PATH) return "/";
  if (pathname.startsWith(`${APP_BASE_PATH}/`)) return pathname.slice(APP_BASE_PATH.length);
  return pathname;
}

/**
 * Maps a URL pathname to an absolute file inside `distRoot`, or returns null when the request is
 * malformed or would leave the build folder (nothing outside `distRoot` is ever reachable).
 *
 * @param {string} distRoot absolute path of the build folder
 * @param {string} urlPathname the pathname of the request URL (still percent-encoded)
 */
function resolveDistFile(distRoot, urlPathname) {
  const root = path.resolve(distRoot);

  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null; // malformed percent-encoding
  }
  if (decoded.includes("\0")) return null;

  // Decode FIRST, then strip the base path, then resolve: an encoded "..%2f" cannot survive to be
  // interpreted after the prefix check, and "/app/../x" is stripped to "/../x" and rejected below.
  const relative = stripBasePath(decoded);
  const requested = relative === "/" ? "/index.html" : relative;

  // "." + "/x" keeps the join relative to root even for inputs like "//server/share" or "/C:/x".
  const filePath = path.resolve(root, `.${requested}`);

  // The separator matters: "<root>-other/file" must not pass a bare startsWith(root) check.
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    return null;
  }
  return filePath;
}

/**
 * Only extension-less paths are app routes ("/", "/app/Drawer/healthAgeTest") that should receive
 * index.html. A missing file with an extension ("/_expo/static/js/web/old-bundle.js") is a genuine
 * 404: answering it with HTML is what hid the base-path problem above.
 */
function isAppRoute(urlPathname) {
  return path.posix.extname(urlPathname) === "";
}

module.exports = { APP_BASE_PATH, stripBasePath, resolveDistFile, isAppRoute };
