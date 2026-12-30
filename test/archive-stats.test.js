"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");

test("toplister tæller afspilninger pr. år og måned i den valgte datamappe", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radio-stats-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dato = path.join(dir, "dato");
  fs.mkdirSync(dato);
  const play = (songId, artistId, artist, title) => JSON.stringify({ songId, artistId, artist, title });
  const a = play("a__one", "a", "Artist A", "One");
  const b = play("b__two", "b", "Artist B", "Two");
  const jingle = play("ukendt-kunstner__radio-cecilia", "ukendt-kunstner", "", "Radio Cecilia");
  fs.writeFileSync(path.join(dato, "2026-01-01.txt"), [a, a, b, jingle].join("\n") + "\n");
  fs.writeFileSync(path.join(dato, "2026-02-01.txt"), [b, b].join("\n") + "\n");
  fs.writeFileSync(path.join(dato, "2025-01-01.txt"), a + "\n");
  for (let i = 0; i < 12; i++) {
    fs.appendFileSync(path.join(dato, "2026-01-01.txt"), play(`other${i}`, `artist${i}`, `Artist ${i}`, `Title ${i}`) + "\n");
  }
  const script = `
    const { getArchiveStats } = require("./archive-stats");
    (async () => {
      const month = await getArchiveStats("2026-01");
      const year = await getArchiveStats("2026");
      const empty = await getArchiveStats("2024");
      let invalid = false;
      try { await getArchiveStats("../2026"); } catch (e) { invalid = e instanceof RangeError; }
      console.log(JSON.stringify({ month, year, empty, invalid }));
    })().catch((e) => { console.error(e); process.exitCode = 1; });
  `;
  const result = JSON.parse(execFileSync(process.execPath, ["-e", script], {
    cwd: root, env: { ...process.env, RENDER: "true", DATA_DIR: dir }, encoding: "utf8"
  }));
  assert.equal(result.month.songs.length, 10);
  assert.equal(result.month.artists.length, 10);
  assert.equal(result.month.songs[0].id, "a__one");
  assert.equal(result.month.songs[0].count, 2);
  assert.equal(result.year.songs[0].id, "b__two");
  assert.equal(result.year.songs[0].count, 3);
  assert.equal(result.year.artists[0].count, 3);
  assert.ok(!result.year.songs.some((song) => song.id === "ukendt-kunstner__radio-cecilia"));
  assert.deepEqual(result.empty.songs, []);
  assert.equal(result.invalid, true);
  assert.deepEqual(result.month.premieres, { "2026-01-01": 0 });
});

test("premierer tælles pr. dag uden stations-ID", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radio-premieres-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "dato"));
  const play = (songId, premiere) =>
    JSON.stringify({ songId, artistId: "x", artist: "X", title: songId, premiere });
  fs.writeFileSync(path.join(dir, "dato", "2026-01-02.txt"),
    [play("a", true), play("b", true), play("a", false), play("ukendt-kunstner__radio-cecilia", true)].join("\n"));
  const script = `require("./archive-stats").getArchiveStats("2026-01")
    .then((r) => console.log(JSON.stringify(r.premieres)));`;
  const output = execFileSync(process.execPath, ["-e", script], {
    cwd: root, env: { ...process.env, RENDER: "true", DATA_DIR: dir }, encoding: "utf8"
  });
  assert.deepEqual(JSON.parse(output), { "2026-01-02": 2 });
});

test("rotationslabels følger reglerne for 3, 7 og 30 dage", () => {
  const source = fs.readFileSync(path.join(root, "app.js"), "utf8");
  const [fn] = source.match(/function rotationLabel[\s\S]*?\r?\n}/);
  const rotationLabel = new Function(`${fn}; return rotationLabel;`)();
  const now = Date.parse("2026-06-30T12:00:00Z");
  const label = (...daysAgo) => rotationLabel(
    daysAgo.map((d) => new Date(now - d * 86400000).toISOString()), now).key;
  assert.equal(label(1, 2), "hot");
  assert.equal(label(1, 5), "steady");
  assert.equal(label(2, 20), "pearl");
  assert.equal(label(2), "pearl");
  assert.equal(label(7), "pearl");
  assert.equal(label(7 + 1 / 86400000), "rare");
  assert.equal(label(20), "rare");
  assert.equal(label(40), "out");
  assert.equal(label(), "out");
});

