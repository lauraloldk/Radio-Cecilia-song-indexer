"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("sanglisten sorterer efter seneste afspilning i begge retninger", async () => {
  const songs = [
    { id: "unknown", title: "Unknown", artist: "Artist", artistId: "artist", lastSeen: null },
    { id: "recent", title: "Recent", artist: "Artist", artistId: "artist", lastSeen: "2026-12-30T12:00:00Z" },
    { id: "invalid", title: "Invalid", artist: "Artist", artistId: "artist", lastSeen: "invalid" },
    { id: "old", title: "Old", artist: "Artist", artistId: "artist", lastSeen: "2025-01-01T12:00:00Z" }
  ];
  const elements = {};
  for (const selector of ["#song-table tbody", "#song-empty", "#song-summary", "#song-pagination",
    "#song-filter", "#song-sort", "#song-pagesize"]) {
    elements[selector] = {
      value: "", innerHTML: "", textContent: "", style: {}, handlers: {},
      addEventListener(event, handler) { this.handlers[event] = handler; },
      querySelectorAll() { return []; }
    };
  }
  elements["#song-pagesize"].value = "25";
  elements["#song-sort"].value = "plays-desc";
  const app = { innerHTML: "", querySelector: (selector) => elements[selector] };
  const context = {
    window: { addEventListener() {} },
    fetch: async () => ({ ok: true, text: async () => songs.map(JSON.stringify).join("\n") })
  };
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  vm.runInNewContext(source, context);
  await context.renderSongList(app);

  assert.match(app.innerHTML, /value="last-desc"/);
  assert.match(app.innerHTML, /value="last-asc"/);
  assert.doesNotMatch(app.innerHTML, /<th>Rotation<\/th>/);
  const ids = () => [...elements["#song-table tbody"].innerHTML.matchAll(/#\/sang\/([^"]+)/g)].map((match) => match[1]);
  const sort = (value) => {
    elements["#song-sort"].value = value;
    elements["#song-sort"].handlers.change();
  };
  sort("last-desc");
  assert.deepEqual(ids(), ["recent", "old", "unknown", "invalid"]);
  sort("last-asc");
  assert.deepEqual(ids(), ["old", "recent", "unknown", "invalid"]);

  elements["#song-filter"].value = "recent";
  elements["#song-filter"].handlers.input();
  assert.deepEqual(ids(), ["recent"]);
});
