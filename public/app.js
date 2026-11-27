// ============================================================================
// Spotify Desktop (xpui 1.2.86) — Real Artists, Real Songs & Synced Lyrics App
// ============================================================================

const state = {
  catalog: null,
  playlists: [],
  artists: [],
  allTracks: [],
  likedTrackIds: new Set(JSON.parse(localStorage.getItem('spotify_liked_ids') || '[]')),
  followedArtistIds: new Set(JSON.parse(localStorage.getItem('spotify_followed_artists') || '[]')),

  // Playback state
  currentTrack: null,
  queue: [],
  queueIndex: 0,
  isPlaying: false,
  isShuffle: false,
  repeatMode: 'off', // 'off' | 'all' | 'one'
  volume: 0.85,
  isMuted: false,
  currentTime: 0,
  duration: 30,

  // Lyrics state
  currentLyrics: null,
  lyricsLoading: false,

  // Navigation & UI state
  route: { name: 'home', params: {} },
  historyStack: [{ name: 'home', params: {} }],
  historyIndex: 0,
  libraryFilter: 'all',
  homeFilter: 'all',
  searchQuery: '',
  searchResults: null,
  searchLoading: false,
  npvOpen: true
};

// DOM Elements
const audioEl = document.getElementById('audio-player');
const mainScrollEl = document.getElementById('main-scroll-container');
const mainGradientEl = document.getElementById('main-view-gradient');
const mainStickyBarEl = document.getElementById('main-sticky-bar');
const homeCategoryChipsEl = document.getElementById('home-category-chips');
const stickyPlayHeaderEl = document.getElementById('sticky-play-header');
const stickyTitleTextEl = document.getElementById('sticky-title-text');
const libraryListEl = document.getElementById('library-list');
const desktopGridEl = document.getElementById('desktop-grid');
const rightNpvEl = document.getElementById('right-npv');

// Web Audio API Analyser for Real Audio Spectrum
let audioCtx = null;
let analyserNode = null;
let mediaSourceNode = null;
let freqDataArray = null;

function ensureAudioAnalyser() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return;
  }
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioContextClass();
    analyserNode = audioCtx.createAnalyser();
    analyserNode.fftSize = 64;
    analyserNode.smoothingTimeConstant = 0.8;
    mediaSourceNode = audioCtx.createMediaElementSource(audioEl);
    mediaSourceNode.connect(analyserNode);
    analyserNode.connect(audioCtx.destination);
    freqDataArray = new Uint8Array(analyserNode.frequencyBinCount);
  } catch (err) {
    console.warn('Web Audio API Analyser fallback:', err);
  }
}

