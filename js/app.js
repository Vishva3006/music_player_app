import { db, getStorageSummary } from './db.js';
import { extractTrackMetadata } from './metadata.js';
import {
  AurumAudioEngine,
  EQ_LABELS,
  SOUND_PRESETS,
  defaultSoundState
} from './audio-engine.js';
import { createBuiltInTracks } from './demo-tracks.js';
import { GoldVisualizer } from './visualizer.js';

// =========================================================
// State
// =========================================================
const audio = document.getElementById('audio-el');
const engine = new AurumAudioEngine(audio);
let visualizer = null;

const state = {
  tracks: [],
  playlists: [],
  currentId: null,
  currentObjectUrl: null,
  isPlaying: false,
  shuffle: false,
  repeat: 'all', // 'off' | 'all' | 'one'
  filter: 'all',
  sort: 'recent',
  search: '',
  activePlaylistId: null,
  sound: defaultSoundState(),
  volume: 0.88,
  muted: false,
  sleepEndAt: null,
  sleepTimerId: null,
  deferredInstallPrompt: null
};

const $ = (id) => document.getElementById(id);

// =========================================================
// Helpers
// =========================================================
function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

function getCurrentTrack() {
  return state.tracks.find((t) => t.id === state.currentId) || null;
}

function getFilteredTracks() {
  let list = [...state.tracks];
  if (state.filter === 'favorites') list = list.filter((t) => t.favorite);
  else if (state.filter === 'local') list = list.filter((t) => t.source !== 'demo');
  else if (state.filter === 'demo') list = list.filter((t) => t.source === 'demo');

  const q = state.search.trim().toLowerCase();
  if (q) {
    list = list.filter(
      (t) =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q) ||
        (t.album || '').toLowerCase().includes(q)
    );
  }

  switch (state.sort) {
    case 'title':
      list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
      break;
    case 'artist':
      list.sort((a, b) => (a.artist || '').localeCompare(b.artist || ''));
      break;
    case 'duration':
      list.sort((a, b) => (b.duration || 0) - (a.duration || 0));
      break;
    case 'favorites':
      list.sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)));
      break;
    default:
      list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  }
  return list;
}

