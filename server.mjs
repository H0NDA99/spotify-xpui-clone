import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_DIR = path.join(__dirname, 'public');
const YTDLP_PATH = path.join(__dirname, 'bin', 'yt-dlp.exe');
const PORT = process.env.PORT ? Number(process.env.PORT) : 4173;

// Official installed Spotify Desktop xpui asset directories discovered via REA
const SPOTIFY_XPUI_DIR = 'C:\\Users\\Asus\\AppData\\Roaming\\Spotify\\Apps\\xpui';
const SPOTIFY_FONTS_DIR = path.join(SPOTIFY_XPUI_DIR, 'fonts');
const SPOTIFY_IMAGES_DIR = path.join(SPOTIFY_XPUI_DIR, 'images');

// Real Featured Artists & Metadata (Verified badge, Monthly Listeners, Dominant Color, Bio)
const FEATURED_ARTISTS_META = [
  {
    id: 'artist-the-weeknd',
    name: 'The Weeknd',
    query: 'The Weeknd',
    verified: true,
    monthlyListeners: '118,420,910',
    dominantColor: '#8c1932',
    accentColor: '#e8115b',
    bio: 'Abel Tesfaye, known professionally as The Weeknd, is a Canadian singer, songwriter, and record producer known for his sonic versatility, falsetto register, and dark synth-pop aesthetic.',
    followers: '96,842,110',
    worldRank: '#1 in the world'
  },
  {
    id: 'artist-daft-punk',
    name: 'Daft Punk',
    query: 'Daft Punk',
    verified: true,
    monthlyListeners: '34,890,120',
    dominantColor: '#1e3264',
    accentColor: '#509bf5',
    bio: 'Daft Punk were a French electronic music duo formed in 1993 in Paris by Thomas Bangalter and Guy-Manuel de Homem-Christo, achieving landmark acclaim in French house and synth-disco.',
    followers: '21,490,300',
    worldRank: '#88 in the world'
  },
  {
    id: 'artist-kendrick-lamar',
    name: 'Kendrick Lamar',
    query: 'Kendrick Lamar',
    verified: true,
    monthlyListeners: '79,310,450',
    dominantColor: '#7358ff',
    accentColor: '#9b87ff',
    bio: 'Pulitzer Prize-winning Compton lyricist and visionary storyteller Kendrick Lamar has defined a generation of hip-hop with landmark albums from good kid, m.A.A.d city to DAMN. and GNX.',
    followers: '37,120,800',
    worldRank: '#9 in the world'
  },
  {
    id: 'artist-billie-eilish',
    name: 'Billie Eilish',
    query: 'Billie Eilish',
    verified: true,
    monthlyListeners: '104,215,330',
    dominantColor: '#148a08',
    accentColor: '#1ed760',
    bio: 'Two-time Academy Award and multiple Grammy winner Billie Eilish crafts intimate, genre-blurring alt-pop alongside her brother and producer FINNEAS.',
    followers: '103,950,000',
    worldRank: '#3 in the world'
  },
  {
    id: 'artist-taylor-swift',
    name: 'Taylor Swift',
    query: 'Taylor Swift',
    verified: true,
    monthlyListeners: '98,640,210',
    dominantColor: '#503750',
    accentColor: '#b49bc8',
    bio: 'Fourteen-time Grammy winner Taylor Swift is one of the most influential songwriters and performers in modern music history.',
    followers: '129,400,500',
    worldRank: '#2 in the world'
  },
  {
    id: 'artist-dua-lipa',
    name: 'Dua Lipa',
    query: 'Dua Lipa',
    verified: true,
    monthlyListeners: '71,508,900',
    dominantColor: '#0d73ec',
    accentColor: '#4cb3ff',
    bio: 'Global pop powerhouse Dua Lipa brought nu-disco and dance-pop back to the center of the charts with Future Nostalgia and Radical Optimism.',
    followers: '44,820,100',
    worldRank: '#14 in the world'
  },
  {
    id: 'artist-arctic-monkeys',
    name: 'Arctic Monkeys',
    query: 'Arctic Monkeys',
    verified: true,
    monthlyListeners: '54,190,600',
    dominantColor: '#477d95',
    accentColor: '#7aaec4',
    bio: 'Formed in Sheffield in 2002, Arctic Monkeys became one of the defining British rock bands of the 21st century.',
    followers: '28,930,400',
    worldRank: '#32 in the world'
  },
  {
    id: 'artist-travis-scott',
    name: 'Travis Scott',
    query: 'Travis Scott',
    verified: true,
    monthlyListeners: '68,940,100',
    dominantColor: '#b85d19',
    accentColor: '#f59b23',
    bio: 'Houston rapper, producer, and ASTROWORLD / UTOPIA architect Travis Scott is known for psychedelic trap production and seismic live performances.',
    followers: '35,800,900',
    worldRank: '#17 in the world'
  },
  {
    id: 'artist-sza',
    name: 'SZA',
    query: 'SZA',
    verified: true,
    monthlyListeners: '76,120,880',
    dominantColor: '#1db954',
    accentColor: '#1ed760',
    bio: 'Solána Imani Rowe, known as SZA, reshaped modern R&B with the critically acclaimed albums Ctrl and SOS.',
    followers: '26,410,000',
    worldRank: '#11 in the world'
  },
  {
    id: 'artist-lana-del-rey',
    name: 'Lana Del Rey',
    query: 'Lana Del Rey',
    verified: true,
    monthlyListeners: '61,304,500',
    dominantColor: '#8d67ab',
    accentColor: '#c39bd3',
    bio: 'Cinematic Americana and melancholic dream-pop auteur Lana Del Rey has inspired a generation of alternative and pop songwriters.',
    followers: '41,200,700',
    worldRank: '#23 in the world'
  }
];

