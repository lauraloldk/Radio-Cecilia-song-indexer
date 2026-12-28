"use strict";

const fs = require("fs");
const path = require("path");
const { fetchCurrentTrack } = require("./radioking");
const { DATA_DIR, initializeDataDir } = require("./data-dir");

const DATO_DIR = path.join(DATA_DIR, "dato");
const CURRENT_FILE = path.join(DATA_DIR, "current.txt");
const SONGS_FILE = path.join(DATA_DIR, "songs.txt");
const ARTISTS_FILE = path.join(DATA_DIR, "artists.txt");
const DATO_INDEX_FILE = path.join(DATO_DIR, "index.txt");

function ensureDataFiles() {
  initializeDataDir();
  fs.mkdirSync(DATO_DIR, { recursive: true });
  for (const file of [CURRENT_FILE, SONGS_FILE, ARTISTS_FILE, DATO_INDEX_FILE]) {
    if (!fs.existsSync(file)) fs.writeFileSync(file, "", "utf8");
  }
}

function slugify(value) {
  return String(value || "")
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

function makeArtistId(artist) {
  return slugify(artist) || "ukendt-kunstner";
}

// Sange nøgles på BÅDE kunstner og titel, så to forskellige kunstneres
// sange med samme navn ikke bliver slået sammen til én "unik sang".
function makeSongId(artistId, title) {
  return `${artistId}__${slugify(title) || "uden-titel"}`;
}

function readJsonLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch (err) {
        console.warn(`[arkivet] Sprang ugyldig linje over i ${file}: ${err.message}`);
        return null;
      }
    })
    .filter(Boolean);
}

function writeJsonLines(file, records) {
  const body = records.map((record) => JSON.stringify(record)).join("\n");
  fs.writeFileSync(file, body ? body + "\n" : "", "utf8");
}

function appendJsonLine(file, record) {
  fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
}

function readJsonFile(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  const text = fs.readFileSync(file, "utf8").trim();
  if (!text) return fallback;
  try {
    return JSON.parse(text);
  } catch (err) {
    console.warn(`[arkivet] Kunne ikke læse ${file}: ${err.message}`);
    return fallback;
  }
}

