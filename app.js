"use strict";

/**
 * Radio Arkivet - dashboard.
 * Henter data fra de txt-filer som server.js/poller.js vedligeholder i
 * data/, og binder dem sammen via songId/artistId i en hash-baseret SPA.
 */

const DATA_BASE = "data";
const POLL_MS = (window.CeciliaConfig && window.CeciliaConfig.pollIntervalMs) || 10000;

async function fetchText(relPath) {
  const res = await fetch(`${relPath}?_=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Kunne ikke hente ${relPath} (${res.status})`);
  return res.text();
}

function parseJsonLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch (err) {
        return null;
      }
    })
    .filter(Boolean);
}

async function loadCurrent() {
  try {
    const text = await fetchText(`${DATA_BASE}/current.txt`);
    return text.trim() ? JSON.parse(text) : null;
  } catch (err) {
    return null;
  }
}

async function loadSongs() {
  try {
    return parseJsonLines(await fetchText(`${DATA_BASE}/songs.txt`));
  } catch (err) {
    return [];
  }
}

async function loadArtists() {
  try {
    return parseJsonLines(await fetchText(`${DATA_BASE}/artists.txt`));
  } catch (err) {
    return [];
  }
}

async function loadDatoIndex() {
  try {
    const text = await fetchText(`${DATA_BASE}/dato/index.txt`);
    return text.trim() ? JSON.parse(text) : [];
  } catch (err) {
    return [];
  }
}

async function loadDato(date) {
  try {
    return parseJsonLines(await fetchText(`${DATA_BASE}/dato/${date}.txt`));
  } catch (err) {
    return [];
  }
}

function localDateKey(d) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Copenhagen",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(d);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? "" : value).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

function formatDateTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "–";
  return d.toLocaleString("da-DK", { dateStyle: "medium", timeStyle: "short" });
}

function formatTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return "–";
  return d.toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" });
}

function formatDateHeading(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString("da-DK", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}

function songLink(id, label) {
  return `<a href="#/sang/${encodeURIComponent(id)}">${escapeHtml(label)}</a>`;
}

function artistLink(id, label) {
  return `<a href="#/kunstner/${encodeURIComponent(id)}">${escapeHtml(label)}</a>`;
}

/** Rullende vinduer målt fra nu; første regel der passer vinder. */
function rotationLabel(plays, now = Date.now()) {
  const within = (days) => (plays || []).filter((p) => now - Date.parse(p) <= days * 86400000).length;
  const month = within(30);
  if (month === 0) return { key: "out", name: "Ude af rotation" };
  if (within(3) >= 2) return { key: "hot", name: "Hot Hits" };
  if (within(7) >= 2) return { key: "steady", name: "Vedvarende" };
  if (month === 1 && within(7) === 0) return { key: "rare", name: "Rare hits" };
  return { key: "pearl", name: "Perler" };
}

function rotationBadge(plays) {
  const { key, name } = rotationLabel(plays);
  return `<span class="badge rotation-${key}">${name}</span>`;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 250, 500];
const DEFAULT_PAGE_SIZE = 25;

/** Bygger sidetal med "…" for huller, fx 1 … 4 5 [6] 7 8 … 20. */
function buildPageList(current, total) {
  const neighbours = 1;
  const middle = [];
  for (let i = Math.max(2, current - neighbours); i <= Math.min(total - 1, current + neighbours); i++) {
    middle.push(i);
  }
  const pages = [1];
  if (middle.length && middle[0] > 2) pages.push("…");
  pages.push(...middle);
  if (middle.length && middle[middle.length - 1] < total - 1) pages.push("…");
  if (total > 1) pages.push(total);
  return pages;
}

/** Tegner sidenavigation i `container` og kalder onPageChange(page) ved klik. */
function renderPagination(container, current, total, onPageChange) {
  if (total <= 1) {
    container.innerHTML = "";
    return;
  }
  const buttons = buildPageList(current, total)
    .map((p) => {
      if (p === "…") return `<span class="page-ellipsis">…</span>`;
      const isActive = p === current;
      return `<button type="button" class="page-btn${isActive ? " active" : ""}" data-page="${p}"${isActive ? " disabled" : ""}>${p}</button>`;
    })
    .join("");
  container.innerHTML = `
    <button type="button" class="page-btn" data-page="${current - 1}"${current <= 1 ? " disabled" : ""}>‹ Forrige</button>
    ${buttons}
    <button type="button" class="page-btn" data-page="${current + 1}"${current >= total ? " disabled" : ""}>Næste ›</button>
  `;
  container.querySelectorAll("button[data-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const page = Number(btn.dataset.page);
      if (page >= 1 && page <= total) onPageChange(page);
    });
  });
}