test("stations-ID uden kunstner indekseres ikke, men en kunstners sang bevares", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radio-jingle-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = `
    let track = { artist: "", title: "Radio Cecilia" };
    global.fetch = async () => ({ ok: true, json: async () => track });
    const fs = require("fs");
    const path = require("path");
    const { pollOnce } = require("./poller");
    (async () => {
      const url = "https://listen.radioking.com/radio/946191/stream/1017786";
      await pollOnce(url);
      const current = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "current.txt"), "utf8"));
      const before = fs.readFileSync(path.join(process.env.DATA_DIR, "songs.txt"), "utf8");
      track = { artist: "En kunstner", title: "Radio Cecilia" };
      await pollOnce(url);
      const after = fs.readFileSync(path.join(process.env.DATA_DIR, "songs.txt"), "utf8");
      console.log(JSON.stringify({ current, before, after }));
    })().catch((e) => { console.error(e); process.exitCode = 1; });
  `;
  fs.writeFileSync(path.join(dir, "marker"), "prevent seed");
  const output = execFileSync(process.execPath, ["-e", script], {
    cwd: root, env: { ...process.env, RENDER: "true", DATA_DIR: dir }, encoding: "utf8"
  });
  const result = JSON.parse(output.trim().split("\n").pop());
  assert.equal(result.current.isJingle, true);
  assert.equal(result.before, "");
  assert.match(result.after, /En kunstner/);
});

test("historik og kunstnere returneres sideinddelt fra datamappen", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radio-pages-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const plays = Array.from({ length: 61 }, (_, i) => `play-${i}`);
  const songs = Array.from({ length: 61 }, (_, i) => ({
    id: `s${i}`, artistId: `a${i}`, title: `Song ${i}`, plays
  }));
  const artists = songs.map((song, i) => ({
    id: song.artistId, name: `Artist ${i}`, playCount: 61 - i
  }));
  fs.writeFileSync(path.join(dir, "songs.txt"), songs.map(JSON.stringify).join("\n") + "\n");
  fs.writeFileSync(path.join(dir, "artists.txt"), artists.map(JSON.stringify).join("\n") + "\n");
  const script = `
    const { getSongPage, getArtistPage } = require("./archive-browse");
    (async () => {
      console.log(JSON.stringify({
        first: await getSongPage("s0", 1),
        last: await getSongPage("s0", 3),
        missing: await getSongPage("missing", 1),
        artists: await getArtistPage("", 2, 25),
        search: await getArtistPage("ARTIST 60", 1, 25)
      }));
    })().catch((e) => { console.error(e); process.exitCode = 1; });
  `;
  const result = JSON.parse(execFileSync(process.execPath, ["-e", script], {
    cwd: root, env: { ...process.env, RENDER: "true", DATA_DIR: dir }, encoding: "utf8"
  }));
  assert.equal(result.first.total, 61);
  assert.equal(result.first.plays.length, 25);
  assert.equal(result.first.plays[0], "play-60");
  assert.equal(result.last.plays.length, 11);
  assert.equal(result.last.plays.at(-1), "play-0");
  assert.equal(result.first.song.plays, undefined);
  assert.equal(result.missing, null);
  assert.equal(result.artists.total, 61);
  assert.equal(result.artists.artists.length, 25);
  assert.equal(result.artists.artists[0].name, "Artist 25");
  assert.equal(result.search.total, 1);
  assert.equal(result.search.artists[0].songCount, 1);
});
