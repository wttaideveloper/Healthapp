"use strict";

// A local update server for testing a test build of the macOS app (see MACOS_AUTO_UPDATE.md).
// It listens on this computer only.
//
//   node scripts/serve-update-feed.cjs <folder> [--port 8765] [--throttle <KB per second>]
//
// --throttle slows downloads down so progress, Cancel and interruptions can be tried.

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

function createFeedServer({ directory, throttleKBps = 0, log = () => undefined }) {
  return http.createServer((request, response) => {
    let name = "";
    try {
      name = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname).slice(1);
    } catch {
      // An unreadable address is simply not found.
    }
    // Files of this one folder only.
    const file = path.join(directory, path.basename(name));
    if (!name || name !== path.basename(name) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      log(`404 ${request.url}`);
      response.writeHead(404).end("Not found");
      return;
    }

    const { size } = fs.statSync(file);
    // One range is enough: when several are asked for, the updater falls back to a full download.
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || "");
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (range && start > end) {
      response.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
      return;
    }

    log(`${range ? 206 : 200} ${name}`);
    response.writeHead(range ? 206 : 200, {
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
    });
    if (request.method === "HEAD" || size === 0) {
      response.end();
      return;
    }

    const stream = fs.createReadStream(file, { start, end, highWaterMark: 16 * 1024 });
    response.on("close", () => stream.destroy());
    if (!throttleKBps) {
      stream.pipe(response);
      return;
    }
    stream.on("data", (chunk) => {
      stream.pause();
      response.write(chunk);
      setTimeout(() => stream.resume(), (chunk.length / (throttleKBps * 1024)) * 1000);
    });
    stream.on("end", () => response.end());
  });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = (flag, fallback) => (args.includes(flag) ? Number(args[args.indexOf(flag) + 1]) : fallback);
  const directory = args[0] && !args[0].startsWith("--") ? path.resolve(args[0]) : null;
  if (!directory || !fs.existsSync(path.join(directory, "latest-mac.yml"))) {
    console.error("Usage: node scripts/serve-update-feed.cjs <folder containing latest-mac.yml> [--port 8765] [--throttle KBps]");
    process.exit(1);
  }
  const port = option("--port", 8765);
  createFeedServer({ directory, throttleKBps: option("--throttle", 0), log: console.log }).listen(port, "127.0.0.1", () =>
    console.log(`Serving ${directory} at http://127.0.0.1:${port}/  (Ctrl+C to stop)`)
  );
}

module.exports = { createFeedServer };