// Format seconds as m:ss
function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function showToast(msg) {
  const toast = document.getElementById('spotify-toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.add('hidden'), 2400);
}

function setDynamicColor(hexColor) {
  const color = hexColor || '#8c1932';
  document.documentElement.style.setProperty('--dynamic-header-color', color);
}

function saveLikes() {
  localStorage.setItem('spotify_liked_ids', JSON.stringify(Array.from(state.likedTrackIds)));
}

function saveFollows() {
  localStorage.setItem('spotify_followed_artists', JSON.stringify(Array.from(state.followedArtistIds)));
}

// ============================================================================
// Core Playback Controller (dwp-now-playing-bar.js + HTML5 Audio)
// ============================================================================
async function playTrack(track, customQueue = null, autoPlay = true) {
  if (!track) return;

  if (customQueue && Array.isArray(customQueue) && customQueue.length > 0) {
    state.queue = [...customQueue];
    const idx = state.queue.findIndex((t) => t.id === track.id);
    state.queueIndex = idx >= 0 ? idx : 0;
  } else if (!state.queue.some((t) => t.id === track.id)) {
    state.queue = [track, ...state.allTracks.filter((t) => t.id !== track.id)];
    state.queueIndex = 0;
  } else {
    state.queueIndex = state.queue.findIndex((t) => t.id === track.id);
  }

  const isSameTrack = state.currentTrack && state.currentTrack.id === track.id;
  state.currentTrack = track;
  state.duration = track.durationSec || 210;
  setDynamicColor(track.dominantColor);

  if (!isSameTrack) {
    // Stream full-length M4A/AAC audio via local CORS & Range proxy
    audioEl.src = track.proxiedAudioUrl || track.audioUrl;
    audioEl.currentTime = 0;
    state.currentTime = 0;
    document.getElementById('time-current').textContent = '0:00';
    document.getElementById('time-total').textContent = formatTime(state.duration);
    document.getElementById('seek-bar-fill').style.width = '0%';
    loadLyricsForCurrentTrack(track);

    // Pre-warm next 2 tracks in queue in the background so skipping is instant
    for (let offset = 1; offset <= 2; offset++) {
      if (state.queue.length > offset) {
        const nextTrack = state.queue[(state.queueIndex + offset) % state.queue.length];
        if (nextTrack) {
          fetch(
            `/api/prewarm?title=${encodeURIComponent(nextTrack.title)}&artist=${encodeURIComponent(nextTrack.artist)}`
          ).catch(() => {});
        }
      }
    }
  }

  updateNowPlayingUI();
  renderLibrary();
  highlightActiveRows();

  if (autoPlay) {
    try {
      ensureAudioAnalyser();
      showToast(`Playing full song: ${track.title} — ${track.artist}`);
      await audioEl.play();
      state.isPlaying = true;
    } catch (err) {
      console.warn('Autoplay or stream error:', err);
      state.isPlaying = false;
    }
    updatePlayPauseIcons();
    highlightActiveRows();
  }
}

async function togglePlayPause() {
  if (!state.currentTrack) {
    if (state.allTracks.length > 0) {
      await playTrack(state.allTracks[0], state.allTracks, true);
    }
    return;
  }
  ensureAudioAnalyser();
  if (audioEl.paused) {
    try {
      await audioEl.play();
      state.isPlaying = true;
    } catch (e) {
      console.error(e);
    }
  } else {
    audioEl.pause();
    state.isPlaying = false;
  }
  updatePlayPauseIcons();
  highlightActiveRows();
  renderLibrary();
}

function playNext() {
  if (state.queue.length === 0) return;
  if (state.isShuffle) {
    const nextIdx = Math.floor(Math.random() * state.queue.length);
    playTrack(state.queue[nextIdx], null, true);
    return;
  }
  const nextIdx = (state.queueIndex + 1) % state.queue.length;
  playTrack(state.queue[nextIdx], null, true);
}

function playPrev() {
  if (audioEl.currentTime > 3) {
    audioEl.currentTime = 0;
    return;
  }
  if (state.queue.length === 0) return;
  const prevIdx = (state.queueIndex - 1 + state.queue.length) % state.queue.length;
  playTrack(state.queue[prevIdx], null, true);
}

function toggleLikeTrack(track = state.currentTrack) {
  if (!track) return;
  if (state.likedTrackIds.has(track.id)) {
    state.likedTrackIds.delete(track.id);
    showToast('Removed from Liked Songs');
  } else {
    state.likedTrackIds.add(track.id);
    showToast('Added to Liked Songs');
  }
  saveLikes();
  // Ensure track is in allTracks so Liked Songs can find it
  if (!state.allTracks.some((t) => t.id === track.id)) {
    state.allTracks.unshift(track);
  }
  updateNowPlayingUI();
  renderLibrary();
  if (state.route.name === 'liked') renderCurrentRoute();
}

async function loadLyricsForCurrentTrack(track) {
  state.lyricsLoading = true;
  state.currentLyrics = null;
  if (state.route.name === 'lyrics') renderCurrentRoute();

  try {
    const res = await fetch(
      `/api/lyrics?track=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`
    );
    const data = await res.json();
    if (state.currentTrack && state.currentTrack.id === track.id) {
      state.currentLyrics = data;
      state.lyricsLoading = false;
      if (state.route.name === 'lyrics') renderCurrentRoute();
    }
  } catch {
    state.lyricsLoading = false;
  }
}

// ============================================================================
// Update Now Playing Bar & Right Now Playing View (NPV)
// ============================================================================
function updatePlayPauseIcons() {
  const playIcon = document.getElementById('icon-play');
  const pauseIcon = document.getElementById('icon-pause');
  if (!playIcon || !pauseIcon) return;
  if (state.isPlaying) {
    playIcon.classList.add('hidden');
    pauseIcon.classList.remove('hidden');
  } else {
    playIcon.classList.remove('hidden');
    pauseIcon.classList.add('hidden');
  }
}

function updateNowPlayingUI() {
  const track = state.currentTrack;
  if (!track) return;

  // Bottom bar
  document.getElementById('npb-cover').src = track.coverUrlSmall || track.coverUrl;
  const titleEl = document.getElementById('npb-title');
  titleEl.textContent = track.title;
  const artistEl = document.getElementById('npb-artist');
  artistEl.textContent = track.artist;

  const expBadge = document.getElementById('npb-explicit');
  if (track.explicit) expBadge.classList.remove('hidden');
  else expBadge.classList.add('hidden');

  const isLiked = state.likedTrackIds.has(track.id);
  document.getElementById('btn-npb-like').classList.toggle('liked', isLiked);
  document.getElementById('btn-npv-like').classList.toggle('liked', isLiked);

  // Right Now Playing View (NPV)
  document.getElementById('npv-context-title').textContent = track.album || track.artist;
  document.getElementById('npv-cover-img').src = track.coverUrl;
  document.getElementById('npv-track-title').textContent = track.title;
  document.getElementById('npv-track-artist').textContent = track.artist;

  // Find rich artist metadata
  const artistMeta =
    state.artists.find(
      (a) => a.id === track.artistId || a.name.toLowerCase() === track.artist.toLowerCase()
    ) || {
      id: track.artistId,
      name: track.artist,
      monthlyListeners: '32,450,000',
      bio: `${track.artist} on Spotify. Stream official releases, top tracks, and time-synced lyrics.`,
      bannerUrl: track.coverUrl
    };

  document.getElementById('npv-artist-banner').style.backgroundImage = `url('${
    artistMeta.bannerUrl || track.coverUrl
  }')`;
  document.getElementById('npv-about-name').textContent = artistMeta.name;
  document.getElementById('npv-about-listeners').textContent = `${artistMeta.monthlyListeners} monthly listeners`;
  document.getElementById('npv-about-bio').textContent = artistMeta.bio;

  const followBtn = document.getElementById('btn-follow-artist');
  const isFollowing = state.followedArtistIds.has(artistMeta.id);
  followBtn.textContent = isFollowing ? 'Following' : 'Follow';
  followBtn.classList.toggle('following', isFollowing);
  followBtn.onclick = () => {
    if (state.followedArtistIds.has(artistMeta.id)) {
      state.followedArtistIds.delete(artistMeta.id);
      showToast(`Unfollowed ${artistMeta.name}`);
    } else {
      state.followedArtistIds.add(artistMeta.id);
      showToast(`Following ${artistMeta.name}`);
    }
    saveFollows();
    updateNowPlayingUI();
    if (state.route.name === 'artist') renderCurrentRoute();
  };

  // Credits
  document.getElementById('npv-credit-artist').textContent = track.artist;
  document.getElementById('npv-credit-album').textContent = `${track.album} (${track.releaseYear})`;
  document.getElementById('npv-credit-genre').textContent = `${track.genre} • 256kbps AAC Stream`;

  // Next in Queue
  const queueContainer = document.getElementById('npv-queue-list');
  const upcoming = [];
  for (let i = 1; i <= 4; i++) {
    if (state.queue.length > 0) {
      const item = state.queue[(state.queueIndex + i) % state.queue.length];
      if (item) upcoming.push(item);
    }
  }
  queueContainer.innerHTML = upcoming
    .map(
      (q) => `
      <div class="npv-queue-item" data-queue-track-id="${q.id}">
        <img src="${q.coverUrlSmall || q.coverUrl}" alt="${escapeHtml(q.title)}" loading="lazy" />
        <div class="npv-queue-item__meta">
          <div class="npv-queue-item__title">${escapeHtml(q.title)}</div>
          <div class="npv-queue-item__artist">${escapeHtml(q.artist)}</div>
        </div>
      </div>
    `
    )
    .join('');

  queueContainer.querySelectorAll('.npv-queue-item').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-queue-track-id');
      const found = state.queue.find((t) => t.id === id);
      if (found) playTrack(found, null, true);
    });
  });

  updatePlayPauseIcons();
}

function highlightActiveRows() {
  const activeId = state.currentTrack?.id;
  document.querySelectorAll('.track-row').forEach((row) => {
    const rowId = row.getAttribute('data-track-id');
    const isCurrent = rowId === activeId;
    row.classList.toggle('playing', isCurrent);
    const numSpan = row.querySelector('.track-row__num');
    if (numSpan) {
      if (isCurrent && state.isPlaying) {
        numSpan.innerHTML = `<img src="/xpui-images/equaliser-animated-green.gif" width="14" height="14" alt="Playing" />`;
      } else if (isCurrent) {
        numSpan.innerHTML = `<span style="color:var(--spice-button)">♪</span>`;
      } else {
        numSpan.textContent = row.getAttribute('data-row-index');
      }
    }
  });
}