// =========================================================
// Views Navigation
// =========================================================
function switchView(viewName) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  const target = $(`view-${viewName}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-btn, .mnav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  if (viewName === 'now-playing' && visualizer) {
    setTimeout(() => visualizer.resize(), 40);
  }
}

// =========================================================
// Playback Core
// =========================================================
async function loadTrack(id, autoplay = true) {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;

  engine.ensureContext();
  engine.applyState(state.sound);

  if (state.currentObjectUrl) {
    URL.revokeObjectURL(state.currentObjectUrl);
    state.currentObjectUrl = null;
  }

  state.currentId = track.id;
  await db.setSetting('lastTrackId', track.id).catch(() => {});

  const url = URL.createObjectURL(track.blob);
  state.currentObjectUrl = url;
  audio.src = url;
  audio.volume = state.muted ? 0 : state.volume;
  audio.playbackRate = state.sound.speed || 1;

  updateNowPlayingUI();
  renderQueue();
  renderLibrary();
  updateMediaSession(track);

  if (autoplay) {
    try {
      await audio.play();
      state.isPlaying = true;
    } catch {
      state.isPlaying = false;
    }
    syncPlayButtons();
  }
}

async function togglePlay() {
  engine.ensureContext();
  if (!state.currentId) {
    if (state.tracks.length > 0) {
      await loadTrack(state.tracks[0].id, true);
    } else {
      toast('Add an MP3 or audio file to start playing');
    }
    return;
  }

  if (audio.paused) {
    try {
      await audio.play();
      state.isPlaying = true;
    } catch {
      state.isPlaying = false;
    }
  } else {
    audio.pause();
    state.isPlaying = false;
  }
  syncPlayButtons();
}

function playNext(autoEnded = false) {
  if (!state.tracks.length) return;
  if (autoEnded && state.repeat === 'one') {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }

  const pool = state.tracks;
  const idx = pool.findIndex((t) => t.id === state.currentId);

  if (state.shuffle && pool.length > 1) {
    let nextIdx = idx;
    while (nextIdx === idx) nextIdx = Math.floor(Math.random() * pool.length);
    loadTrack(pool[nextIdx].id, true);
    return;
  }

  if (idx + 1 < pool.length) {
    loadTrack(pool[idx + 1].id, true);
  } else if (state.repeat === 'all' || !autoEnded) {
    loadTrack(pool[0].id, true);
  } else {
    state.isPlaying = false;
    syncPlayButtons();
  }
}

function playPrev() {
  if (!state.tracks.length) return;
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  const idx = state.tracks.findIndex((t) => t.id === state.currentId);
  const prevIdx = idx <= 0 ? state.tracks.length - 1 : idx - 1;
  loadTrack(state.tracks[prevIdx].id, true);
}

function syncPlayButtons() {
  const playing = !audio.paused;
  $('icon-play').hidden = playing;
  $('icon-pause').hidden = !playing;
  $('vinyl-disc').classList.toggle('playing', playing);
  $('tonearm').classList.toggle('engaged', playing);
}

function updateNowPlayingUI() {
  const track = getCurrentTrack();
  if (!track) {
    $('hero-title').textContent = 'Select a Track';
    $('hero-artist').textContent = 'Import MP3 songs from your device or play a sample track';
    $('hero-badge').textContent = 'STUDIO MASTER';
    $('pb-title').textContent = 'Lumina';
    $('pb-artist').textContent = 'Ready for offline music';
    return;
  }

  $('hero-title').textContent = track.title;
  $('hero-artist').textContent = `${track.artist}${track.album ? ' — ' + track.album : ''}`;
  $('hero-badge').textContent = track.source === 'demo' ? 'BUILTIN STUDIO MASTER' : 'OFFLINE AUDIO';
  $('pb-title').textContent = track.title;
  $('pb-artist').textContent = track.artist;

  const monogram = (track.title || 'L').trim().charAt(0).toUpperCase();
  if (track.coverDataUrl) {
    $('cover-img').src = track.coverDataUrl;
    $('cover-img').hidden = false;
    $('cover-placeholder').hidden = true;
    $('pb-cover-img').src = track.coverDataUrl;
    $('pb-cover-img').hidden = false;
    $('pb-cover-mono').hidden = true;
  } else {
    $('cover-img').hidden = true;
    $('cover-placeholder').hidden = false;
    $('cover-placeholder').querySelector('.monogram').textContent = monogram;
    $('pb-cover-img').hidden = true;
    $('pb-cover-mono').hidden = false;
    $('pb-cover-mono').textContent = monogram;
  }

  const favOn = Boolean(track.favorite);
  $('btn-hero-fav').classList.toggle('fav-active', favOn);
  $('btn-pb-fav').classList.toggle('fav-active', favOn);
  $('time-total').textContent = fmtTime(track.duration || audio.duration || 0);
}

function updateMediaSession(track) {
  if (!('mediaSession' in navigator) || !track) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album || 'Lumina',
      artwork: track.coverDataUrl
        ? [{ src: track.coverDataUrl }]
        : [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }]
    });
    navigator.mediaSession.setActionHandler('play', () => togglePlay());
    navigator.mediaSession.setActionHandler('pause', () => togglePlay());
    navigator.mediaSession.setActionHandler('previoustrack', () => playPrev());
    navigator.mediaSession.setActionHandler('nexttrack', () => playNext(false));
  } catch {
    // Ignore on browsers without full MediaSession support
  }
}

// =========================================================
// File Import & Offline Persistence
// =========================================================
const AUDIO_EXT_RE = /\.(mp3|wav|flac|m4a|aac|ogg|opus|webm)$/i;

async function importFiles(fileList) {
  const files = Array.from(fileList).filter(
    (f) => (f.type && f.type.startsWith('audio/')) || AUDIO_EXT_RE.test(f.name)
  );
  if (!files.length) {
    toast('No supported audio files found (MP3, WAV, FLAC, M4A, OGG)');
    return;
  }

  toast(`Importing ${files.length} audio file${files.length > 1 ? 's' : ''} offline...`);
  let added = 0;
  let firstNewId = null;

  for (const file of files) {
    try {
      const meta = await extractTrackMetadata(file);
      const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const track = {
        id,
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        duration: meta.duration,
        coverDataUrl: meta.coverDataUrl,
        source: 'local',
        favorite: false,
        addedAt: Date.now() + added,
        blob: file
      };
      await db.putTrack(track);
      state.tracks.unshift(track);
      if (!firstNewId) firstNewId = id;
      added++;
    } catch {
      // Skip unreadable file
    }
  }

  updateCounts();
  renderLibrary();
  renderQueue();
  updateStorageLabel();

  if (added > 0) {
    toast(`Saved ${added} song${added > 1 ? 's' : ''} for offline playback`);
    if (firstNewId && (!state.currentId || !state.isPlaying)) {
      loadTrack(firstNewId, true);
    }
  }
}

async function toggleFavorite(id) {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;
  track.favorite = !track.favorite;
  await db.putTrack(track);
  updateNowPlayingUI();
  renderLibrary();
  renderQueue();
}

async function removeTrack(id) {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;
  await db.deleteTrack(id);
  state.tracks = state.tracks.filter((t) => t.id !== id);
  for (const pl of state.playlists) {
    if (pl.trackIds.includes(id)) {
      pl.trackIds = pl.trackIds.filter((tid) => tid !== id);
      await db.putPlaylist(pl);
    }
  }
  if (state.currentId === id) {
    audio.pause();
    state.currentId = null;
    if (state.tracks.length) loadTrack(state.tracks[0].id, false);
    else updateNowPlayingUI();
  }
  updateCounts();
  renderLibrary();
  renderQueue();
  renderPlaylists();
  updateStorageLabel();
  toast(`Removed "${track.title}"`);
}

// =========================================================
// Rendering
// =========================================================
function updateCounts() {
  $('nav-count').textContent = String(state.tracks.length);
  $('queue-count').textContent = `${state.tracks.length} track${state.tracks.length === 1 ? '' : 's'}`;
}

async function updateStorageLabel() {
  const summary = await getStorageSummary();
  if (summary) $('storage-status').textContent = summary;
}

function renderQueue() {
  const box = $('queue-list');
  if (!state.tracks.length) {
    box.innerHTML = `<div class="muted-small" style="padding:12px 0;">No tracks queued yet. Add MP3 files to begin.</div>`;
    return;
  }
  box.innerHTML = state.tracks
    .map((t) => {
      const active = t.id === state.currentId ? 'active' : '';
      const thumb = t.coverDataUrl
        ? `<img src="${t.coverDataUrl}" alt="" />`
        : escapeHtml((t.title || 'A').charAt(0).toUpperCase());
      return `
        <div class="queue-item ${active}" data-id="${escapeHtml(t.id)}">
          <div class="q-thumb">${thumb}</div>
          <div class="q-meta">
            <div class="q-title">${escapeHtml(t.title)}</div>
            <div class="q-artist">${escapeHtml(t.artist)}</div>
          </div>
          <span class="q-dur">${fmtTime(t.duration)}</span>
        </div>`;
    })
    .join('');

  box.querySelectorAll('.queue-item').forEach((el) => {
    el.addEventListener('click', () => loadTrack(el.dataset.id, true));
  });
}

function renderLibrary() {
  const wrap = $('track-list');
  const list = getFilteredTracks();

  if (!list.length) {
    wrap.innerHTML = `
      <div class="empty-state">
        <p>No tracks match this view yet.</p>
        <button class="btn-gold-primary compact" id="empty-add-btn">Add MP3 / Audio Files</button>
      </div>`;
    const btn = $('empty-add-btn');
    if (btn) btn.addEventListener('click', () => $('file-input').click());
    return;
  }

  wrap.innerHTML = list
    .map((t, i) => {
      const active = t.id === state.currentId ? 'active' : '';
      const favClass = t.favorite ? 'fav-active' : '';
      const thumb = t.coverDataUrl
        ? `<img src="${t.coverDataUrl}" alt="" />`
        : escapeHtml((t.title || 'A').charAt(0).toUpperCase());
      return `
        <div class="track-row ${active}" data-id="${escapeHtml(t.id)}">
          <span class="tr-idx">${active && !audio.paused ? '♪' : i + 1}</span>
          <div class="tr-main">
            <div class="q-thumb">${thumb}</div>
            <div class="q-meta">
              <div class="tr-title">${escapeHtml(t.title)}</div>
              <div class="tr-artist">${escapeHtml(t.artist)}</div>
            </div>
          </div>
          <span class="tr-source">${t.source === 'demo' ? 'Studio' : 'Offline MP3'}</span>
          <span class="tr-dur">${fmtTime(t.duration)}</span>
          <div class="tr-actions">
            <button class="icon-btn ${favClass}" data-action="fav" title="Favorite">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
            </button>
            <button class="icon-btn" data-action="add-pl" title="Add to playlist">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 5v14M5 12h14"/></svg>
            </button>
            <button class="icon-btn hide-mobile" data-action="del" title="Remove track">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
            </button>
          </div>
        </div>`;
    })
    .join('');

  wrap.querySelectorAll('.track-row').forEach((row) => {
    const id = row.dataset.id;
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (btn) {
        e.stopPropagation();
        if (btn.dataset.action === 'fav') toggleFavorite(id);
        else if (btn.dataset.action === 'add-pl') openAddToPlaylistModal(id);
        else if (btn.dataset.action === 'del') removeTrack(id);
        return;
      }
      loadTrack(id, true);
    });
  });
}

// =========================================================
// Sound Controls (Bass, Vibe, 7-Band EQ, Presets)
// =========================================================
function buildSoundUI() {
  const renderPresetChips = (containerId) => {
    const el = $(containerId);
    el.innerHTML = Object.entries(SOUND_PRESETS)
      .map(
        ([key, p]) =>
          `<button class="preset-chip" data-preset="${key}">${escapeHtml(p.name)}</button>`
      )
      .join('');
    el.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.addEventListener('click', () => applyPreset(btn.dataset.preset));
    });
  };
  renderPresetChips('quick-presets');
  renderPresetChips('full-presets');

  const eqBox = $('eq-bands');
  eqBox.innerHTML = EQ_LABELS.map(
    (label, idx) => `
      <div class="eq-band">
        <span class="eq-val" id="eq-val-${idx}">0</span>
        <div class="eq-slider-wrap">
          <input class="gold-slider eq-slider" id="eq-slider-${idx}" type="range" min="-12" max="12" step="0.5" value="0" aria-label="${label} Hz" />
        </div>
        <span class="eq-freq">${label}Hz</span>
      </div>`
  ).join('');

  EQ_LABELS.forEach((_, idx) => {
    $(`eq-slider-${idx}`).addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      state.sound.eq[idx] = val;
      state.sound.preset = 'custom';
      persistAndApplySound();
    });
  });
}

function applyPreset(key) {
  const p = SOUND_PRESETS[key];
  if (!p) return;
  state.sound = {
    ...state.sound,
    preset: key,
    bassEnabled: p.bassEnabled,
    bass: p.bass,
    sub: p.sub,
    clarity: p.clarity,
    vibeEnabled: p.vibeEnabled,
    vibeDepth: p.vibeDepth,
    vibeWidth: p.vibeWidth,
    eq: [...p.eq]
  };
  persistAndApplySound();
  toast(`Sound preset: ${p.name}`);
}

function persistAndApplySound() {
  engine.ensureContext();
  engine.applyState(state.sound);
  syncSoundUI();
  db.setSetting('soundState', state.sound).catch(() => {});
}

function syncSoundUI() {
  const s = state.sound;
  $('toggle-bass').checked = Boolean(s.bassEnabled);
  $('toggle-vibe').checked = Boolean(s.vibeEnabled);

  $('btn-quick-bass').classList.toggle('active', Boolean(s.bassEnabled));
  $('btn-quick-vibe').classList.toggle('active', Boolean(s.vibeEnabled));

  $('slider-bass').value = s.bass;
  $('quick-bass-slider').value = s.bass;
  $('val-bass').textContent = `${Number(s.bass).toFixed(1)} dB`;
  $('quick-bass-val').textContent = `${Number(s.bass).toFixed(1)} dB`;

  $('slider-sub').value = s.sub;
  $('val-sub').textContent = `${Number(s.sub).toFixed(1)} dB`;

  $('slider-clarity').value = s.clarity;
  $('val-clarity').textContent = `${Number(s.clarity) > 0 ? '+' : ''}${Number(s.clarity).toFixed(1)} dB`;

  $('slider-vibe-depth').value = s.vibeDepth;
  $('quick-vibe-slider').value = s.vibeDepth;
  $('val-vibe-depth').textContent = `${Math.round(s.vibeDepth)}%`;
  $('quick-vibe-val').textContent = `${Math.round(s.vibeDepth)}%`;

  $('slider-vibe-width').value = s.vibeWidth;
  $('val-vibe-width').textContent = `${Math.round(s.vibeWidth)}%`;

  $('slider-speed').value = s.speed;
  $('val-speed').textContent = `${Number(s.speed).toFixed(2)}×`;

  (s.eq || []).forEach((v, i) => {
    const sl = $(`eq-slider-${i}`);
    const vl = $(`eq-val-${i}`);
    if (sl) sl.value = v;
    if (vl) vl.textContent = `${v > 0 ? '+' : ''}${Number(v).toFixed(0)}`;
  });

  const presetLabel = SOUND_PRESETS[s.preset] ? SOUND_PRESETS[s.preset].name.toUpperCase() : 'CUSTOM';
  $('active-preset-label').textContent = presetLabel;

  document.querySelectorAll('.preset-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === s.preset);
  });
}

// =========================================================
// Playlists
// =========================================================
function renderPlaylists() {
  const grid = $('playlists-grid');
  const detail = $('playlist-detail');

  if (!state.playlists.length) {
    grid.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1;">
        <p>Create your first playlist to organize your favorite offline tracks.</p>
      </div>`;
    detail.hidden = true;
    return;
  }

  grid.innerHTML = state.playlists
    .map(
      (pl) => `
      <div class="playlist-card" data-pl="${escapeHtml(pl.id)}">
        <div class="pl-icon">${escapeHtml((pl.name || 'P').charAt(0).toUpperCase())}</div>
        <h3>${escapeHtml(pl.name)}</h3>
        <p>${pl.trackIds.length} song${pl.trackIds.length === 1 ? '' : 's'}</p>
      </div>`
    )
    .join('');

  grid.querySelectorAll('.playlist-card').forEach((card) => {
    card.addEventListener('click', () => {
      state.activePlaylistId = card.dataset.pl;
      renderPlaylistDetail();
    });
  });

  renderPlaylistDetail();
}