function writeJsonFile(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

// Lokal (maskinens) kalenderdato, så "dagens" fil matcher det en dansk
// lytter ville opfatte som "i dag" frem for UTC-datoen.
function dateKey(isoString) {
  const d = new Date(isoString);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function updateDatoIndex(dateStr) {
  const existing = readJsonFile(DATO_INDEX_FILE, []);
  if (!existing.includes(dateStr)) {
    existing.push(dateStr);
    existing.sort().reverse();
    writeJsonFile(DATO_INDEX_FILE, existing);
  }
}

class ArchiveState {
  constructor() {
    ensureDataFiles();
    this.artists = new Map(readJsonLines(ARTISTS_FILE).map((a) => [a.id, a]));
    this.songs = new Map(readJsonLines(SONGS_FILE).map((s) => [s.id, s]));
    this.current = readJsonFile(CURRENT_FILE, null);
  }

  persistArtists() {
    writeJsonLines(ARTISTS_FILE, [...this.artists.values()]);
  }

  persistSongs() {
    writeJsonLines(SONGS_FILE, [...this.songs.values()]);
  }

  persistCurrent() {
    writeJsonFile(CURRENT_FILE, this.current);
  }

  /** Registrerer en afspilning. Returnerer id'er og om sangen er ny (premiere). */
  registerPlay({ artist, title, cover, startedAt, detectedAt }) {
    const artistId = makeArtistId(artist);
    const songId = makeSongId(artistId, title);

    let artistRecord = this.artists.get(artistId);
    if (!artistRecord) {
      artistRecord = {
        id: artistId,
        name: artist,
        firstSeen: detectedAt,
        lastSeen: detectedAt,
        playCount: 0
      };
      this.artists.set(artistId, artistRecord);
    }
    artistRecord.name = artist; // hold seneste kendte stavemåde/cases
    artistRecord.lastSeen = detectedAt;
    artistRecord.playCount += 1;

    let songRecord = this.songs.get(songId);
    const isNewSong = !songRecord;
    if (isNewSong) {
      songRecord = {
        id: songId,
        title,
        artist,
        artistId,
        cover: cover || null,
        firstSeen: detectedAt,
        lastSeen: detectedAt,
        playCount: 0,
        plays: []
      };
      this.songs.set(songId, songRecord);
    }
    songRecord.title = title;
    songRecord.artist = artist;
    songRecord.cover = cover || songRecord.cover || null;
    songRecord.lastSeen = detectedAt;
    songRecord.playCount += 1;
    songRecord.plays.push(detectedAt);

    this.persistArtists();
    this.persistSongs();

    const dateStr = dateKey(detectedAt);
    const datoFile = path.join(DATO_DIR, `${dateStr}.txt`);
    const isNewDatoFile = !fs.existsSync(datoFile);
    appendJsonLine(datoFile, {
      time: detectedAt,
      startedAt: startedAt || null,
      songId,
      artistId,
      artist,
      title,
      premiere: isNewSong
    });
    if (isNewDatoFile) updateDatoIndex(dateStr);

    return { songId, artistId, isNewSong };
  }
}

let state = null;
let isPolling = false;

function splitArtistTitle(rawArtist, rawTitle) {
  let artist = (rawArtist || "").trim();
  let title = (rawTitle || "").trim();
  // Nogle RadioKing-stationer sender kun "title" i formatet "Kunstner - Sang"
  // når der ikke er en separat kunstner i metadataen.
  if (!artist && title.includes(" - ")) {
    const idx = title.indexOf(" - ");
    artist = title.slice(0, idx).trim();
    title = title.slice(idx + 3).trim();
  }
  return { artist, title };
}

async function pollOnce(streamUrl) {
  if (!state) state = new ArchiveState();
  if (isPolling) return; // undgå overlappende kørsler hvis et kald er langsomt
  isPolling = true;
  try {
    const track = await fetchCurrentTrack(streamUrl);
    const { artist, title } = splitArtistTitle(track.artist, track.title);
    if (!artist && !title) return; // stream offline / ingen metadata endnu

    const nowIso = new Date().toISOString();
    const artistId = makeArtistId(artist || "ukendt");
    const songId = makeSongId(artistId, title || "ukendt");
    const previous = state.current;
    const isSameTrack = previous && previous.songId === songId;

    if (isSameTrack) return; // samme spor som sidst, intet nyt at indeksere

    const cover = track.cover && !track.default_cover ? track.cover : null;

    // RadioKing markerer jingler/stations-id'er med forced_title: de vises
    // stadig som "nu spiller", men indekseres ikke som rigtige sange.
    if (track.forced_title) {
      state.current = {
        songId,
        artistId,
        artist,
        title,
        cover,
        since: track.started_at || nowIso,
        detectedAt: nowIso,
        isJingle: true
      };
      state.persistCurrent();
      return;
    }

    const { isNewSong } = state.registerPlay({
      artist,
      title,
      cover,
      startedAt: track.started_at || null,
      detectedAt: nowIso
    });

    state.current = {
      songId,
      artistId,
      artist,
      title,
      cover,
      since: track.started_at || nowIso,
      detectedAt: nowIso,
      premiere: isNewSong
    };
    state.persistCurrent();
    console.log(`[arkivet] ${isNewSong ? "PREMIERE" : "Spiller"}: ${artist} - ${title}`);
  } catch (err) {
    console.warn(`[arkivet] Kunne ikke hente metadata: ${err.message}`);
  } finally {
    isPolling = false;
  }
}

function startPolling(streamUrl, intervalMs) {
  pollOnce(streamUrl);
  return setInterval(() => pollOnce(streamUrl), intervalMs);
}

module.exports = { startPolling, pollOnce, slugify, makeArtistId, makeSongId };
