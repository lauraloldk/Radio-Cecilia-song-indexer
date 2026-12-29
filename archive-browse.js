"use strict";

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { DATA_DIR } = require("./data-dir");

async function* records(name) {
  const lines = readline.createInterface({
    input: fs.createReadStream(path.join(DATA_DIR, name), { encoding: "utf8" }),
    crlfDelay: Infinity
  });
  let number = 0;
  for await (const line of lines) {
    number++;
    if (!line.trim()) continue;
    try {
      yield JSON.parse(line);
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      throw new Error(`Ugyldig JSON i ${name}, linje ${number}`);
    }
  }
}

async function getSongPage(id, page, size = 25) {
  for await (const song of records("songs.txt")) {
    if (song.id !== id) continue;
    const plays = song.plays || [];
    const total = plays.length;
    const currentPage = Math.min(page, Math.max(1, Math.ceil(total / size)));
    const start = (currentPage - 1) * size;
    const { plays: ignored, ...details } = song;
    return {
      song: details,
      plays: plays.slice(Math.max(0, total - start - size), total - start).reverse(),
      page: currentPage, total, size
    };
  }
  return null;
}

async function getArtistPage(term, page, size) {
  const counts = new Map();
  for await (const song of records("songs.txt")) {
    counts.set(song.artistId, (counts.get(song.artistId) || 0) + 1);
  }
  const artists = [];
  for await (const artist of records("artists.txt")) {
    if (!artist.name.toLowerCase().includes(term.toLowerCase())) continue;
    artists.push({
      id: artist.id, name: artist.name, playCount: artist.playCount,
      firstSeen: artist.firstSeen, songCount: counts.get(artist.id) || 0
    });
  }
  artists.sort((a, b) => (b.playCount || 0) - (a.playCount || 0));
  const total = artists.length;
  const currentPage = Math.min(page, Math.max(1, Math.ceil(total / size)));
  return { artists: artists.slice((currentPage - 1) * size, currentPage * size), page: currentPage, total, size };
}

module.exports = { getSongPage, getArtistPage };