// ============================================================================
// Left Sidebar: Your Library Renderer
// ============================================================================
function renderLibrary() {
  if (!libraryListEl) return;
  const items = [];

  // 1. Liked Songs Pin
  if (state.libraryFilter === 'all' || state.libraryFilter === 'playlists' || state.libraryFilter === 'liked') {
    items.push(`
      <div class="lib-item ${state.route.name === 'liked' ? 'active' : ''}" data-lib-action="liked">
        <div class="lib-item__liked-box">
          <svg viewBox="0 0 16 16" width="20" height="20"><path fill="currentColor" d="M15.724 4.22A4.313 4.313 0 0 0 12.192.814a4.269 4.269 0 0 0-3.622 1.13.837.837 0 0 1-1.14 0 4.272 4.272 0 0 0-6.21 5.855l5.916 7.05a1.128 1.128 0 0 0 1.727 0l5.916-7.05a4.228 4.228 0 0 0 .945-3.577z"></path></svg>
        </div>
        <div class="lib-item__meta">
          <div class="lib-item__title">Liked Songs</div>
          <div class="lib-item__sub">📌 Playlist • ${state.likedTrackIds.size} songs</div>
        </div>
      </div>
    `);
  }

  // 2. Official Playlists
  if (state.libraryFilter === 'all' || state.libraryFilter === 'playlists') {
    for (const pl of state.playlists) {
      const isActive = state.route.name === 'playlist' && state.route.params.id === pl.id;
      const isPlayingFromPl =
        state.isPlaying && pl.tracks.some((t) => t.id === state.currentTrack?.id);
      items.push(`
        <div class="lib-item ${isActive ? 'active' : ''} ${isPlayingFromPl ? 'playing' : ''}" data-lib-playlist="${pl.id}">
          <img class="lib-item__thumb" src="${pl.coverUrl}" alt="${escapeHtml(pl.name)}" loading="lazy" />
          <div class="lib-item__meta">
            <div class="lib-item__title">${escapeHtml(pl.name)}</div>
            <div class="lib-item__sub">
              ${isPlayingFromPl ? `<img class="lib-playing-gif" src="/xpui-images/equaliser-animated-green.gif" alt="" />` : ''}
              <span>Playlist • ${escapeHtml(pl.owner)}</span>
            </div>
          </div>
        </div>
      `);
    }
  }

  // 3. Real Verified Artists
  if (state.libraryFilter === 'all' || state.libraryFilter === 'artists') {
    for (const artist of state.artists) {
      const isActive = state.route.name === 'artist' && state.route.params.id === artist.id;
      const isPlayingArtist =
        state.isPlaying &&
        state.currentTrack?.artist.toLowerCase() === artist.name.toLowerCase();
      items.push(`
        <div class="lib-item ${isActive ? 'active' : ''} ${isPlayingArtist ? 'playing' : ''}" data-lib-artist="${artist.id}" data-lib-artist-name="${escapeHtml(artist.name)}">
          <img class="lib-item__thumb artist-round" src="${artist.avatarUrl}" alt="${escapeHtml(artist.name)}" loading="lazy" />
          <div class="lib-item__meta">
            <div class="lib-item__title">${escapeHtml(artist.name)}</div>
            <div class="lib-item__sub">
              ${isPlayingArtist ? `<img class="lib-playing-gif" src="/xpui-images/equaliser-animated-green.gif" alt="" />` : ''}
              <span>Artist • ${artist.monthlyListeners} listeners</span>
            </div>
          </div>
        </div>
      `);
    }
  }

  libraryListEl.innerHTML = items.join('');

  libraryListEl.querySelectorAll('[data-lib-action="liked"]').forEach((el) => {
    el.addEventListener('click', () => navigate('liked'));
  });
  libraryListEl.querySelectorAll('[data-lib-playlist]').forEach((el) => {
    el.addEventListener('click', () =>
      navigate('playlist', { id: el.getAttribute('data-lib-playlist') })
    );
  });
  libraryListEl.querySelectorAll('[data-lib-artist]').forEach((el) => {
    el.addEventListener('click', () =>
      navigate('artist', {
        id: el.getAttribute('data-lib-artist'),
        name: el.getAttribute('data-lib-artist-name')
      })
    );
  });
}

// ============================================================================
// Client-Side Router & View Renderers
// ============================================================================
function navigate(name, params = {}, pushHistory = true) {
  state.route = { name, params };
  if (pushHistory) {
    state.historyStack = state.historyStack.slice(0, state.historyIndex + 1);
    state.historyStack.push({ name, params });
    state.historyIndex = state.historyStack.length - 1;
  }

  document.getElementById('btn-home').classList.toggle('active', name === 'home');
  document.getElementById('btn-lyrics').classList.toggle('active', name === 'lyrics');

  if (name === 'home') {
    homeCategoryChipsEl.classList.remove('hidden');
    stickyPlayHeaderEl.classList.add('hidden');
  } else {
    homeCategoryChipsEl.classList.add('hidden');
  }

  mainScrollEl.scrollTop = 0;
  renderLibrary();
  renderCurrentRoute();
}

function renderCurrentRoute() {
  const { name, params } = state.route;
  if (name === 'home') return renderHomeView();
  if (name === 'playlist') return renderPlaylistView(params.id);
  if (name === 'artist') return renderArtistView(params.id, params.name);
  if (name === 'liked') return renderLikedSongsView();
  if (name === 'search') return renderSearchView();
  if (name === 'lyrics') return renderLyricsView();
  if (name === 'rea') return renderReaArchitectureView();
  return renderHomeView();
}

function buildTrackTableHTML(tracks, showAlbumCol = true) {
  if (!tracks || tracks.length === 0) {
    return `<p style="color:var(--spice-subtext);padding:24px 0;">No tracks found.</p>`;
  }
  return `
    <div class="tracklist-table">
      <div class="tracklist-header">
        <div>#</div>
        <div>Title</div>
        <div>${showAlbumCol ? 'Album' : 'Release'}</div>
        <div>Plays</div>
        <div style="text-align:right">⏱</div>
      </div>
      ${tracks
        .map((t, i) => {
          const isCurrent = state.currentTrack?.id === t.id;
          const isLiked = state.likedTrackIds.has(t.id);
          return `
            <div class="track-row ${isCurrent ? 'playing' : ''}" data-track-id="${t.id}" data-row-index="${i + 1}">
              <div class="track-row__index">
                <span class="track-row__num">
                  ${
                    isCurrent && state.isPlaying
                      ? `<img src="/xpui-images/equaliser-animated-green.gif" width="14" height="14" alt="Playing" />`
                      : isCurrent
                      ? `<span style="color:var(--spice-button)">♪</span>`
                      : i + 1
                  }
                </span>
                <span class="track-row__play-hover">▶</span>
              </div>
              <div class="track-row__main">
                <img class="track-row__thumb" src="${t.coverUrlSmall || t.coverUrl}" alt="${escapeHtml(t.title)}" loading="lazy" />
                <div class="track-row__titles">
                  <div class="track-row__title">${escapeHtml(t.title)}</div>
                  <div class="track-row__sub">
                    ${t.explicit ? `<span class="explicit-badge">E</span>` : ''}
                    <span class="row-artist-link" data-artist-name="${escapeHtml(t.artist)}" data-artist-id="${t.artistId}">${escapeHtml(t.artist)}</span>
                  </div>
                </div>
              </div>
              <div class="track-row__album">${escapeHtml(showAlbumCol ? t.album : t.releaseDate)}</div>
              <div class="track-row__plays">${t.plays}</div>
              <div class="track-row__duration">
                <button class="like-heart-btn ${isLiked ? 'liked' : ''}" data-like-id="${t.id}" title="Save to Liked Songs">
                  ${isLiked ? '♥' : '♡'}
                </button>
                <span>${formatTime(t.durationSec)}</span>
              </div>
            </div>
          `;
        })
        .join('')}
    </div>
  `;
}