function renderPlaylistDetail() {
  const detail = $('playlist-detail');
  const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
  if (!pl) {
    detail.hidden = true;
    return;
  }
  const items = pl.trackIds.map((id) => state.tracks.find((t) => t.id === id)).filter(Boolean);
  detail.hidden = false;
  detail.innerHTML = `
    <div class="panel-head">
      <h3>${escapeHtml(pl.name)} (${items.length})</h3>
      <button class="text-link" id="btn-del-pl">Delete Playlist</button>
    </div>
    ${
      items.length
        ? items
            .map(
              (t) => `
          <div class="queue-item" data-id="${escapeHtml(t.id)}">
            <div class="q-thumb">${escapeHtml((t.title || 'A').charAt(0).toUpperCase())}</div>
            <div class="q-meta">
              <div class="q-title">${escapeHtml(t.title)}</div>
              <div class="q-artist">${escapeHtml(t.artist)}</div>
            </div>
            <span class="q-dur">${fmtTime(t.duration)}</span>
          </div>`
            )
            .join('')
        : `<p class="muted-small">No songs yet. Open Library and tap "+" on any track to add it here.</p>`
    }`;

  detail.querySelectorAll('.queue-item').forEach((el) => {
    el.addEventListener('click', () => loadTrack(el.dataset.id, true));
  });

  $('btn-del-pl').addEventListener('click', async () => {
    await db.deletePlaylist(pl.id);
    state.playlists = state.playlists.filter((p) => p.id !== pl.id);
    state.activePlaylistId = null;
    renderPlaylists();
    toast('Playlist deleted');
  });
}