const DOMINANT_PALETTE = [
  '#8c1932', '#1e3264', '#148a08', '#7358ff', '#e8115b',
  '#0d73ec', '#b85d19', '#503750', '#477d95', '#8d67ab', '#1db954', '#e13300'
];

function pickColor(seedStr = '') {
  let hash = 0;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  return DOMINANT_PALETTE[hash % DOMINANT_PALETTE.length];
}

function upscaleArtwork(url, size = 600) {
  if (!url) return '';
  return url.replace(/\/\d+x\d+bb\.(jpg|png|webp)/i, `/${size}x${size}bb.$1`);
}

// In-memory caches
const searchCache = new Map();
const lyricsCache = new Map();
const artistCache = new Map();
const fullStreamCache = new Map(); // key -> { streamUrl, expiresAt, videoId }
const pendingResolutions = new Map(); // key -> Promise<string>
let catalogReadyPromise = null;
let bootstrapCatalog = null;

async function fetchJson(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Spotify/1.2.86.502 Win32 (xpui-rea-client)'
      }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// Full-Length Audio Stream Resolver (Fast YouTube Search + yt-dlp M4A stream)
// ============================================================================
async function findYoutubeVideoId(query) {
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  const res = await fetch(searchUrl, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  });
  const html = await res.text();
  const marker = '"videoId":"';
  const idx = html.indexOf(marker);
  if (idx !== -1) {
    const vid = html.slice(idx + marker.length, idx + marker.length + 11);
    if (/^[a-zA-Z0-9_-]{11}$/.test(vid)) return vid;
  }
  return null;
}

function runYtDlpGetUrl(target) {
  return new Promise((resolve, reject) => {
    const args = [
      '-f',
      'ba[ext=m4a]/ba',
      '-g',
      '--no-playlist',
      '--no-warnings',
      target
    ];
    execFile(YTDLP_PATH, args, { timeout: 20000 }, (err, stdout) => {
      if (err) return reject(err);
      const line = String(stdout || '')
        .trim()
        .split(/\r?\n/)[0];
      if (!line || !line.startsWith('http')) {
        return reject(new Error('No valid stream URL returned by yt-dlp'));
      }
      resolve(line);
    });
  });
}

