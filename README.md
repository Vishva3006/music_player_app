# Lumina — Black & Gold Offline Music Player

A premium classic **black-and-gold** music player built as a zero-dependency Progressive Web App (PWA) for both **PC and mobile**. It plays offline songs and MP3 files directly on your device with real-time **Bass Boost**, **Vibing Sound Controls**, and a **7-Band Graphic Equalizer**.

## Features

- **Offline MP3 & Audio Playback**
  - Supports `.mp3`, `.wav`, `.flac`, `.m4a`, `.aac`, `.ogg`, `.opus`, and `.webm`.
  - Import individual songs, entire folders (PC), or drag-and-drop files anywhere.
  - Songs, playlists, favorites, and ID3 cover art are stored locally in **IndexedDB** so they remain available offline.
  - Includes 3 built-in synthesized studio demo tracks so you can test playback, bass, and vibe controls immediately.
- **Bass & Vibing Sound Studio (Web Audio API)**
  - **Bass Punch (80 Hz)** & **Sub-Bass Warmth (48 Hz)** with automatic headroom compensation to prevent clipping.
  - **Treble Gold Shine (10 kHz)** for crisp high-end sheen.
  - **Vibing Sound Control** combining a warm hall convolution reverb with stereo echo groove and dynamic compression.
  - **Playback Tempo / Pitch Vibe** (`0.75×` to `1.35×`).
  - **7-Band Graphic EQ** (`60Hz`, `170Hz`, `310Hz`, `600Hz`, `1kHz`, `3kHz`, `12kHz`).
  - Instant presets: *Flat*, *Bass King*, *Velvet Vibe*, *Gold Hall*, *Late Night*, *Vocal Shine*, and *Club Pulse*.
- **Classic Black & Gold UI/UX**
  - Obsidian velvet backdrop with metallic gold sheen, classic serif headings, spinning vinyl turntable & tonearm animation.
  - Live **Gold Spectrum Visualizer** (*Bars*, *Wave*, and *Aura* modes) reactive to bass energy.
  - Responsive layout: full sidebar desktop layout on PC and bottom-navigation touch layout on mobile.
  - Lock-screen / headset media controls via the Media Session API, plus Sleep Timer and Playlists.

## How to Run (PC & Mobile)

### On PC
Serve the folder over localhost (so the Service Worker and offline PWA install work properly):

```powershell
python -m http.server 8080
```

Then open `http://localhost:8080` in Chrome, Edge, or Firefox. Click **Install App on Device** (or the browser's install icon) to install it as a standalone desktop app.

### On Mobile (Android / iPhone)
1. Start the server on your PC on the same Wi-Fi network:
   ```powershell
   python -m http.server 8080 --bind 0.0.0.0
   ```
2. Open `http://<YOUR-PC-IP>:8080` in your mobile browser (or host the folder on any HTTPS static host like GitHub Pages / Netlify / Cloudflare Pages).
3. Tap **Add to Home Screen** / **Install App** so Lumina opens full-screen and runs offline.
4. Tap **+** in the top bar (or open **Library → Add Audio**) to pick MP3 songs from your phone's storage.

## PC Keyboard Shortcuts
- `Space` — Play / Pause
- `←` / `→` — Seek backward / forward 5 seconds
- `B` — Toggle Bass Boost
- `V` — Toggle Vibing Mode