// =========================================================
// Modals (New Playlist, Add to Playlist, Sleep Timer)
// =========================================================
function openModal(html) {
  $('modal-box').innerHTML = html;
  $('modal-backdrop').hidden = false;
}

function closeModal() {
  $('modal-backdrop').hidden = true;
}

function openNewPlaylistModal() {
  openModal(`
    <h3>New Golden Playlist</h3>
    <input id="pl-name-input" class="modal-input" type="text" placeholder="e.g. Late Night Bass Vibes" maxlength="48" />
    <div class="modal-actions">
      <button class="btn-gold-outline compact" id="m-cancel">Cancel</button>
      <button class="btn-gold-primary compact" id="m-save">Create</button>
    </div>
  `);
  $('pl-name-input').focus();
  $('m-cancel').onclick = closeModal;
  $('m-save').onclick = async () => {
    const name = $('pl-name-input').value.trim();
    if (!name) return;
    const pl = { id: `pl-${Date.now()}`, name, trackIds: [] };
    await db.putPlaylist(pl);
    state.playlists.push(pl);
    state.activePlaylistId = pl.id;
    closeModal();
    renderPlaylists();
    toast(`Created playlist "${name}"`);
  };
}

function openAddToPlaylistModal(trackId) {
  if (!state.playlists.length) {
    openNewPlaylistModal();
    return;
  }
  openModal(`
    <h3>Add to Playlist</h3>
    <div class="modal-list">
      ${state.playlists
        .map(
          (pl) =>
            `<button class="modal-option" data-pl="${escapeHtml(pl.id)}">
              <span>${escapeHtml(pl.name)}</span>
              <span class="muted-small">${pl.trackIds.includes(trackId) ? 'Added' : 'Add'}</span>
            </button>`
        )
        .join('')}
    </div>
    <div class="modal-actions">
      <button class="btn-gold-outline compact" id="m-cancel">Close</button>
    </div>
  `);
  $('m-cancel').onclick = closeModal;
  $('modal-box').querySelectorAll('.modal-option').forEach((btn) => {
    btn.onclick = async () => {
      const pl = state.playlists.find((p) => p.id === btn.dataset.pl);
      if (pl && !pl.trackIds.includes(trackId)) {
        pl.trackIds.push(trackId);
        await db.putPlaylist(pl);
        renderPlaylists();
        toast(`Added to "${pl.name}"`);
      }
      closeModal();
    };
  });
}

