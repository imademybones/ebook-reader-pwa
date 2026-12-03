# Reader

A simple offline-first EPUB reader PWA, built for the Pixel Tablet.

## What's here

- `public/` — the whole app (static files only, no build step)
  - `index.html`, `css/styles.css`, `js/app.js`, `js/db.js`
  - `vendor/` — epub.js + JSZip, vendored locally so the app works offline
  - `manifest.json`, `sw.js` — PWA install + offline app-shell caching
  - `icons/` — placeholder app icons (swap these for your own anytime)

Books you add are stored entirely on-device in IndexedDB — one record per book
(file + cover + metadata) and one progress record per book (CFI location,
% complete), keyed by a hash of the file. Nothing leaves the device yet.

## Run it locally

```bash
cd public && python3 -m http.server 8099
```

Then open `http://localhost:8099` in a browser.

## Get it on the tablet

A PWA needs HTTPS to be installable ("Add to Home Screen"). Easiest options,
roughly in order of effort:

1. **GitHub Pages** — push this repo, enable Pages on the `public/` folder.
2. **Netlify / Vercel** — drag-and-drop the `public/` folder, or connect the repo.
3. **Local network** — run a local HTTPS server (e.g. `npx local-ssl-proxy` in
   front of the `http.server` above) and open it from the tablet's browser
   while on the same Wi-Fi.

Once it's served over HTTPS, open it in Chrome on the Pixel Tablet and use
"Add to Home Screen" — it'll launch standalone, no browser chrome, and keep
working offline after the first load (books already on the device stay
available; the app shell is cached by the service worker).

## Known limits (by design, for now)

- Single device only — no sync yet. The `books` / `progress` IndexedDB
  stores are kept separate and keyed by file hash on purpose, so a future
  sync layer (Drive, Supabase, a small self-hosted server, etc.) can mirror
  just those two stores without touching the reader code.
- EPUB only (no MOBI/PDF).
