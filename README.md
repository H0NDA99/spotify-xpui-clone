# Spotify Desktop XPUI Reconstruction

Architectural reconstruction of the Spotify Desktop client (XPUI + CEF + Cosmos + PathFinder) informed by reverse-engineering analysis, backed by a custom Node.js ESM HTTP streaming server.

## Structure

- **`server.mjs`** — Zero-framework Node.js ESM HTTP server for metadata, asset resolution, and audio streaming
- **`public/`** — High-fidelity XPUI-inspired desktop interface (`index.html`, `styles.css`, `app.js`)

## Quick Start

```bash
node server.mjs
```

> **Note:** Optional external media resolver binaries (`yt-dlp.exe`) are excluded from version control. Place `yt-dlp.exe` inside `bin/` if using live stream resolution.