/* ---------- Views ---------- */

async function renderHome(app) {
  const [current, todaysPlays] = await Promise.all([
    loadCurrent(),
    loadDato(localDateKey(new Date()))
  ]);

  if (!current) {
    app.innerHTML = `<div class="card empty">Ingen data endnu. Radio Arkivet henter sit første spor om lidt…</div>`;
    return;
  }

  const badge = current.isJingle
    ? '<span class="badge jingle">Jingle/station-id</span>'
    : current.premiere
      ? '<span class="badge premiere">Premiere</span>'
      : "";

  const coverHtml = `<img src="logo.png" alt="Radio Cecilia">`;

  app.innerHTML = `
    <div class="card now-playing">
      ${coverHtml}
      <div class="meta">
        <div style="color:var(--muted);font-size:0.85rem;">NU SPILLER ${badge}</div>
        <h2>${songLink(current.songId, current.title)}</h2>
        <div class="artist">${artistLink(current.artistId, current.artist)}</div>
        <div style="color:var(--muted);font-size:0.85rem;margin-top:0.4rem;">Siden ${formatTime(current.since)}</div>
      </div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;">I dag (${escapeHtml(localDateKey(new Date()))})</h3>
      ${renderDatoTable(todaysPlays.slice().reverse())}
    </div>
  `;
}

async function renderSongList(app) {
  const songs = await loadSongs();
  app.innerHTML = `
    <div class="breadcrumb">Sange <span class="count-badge">(${songs.length} indekseret)</span></div>
    <div class="toolbar">
      <input type="search" id="song-filter" placeholder="Søg efter titel eller kunstner…">
      <select id="song-sort">
        <option value="plays-desc">Flest afspilninger</option>
        <option value="title-asc">Titel (A-Å)</option>
        <option value="first-desc">Nyeste premiere</option>
        <option value="first-asc">Ældste premiere</option>
      </select>
      <select id="song-pagesize">
        ${PAGE_SIZE_OPTIONS.map(
          (n) => `<option value="${n}"${n === DEFAULT_PAGE_SIZE ? " selected" : ""}>${n} pr. side</option>`
        ).join("")}
      </select>
    </div>
    <div class="card">
      <div class="list-summary" id="song-summary"></div>
      <table id="song-table">
        <thead><tr><th>Titel</th><th>Kunstner</th><th>Rotation</th><th>Afspilninger</th><th>Premiere</th><th>Sidst spillet</th></tr></thead>
        <tbody></tbody>
      </table>
      <div class="empty" id="song-empty" style="display:none;">Ingen sange matcher søgningen.</div>
      <div class="pagination" id="song-pagination"></div>
    </div>
  `;

  const tbody = app.querySelector("#song-table tbody");
  const emptyEl = app.querySelector("#song-empty");
  const summaryEl = app.querySelector("#song-summary");
  const paginationEl = app.querySelector("#song-pagination");
  const filterEl = app.querySelector("#song-filter");
  const sortEl = app.querySelector("#song-sort");
  const pageSizeEl = app.querySelector("#song-pagesize");

  let currentPage = 1;

  function draw() {
    const term = filterEl.value.trim().toLowerCase();
    // Søgningen kører altid over *alle* sange, uanset hvilken side man står på.
    let rows = songs.filter(
      (s) => !term || s.title.toLowerCase().includes(term) || s.artist.toLowerCase().includes(term)
    );
    const sortMode = sortEl.value;
    rows = rows.slice().sort((a, b) => {
      if (sortMode === "title-asc") return a.title.localeCompare(b.title, "da");
      if (sortMode === "first-desc") return new Date(b.firstSeen) - new Date(a.firstSeen);
      if (sortMode === "first-asc") return new Date(a.firstSeen) - new Date(b.firstSeen);
      return (b.playCount || 0) - (a.playCount || 0);
    });

    const totalCount = rows.length;
    const pageSize = Number(pageSizeEl.value) || DEFAULT_PAGE_SIZE;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    currentPage = Math.min(Math.max(currentPage, 1), totalPages);

    const start = (currentPage - 1) * pageSize;
    const pageRows = rows.slice(start, start + pageSize);

    tbody.innerHTML = pageRows
      .map(
        (s) => `<tr>
          <td>${songLink(s.id, s.title)}</td>
          <td>${artistLink(s.artistId, s.artist)}</td>
          <td>${rotationBadge(s.plays)}</td>
          <td>${s.playCount || 0}</td>
          <td>${formatDateTime(s.firstSeen)}</td>
          <td>${formatDateTime(s.lastSeen)}</td>
        </tr>`
      )
      .join("");
    emptyEl.style.display = totalCount ? "none" : "block";

    summaryEl.textContent = totalCount
      ? `Viser ${start + 1}–${Math.min(start + pageSize, totalCount)} af ${totalCount} sange` +
        (term ? ` (ud af ${songs.length} i alt)` : "")
      : "";

    renderPagination(paginationEl, currentPage, totalPages, (page) => {
      currentPage = page;
      draw();
    });
  }

  filterEl.addEventListener("input", () => {
    currentPage = 1;
    draw();
  });
  sortEl.addEventListener("change", () => {
    currentPage = 1;
    draw();
  });
  pageSizeEl.addEventListener("change", () => {
    currentPage = 1;
    draw();
  });
  draw();
}