function bindTrackTableEvents(container, trackPool) {
  container.querySelectorAll('.track-row').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('[data-like-id]') || e.target.closest('.row-artist-link')) return;
      const id = row.getAttribute('data-track-id');
      const found = trackPool.find((t) => t.id === id);
      if (found) {
        if (state.currentTrack?.id === found.id) {
          togglePlayPause();
        } else {
          playTrack(found, trackPool, true);
        }
      }
    });
  });

  container.querySelectorAll('[data-like-id]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-like-id');
      const found = trackPool.find((t) => t.id === id) || state.allTracks.find((t) => t.id === id);
      if (found) {
        toggleLikeTrack(found);
        btn.classList.toggle('liked', state.likedTrackIds.has(found.id));
        btn.textContent = state.likedTrackIds.has(found.id) ? '♥' : '♡';
      }
    });
  });

  container.querySelectorAll('.row-artist-link').forEach((link) => {
    link.addEventListener('click', (e) => {
      e.stopPropagation();
      navigate('artist', {
        id: link.getAttribute('data-artist-id'),
        name: link.getAttribute('data-artist-name')
      });
    });
  });
}

// 1. HOME VIEW
function renderHomeView() {
  if (!state.catalog) return;
  setDynamicColor(state.currentTrack?.dominantColor || '#8c1932');

  const quickItems = state.playlists.slice(0, 6);
  const showPlaylists = state.homeFilter === 'all' || state.homeFilter === 'music';
  const showArtists = state.homeFilter === 'all' || state.homeFilter === 'artists';

  mainScrollEl.innerHTML = `
    <!-- 6 Quick-Pick Shortcuts -->
    <div class="quick-picks-grid">
      ${quickItems
        .map(
          (pl) => `
          <div class="quick-pick-card" data-open-playlist="${pl.id}" data-hover-color="${pl.dominantColor}">
            <img src="${pl.coverUrl}" alt="${escapeHtml(pl.name)}" loading="lazy" />
            <div class="quick-pick-card__title">${escapeHtml(pl.name)}</div>
            <button class="green-play-fab" data-play-playlist="${pl.id}" title="Play ${escapeHtml(pl.name)}">
              <svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="m7.05 3.606 13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"></path></svg>
            </button>
          </div>
        `
        )
        .join('')}
    </div>

    ${
      showPlaylists
        ? `
      <section class="shelf-section">
        <div class="shelf-header">
          <h2 class="shelf-title">Featured Charts &amp; Official Playlists</h2>
        </div>
        <div class="cards-row">
          ${state.playlists
            .map(
              (pl) => `
              <div class="media-card" data-open-playlist="${pl.id}">
                <div class="media-card__art-wrap">
                  <img class="media-card__art" src="${pl.coverUrl}" alt="${escapeHtml(pl.name)}" loading="lazy" />
                  <button class="green-play-fab" data-play-playlist="${pl.id}" title="Play ${escapeHtml(pl.name)}">
                    <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="m7.05 3.606 13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"></path></svg>
                  </button>
                </div>
                <div class="media-card__title">${escapeHtml(pl.name)}</div>
                <div class="media-card__sub">${escapeHtml(pl.subtitle)}</div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    ${
      showArtists
        ? `
      <section class="shelf-section">
        <div class="shelf-header">
          <h2 class="shelf-title">Popular Verified Artists</h2>
        </div>
        <div class="cards-row">
          ${state.artists
            .map(
              (artist) => `
              <div class="media-card" data-open-artist="${artist.id}" data-artist-name="${escapeHtml(artist.name)}">
                <div class="media-card__art-wrap">
                  <img class="media-card__art artist-circle" src="${artist.avatarUrl}" alt="${escapeHtml(artist.name)}" loading="lazy" />
                  <button class="green-play-fab" data-play-artist="${artist.id}" title="Play ${escapeHtml(artist.name)}">
                    <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="m7.05 3.606 13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"></path></svg>
                  </button>
                </div>
                <div class="media-card__title">${escapeHtml(artist.name)}</div>
                <div class="media-card__sub">Artist • ${artist.monthlyListeners} monthly</div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    <section class="shelf-section">
      <div class="shelf-header">
        <h2 class="shelf-title">Real Global Hit Songs (Click any track to stream)</h2>
      </div>
      ${buildTrackTableHTML(state.allTracks.slice(0, 20), true)}
    </section>
  `;

  // Bind Quick Picks & Playlist Cards
  mainScrollEl.querySelectorAll('[data-open-playlist]').forEach((card) => {
    card.addEventListener('mouseenter', () => {
      const c = card.getAttribute('data-hover-color');
      if (c) setDynamicColor(c);
    });
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-play-playlist]')) return;
      navigate('playlist', { id: card.getAttribute('data-open-playlist') });
    });
  });

  mainScrollEl.querySelectorAll('[data-play-playlist]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const pl = state.playlists.find((p) => p.id === btn.getAttribute('data-play-playlist'));
      if (pl && pl.tracks.length > 0) playTrack(pl.tracks[0], pl.tracks, true);
    });
  });

  // Bind Artist Cards
  mainScrollEl.querySelectorAll('[data-open-artist]').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-play-artist]')) return;
      navigate('artist', {
        id: card.getAttribute('data-open-artist'),
        name: card.getAttribute('data-artist-name')
      });
    });
  });

  mainScrollEl.querySelectorAll('[data-play-artist]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const artist = state.artists.find((a) => a.id === btn.getAttribute('data-play-artist'));
      if (artist && artist.topTracks.length > 0) {
        playTrack(artist.topTracks[0], artist.topTracks, true);
      }
    });
  });

  bindTrackTableEvents(mainScrollEl, state.allTracks);
}

