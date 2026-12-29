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
  for (const file of [CURRENT_FILE, SONGS_FILE, ARTISTS_FILE]) {
    if (!fs.existsSync(file)) fs.writeFileSync(file, "", "utf8");
  }
  syncDatoIndex();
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

function dateKey(isoString) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(isoString));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function syncDatoIndex() {
  const dates = fs.readdirSync(DATO_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^\d{4}-\d{2}-\d{2}\.txt$/.test(entry.name))
    .map((entry) => entry.name.slice(0, -4))
    .sort().reverse();
  const existing = readJsonFile(DATO_INDEX_FILE, []);
  if (!Array.isArray(existing) || JSON.stringify(existing) !== JSON.stringify(dates) || !fs.existsSync(DATO_INDEX_FILE)) {
    writeJsonFile(DATO_INDEX_FILE, dates);
  }
}

function ensureDatoFile(dateStr) {
  const file = path.join(DATO_DIR, `${dateStr}.txt`);
  if (!fs.existsSync(file)) fs.closeSync(fs.openSync(file, "a"));
  syncDatoIndex();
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
    ensureDatoFile(dateStr);
    appendJsonLine(datoFile, {
      time: detectedAt,
      startedAt: startedAt || null,
      songId,
      artistId,
      artist,
      title,
      premiere: isNewSong
    });
    return { songId, artistId, isNewSong };
  }
}

let state = null;
let isPolling = false;
const pollingStatus = { lastAttempt: null, lastSuccess: null, lastError: null };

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
  if (isPolling) return; // undgå overlappende kørsler hvis et kald er langsomt
  isPolling = true;
  pollingStatus.lastAttempt = new Date().toISOString();
  try {
    if (!state) state = new ArchiveState();
    ensureDatoFile(dateKey(pollingStatus.lastAttempt));
    const track = await fetchCurrentTrack(streamUrl);
    pollingStatus.lastSuccess = new Date().toISOString();
    pollingStatus.lastError = null;
    const { artist, title } = splitArtistTitle(track.artist, track.title);
    if (!artist && !title) return; // stream offline / ingen metadata endnu

    const nowIso = new Date().toISOString();
    const artistId = makeArtistId(artist);
    const songId = makeSongId(artistId, title || "ukendt");
    const previous = state.current;
    const isSameTrack = previous && previous.songId === songId;

    if (isSameTrack) return; // samme spor som sidst, intet nyt at indeksere

    const cover = track.cover && !track.default_cover ? track.cover : null;

    // RadioKing markerer jingler/stations-id'er med forced_title: de vises
    // stadig som "nu spiller", men indekseres ikke som rigtige sange.
    if (track.forced_title || songId === "ukendt-kunstner__radio-cecilia") {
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
    pollingStatus.lastError = err.message;
    console.warn(`[arkivet] Polling eller lagring fejlede: ${err.message}`);
  } finally {
    isPolling = false;
  }
}

function startPolling(streamUrl, intervalMs) {
  pollOnce(streamUrl);
  return setInterval(() => pollOnce(streamUrl), intervalMs);
}

function getPollingStatus() {
  return { ...pollingStatus };
}

module.exports = { startPolling, pollOnce, slugify, makeArtistId, makeSongId, getPollingStatus };