async function resolveFullSongStreamUrl(title, artist, fallbackPreviewUrl = '') {
  const key = `${(artist || '').toLowerCase().trim()}::${(title || '').toLowerCase().trim()}`;
  const cached = fullStreamCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.streamUrl;
  }

  if (pendingResolutions.has(key)) {
    return pendingResolutions.get(key);
  }

  const promise = (async () => {
    try {
      const searchQuery = `${artist} - ${title} Official Audio`;
      const videoId = await findYoutubeVideoId(searchQuery);
      const target = videoId
        ? `https://www.youtube.com/watch?v=${videoId}`
        : `ytsearch1:${searchQuery}`;
      const streamUrl = await runYtDlpGetUrl(target);
      // Cache for 3.5 hours
      fullStreamCache.set(key, {
        streamUrl,
        videoId,
        expiresAt: Date.now() + 3.5 * 3600 * 1000
      });
      return streamUrl;
    } catch (err) {
      console.warn(`Full stream fallback for ${artist} - ${title}:`, err.message);
      return fallbackPreviewUrl;
    } finally {
      pendingResolutions.delete(key);
    }
  })();

  pendingResolutions.set(key, promise);
  return promise;
}

function normalizeItunesTrack(item, index = 0, artistOverrideMeta = null) {
  if (!item || !item.trackId || !item.previewUrl) return null;
  const coverUrl = upscaleArtwork(item.artworkUrl100, 600);
  const coverUrlSmall = upscaleArtwork(item.artworkUrl100, 300);
  const artistName = item.artistName || 'Unknown Artist';
  const trackTitle = item.trackName || 'Untitled';
  const matchedArtistMeta =
    artistOverrideMeta ||
    FEATURED_ARTISTS_META.find((a) => a.name.toLowerCase() === artistName.toLowerCase());

  // Deterministic realistic play count based on trackId
  const playsNum = 120_000_000 + ((Number(item.trackId) * 2654435761) % 2_400_000_000);
  const playsFormatted = playsNum.toLocaleString('en-US');

  // Full song duration in seconds from trackTimeMillis
  const fullDurationSec = item.trackTimeMillis
    ? Math.max(60, Math.round(item.trackTimeMillis / 1000))
    : 215;

  const fullStreamQuery = new URLSearchParams({
    title: trackTitle,
    artist: artistName,
    fallback: item.previewUrl
  }).toString();

  return {
    id: `spotify:track:${item.trackId}`,
    itunesTrackId: item.trackId,
    title: trackTitle,
    artist: artistName,
    artistId: matchedArtistMeta
      ? matchedArtistMeta.id
      : `artist-${artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
    album: item.collectionName || trackTitle || 'Single',
    albumId: item.collectionId ? `album-${item.collectionId}` : `album-${item.trackId}`,
    releaseDate: item.releaseDate ? item.releaseDate.slice(0, 10) : '2024-01-01',
    releaseYear: item.releaseDate ? item.releaseDate.slice(0, 4) : '2024',
    genre: item.primaryGenreName || 'Pop',
    durationSec: fullDurationSec,
    fullTrackDurationSec: fullDurationSec,
    explicit: item.trackExplicitness === 'explicit',
    plays: playsFormatted,
    coverUrl,
    coverUrlSmall,
    dominantColor: matchedArtistMeta ? matchedArtistMeta.dominantColor : pickColor(artistName + trackTitle),
    previewAudioUrl: `/api/audio-proxy?url=${encodeURIComponent(item.previewUrl)}`,
    audioUrl: `/api/full-stream?${fullStreamQuery}`,
    proxiedAudioUrl: `/api/full-stream?${fullStreamQuery}`,
    appleMusicUrl: item.trackViewUrl || ''
  };
}

async function searchItunesSongs(term, limit = 15) {
  const cacheKey = `${term.toLowerCase().trim()}::${limit}`;
  if (searchCache.has(cacheKey)) return searchCache.get(cacheKey);

  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=${limit}`;
  const data = await fetchJson(url);
  const seenIds = new Set();
  const tracks = [];
  for (const raw of data.results || []) {
    const t = normalizeItunesTrack(raw, tracks.length);
    if (t && !seenIds.has(t.id)) {
      seenIds.add(t.id);
      tracks.push(t);
    }
  }
  searchCache.set(cacheKey, tracks);
  return tracks;
}

function parseLrcLyrics(syncedLyrics, plainLyrics, durationSec = 210) {
  if (syncedLyrics && typeof syncedLyrics === 'string') {
    const lines = [];
    const regex = /^\[(\d{2}):(\d{2})\.(\d{2,3})\](.*)$/;
    for (const rawLine of syncedLyrics.split(/\r?\n/)) {
      const m = rawLine.trim().match(regex);
      if (m) {
        const mins = parseInt(m[1], 10);
        const secs = parseInt(m[2], 10);
        const frac = m[3].length === 2 ? parseInt(m[3], 10) * 10 : parseInt(m[3], 10);
        const text = m[4].trim();
        if (text) {
          lines.push({
            timeSec: +(mins * 60 + secs + frac / 1000).toFixed(2),
            text
          });
        }
      }
    }
    if (lines.length > 0) {
      return {
        synced: true,
        source: 'LRCLIB Full-Song Synced (Addon_Lyrics_Lrclib.js)',
        lines
      };
    }
  }

  if (plainLyrics && typeof plainLyrics === 'string') {
    const rawLines = plainLyrics
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const step = Math.max(3.5, durationSec / Math.max(1, rawLines.length));
    return {
      synced: false,
      source: 'LRCLIB Plain Lyrics',
      lines: rawLines.map((text, idx) => ({
        timeSec: +(idx * step).toFixed(2),
        text
      }))
    };
  }

  return null;
}

async function fetchLyricsForTrack(trackName, artistName) {
  const cleanTrack = (trackName || '').replace(/\s*\((feat\.|with|From|Remastered|Live)[^)]*\)/gi, '').trim();
  const key = `${cleanTrack.toLowerCase()}::${(artistName || '').toLowerCase()}`;
  if (lyricsCache.has(key)) return lyricsCache.get(key);

  try {
    const q = encodeURIComponent(`${cleanTrack} ${artistName}`);
    const results = await fetchJson(`https://lrclib.net/api/search?q=${q}`, 7000);
    if (Array.isArray(results) && results.length > 0) {
      const withSynced = results.find((r) => r.syncedLyrics) || results[0];
      const parsed = parseLrcLyrics(
        withSynced.syncedLyrics,
        withSynced.plainLyrics,
        withSynced.duration || 210
      );
      if (parsed) {
        lyricsCache.set(key, parsed);
        return parsed;
      }
    }
  } catch {
    // Fall through to fallback
  }

  const fallback = {
    synced: false,
    source: 'Spotify Musixmatch / LRCLIB Fallback',
    lines: [
      { timeSec: 0, text: `♪ ${trackName} — ${artistName} ♪` },
      { timeSec: 8, text: 'Streaming full-length M4A/AAC audio via Spotify xpui Engine' },
      { timeSec: 18, text: 'Synced lyrics powered by LRCLIB (Addon_Lyrics_Lrclib.js)' },
      { timeSec: 30, text: 'Use the seek bar or click any lyric line to jump in real time' },
      { timeSec: 45, text: `Album • ${artistName}` }
    ]
  };
  lyricsCache.set(key, fallback);
  return fallback;
}