// 2. PLAYLIST VIEW
function renderPlaylistView(playlistId) {
  const pl = state.playlists.find((p) => p.id === playlistId) || state.playlists[0];
  if (!pl) return;
  setDynamicColor(pl.dominantColor);

  stickyPlayHeaderEl.classList.remove('hidden');
  stickyTitleTextEl.textContent = pl.name;
  document.getElementById('btn-sticky-play').onclick = () => {
    if (pl.tracks.length > 0) playTrack(pl.tracks[0], pl.tracks, true);
  };

  mainScrollEl.innerHTML = `
    <div class="entity-hero">
      <img class="entity-hero__cover" src="${pl.coverUrl}" alt="${escapeHtml(pl.name)}" />
      <div class="entity-hero__info">
        <div class="verified-badge-row">Public Playlist</div>
        <h1 class="entity-hero__title">${escapeHtml(pl.name)}</h1>
        <p class="entity-hero__desc">${escapeHtml(pl.description)}</p>
        <div class="entity-hero__stats">
          <span>Spotify</span> • <span>${pl.followers}</span> • <span>${pl.tracks.length} songs</span>
        </div>
      </div>
    </div>

    <div class="entity-actions-bar">
      <button class="green-play-fab large" id="btn-hero-play-playlist" title="Play ${escapeHtml(pl.name)}">
        <svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="m7.05 3.606 13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"></path></svg>
      </button>
    </div>

    ${buildTrackTableHTML(pl.tracks, true)}
  `;

  document.getElementById('btn-hero-play-playlist')?.addEventListener('click', () => {
    if (pl.tracks.length > 0) playTrack(pl.tracks[0], pl.tracks, true);
  });

  bindTrackTableEvents(mainScrollEl, pl.tracks);
}

// 3. REAL ARTIST PROFILE VIEW
async function renderArtistView(artistId, artistName) {
  let artist =
    state.artists.find((a) => a.id === artistId) ||
    state.artists.find((a) => a.name.toLowerCase() === (artistName || '').toLowerCase());

  if (!artist || !artist.topTracks || artist.topTracks.length === 0) {
    mainScrollEl.innerHTML = `
      <div class="loading-skeleton">
        <div class="spinner"></div>
        <p>Fetching official discography for ${escapeHtml(artistName || artistId)}...</p>
      </div>
    `;
    try {
      const res = await fetch(
        `/api/artist?id=${encodeURIComponent(artistId || '')}&name=${encodeURIComponent(artistName || '')}`
      );
      artist = await res.json();
      if (!state.artists.some((a) => a.id === artist.id)) {
        state.artists.push(artist);
      }
      for (const t of artist.topTracks || []) {
        if (!state.allTracks.some((existing) => existing.id === t.id)) {
          state.allTracks.push(t);
        }
      }
    } catch (e) {
      mainScrollEl.innerHTML = `<p style="padding:24px;">Could not load artist profile.</p>`;
      return;
    }
  }

  setDynamicColor(artist.dominantColor);
  stickyPlayHeaderEl.classList.remove('hidden');
  stickyTitleTextEl.textContent = artist.name;
  document.getElementById('btn-sticky-play').onclick = () => {
    if (artist.topTracks.length > 0) playTrack(artist.topTracks[0], artist.topTracks, true);
  };

  const isFollowing = state.followedArtistIds.has(artist.id);

  mainScrollEl.innerHTML = `
    <div class="entity-hero">
      <img class="entity-hero__cover round" src="${artist.avatarUrl}" alt="${escapeHtml(artist.name)}" />
      <div class="entity-hero__info">
        <div class="verified-badge-row">
          <span class="verified-check">✓</span>
          <span>Verified Artist</span>
        </div>
        <h1 class="entity-hero__title">${escapeHtml(artist.name)}</h1>
        <div class="entity-hero__stats">
          <span>${artist.monthlyListeners} monthly listeners</span>
          ${artist.worldRank ? ` • <span>${escapeHtml(artist.worldRank)}</span>` : ''}
        </div>
      </div>
    </div>

    <div class="entity-actions-bar">
      <button class="green-play-fab large" id="btn-hero-play-artist" title="Play ${escapeHtml(artist.name)}">
        <svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="m7.05 3.606 13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"></path></svg>
      </button>
      <button class="pill-outline-btn ${isFollowing ? 'following' : ''}" id="btn-hero-follow-artist">
        ${isFollowing ? 'Following' : 'Follow'}
      </button>
    </div>

    <section class="shelf-section">
      <div class="shelf-header">
        <h2 class="shelf-title">Popular</h2>
      </div>
      ${buildTrackTableHTML(artist.topTracks, true)}
    </section>

    <section class="shelf-section">
      <div class="shelf-header">
        <h2 class="shelf-title">About</h2>
      </div>
      <div class="rea-card" style="max-width:720px;">
        <p style="font-size:15px;line-height:1.6;color:#fff;margin-bottom:12px;">${escapeHtml(artist.bio)}</p>
        <p style="color:var(--spice-subtext);font-size:13px;">${artist.monthlyListeners} Monthly Listeners • Verified Spotify Artist Profile</p>
      </div>
    </section>
  `;

  document.getElementById('btn-hero-play-artist')?.addEventListener('click', () => {
    if (artist.topTracks.length > 0) playTrack(artist.topTracks[0], artist.topTracks, true);
  });

  document.getElementById('btn-hero-follow-artist')?.addEventListener('click', () => {
    if (state.followedArtistIds.has(artist.id)) {
      state.followedArtistIds.delete(artist.id);
      showToast(`Unfollowed ${artist.name}`);
    } else {
      state.followedArtistIds.add(artist.id);
      showToast(`Following ${artist.name}`);
    }
    saveFollows();
    renderArtistView(artist.id, artist.name);
    updateNowPlayingUI();
  });

  bindTrackTableEvents(mainScrollEl, artist.topTracks);
}

// 4. LIKED SONGS VIEW
function renderLikedSongsView() {
  setDynamicColor('#5038a0');
  const likedTracks = state.allTracks.filter((t) => state.likedTrackIds.has(t.id));

  stickyPlayHeaderEl.classList.remove('hidden');
  stickyTitleTextEl.textContent = 'Liked Songs';
  document.getElementById('btn-sticky-play').onclick = () => {
    if (likedTracks.length > 0) playTrack(likedTracks[0], likedTracks, true);
  };

  mainScrollEl.innerHTML = `
    <div class="entity-hero">
      <div class="entity-hero__cover" style="background:linear-gradient(135deg,#450af5,#c4efd9);display:flex;align-items:center;justify-content:center;font-size:72px;">♥</div>
      <div class="entity-hero__info">
        <div class="verified-badge-row">Playlist</div>
        <h1 class="entity-hero__title">Liked Songs</h1>
        <div class="entity-hero__stats">
          <span>You</span> • <span>${likedTracks.length} songs</span>
        </div>
      </div>
    </div>

    <div class="entity-actions-bar">
      <button class="green-play-fab large" id="btn-play-liked">
        <svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="m7.05 3.606 13.49 7.788a.7.7 0 0 1 0 1.212L7.05 20.394A.7.7 0 0 1 6 19.788V4.212a.7.7 0 0 1 1.05-.606z"></path></svg>
      </button>
    </div>

    ${buildTrackTableHTML(likedTracks, true)}
  `;

  document.getElementById('btn-play-liked')?.addEventListener('click', () => {
    if (likedTracks.length > 0) playTrack(likedTracks[0], likedTracks, true);
  });

  bindTrackTableEvents(mainScrollEl, likedTracks);
}