function openSleepTimerModal() {
  const options = [
    { label: 'Off', mins: 0 },
    { label: '15 minutes', mins: 15 },
    { label: '30 minutes', mins: 30 },
    { label: '45 minutes', mins: 45 },
    { label: '60 minutes', mins: 60 }
  ];
  openModal(`
    <h3>Sleep Timer</h3>
    <p class="view-sub" style="margin-bottom:10px;">Automatically pause playback when time is up.</p>
    <div class="modal-list">
      ${options
        .map((o) => `<button class="modal-option" data-mins="${o.mins}"><span>${o.label}</span></button>`)
        .join('')}
    </div>
    <div class="modal-actions">
      <button class="btn-gold-outline compact" id="m-cancel">Close</button>
    </div>
  `);
  $('m-cancel').onclick = closeModal;
  $('modal-box').querySelectorAll('.modal-option').forEach((btn) => {
    btn.onclick = () => {
      const mins = Number(btn.dataset.mins);
      clearTimeout(state.sleepTimerId);
      if (mins <= 0) {
        state.sleepEndAt = null;
        $('sleep-badge').hidden = true;
        toast('Sleep timer off');
      } else {
        state.sleepEndAt = Date.now() + mins * 60000;
        $('sleep-badge').textContent = `${mins}m`;
        $('sleep-badge').hidden = false;
        state.sleepTimerId = setTimeout(() => {
          audio.pause();
          state.isPlaying = false;
          syncPlayButtons();
          $('sleep-badge').hidden = true;
          toast('Sleep timer paused playback');
        }, mins * 60000);
        toast(`Sleep timer set for ${mins} min`);
      }
      closeModal();
    };
  });
}