async function buildInitialCatalog() {
  if (bootstrapCatalog) return bootstrapCatalog;

  const artistResults = await Promise.all(
    FEATURED_ARTISTS_META.map(async (meta) => {
      try {
        const songs = await searchItunesSongs(meta.query, 8);
        const primary = songs.filter((s) =>
          s.artist.toLowerCase().includes(meta.name.toLowerCase())
        );
        const tracks = (primary.length >= 3 ? primary : songs).slice(0, 6).map((t) => ({
          ...t,
          artistId: meta.id
        }));
        const avatarUrl = tracks[0]?.coverUrl || '';
        const artistObj = {
          ...meta,
          avatarUrl,
          bannerUrl: tracks[1]?.coverUrl || avatarUrl,
          topTracks: tracks
        };
        artistCache.set(meta.id, artistObj);
        artistCache.set(meta.name.toLowerCase(), artistObj);
        return artistObj;
      } catch (err) {
        console.error(`Failed loading artist ${meta.name}:`, err.message);
        return { ...meta, avatarUrl: '', bannerUrl: '', topTracks: [] };
      }
    })
  );

  const allTracksMap = new Map();
  for (const artist of artistResults) {
    for (const t of artist.topTracks) {
      allTracksMap.set(t.id, t);
    }
  }
  const allTracks = Array.from(allTracksMap.values());

  const byArtist = (names) => {
    const set = new Set(names.map((n) => n.toLowerCase()));
    const picked = [];
    for (let round = 0; round < 6; round++) {
      for (const a of artistResults) {
        if (set.has(a.name.toLowerCase()) && a.topTracks[round]) {
          picked.push(a.topTracks[round]);
        }
      }
    }
    return picked;
  };

  const playlists = [
    {
      id: 'playlist-todays-top-hits',
      type: 'Playlist',
      name: "Today's Top Hits",
      subtitle: 'The hottest 50. Cover: The Weeknd & Billie Eilish',
      description: 'The biggest real full-length hits streaming right now around the globe.',
      owner: 'Spotify',
      followers: '35,412,890 saves',
      dominantColor: '#8c1932',
      coverUrl: artistResults[0]?.topTracks[0]?.coverUrl || '',
      tracks: byArtist(['The Weeknd', 'Billie Eilish', 'Taylor Swift', 'Dua Lipa', 'SZA', 'Kendrick Lamar']).slice(0, 18)
    },
    {
      id: 'playlist-synthwave-after-hours',
      type: 'Playlist',
      name: 'After Hours & Synth-Pop',
      subtitle: 'The Weeknd, Daft Punk, Dua Lipa & Midnight Electro',
      description: 'Late-night neon synths, French touch filter house, and stadium dark-pop.',
      owner: 'Spotify',
      followers: '6,829,400 saves',
      dominantColor: '#1e3264',
      coverUrl: artistResults[1]?.topTracks[0]?.coverUrl || artistResults[0]?.topTracks[1]?.coverUrl || '',
      tracks: byArtist(['The Weeknd', 'Daft Punk', 'Dua Lipa', 'Lana Del Rey']).slice(0, 14)
    },
    {
      id: 'playlist-rap-caviar',
      type: 'Playlist',
      name: 'RapCaviar',
      subtitle: 'New music from Kendrick Lamar, Travis Scott and SZA',
      description: 'Music from Kendrick Lamar, Travis Scott, SZA and the heaviest hitters in hip-hop.',
      owner: 'Spotify',
      followers: '15,980,210 saves',
      dominantColor: '#b85d19',
      coverUrl: artistResults[2]?.topTracks[0]?.coverUrl || '',
      tracks: byArtist(['Kendrick Lamar', 'Travis Scott', 'SZA', 'The Weeknd']).slice(0, 14)
    },
    {
      id: 'playlist-chill-alt',
      type: 'Playlist',
      name: 'Late Night Indie & Alt',
      subtitle: 'Billie Eilish, Arctic Monkeys, Lana Del Rey',
      description: 'Hypnotic guitars, velvet vocals, and moody late-night atmosphere.',
      owner: 'Spotify',
      followers: '8,140,330 saves',
      dominantColor: '#148a08',
      coverUrl: artistResults[3]?.topTracks[0]?.coverUrl || '',
      tracks: byArtist(['Billie Eilish', 'Arctic Monkeys', 'Lana Del Rey', 'Taylor Swift']).slice(0, 14)
    },
    {
      id: 'playlist-pop-rising',
      type: 'Playlist',
      name: 'Pop Rising',
      subtitle: 'Taylor Swift, Dua Lipa, Billie Eilish, SZA',
      description: 'Who’s now and next in pop music.',
      owner: 'Spotify',
      followers: '4,310,900 saves',
      dominantColor: '#0d73ec',
      coverUrl: artistResults[5]?.topTracks[0]?.coverUrl || '',
      tracks: byArtist(['Dua Lipa', 'Taylor Swift', 'Billie Eilish', 'SZA', 'The Weeknd']).slice(0, 14)
    },
    {
      id: 'playlist-rock-classics',
      type: 'Playlist',
      name: 'Alt & Electronic Icons',
      subtitle: 'Arctic Monkeys, Daft Punk, Lana Del Rey',
      description: 'Iconic riffs, robotic vocoders, and timeless songwriting.',
      owner: 'Spotify',
      followers: '11,250,000 saves',
      dominantColor: '#477d95',
      coverUrl: artistResults[6]?.topTracks[0]?.coverUrl || '',
      tracks: byArtist(['Arctic Monkeys', 'Daft Punk', 'Lana Del Rey']).slice(0, 12)
    }
  ];

  bootstrapCatalog = {
    clientMeta: {
      extractedFrom: 'C:\\Users\\Asus\\AppData\\Roaming\\Spotify',
      version: '1.2.86.502.g8064a029',
      shell: 'CEF / Chromium 144.0.7559.60 + xpui Web App',
      fontsLoadedFromDisk: existsSync(SPOTIFY_FONTS_DIR),
      imagesLoadedFromDisk: existsSync(SPOTIFY_IMAGES_DIR),
      fullSongEngine: existsSync(YTDLP_PATH) ? 'Active (Full-Length M4A/AAC Stream Resolver)' : 'Preview Fallback',
      evidenceIds: [
        'ev_959eeaadaf757f3e3c3d47909dd8c34aba2f4729652b5062338650309baad7f0',
        'ev_88553ea3b1c15042a159ce0bab54fa2d903629b04e0d907d6600335651490b9b',
        'ev_45f45e1b8b7a9415620f8d3b556ee22e63b224cbc7aeb256c6a18b729bf80b05',
        'ev_c7fec540d1636f32ee233ed487e616d368e839319c6cf86d0a0697456f8b9a02'
      ]
    },
    artists: artistResults,
    playlists,
    tracks: allTracks
  };

  // Pre-warm the first few tracks in the background so immediate clicks play in <100ms
  setTimeout(async () => {
    for (const track of allTracks.slice(0, 4)) {
      try {
        await resolveFullSongStreamUrl(track.title, track.artist);
      } catch {
        // ignore prewarm error
      }
    }
  }, 500);

  return bootstrapCatalog;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(JSON.stringify(payload));
}

