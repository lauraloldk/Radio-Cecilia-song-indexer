"use strict";

const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");

function dataDir(env) {
  return execFileSync(process.execPath, ["-e", 'console.log(require("./data-dir").DATA_DIR)'], {
    cwd: root,
    env: { ...process.env, RENDER: "", DATA_DIR: "", ...env },
    encoding: "utf8"
  }).trim();
}

function request(port, pathname) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: pathname }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => resolve({ status: res.statusCode, body }));
    }).on("error", reject);
  });
}

async function startServer(dir) {
  const script = `
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ artist: "Test Artist", title: "Test Song" })
    });
    require("./server");
  `;
  const child = spawn(process.execPath, ["-e", script], {
    cwd: root,
    env: { ...process.env, RENDER: "true", DATA_DIR: dir, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Server start timed out: ${output}`)), 5000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const match = output.match(/localhost:(\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited (${code}): ${output}`));
    });
    child.once("error", reject);
  }).catch((err) => {
    child.kill();
    throw err;
  });
  return { child, port };
}

async function stopServer(child) {
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill();
  await exited;
}

test("vælger Render-disken, lokal mappe og eksplicit DATA_DIR", () => {
  assert.equal(dataDir({}), path.join(root, "data"));
  assert.equal(dataDir({ RENDER: "true" }), "/var/data");
  assert.equal(dataDir({ RENDER: "true", DATA_DIR: "/tmp/arkiv" }), "/tmp/arkiv");
});

test("initialiserer, skriver og serverer arkivet fra datamappen uden at overskrive det ved genstart", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radio-arkiv-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const first = await startServer(dir);
  try {
    const deadline = Date.now() + 5000;
    let songs;
    do {
      songs = await request(first.port, "/data/songs.txt");
      if (songs.body.includes('"title":"Test Song"')) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    } while (Date.now() < deadline);
    assert.equal(songs.status, 200);
    assert.match(songs.body, /"title":"Test Song"/);
    assert.equal(songs.body, fs.readFileSync(path.join(dir, "songs.txt"), "utf8"));
    assert.equal((await request(first.port, "/%64ata/songs.txt")).body, songs.body);
    assert.equal((await request(first.port, "/data/%2e%2e/README.md")).status, 400);
    assert.equal((await request(first.port, "/")).status, 200);
    const bundledDates = JSON.parse(fs.readFileSync(path.join(root, "data", "dato", "index.txt"), "utf8"));
    for (const date of bundledDates) {
      assert.ok(fs.existsSync(path.join(dir, "dato", `${date}.txt`)));
    }
    assert.match(fs.readFileSync(path.join(dir, "artists.txt"), "utf8"), /Test Artist/);
    assert.match(fs.readFileSync(path.join(dir, "current.txt"), "utf8"), /Test Song/);
    const dates = JSON.parse(fs.readFileSync(path.join(dir, "dato", "index.txt"), "utf8"));
    const playDate = dates.find((date) => fs.readFileSync(path.join(dir, "dato", `${date}.txt`), "utf8").includes("Test Song"));
    assert.ok(playDate);
    fs.writeFileSync(path.join(dir, "dato", "1901-01-01.txt"),
      JSON.stringify({ songId: "test", artistId: "artist", artist: "Test Artist", title: "Test Song" }) + "\n");
    const stats = await request(first.port, "/api/archive-stats?period=1901");
    assert.equal(stats.status, 200);
    assert.ok(JSON.parse(stats.body).songs.some((song) => song.title === "Test Song"));
    assert.equal((await request(first.port, "/api/archive-stats?period=2026-99")).status, 400);
    const history = await request(first.port, "/api/song-history?id=test-artist__test-song&page=1");
    assert.equal(history.status, 200);
    assert.equal(JSON.parse(history.body).song.title, "Test Song");
    assert.equal((await request(first.port, "/api/song-history?id=missing")).status, 404);
    assert.equal((await request(first.port, "/api/artists?page=0")).status, 400);
    const artistPage = await request(first.port, "/api/artists?search=Test%20Artist&size=10");
    assert.equal(JSON.parse(artistPage.body).artists[0].name, "Test Artist");
    fs.writeFileSync(path.join(dir, "dato", "1901-01-02.txt"), "invalid json\n");
    assert.equal((await request(first.port, "/api/archive-stats?period=1901")).status, 500);

    const status = await request(first.port, "/renderstatus/?test=1");
    assert.equal(status.status, 200);
    assert.ok(status.body.includes(path.join(dir, "songs.txt")));
    assert.match(status.body, /Test Artist/);
    assert.match(status.body, /Test Song/);
    assert.match(status.body, /Seneste hentede metadata:/);
    assert.doesNotMatch((await request(first.port, "/")).body, /renderstatus/);

    const songsFile = path.join(dir, "songs.txt");
    fs.writeFileSync(songsFile, '{"artist":"<script>","title":"A & B","playCount":2}\ninvalid\n');
    const invalid = await request(first.port, "/renderstatus");
    assert.match(invalid.body, /&lt;script&gt;/);
    assert.match(invalid.body, /A &amp; B/);
    assert.match(invalid.body, /Ugyldige poster på linje: 2/);
    assert.doesNotMatch(invalid.body, /<script>/);

    fs.writeFileSync(songsFile, "");
    assert.match((await request(first.port, "/renderstatus/")).body, /Ingen sange i filen/);
    fs.unlinkSync(songsFile);
    const missing = await request(first.port, "/renderstatus/");
    assert.equal(missing.status, 500);
    assert.match(missing.body, /Kunne ikke læse sangfilen/);
    fs.writeFileSync(songsFile, songs.body);
  } finally {
    await stopServer(first.child);
  }

  const before = fs.readFileSync(path.join(dir, "songs.txt"), "utf8");
  const second = await startServer(dir);
  try {
    assert.equal((await request(second.port, "/data/songs.txt")).body, before);
  } finally {
    await stopServer(second.child);
  }
});