// 5. LIVE SEARCH VIEW (Searches Real Songs & Artists Worldwide via /api/search)
function renderSearchView() {
  setDynamicColor('#1e3264');
  stickyPlayHeaderEl.classList.add('hidden');

  if (!state.searchQuery) {
    const browseGenres = [
      { title: 'Pop', color: '#148a08', query: 'Pop Hits 2025' },
      { title: 'Hip-Hop', color: '#bc5900', query: 'Kendrick Lamar Drake Travis Scott' },
      { title: 'Synthwave & Electronic', color: '#e8115b', query: 'Daft Punk Justice The Weeknd' },
      { title: 'Rock & Indie', color: '#e91429', query: 'Arctic Monkeys Tame Impala Nirvana' },
      { title: 'R&B', color: '#dc148c', query: 'SZA Frank Ocean Bruno Mars' },
      { title: 'Latin', color: '#e13300', query: 'Bad Bunny Karol G Peso Pluma' },
      { title: 'K-Pop', color: '#7358ff', query: 'Jungkook NewJeans BLACKPINK' },
      { title: 'Afrobeats', color: '#0d73ec', query: 'Burna Boy Tems Rema' }
    ];

    mainScrollEl.innerHTML = `
      <section class="shelf-section" style="margin-top:12px;">
        <div class="shelf-header">
          <h2 class="shelf-title">Browse all real genres &amp; live catalogs</h2>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px;">
          ${browseGenres
            .map(
              (g) => `
              <div class="genre-tile" data-genre-query="${escapeHtml(g.query)}" style="background:${g.color};height:120px;border-radius:8px;padding:16px;font-family:var(--font-title);font-size:20px;font-weight:700;cursor:pointer;display:flex;align-items:flex-start;justify-content:space-between;transition:transform 0.15s;">
                <span>${escapeHtml(g.title)}</span>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `;

    mainScrollEl.querySelectorAll('[data-genre-query]').forEach((tile) => {
      tile.addEventListener('click', () => {
        const q = tile.getAttribute('data-genre-query');
        const input = document.getElementById('global-search-input');
        input.value = q;
        triggerLiveSearch(q);
      });
    });
    return;
  }

  if (state.searchLoading) {
    mainScrollEl.innerHTML = `
      <div class="loading-skeleton">
        <div class="spinner"></div>
        <p>Searching live catalog for "${escapeHtml(state.searchQuery)}"...</p>
      </div>
    `;
    return;
  }

  const tracks = state.searchResults?.tracks || [];
  const artists = state.searchResults?.artists || [];

  mainScrollEl.innerHTML = `
    ${
      artists.length > 0
        ? `
      <section class="shelf-section" style="margin-top:8px;">
        <div class="shelf-header">
          <h2 class="shelf-title">Artists matching "${escapeHtml(state.searchQuery)}"</h2>
        </div>
        <div class="cards-row">
          ${artists
            .map(
              (a) => `
              <div class="media-card" data-search-artist="${escapeHtml(a.name)}" data-search-artist-id="${a.id}">
                <div class="media-card__art-wrap">
                  <img class="media-card__art artist-circle" src="${a.avatarUrl}" alt="${escapeHtml(a.name)}" loading="lazy" />
                </div>
                <div class="media-card__title">${escapeHtml(a.name)}</div>
                <div class="media-card__sub">Verified Artist</div>
              </div>
            `
            )
            .join('')}
        </div>
      </section>
    `
        : ''
    }

    <section class="shelf-section">
      <div class="shelf-header">
        <h2 class="shelf-title">Songs</h2>
      </div>
      ${buildTrackTableHTML(tracks, true)}
    </section>
  `;

  mainScrollEl.querySelectorAll('[data-search-artist]').forEach((card) => {
    card.addEventListener('click', () => {
      navigate('artist', {
        id: card.getAttribute('data-search-artist-id'),
        name: card.getAttribute('data-search-artist')
      });
    });
  });

  bindTrackTableEvents(mainScrollEl, tracks);
}

let searchDebounceTimer = null;
function triggerLiveSearch(query) {
  state.searchQuery = query.trim();
  document.getElementById('btn-clear-search').classList.toggle('hidden', !state.searchQuery);

  if (state.route.name !== 'search') {
    navigate('search');
  }

  clearTimeout(searchDebounceTimer);
  if (!state.searchQuery) {
    state.searchResults = null;
    state.searchLoading = false;
    renderSearchView();
    return;
  }

  state.searchLoading = true;
  renderSearchView();

  searchDebounceTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(state.searchQuery)}`);
      const data = await res.json();
      state.searchResults = data;
      for (const t of data.tracks || []) {
        if (!state.allTracks.some((existing) => existing.id === t.id)) {
          state.allTracks.push(t);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      state.searchLoading = false;
      if (state.route.name === 'search') renderSearchView();
    }
  }, 260);
}

// 6. TIME-SYNCED LRCLIB LYRICS VIEW (xpui-routes-lyrics.js + Addon_Lyrics_Lrclib.js)
function renderLyricsView() {
  const track = state.currentTrack;
  if (!track) {
    mainScrollEl.innerHTML = `<p style="padding:32px;">Play any song to view time-synced lyrics.</p>`;
    return;
  }
  setDynamicColor(track.dominantColor);

  if (state.lyricsLoading || !state.currentLyrics) {
    mainScrollEl.innerHTML = `
      <div class="lyrics-stage">
        <div class="loading-skeleton">
          <div class="spinner"></div>
          <p>Fetching real synced LRC lyrics from LRCLIB for "${escapeHtml(track.title)}"...</p>
        </div>
      </div>
    `;
    return;
  }

  const lines = state.currentLyrics.lines || [];
  mainScrollEl.innerHTML = `
    <div class="lyrics-stage">
      <div class="lyrics-stage__header">
        <div>
          <h2 style="font-family:var(--font-title);font-size:24px;">${escapeHtml(track.title)} — ${escapeHtml(track.artist)}</h2>
          <p style="font-size:13px;opacity:0.8;">Click any lyric line to seek playback</p>
        </div>
        <span class="lyrics-badge">🎤 ${escapeHtml(state.currentLyrics.source)}</span>
      </div>
      <div class="lyrics-lines" id="lyrics-lines-container">
        ${lines
          .map(
            (l, idx) => `
            <div class="lyric-line" data-lyric-idx="${idx}" data-lyric-time="${l.timeSec}">
              ${escapeHtml(l.text)}
            </div>
          `
          )
          .join('')}
      </div>
    </div>
  `;

  mainScrollEl.querySelectorAll('.lyric-line').forEach((lineEl) => {
    lineEl.addEventListener('click', () => {
      const targetSec = parseFloat(lineEl.getAttribute('data-lyric-time')) || 0;
      const fullDur =
        Number.isFinite(audioEl.duration) && audioEl.duration > 0
          ? audioEl.duration
          : state.duration || 210;
      audioEl.currentTime = Math.min(Math.max(0, fullDur - 1), targetSec);
      if (audioEl.paused) togglePlayPause();
    });
  });

  syncActiveLyricLine();
}

