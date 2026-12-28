"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const config = require("./config.js");
const { DATA_DIR, initializeDataDir } = require("./data-dir");
const { startPolling } = require("./poller");
const { renderStatus } = require("./render-status");

const ROOT_DIR = __dirname;
const PORT = process.env.PORT || 3000;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

function safeJoin(base, requestPath) {
  const resolved = path.resolve(base, "." + (requestPath.startsWith("/") ? requestPath : "/" + requestPath));
  const relative = path.relative(base, resolved);
  if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) return null;
  return resolved;
}

initializeDataDir();

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(req.url.split("?")[0]);
  } catch (err) {
    if (!(err instanceof URIError)) throw err;
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Ugyldig sti");
    return;
  }
  if (pathname === "/") pathname = "/playlist.html";
  if (pathname !== "/data" && !pathname.startsWith("/data/")) {
    pathname = path.posix.normalize(pathname);
  }
  if (pathname === "/renderstatus" || pathname === "/renderstatus/") {
    renderStatus(res);
    return;
  }
  const isDataPath = pathname === "/data" || pathname.startsWith("/data/");
  const filePath = isDataPath
    ? safeJoin(DATA_DIR, pathname.slice("/data".length))
    : safeJoin(ROOT_DIR, pathname);
  if (!filePath) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Ugyldig sti");
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Ikke fundet");
      return;
    }
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-cache"
    });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`Radio Arkivet kører på http://localhost:${server.address().port}`);
  console.log(`Overvåger RadioKing-stream: ${config.stream}`);
  startPolling(config.stream, config.pollIntervalMs);
});