// =========================================================
// Event Listeners
// =========================================================
function bindEvents() {
  // Navigation
  document.querySelectorAll('.nav-btn, .mnav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  $('btn-hero-sound').addEventListener('click', () => switchView('sound'));
  $('btn-open-full-eq').addEventListener('click', () => switchView('sound'));
  $('pb-track-tap').addEventListener('click', () => switchView('now-playing'));

  // File / Folder Import
  $('btn-import-files').addEventListener('click', () => $('file-input').click());
  $('btn-lib-add').addEventListener('click', () => $('file-input').click());
  $('btn-mobile-add').addEventListener('click', () => $('file-input').click());
  $('btn-import-folder').addEventListener('click', () => $('folder-input').click());

  $('file-input').addEventListener('change', (e) => {
    if (e.target.files?.length) importFiles(e.target.files);
    e.target.value = '';
  });
  $('folder-input').addEventListener('change', (e) => {
    if (e.target.files?.length) importFiles(e.target.files);
    e.target.value = '';
  });

  // Drag & Drop
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dragDepth++;
    $('drop-overlay').classList.add('visible');
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) $('drop-overlay').classList.remove('visible');
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('drop-overlay').classList.remove('visible');
    if (e.dataTransfer?.files?.length) importFiles(e.dataTransfer.files);
  });

  // Playback
  $('btn-play').addEventListener('click', togglePlay);
  $('btn-next').addEventListener('click', () => playNext(false));
  $('btn-prev').addEventListener('click', playPrev);

  $('btn-shuffle').addEventListener('click', () => {
    state.shuffle = !state.shuffle;
    $('btn-shuffle').classList.toggle('active', state.shuffle);
    toast(state.shuffle ? 'Shuffle on' : 'Shuffle off');
  });

  $('btn-repeat').addEventListener('click', () => {
    const order = ['off', 'all', 'one'];
    state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
    $('btn-repeat').classList.toggle('active', state.repeat !== 'off');
    $('repeat-badge').hidden = state.repeat !== 'one';
    toast(`Repeat: ${state.repeat.toUpperCase()}`);
  });

  $('btn-hero-fav').addEventListener('click', () => state.currentId && toggleFavorite(state.currentId));
  $('btn-pb-fav').addEventListener('click', () => state.currentId && toggleFavorite(state.currentId));

  // Audio events
  audio.addEventListener('timeupdate', () => {
    const dur = audio.duration || getCurrentTrack()?.duration || 0;
    const cur = audio.currentTime || 0;
    const pct = dur > 0 ? (cur / dur) * 100 : 0;
    $('time-current').textContent = fmtTime(cur);
    if (dur > 0) $('time-total').textContent = fmtTime(dur);
    $('seek-slider').value = dur > 0 ? Math.round((cur / dur) * 1000) : 0;
    $('progress-fill').style.width = `${Math.min(100, Math.max(0, pct))}%`;
  });

  audio.addEventListener('ended', () => playNext(true));
  audio.addEventListener('play', syncPlayButtons);
  audio.addEventListener('pause', syncPlayButtons);

  $('seek-slider').addEventListener('input', (e) => {
    const dur = audio.duration || 0;
    if (dur > 0) {
      const target = (Number(e.target.value) / 1000) * dur;
      audio.currentTime = target;
      $('progress-fill').style.width = `${(Number(e.target.value) / 10).toFixed(2)}%`;
    }
  });

  // Volume
  $('volume-slider').addEventListener('input', (e) => {
    state.volume = parseFloat(e.target.value);
    state.muted = state.volume === 0;
    audio.volume = state.volume;
  });
  $('btn-mute').addEventListener('click', () => {
    state.muted = !state.muted;
    audio.volume = state.muted ? 0 : state.volume;
    $('volume-slider').value = state.muted ? 0 : state.volume;
  });

  // Search / Filter / Sort
  $('search-input').addEventListener('input', (e) => {
    state.search = e.target.value;
    renderLibrary();
  });
  $('sort-select').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderLibrary();
  });
  document.querySelectorAll('.filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.filter = chip.dataset.filter;
      renderLibrary();
    });
  });

  // Sound Toggles & Sliders
  const toggleBass = () => {
    state.sound.bassEnabled = !state.sound.bassEnabled;
    if (state.sound.bassEnabled && state.sound.bass === 0) state.sound.bass = 6.5;
    state.sound.preset = 'custom';
    persistAndApplySound();
    toast(state.sound.bassEnabled ? 'Bass Boost ON' : 'Bass Boost OFF');
  };
  const toggleVibe = () => {
    state.sound.vibeEnabled = !state.sound.vibeEnabled;
    if (state.sound.vibeEnabled && state.sound.vibeDepth === 0) state.sound.vibeDepth = 52;
    state.sound.preset = 'custom';
    persistAndApplySound();
    toast(state.sound.vibeEnabled ? 'Vibing Mode ON' : 'Vibing Mode OFF');
  };

  $('btn-quick-bass').addEventListener('click', toggleBass);
  $('toggle-bass').addEventListener('change', (e) => {
    state.sound.bassEnabled = e.target.checked;
    state.sound.preset = 'custom';
    persistAndApplySound();
  });

  $('btn-quick-vibe').addEventListener('click', toggleVibe);
  $('toggle-vibe').addEventListener('change', (e) => {
    state.sound.vibeEnabled = e.target.checked;
    state.sound.preset = 'custom';
    persistAndApplySound();
  });

  const onBassInput = (val) => {
    state.sound.bass = parseFloat(val);
    if (state.sound.bass > 0) state.sound.bassEnabled = true;
    state.sound.preset = 'custom';
    persistAndApplySound();
  };
  $('slider-bass').addEventListener('input', (e) => onBassInput(e.target.value));
  $('quick-bass-slider').addEventListener('input', (e) => onBassInput(e.target.value));

  $('slider-sub').addEventListener('input', (e) => {
    state.sound.sub = parseFloat(e.target.value);
    if (state.sound.sub > 0) state.sound.bassEnabled = true;
    state.sound.preset = 'custom';
    persistAndApplySound();
  });

  $('slider-clarity').addEventListener('input', (e) => {
    state.sound.clarity = parseFloat(e.target.value);
    state.sound.preset = 'custom';
    persistAndApplySound();
  });

  const onVibeInput = (val) => {
    state.sound.vibeDepth = parseFloat(val);
    if (state.sound.vibeDepth > 0) state.sound.vibeEnabled = true;
    state.sound.preset = 'custom';
    persistAndApplySound();
  };
  $('slider-vibe-depth').addEventListener('input', (e) => onVibeInput(e.target.value));
  $('quick-vibe-slider').addEventListener('input', (e) => onVibeInput(e.target.value));

  $('slider-vibe-width').addEventListener('input', (e) => {
    state.sound.vibeWidth = parseFloat(e.target.value);
    if (state.sound.vibeWidth > 0) state.sound.vibeEnabled = true;
    state.sound.preset = 'custom';
    persistAndApplySound();
  });

  $('slider-speed').addEventListener('input', (e) => {
    state.sound.speed = parseFloat(e.target.value);
    persistAndApplySound();
  });

  $('btn-reset-sound').addEventListener('click', () => applyPreset('flat'));

  // Visualizer modes
  document.querySelectorAll('.viz-mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.viz-mode-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (visualizer) visualizer.setMode(btn.dataset.viz);
    });
  });

  // Playlists & Sleep Timer
  $('btn-new-playlist').addEventListener('click', openNewPlaylistModal);
  $('btn-sleep-timer').addEventListener('click', openSleepTimerModal);
  $('modal-backdrop').addEventListener('click', (e) => {
    if (e.target === $('modal-backdrop')) closeModal();
  });

  // Keyboard shortcuts (PC)
  window.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.code === 'ArrowRight') {
      audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
    } else if (e.code === 'ArrowLeft') {
      audio.currentTime = Math.max(0, audio.currentTime - 5);
    } else if (e.key.toLowerCase() === 'b') {
      toggleBass();
    } else if (e.key.toLowerCase() === 'v') {
      toggleVibe();
    }
  });

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    $('btn-install-pwa').hidden = false;
  });
  $('btn-install-pwa').addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    $('btn-install-pwa').hidden = true;
  });
}