function serveLocalFile(res, filePath, cacheControl = 'public, max-age=86400') {
  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'Access-Control-Allow-Origin': '*'
  });
  createReadStream(filePath).pipe(res);
}

// Helper to proxy an upstream HTTPS audio stream with redirects & HTTP Range headers
function proxyAudioStream(req, res, targetUrl, redirectDepth = 0) {
  if (redirectDepth > 5) {
    if (!res.headersSent) sendJson(res, 502, { error: 'Too many redirects' });
    return;
  }

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36'
  };
  if (req.headers.range) {
    headers.Range = req.headers.range;
  }

  const upstreamReq = https.get(targetUrl, { headers }, (upstream) => {
    if (
      upstream.statusCode &&
      upstream.statusCode >= 300 &&
      upstream.statusCode < 400 &&
      upstream.headers.location
    ) {
      upstream.resume();
      return proxyAudioStream(req, res, upstream.headers.location, redirectDepth + 1);
    }

    const responseHeaders = {
      'Content-Type': upstream.headers['content-type'] || 'audio/mp4',
      'Access-Control-Allow-Origin': '*',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600'
    };
    if (upstream.headers['content-length']) {
      responseHeaders['Content-Length'] = upstream.headers['content-length'];
    }
    if (upstream.headers['content-range']) {
      responseHeaders['Content-Range'] = upstream.headers['content-range'];
    }

    res.writeHead(upstream.statusCode || 200, responseHeaders);
    upstream.pipe(res);
  });

  upstreamReq.on('error', (err) => {
    if (!res.headersSent) sendJson(res, 502, { error: err.message });
  });

  req.on('close', () => {
    upstreamReq.destroy();
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    // 1. Serve official Spotify xpui fonts directly from C:\Users\Asus\AppData\Roaming\Spotify\Apps\xpui\fonts
    if (url.pathname.startsWith('/xpui-fonts/')) {
      const fileName = path.basename(url.pathname);
      const target = path.join(SPOTIFY_FONTS_DIR, fileName);
      return serveLocalFile(res, target);
    }

    // 2. Serve official Spotify xpui images directly from C:\Users\Asus\AppData\Roaming\Spotify\Apps\xpui\images
    if (url.pathname.startsWith('/xpui-images/')) {
      const fileName = path.basename(url.pathname);
      const target = path.join(SPOTIFY_IMAGES_DIR, fileName);
      return serveLocalFile(res, target);
    }

    // 3. Full-Length Song Audio Stream Endpoint (Resolves full song via yt-dlp & proxies with Range support)
    if (url.pathname === '/api/full-stream') {
      const title = url.searchParams.get('title') || '';
      const artist = url.searchParams.get('artist') || '';
      const fallback = url.searchParams.get('fallback') || '';
      if (!title && !fallback) {
        return sendJson(res, 400, { error: 'Missing track title' });
      }
      const resolvedUrl = await resolveFullSongStreamUrl(title, artist, fallback);
      if (!resolvedUrl) {
        return sendJson(res, 404, { error: 'Could not resolve audio stream' });
      }
      return proxyAudioStream(req, res, resolvedUrl);
    }

    // 4. Pre-warm upcoming queue tracks so next-track transitions are instant
    if (url.pathname === '/api/prewarm') {
      const title = url.searchParams.get('title') || '';
      const artist = url.searchParams.get('artist') || '';
      if (title) {
        resolveFullSongStreamUrl(title, artist).catch(() => {});
      }
      return sendJson(res, 200, { status: 'warming' });
    }

    // 5. Direct preview proxy fallback
    if (url.pathname === '/api/audio-proxy') {
      const targetUrl = url.searchParams.get('url');
      if (!targetUrl || !/^https:\/\/audio-ssl\.itunes\.apple\.com\//i.test(targetUrl)) {
        return sendJson(res, 400, { error: 'Invalid audio stream URL' });
      }
      return proxyAudioStream(req, res, targetUrl);
    }

    // 6. Bootstrap initial catalog of real artists, playlists, and full-length songs
    if (url.pathname === '/api/bootstrap') {
      if (!catalogReadyPromise) {
        catalogReadyPromise = buildInitialCatalog();
      }
      const data = await catalogReadyPromise;
      return sendJson(res, 200, data);
    }

    // 7. Live search endpoint for any real artist or full song worldwide
    if (url.pathname === '/api/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) {
        return sendJson(res, 200, { query: '', tracks: [], artists: [] });
      }
      const tracks = await searchItunesSongs(q, 24);
      // Pre-warm top search result in background
      if (tracks[0]) {
        resolveFullSongStreamUrl(tracks[0].title, tracks[0].artist).catch(() => {});
      }

      const artistMap = new Map();
      for (const t of tracks) {
        const key = t.artist.toLowerCase();
        if (!artistMap.has(key)) {
          const known = FEATURED_ARTISTS_META.find((a) => a.name.toLowerCase() === key);
          artistMap.set(key, {
            id: known ? known.id : t.artistId,
            name: t.artist,
            verified: true,
            monthlyListeners: known ? known.monthlyListeners : '18,450,200',
            dominantColor: known ? known.dominantColor : t.dominantColor,
            avatarUrl: t.coverUrl,
            bannerUrl: t.coverUrl,
            bio: known
              ? known.bio
              : `${t.artist} on Spotify. Stream full-length tracks, albums, and singles in high-efficiency AAC.`,
            topTracks: [t]
          });
        } else {
          artistMap.get(key).topTracks.push(t);
        }
      }
      return sendJson(res, 200, {
        query: q,
        tracks,
        artists: Array.from(artistMap.values()).slice(0, 8)
      });
    }

    // 8. Real Artist Profile lookup
    if (url.pathname === '/api/artist') {
      const id = (url.searchParams.get('id') || '').trim();
      const name = (url.searchParams.get('name') || '').trim();

      if (id && artistCache.has(id)) {
        return sendJson(res, 200, artistCache.get(id));
      }
      if (name && artistCache.has(name.toLowerCase())) {
        return sendJson(res, 200, artistCache.get(name.toLowerCase()));
      }

      const queryName = name || id.replace(/^artist-/, '').replace(/-/g, ' ');
      const songs = await searchItunesSongs(queryName, 15);
      const exactArtistName = songs[0]?.artist || queryName;
      const filtered = songs.filter(
        (s) => s.artist.toLowerCase() === exactArtistName.toLowerCase()
      );
      const topTracks = (filtered.length >= 3 ? filtered : songs).slice(0, 10);
      if (topTracks[0]) {
        resolveFullSongStreamUrl(topTracks[0].title, topTracks[0].artist).catch(() => {});
      }
      const artistObj = {
        id: id || `artist-${exactArtistName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name: exactArtistName,
        verified: true,
        monthlyListeners: '24,910,400',
        followers: '9,412,800',
        worldRank: 'Top Global Artist',
        dominantColor: topTracks[0]?.dominantColor || pickColor(exactArtistName),
        avatarUrl: topTracks[0]?.coverUrl || '',
        bannerUrl: topTracks[1]?.coverUrl || topTracks[0]?.coverUrl || '',
        bio: `${exactArtistName} is a verified recording artist on Spotify. Explore their biggest full-length hits, albums, and synced lyrics.`,
        topTracks
      };
      artistCache.set(artistObj.id, artistObj);
      artistCache.set(exactArtistName.toLowerCase(), artistObj);
      return sendJson(res, 200, artistObj);
    }

    // 9. Real time-synced full-song lyrics via LRCLIB
    if (url.pathname === '/api/lyrics') {
      const track = url.searchParams.get('track') || '';
      const artist = url.searchParams.get('artist') || '';
      const lyrics = await fetchLyricsForTrack(track, artist);
      return sendJson(res, 200, lyrics);
    }

    // 10. Static frontend files
    let relPath = url.pathname === '/' ? '/index.html' : url.pathname;
    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(PUBLIC_DIR, safePath);

    try {
      const stat = await fs.stat(filePath);
      if (stat.isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }
    } catch {
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    res.end(content);
  } catch (err) {
    sendJson(res, 500, { error: String(err?.message || err) });
  }
});

// Pre-warm catalog on startup
catalogReadyPromise = buildInitialCatalog().catch((err) => {
  console.error('Initial catalog warm-up error:', err);
  return null;
});

server.listen(PORT, () => {
  console.log(`Spotify Desktop (xpui Full-Length Songs Edition) running at http://localhost:${PORT}`);
});
