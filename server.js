"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const config = require("./config.js");
const { startPolling } = require("./poller");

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
  const decoded = decodeURIComponent(requestPath.split("?")[0]);
  const resolved = path.normalize(path.join(base, decoded));
  if (!resolved.startsWith(base)) return null; // bloker path traversal (../)
  return resolved;
}

const server = http.createServer((req, res) => {
  const urlPath = req.url === "/" ? "/playlist.html" : req.url;
  const filePath = safeJoin(ROOT_DIR, urlPath);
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
  console.log(`Radio Arkivet kører på http://localhost:${PORT}`);
  console.log(`Overvåger RadioKing-stream: ${config.stream}`);
  startPolling(config.stream, config.pollIntervalMs);
});
