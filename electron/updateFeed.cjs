"use strict";

// Where macOS updates come from, and what is acceptable from there. No Electron imports, so these
// rules can be tested with plain node.

const PRODUCTION_UPDATE_FEED_URL = "https://healthage.healthexporesources.com/download/updates/mac/";

// A field of the PACKAGED package.json that points a test build at a feed on the same computer. It
// is only written by scripts/build-mac-update-test.cjs, and only a loopback address is accepted, so
// it can never send an installed copy to another server.
const TEST_FEED_METADATA_KEY = "healthAgeUpdateTestFeed";
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost"]);

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
// A SHA-512 digest in base64, which is how latest-mac.yml records it.
const SHA512_PATTERN = /^[A-Za-z0-9+/]{86}==$/;

function parseUrl(value, base) {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

function getTestFeedUrl(value) {
  if (typeof value !== "string") return null;
  const url = parseUrl(value);
  if (!url || url.protocol !== "http:" || !LOOPBACK_HOSTS.has(url.hostname)) return null;
  if (url.username || url.password || url.search || url.hash || !url.pathname.endsWith("/")) return null;
  return url.toString();
}

/** The official feed, unless this is a test build that carries a loopback feed address. */
function resolveUpdateFeedUrl(packageMetadata) {
  return getTestFeedUrl(packageMetadata && packageMetadata[TEST_FEED_METADATA_KEY]) || PRODUCTION_UPDATE_FEED_URL;
}

/** True only for a URL inside the feed folder: same scheme, host and port, and no credentials. */
function isUrlInFeed(rawUrl, feedUrl) {
  const url = parseUrl(rawUrl);
  const feed = parseUrl(feedUrl);
  if (!url || !feed) return false;
  if (url.username || url.password) return false;
  return url.origin === feed.origin && url.pathname.startsWith(feed.pathname);
}

/**
 * Checks a parsed latest-mac.yml before anything it names is downloaded. electron-updater verifies
 * the checksum of what it downloads and macOS verifies the code signature before installing; this
 * makes sure the package comes from the official folder in the first place.
 * Returns null when acceptable, otherwise a short reason for the log.
 */
function findUpdateInfoProblem(info, feedUrl) {
  if (!info || typeof info !== "object") return "no update information";
  if (typeof info.version !== "string" || !VERSION_PATTERN.test(info.version)) return "invalid version";
  if (!Array.isArray(info.files) || info.files.length === 0) return "no files listed";

  let hasZip = false;
  for (const file of info.files) {
    if (!file || typeof file.url !== "string" || !file.url) return "a file without a url";
    const resolved = parseUrl(file.url, feedUrl);
    if (!resolved || !isUrlInFeed(resolved.href, feedUrl)) return "a file outside the official update folder";
    if (typeof file.sha512 !== "string" || !SHA512_PATTERN.test(file.sha512)) return "a file without a sha512 checksum";
    if (resolved.pathname.endsWith(".zip")) hasZip = true;
  }
  return hasZip ? null : "no zip package";
}

module.exports = {
  PRODUCTION_UPDATE_FEED_URL,
  TEST_FEED_METADATA_KEY,
  findUpdateInfoProblem,
  isUrlInFeed,
  resolveUpdateFeedUrl,
};