// =========================================================
// Bootstrap
// =========================================================
async function init() {
  buildSoundUI();
  bindEvents();

  visualizer = new GoldVisualizer($('visualizer-canvas'), engine, $('vinyl-glow'));
  visualizer.start();

  // Register Service Worker for offline mobile & PC app shell caching
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // Load saved sound state
  try {
    const savedSound = await db.getSetting('soundState');
    if (savedSound) state.sound = { ...defaultSoundState(), ...savedSound };
  } catch {
    // Use defaults
  }
  syncSoundUI();

  // Load offline tracks & playlists
  try {
    state.tracks = await db.getAllTracks();
    state.playlists = await db.getAllPlaylists();
  } catch {
    state.tracks = [];
    state.playlists = [];
  }

  // Seed built-in studio tracks if library is empty
  if (!state.tracks.length) {
    const demos = createBuiltInTracks();
    for (const d of demos) {
      await db.putTrack(d).catch(() => {});
      state.tracks.push(d);
    }
  }

  updateCounts();
  renderLibrary();
  renderQueue();
  renderPlaylists();
  updateStorageLabel();

  const lastId = await db.getSetting('lastTrackId').catch(() => null);
  const initialId = state.tracks.some((t) => t.id === lastId)
    ? lastId
    : state.tracks[0]?.id || null;

  if (initialId) {
    await loadTrack(initialId, false);
  }
  $('btn-repeat').classList.add('active');
}

init();