async function renderSongDetail(app, id) {
  const first = await fetch(`/api/song-history?id=${encodeURIComponent(id)}&page=1`, { cache: "no-store" });
  if (first.status === 404) {
    app.innerHTML = `<div class="breadcrumb"><a href="#/sange">← Sange</a></div><div class="card empty">Sangen blev ikke fundet.</div>`;
    return;
  }
  if (!first.ok) throw new Error(`Sangen kunne ikke hentes (${first.status})`);
  const initial = await first.json();
  const song = initial.song;
  app.innerHTML = `
    <div class="breadcrumb"><a href="#/sange">← Sange</a></div>
    <div class="card now-playing">
      ${song.cover ? `<img src="${escapeHtml(song.cover)}" alt="Cover">` : ""}
      <div class="meta">
        <h2>${escapeHtml(song.title)}</h2>
        <div class="artist">${artistLink(song.artistId, song.artist)}</div>
      </div>
    </div>
    <div class="card stats">
      <div><strong>${song.playCount || 0}</strong>Afspilninger i alt</div>
      <div><strong>${formatDateTime(song.firstSeen)}</strong>Premiere (første gang indekseret)</div>
      <div><strong>${formatDateTime(song.lastSeen)}</strong>Sidst spillet</div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Afspilningshistorik</h3>
      <table>
        <thead><tr><th>Tidspunkt</th></tr></thead>
        <tbody id="history-tbody"></tbody>
      </table>
      <div class="list-summary" id="history-summary"></div>
      <div class="pagination" id="history-pagination"></div>
    </div>
  `;
  const tbody = app.querySelector("#history-tbody");
  const pagination = app.querySelector("#history-pagination");
  const summary = app.querySelector("#history-summary");
  let generation = 0;
  function draw(data) {
    const start = (data.page - 1) * data.size;
    tbody.innerHTML = data.plays.map((p) => `<tr><td>${formatDateTime(p)}</td></tr>`).join("");
    summary.textContent = data.total ? `Viser ${start + 1}–${Math.min(start + data.size, data.total)} af ${data.total}` : "Ingen afspilninger.";
    renderPagination(pagination, data.page, Math.ceil(data.total / data.size), async (next) => {
      const requestGeneration = ++generation;
      try {
        const res = await fetch(`/api/song-history?id=${encodeURIComponent(id)}&page=${next}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`Historikken kunne ikke hentes (${res.status})`);
        const data = await res.json();
        if (requestGeneration === generation) draw(data);
      } catch (err) {
        if (requestGeneration === generation) summary.textContent = err.message;
      }
    });
  }
  draw(initial);
}

async function renderArtistList(app) {
  app.innerHTML = `
    <div class="breadcrumb">Kunstnere</div>
    <div class="toolbar">
      <input type="search" id="artist-filter" placeholder="Søg efter kunstner…">
      <select id="artist-pagesize" aria-label="Kunstnere pr. side">
        ${PAGE_SIZE_OPTIONS.map((n) => `<option value="${n}"${n === DEFAULT_PAGE_SIZE ? " selected" : ""}>${n} pr. side</option>`).join("")}
      </select>
    </div>
    <div class="card"><div class="list-summary" id="artist-summary"></div><table>
      <thead><tr><th>Kunstner</th><th>Antal sange</th><th>Afspilninger</th><th>Første gang</th></tr></thead>
      <tbody id="artist-tbody"></tbody>
    </table><div class="empty" id="artist-empty" style="display:none;">Ingen kunstnere matcher søgningen.</div>
    <div class="pagination" id="artist-pagination"></div></div>
  `;

  const tbody = app.querySelector("#artist-tbody");
  const emptyEl = app.querySelector("#artist-empty");
  const filterEl = app.querySelector("#artist-filter");
  const pageSizeEl = app.querySelector("#artist-pagesize");
  const summaryEl = app.querySelector("#artist-summary");
  const paginationEl = app.querySelector("#artist-pagination");
  let currentPage = 1;
  let generation = 0;
  let timer;
  async function draw() {
    const requestGeneration = ++generation;
    const params = new URLSearchParams({ search: filterEl.value.trim(), page: String(currentPage), size: pageSizeEl.value });
    let data;
    try {
      const res = await fetch(`/api/artists?${params}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Kunstnere kunne ikke hentes (${res.status})`);
      data = await res.json();
    } catch (err) {
      if (requestGeneration === generation) summaryEl.textContent = err.message;
      return;
    }
    if (requestGeneration !== generation) return;
    const rows = data.artists;
    const pageSize = Number(pageSizeEl.value);
    const totalPages = Math.max(1, Math.ceil(data.total / pageSize));
    currentPage = data.page;
    const start = (currentPage - 1) * pageSize;
    tbody.innerHTML = rows
      .map(
        (a) => `<tr>
          <td>${artistLink(a.id, a.name)}</td>
          <td>${a.songCount}</td>
          <td>${a.playCount || 0}</td>
          <td>${formatDateTime(a.firstSeen)}</td>
        </tr>`
      )
      .join("");
    emptyEl.style.display = rows.length ? "none" : "block";
    summaryEl.textContent = data.total ? `Viser ${start + 1}–${Math.min(start + pageSize, data.total)} af ${data.total}` : "";
    renderPagination(paginationEl, currentPage, totalPages, (page) => {
      currentPage = page;
      draw();
    });
  }

  filterEl.addEventListener("input", () => {
    currentPage = 1;
    generation++;
    clearTimeout(timer);
    timer = setTimeout(draw, 200);
  });
  pageSizeEl.addEventListener("change", () => { clearTimeout(timer); currentPage = 1; draw(); });
  await draw();
}

async function renderArtistDetail(app, id) {
  const [artists, songs] = await Promise.all([loadArtists(), loadSongs()]);
  const artist = artists.find((a) => a.id === id);
  if (!artist) {
    app.innerHTML = `<div class="breadcrumb"><a href="#/kunstnere">← Kunstnere</a></div><div class="card empty">Kunstneren blev ikke fundet.</div>`;
    return;
  }
  const artistSongs = songs
    .filter((s) => s.artistId === id)
    .sort((a, b) => (b.playCount || 0) - (a.playCount || 0));

  app.innerHTML = `
    <div class="breadcrumb"><a href="#/kunstnere">← Kunstnere</a></div>
    <div class="card">
      <h2 style="margin-top:0;">${escapeHtml(artist.name)}</h2>
      <div class="stats">
        <div><strong>${artistSongs.length}</strong>Unikke sange</div>
        <div><strong>${artist.playCount || 0}</strong>Afspilninger i alt</div>
        <div><strong>${formatDateTime(artist.firstSeen)}</strong>Første gang på Radio Cecilia</div>
      </div>
    </div>
    <div class="card">
      <h3 style="margin-top:0;">Sange</h3>
      <table>
        <thead><tr><th>Titel</th><th>Rotation</th><th>Afspilninger</th><th>Premiere</th></tr></thead>
        <tbody id="artist-songs-tbody"></tbody>
      </table>
      <div class="list-summary" id="artist-songs-summary"></div>
      <div class="pagination" id="artist-songs-pagination"></div>
    </div>
  `;
  let page = 1;
  function draw() {
    const start = (page - 1) * DEFAULT_PAGE_SIZE;
    app.querySelector("#artist-songs-tbody").innerHTML = artistSongs.slice(start, start + DEFAULT_PAGE_SIZE)
      .map((s) => `<tr><td>${songLink(s.id, s.title)}</td><td>${rotationBadge(s.plays)}</td><td>${s.playCount || 0}</td><td>${formatDateTime(s.firstSeen)}</td></tr>`).join("");
    app.querySelector("#artist-songs-summary").textContent = artistSongs.length
      ? `Viser ${start + 1}–${Math.min(start + DEFAULT_PAGE_SIZE, artistSongs.length)} af ${artistSongs.length}` : "Ingen sange.";
    renderPagination(app.querySelector("#artist-songs-pagination"), page, Math.ceil(artistSongs.length / DEFAULT_PAGE_SIZE), (next) => {
      page = next;
      draw();
    });
  }
  draw();
}

async function renderDatoIndexView(app) {
  const text = await fetchText(`${DATA_BASE}/dato/index.txt`);
  const dates = (text.trim() ? JSON.parse(text) : [])
    .filter((date) => typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort().reverse();
  if (!dates.length) {
    app.innerHTML = `<div class="breadcrumb">Dato-arkiv</div><div class="card empty">Ingen dage er indekseret endnu.</div>`;
    return;
  }
  const years = [...new Set(dates.map((date) => date.slice(0, 4)))];
  app.innerHTML = `
    <div class="breadcrumb">Dato-arkiv</div>
    <div class="toolbar">
      <label>År <select id="archive-year">${years.map((year) => `<option value="${year}">${year}</option>`).join("")}</select></label>
      <label>Måned <select id="archive-month"></select></label>
    </div>
    <div class="card"><h3>Dage</h3><ul class="date-list" id="archive-days"></ul>
      <div class="list-summary day-legend">
        <span class="premiere-none">Ingen premierer</span>
        <span class="premiere-few">1–4 premierer</span>
        <span class="premiere-many">5+ premierer</span>
      </div>
    </div>
    <div class="card">
      <h3 id="year-heading"></h3>
      <button type="button" class="page-btn" id="year-button">Vis top 10 for året</button>
      <div id="year-stats"></div>
    </div>
    <div class="card">
      <h3 id="month-heading"></h3><div id="month-stats" class="loading">Indlæser…</div>
    </div>
  `;
  const yearEl = app.querySelector("#archive-year");
  const monthEl = app.querySelector("#archive-month");
  const yearButton = app.querySelector("#year-button");
  const yearStats = app.querySelector("#year-stats");
  let generation = 0;
  let yearGeneration = 0;
  function colorDays(premieres) {
    app.querySelectorAll("#archive-days a").forEach((link) => {
      const count = premieres[link.textContent];
      if (count === undefined) return;
      link.className = count >= 5 ? "premiere-many" : count >= 1 ? "premiere-few" : "premiere-none";
      link.title = `${count} premierer`;
    });
  }
  function resetYear() {
    yearGeneration++;
    yearButton.hidden = false;
    yearButton.disabled = false;
    yearStats.className = "";
    yearStats.textContent = "";
  }
  function drawMonths() {
    const months = [...new Set(dates.filter((date) => date.startsWith(`${yearEl.value}-`))
      .map((date) => date.slice(5, 7)))];
    monthEl.innerHTML = months.map((month) => {
      const label = new Date(Date.UTC(2020, Number(month) - 1, 1))
        .toLocaleDateString("da-DK", { month: "long", timeZone: "UTC" });
      return `<option value="${month}">${escapeHtml(label)}</option>`;
    }).join("");
  }
  function list(title, entries, link) {
    return `<h4>${title}</h4>` + (entries.length
      ? `<ol>${entries.map((entry) => `<li>${link(entry)} — ${entry.count} afspilninger</li>`).join("")}</ol>`
      : "<p>Ingen afspilninger i perioden.</p>");
  }
  async function loadStats(period, target, isStale) {
    target.className = "loading";
    target.textContent = "Indlæser…";
    try {
      const res = await fetch(`/api/archive-stats?period=${encodeURIComponent(period)}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Statistik kunne ikke hentes (${res.status})`);
      const stats = await res.json();
      if (isStale()) return;
      target.className = "";
      target.innerHTML = list("Top 10 sange", stats.songs, (song) => `${songLink(song.id, song.title)} — ${escapeHtml(song.artist)}`) +
        list("Top 10 kunstnere", stats.artists, (artist) => artistLink(artist.id, artist.name));
      return stats;
    } catch (err) {
      if (isStale()) return;
      target.className = "error";
      target.textContent = err.message;
    }
  }
  function draw() {
    const requestGeneration = ++generation;
    const year = yearEl.value;
    const month = `${year}-${monthEl.value}`;
    app.querySelector("#archive-days").innerHTML = dates.filter((date) => date.startsWith(`${month}-`))
      .map((date) => `<li><a href="#/dato/${date}">${escapeHtml(date)}</a></li>`).join("");
    app.querySelector("#year-heading").textContent = `År ${year}`;
    app.querySelector("#month-heading").textContent = `Måned ${month}`;
    loadStats(month, app.querySelector("#month-stats"), () => requestGeneration !== generation)
      .then((stats) => { if (stats) colorDays(stats.premieres); });
  }
  yearButton.addEventListener("click", async () => {
    const requestGeneration = ++yearGeneration;
    yearButton.disabled = true;
    const stats = await loadStats(yearEl.value, yearStats, () => requestGeneration !== yearGeneration);
    if (requestGeneration !== yearGeneration) return;
    yearButton.disabled = false;
    yearButton.hidden = Boolean(stats);
  });
  yearEl.addEventListener("change", () => { resetYear(); drawMonths(); draw(); });
  monthEl.addEventListener("change", draw);
  drawMonths();
  draw();
}

function renderDatoTable(entries) {
  if (!entries.length) return `<div class="empty">Ingen afspilninger endnu i dag.</div>`;
  return `
    <table>
      <thead><tr><th>Tid</th><th>Kunstner</th><th>Sang</th><th></th></tr></thead>
      <tbody>${entries
        .map(
          (e) => `<tr>
            <td>${formatTime(e.time)}</td>
            <td>${artistLink(e.artistId, e.artist)}</td>
            <td>${songLink(e.songId, e.title)}</td>
            <td>${e.premiere ? '<span class="badge premiere">Premiere</span>' : ""}</td>
          </tr>`
        )
        .join("")}</tbody>
    </table>
  `;
}

async function renderDatoDetail(app, date) {
  const [dates, entries] = await Promise.all([loadDatoIndex(), loadDato(date)]);
  const idx = dates.indexOf(date);
  const prev = idx >= 0 ? dates[idx + 1] : null; // dates sorteret nyest først
  const next = idx > 0 ? dates[idx - 1] : null;

  app.innerHTML = `
    <div class="breadcrumb"><a href="#/dato">← Dato-arkiv</a></div>
    <div class="card">
      <div class="dato-nav">
        <span>${prev ? `<a href="#/dato/${prev}">← ${escapeHtml(prev)}</a>` : ""}</span>
        <strong>${escapeHtml(formatDateHeading(date))}</strong>
        <span>${next ? `<a href="#/dato/${next}">${escapeHtml(next)} →</a>` : ""}</span>
      </div>
      ${renderDatoTable(entries)}
    </div>
  `;
}

/* ---------- Router ---------- */

function parseRoute() {
  const hash = location.hash.replace(/^#/, "") || "/";
  return hash.split("/").filter(Boolean);
}

function setActiveNav(section) {
  document.querySelectorAll(".topbar nav a").forEach((a) => {
    a.classList.toggle("active", a.dataset.section === section);
  });
}

async function render() {
  const app = document.getElementById("app");
  const parts = parseRoute();
  setActiveNav(parts[0] || "nu");
  try {
    if (parts.length === 0) return await renderHome(app);
    if (parts[0] === "sange" && parts.length === 1) return await renderSongList(app);
    if (parts[0] === "sang" && parts[1]) return await renderSongDetail(app, decodeURIComponent(parts[1]));
    if (parts[0] === "kunstnere" && parts.length === 1) return await renderArtistList(app);
    if (parts[0] === "kunstner" && parts[1]) return await renderArtistDetail(app, decodeURIComponent(parts[1]));
    if (parts[0] === "dato" && parts.length === 1) return await renderDatoIndexView(app);
    if (parts[0] === "dato" && parts[1]) return await renderDatoDetail(app, parts[1]);
    app.innerHTML = `<div class="card empty">Siden blev ikke fundet.</div>`;
  } catch (err) {
    app.innerHTML = `<div class="card error">Fejl: ${escapeHtml(err.message)}</div>`;
  }
}

window.addEventListener("hashchange", render);
window.addEventListener("DOMContentLoaded", () => {
  render();
  setInterval(() => {
    // Opdater kun automatisk på "Nu spiller" og på dagens dato-playliste,
    // så man ikke bliver afbrudt midt i en søgning på sang-/kunstnerlisten.
    const parts = parseRoute();
    const isHome = parts.length === 0;
    const isTodayDato = parts[0] === "dato" && parts[1] === localDateKey(new Date());
    if (isHome || isTodayDato) render();
  }, POLL_MS);
});