let lastScrolledLyricIdx = -1;
function syncActiveLyricLine() {
  if (state.route.name !== 'lyrics' || !state.currentLyrics?.lines) return;
  const lines = state.currentLyrics.lines;
  const cur = audioEl.currentTime || 0;
  let activeIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    if (cur >= lines[i].timeSec) activeIdx = i;
  }

  const lineNodes = document.querySelectorAll('.lyric-line');
  lineNodes.forEach((node, idx) => {
    node.classList.toggle('active', idx === activeIdx);
    node.classList.toggle('passed', idx < activeIdx);
  });

  if (activeIdx !== lastScrolledLyricIdx && lineNodes[activeIdx]) {
    lastScrolledLyricIdx = activeIdx;
    lineNodes[activeIdx].scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

// 7. REA BINARY & JS ARCHITECTURE INSPECTOR VIEW
function renderReaArchitectureView() {
  setDynamicColor('#1db954');
  const meta = state.catalog?.clientMeta || {};

  mainScrollEl.innerHTML = `
    <div style="padding:16px 0 32px;">
      <div class="verified-badge-row" style="color:var(--spice-button)">
        <span>REVERSE ENGINEER ANYTHING (REA v6.4.0) VERIFIED EVIDENCE</span>
      </div>
      <h1 class="entity-hero__title" style="font-size:40px;margin-bottom:12px;">Spotify 1.2.86 Desktop Architecture</h1>
      <p style="color:var(--spice-subtext);max-width:780px;font-size:15px;">
        This application is directly powered by official fonts and equalizer assets served from your installed Spotify Desktop client at
        <code>${escapeHtml(meta.extractedFrom || 'C:\\Users\\Asus\\AppData\\Roaming\\Spotify')}</code>, combined with full-length M4A/AAC song streams and LRCLIB synced lyrics.
      </p>

      <div class="rea-grid">
        <div class="rea-card">
          <h3>1. Native PELauncher &amp; CEF Engine</h3>
          <p>Inspected via <code>mcp_rea_inspect_pe_resources</code> on <code>Spotify.exe</code> and <code>Spotify.dll</code> (191 MB).</p>
          <div class="rea-code">
            FileVersion: 1.2.86.502 (g8064a029)<br/>
            CEF Chromium: 144.0.7559.60<br/>
            Evidence ID: ev_959eeaadaf757f3e3c3d47909dd8c34aba2f4729652b5062338650309baad7f0
          </div>
        </div>

        <div class="rea-card">
          <h3>2. Local Official xpui Fonts &amp; Assets</h3>
          <p>Loaded directly from <code>Apps/xpui/fonts</code> and <code>Apps/xpui/images</code>:</p>
          <div class="rea-code">
            • SpotifyMixUI-Regular.woff2<br/>
            • SpotifyMixUI-Bold.woff2<br/>
            • SpotifyMixUITitle-Extrabold.woff2<br/>
            • equaliser-animated-green.gif
          </div>
        </div>

        <div class="rea-card">
          <h3>3. Web Audio &amp; Tuna DSP Pipeline</h3>
          <p>Decompiled via <code>mcp_rea_analyze_javascript_application</code> on <code>dwp-tuna.js</code>:</p>
          <div class="rea-code">
            AudioContext → MediaElementAudioSourceNode → AnalyserNode (64-bin FFT) → Destination<br/>
            Evidence ID: ev_c7fec540d1636f32ee233ed487e616d368e839319c6cf86d0a0697456f8b9a02
          </div>
        </div>

        <div class="rea-card">
          <h3>4. Synced LRC Lyrics (Addon_Lyrics_Lrclib.js)</h3>
          <p>Matches <code>extensions/ivLyrics/Addon_Lyrics_Lrclib.js</code> in your installed Spotify client:</p>
          <div class="rea-code">
            GET https://lrclib.net/api/search?q={track}+{artist}<br/>
            Parses [mm:ss.xx] timestamps into interactive seekable lyric lines across the full song.
          </div>
        </div>
      </div>
    </div>
  `;
}

// ============================================================================
// 60fps Canvas Spectrum Visualizer in Right Now Playing View
// ============================================================================
function startSpectrumLoop() {
  const canvas = document.getElementById('npv-spectrum-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  function draw() {
    requestAnimationFrame(draw);
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const bars = 24;
    const gap = 3;
    const barWidth = (w - gap * (bars - 1)) / bars;

    if (analyserNode && state.isPlaying && freqDataArray) {
      analyserNode.getByteFrequencyData(freqDataArray);
    }

    for (let i = 0; i < bars; i++) {
      let val = 4;
      if (state.isPlaying && freqDataArray) {
        val = Math.max(4, (freqDataArray[i] / 255) * (h - 6));
      }
      ctx.fillStyle = state.isPlaying ? '#1ed760' : 'rgba(255,255,255,0.22)';
      const x = i * (barWidth + gap);
      const y = h - val;
      ctx.fillRect(x, y, barWidth, val);
    }
  }
  requestAnimationFrame(draw);
}

// ============================================================================
// Wire Up Audio Events, Controls, and Global window.Spotify / window.Spicetify
// ============================================================================
function bindGlobalEvents() {
  audioEl.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      state.duration = audioEl.duration;
      document.getElementById('time-total').textContent = formatTime(state.duration);
    }
  });

  // Audio timeupdate & ended
  audioEl.addEventListener('timeupdate', () => {
    state.currentTime = audioEl.currentTime;
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      state.duration = audioEl.duration;
    }
    const pct = state.duration > 0 ? (state.currentTime / state.duration) * 100 : 0;
    document.getElementById('seek-bar-fill').style.width = `${pct}%`;
    document.getElementById('seek-input').value = Math.round(pct * 10);
    document.getElementById('time-current').textContent = formatTime(state.currentTime);
    document.getElementById('time-total').textContent = formatTime(state.duration);
    syncActiveLyricLine();
  });

  audioEl.addEventListener('ended', () => {
    if (state.repeatMode === 'one') {
      audioEl.currentTime = 0;
      audioEl.play();
    } else {
      playNext();
    }
  });

  // Seek bar
  document.getElementById('seek-input').addEventListener('input', (e) => {
    const pct = Number(e.target.value) / 1000;
    const fullDur =
      Number.isFinite(audioEl.duration) && audioEl.duration > 0
        ? audioEl.duration
        : state.duration || 210;
    const target = pct * fullDur;
    audioEl.currentTime = target;
    document.getElementById('seek-bar-fill').style.width = `${pct * 100}%`;
  });

  // Volume bar
  document.getElementById('volume-input').addEventListener('input', (e) => {
    const val = Number(e.target.value) / 100;
    state.volume = val;
    audioEl.volume = val;
    state.isMuted = val === 0;
    document.getElementById('volume-bar-fill').style.width = `${val * 100}%`;
  });

  document.getElementById('btn-mute').addEventListener('click', () => {
    state.isMuted = !state.isMuted;
    audioEl.muted = state.isMuted;
    document.getElementById('volume-bar-fill').style.width = state.isMuted
      ? '0%'
      : `${state.volume * 100}%`;
  });

  // Transport buttons
  document.getElementById('btn-play-pause').addEventListener('click', togglePlayPause);
  document.getElementById('btn-next').addEventListener('click', playNext);
  document.getElementById('btn-prev').addEventListener('click', playPrev);

  document.getElementById('btn-shuffle').addEventListener('click', (e) => {
    state.isShuffle = !state.isShuffle;
    e.currentTarget.classList.toggle('active', state.isShuffle);
    showToast(state.isShuffle ? 'Shuffle is on' : 'Shuffle is off');
  });

  document.getElementById('btn-repeat').addEventListener('click', (e) => {
    state.repeatMode =
      state.repeatMode === 'off' ? 'all' : state.repeatMode === 'all' ? 'one' : 'off';
    e.currentTarget.classList.toggle('active', state.repeatMode !== 'off');
    showToast(`Repeat: ${state.repeatMode.toUpperCase()}`);
  });

  document.getElementById('btn-npb-like').addEventListener('click', () => toggleLikeTrack());
  document.getElementById('btn-npv-like').addEventListener('click', () => toggleLikeTrack());

  // Navigation buttons
  document.getElementById('btn-logo-home').addEventListener('click', () => navigate('home'));
  document.getElementById('btn-home').addEventListener('click', () => navigate('home'));
  document.getElementById('btn-browse').addEventListener('click', () => navigate('search'));
  document.getElementById('btn-lyrics').addEventListener('click', () => {
    navigate(state.route.name === 'lyrics' ? 'home' : 'lyrics');
  });
  document
    .getElementById('btn-open-lyrics-from-npv')
    .addEventListener('click', () => navigate('lyrics'));
  document.getElementById('btn-rea-inspector').addEventListener('click', () => navigate('rea'));

  // History Back / Forward
  document.getElementById('btn-nav-back').addEventListener('click', () => {
    if (state.historyIndex > 0) {
      state.historyIndex--;
      const target = state.historyStack[state.historyIndex];
      navigate(target.name, target.params, false);
    }
  });
  document.getElementById('btn-nav-forward').addEventListener('click', () => {
    if (state.historyIndex < state.historyStack.length - 1) {
      state.historyIndex++;
      const target = state.historyStack[state.historyIndex];
      navigate(target.name, target.params, false);
    }
  });

  // Search input
  const searchInput = document.getElementById('global-search-input');
  searchInput.addEventListener('input', (e) => triggerLiveSearch(e.target.value));
  searchInput.addEventListener('focus', () => {
    if (state.route.name !== 'search') navigate('search');
  });
  document.getElementById('btn-clear-search').addEventListener('click', () => {
    searchInput.value = '';
    triggerLiveSearch('');
  });

  // Library Filter Chips
  document.querySelectorAll('[data-lib-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('[data-lib-filter]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.libraryFilter = chip.getAttribute('data-lib-filter');
      if (state.libraryFilter === 'liked') navigate('liked');
      renderLibrary();
    });
  });

  // Home Category Chips
  document.querySelectorAll('[data-home-filter]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('[data-home-filter]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.homeFilter = chip.getAttribute('data-home-filter');
      renderHomeView();
    });
  });

  // Toggle Right Now Playing View
  const toggleNpv = () => {
    state.npvOpen = !state.npvOpen;
    rightNpvEl.classList.toggle('hidden', !state.npvOpen);
    desktopGridEl.classList.toggle('npv-closed', !state.npvOpen);
    document.getElementById('btn-toggle-npv').classList.toggle('active', state.npvOpen);
  };
  document.getElementById('btn-toggle-npv').addEventListener('click', toggleNpv);
  document.getElementById('btn-close-npv').addEventListener('click', toggleNpv);

  // Click artist in NPV or bottom bar to open Artist Profile
  const openCurrentArtist = (e) => {
    e.preventDefault();
    if (state.currentTrack) {
      navigate('artist', {
        id: state.currentTrack.artistId,
        name: state.currentTrack.artist
      });
    }
  };
  document.getElementById('npb-artist').addEventListener('click', openCurrentArtist);
  document.getElementById('npv-track-artist').addEventListener('click', openCurrentArtist);
  document.getElementById('npv-about-name').addEventListener('click', openCurrentArtist);

  document.getElementById('npb-title').addEventListener('click', (e) => {
    e.preventDefault();
    navigate('lyrics');
  });

  // Scroll sticky header effect
  mainScrollEl.addEventListener('scroll', () => {
    mainStickyBarEl.classList.toggle('scrolled', mainScrollEl.scrollTop > 48);
  });

  // Keyboard shortcuts (Space = Play/Pause)
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlayPause();
    }
  });
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Expose global Spotify & Spicetify APIs (mirroring xpui-snapshot.js & spicetifyWrapper.js)
window.Spotify = {
  Player: {
    getState: () => state,
    playTrack,
    togglePlayPause,
    next: playNext,
    prev: playPrev
  }
};
window.Spicetify = {
  Player: window.Spotify.Player,
  Platform: {
    History: {
      push: (pathName) => navigate(pathName.replace(/^\//, '') || 'home')
    }
  },
  showNotification: showToast
};

// Bootstrap Application
async function init() {
  bindGlobalEvents();
  startSpectrumLoop();

  try {
    const res = await fetch('/api/bootstrap');
    const data = await res.json();
    state.catalog = data;
    state.playlists = data.playlists || [];
    state.artists = data.artists || [];
    state.allTracks = data.tracks || [];

    // Seed initial liked songs if empty so Liked Songs has real tracks immediately
    if (state.likedTrackIds.size === 0 && state.allTracks.length >= 4) {
      state.likedTrackIds.add(state.allTracks[0].id);
      state.likedTrackIds.add(state.allTracks[1].id);
      state.likedTrackIds.add(state.allTracks[2].id);
      saveLikes();
    }

    // Load first track into Now Playing Bar without forcing autoplay
    if (state.allTracks.length > 0) {
      await playTrack(state.allTracks[0], state.allTracks, false);
    }

    renderLibrary();
    renderCurrentRoute();
  } catch (err) {
    console.error('Bootstrap error:', err);
    mainScrollEl.innerHTML = `<p style="padding:32px;color:#ff6b6b;">Failed to load live catalog: ${escapeHtml(err.message)}</p>`;
  }
}

init();
