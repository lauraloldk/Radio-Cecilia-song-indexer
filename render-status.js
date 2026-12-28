"use strict";

const fs = require("fs");
const path = require("path");
const { DATA_DIR } = require("./data-dir");
const { getPollingStatus } = require("./poller");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
  ));
}

function renderStatus(res) {
  const file = path.join(DATA_DIR, "songs.txt");
  fs.readFile(file, "utf8", (err, text) => {
    const polling = getPollingStatus();
    let content;
    let status = 200;
    if (err) {
      status = 500;
      content = `<p class="error">Kunne ikke læse sangfilen: ${escapeHtml(err.message)}</p>`;
    } else {
      const songs = [];
      const invalidLines = [];
      text.split(/\r?\n/).forEach((line, index) => {
        if (!line.trim()) return;
        try {
          const song = JSON.parse(line);
          if (!song || typeof song !== "object" || Array.isArray(song)) {
            invalidLines.push(index + 1);
          } else {
            songs.push(song);
          }
        } catch (parseError) {
          if (!(parseError instanceof SyntaxError)) throw parseError;
          invalidLines.push(index + 1);
        }
      });
      const warning = invalidLines.length
        ? `<p class="error">Ugyldige poster på linje: ${invalidLines.join(", ")}</p>`
        : "";
      const rows = songs.map((song) => `<tr><td>${escapeHtml(song.artist)}</td><td>${escapeHtml(song.title)}</td><td>${escapeHtml(song.playCount)}</td></tr>`).join("");
      content = `<p>Antal sange: <strong>${songs.length}</strong></p>${warning}` +
        (songs.length
          ? `<table><thead><tr><th>Kunstner</th><th>Sang</th><th>Afspilninger</th></tr></thead><tbody>${rows}</tbody></table>`
          : "<p>Ingen sange i filen.</p>");
    }

    res.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex"
    });
    res.end(`<!doctype html>
<html lang="da">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Renderstatus — Radio Arkivet</title><link rel="stylesheet" href="/style.css"></head>
<body><header class="topbar"><h1>Renderstatus (debug)</h1></header>
<main><div class="card"><p>Sangfil: <code>${escapeHtml(file)}</code></p>
<p>Seneste polling: ${escapeHtml(polling.lastAttempt || "Ingen endnu")}<br>
Seneste hentede metadata: ${escapeHtml(polling.lastSuccess || "Ingen endnu")}<br>
Seneste fejl: ${escapeHtml(polling.lastError || "Ingen")}</p>
<p><a href="/renderstatus/">Opdater</a></p>${content}</div></main></body></html>`);
  });
}

module.exports = { renderStatus };
