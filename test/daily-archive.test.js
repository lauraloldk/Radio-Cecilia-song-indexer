"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");

test("opretter danske datofiler, reparerer indekset og viser pollingfejl", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "radio-dato-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "dato"));
  fs.writeFileSync(path.join(dir, "dato", "2027-03-26.txt"), "eksisterende\n");
  fs.writeFileSync(path.join(dir, "dato", "index.txt"), '["2027-03-25"]\n');

  const script = `
    const RealDate = Date;
    let now = "2027-03-27T22:59:00Z";
    global.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return new RealDate(now).getTime(); }
    };
    let calls = 0;
    global.fetch = async (url, options) => {
      if (!(options.signal instanceof AbortSignal)) throw new Error("timeout mangler");
      if (++calls === 1) throw new Error("forbindelse fejlede");
      return { ok: true, json: async () => ({ artist: "Kunstner", title: "Sang" }) };
    };
    const { pollOnce, getPollingStatus } = require("./poller");
    (async () => {
      await pollOnce("https://listen.radioking.com/radio/946191/stream/1017786");
      const error = getPollingStatus().lastError;
      now = "2027-03-27T23:01:00Z";
      await pollOnce("https://listen.radioking.com/radio/946191/stream/1017786");
      await pollOnce("https://listen.radioking.com/radio/946191/stream/1017786");
      console.log(JSON.stringify({ error, status: getPollingStatus() }));
    })().catch((err) => { console.error(err); process.exitCode = 1; });
  `;
  const output = execFileSync(process.execPath, ["-e", script], {
    cwd: root,
    env: { ...process.env, RENDER: "true", DATA_DIR: dir, TZ: "UTC" },
    encoding: "utf8"
  });
  const { error, status } = JSON.parse(output.trim().split("\n").pop());
  assert.equal(error, "forbindelse fejlede");
  assert.equal(status.lastError, null);
  assert.equal(status.lastSuccess, "2027-03-27T23:01:00.000Z");
  assert.equal(fs.readFileSync(path.join(dir, "dato", "2027-03-26.txt"), "utf8"), "eksisterende\n");
  assert.equal(fs.readFileSync(path.join(dir, "dato", "2027-03-27.txt"), "utf8"), "");
  const plays = fs.readFileSync(path.join(dir, "dato", "2027-03-28.txt"), "utf8").trim().split("\n").map(JSON.parse);
  assert.equal(plays.length, 1);
  assert.equal(plays[0].title, "Sang");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "dato", "index.txt"), "utf8")), [
    "2027-03-28", "2027-03-27", "2027-03-26"
  ]);
});
