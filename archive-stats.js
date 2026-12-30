"use strict";

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { DATA_DIR } = require("./data-dir");

async function getArchiveStats(period) {
  if (!/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(period)) {
    throw new RangeError("Ugyldig periode");
  }
  const dir = path.join(DATA_DIR, "dato");
  const files = (await fs.promises.readdir(dir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && /^\d{4}-\d{2}-\d{2}\.txt$/.test(entry.name) &&
      entry.name.startsWith(`${period}-`))
    .map((entry) => entry.name).sort();
  const songs = new Map();
  const artists = new Map();
  const premieres = {};
  for (const file of files) {
    const date = file.slice(0, -4);
    premieres[date] = 0;
    const lines = readline.createInterface({
      input: fs.createReadStream(path.join(dir, file), { encoding: "utf8" }),
      crlfDelay: Infinity
    });
    let lineNumber = 0;
    for await (const line of lines) {
      lineNumber++;
      if (!line.trim()) continue;
      let play;
      try {
        play = JSON.parse(line);
      } catch (err) {
        throw new Error(`Ugyldig JSON i ${file}, linje ${lineNumber}`);
      }
      if (!play || typeof play.songId !== "string" || typeof play.artistId !== "string" ||
          typeof play.artist !== "string" || typeof play.title !== "string") {
        throw new Error(`Ugyldig afspilning i ${file}, linje ${lineNumber}`);
      }
      if (play.songId === "ukendt-kunstner__radio-cecilia") continue;
      if (play.premiere === true) premieres[date]++;
      const song = songs.get(play.songId) || {
        id: play.songId, title: play.title, artist: play.artist, count: 0
      };
      song.count++;
      songs.set(play.songId, song);
      const artist = artists.get(play.artistId) || { id: play.artistId, name: play.artist, count: 0 };
      artist.count++;
      artists.set(play.artistId, artist);
    }
  }
  const top = (map) => [...map.values()]
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id, "da"))
    .slice(0, 10);
  return { period, songs: top(songs), artists: top(artists), premieres };
}

module.exports = { getArchiveStats };
