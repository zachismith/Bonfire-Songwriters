# 🔥 Bonfire Songwriters

A songwriting workspace for chord charts, lyrics, voice memos and recordings. You write the chart once and transpose it to any key on the fly.

It's a static web app: plain HTML, CSS and JavaScript modules with no build step. It's hosted on GitHub Pages and works offline once loaded. It's built so it can later be wrapped as a desktop app (Tauri/Electron) and a phone app (Capacitor).

## Features

- **Home page**: your most recent projects, search, and quick actions: *New project*, *Quick voice memo* and *Upload files*. Each card has *Continue*, *Chart* and *Upload* buttons.
- **Chord charts**: a side-by-side editor with a live preview.
  - Put chords inline before the syllable: `[G]Amazing [C]grace`.
  - Sections: `# Verse 1`, `[Chorus]`, `Bridge:` or ChordPro `{soc}` / `{c: Chorus}`.
  - If you paste a chart that has **chords on their own line above the lyrics**, the app converts it for you.
  - ChordPro tags such as `{title:}`, `{key:}` and `{comment:}` work, and so do `.cho`/`.chordpro`/`.txt` uploads.
- **Chart viewer and transposing**: step through keys with −/+ (or the ↑/↓ keys), or pick a key. You also get sharp/flat spelling (auto, sharps or flats) and Nashville numbers (1‑4‑5). Other options are lyrics only, two columns, text size, capo shapes and print. *Save in this key* rewrites the chart in the new key.
- **Voice memos**: record in the browser for up to **5 minutes**. There's pause/resume, a flame that reacts to your input level, and an automatic stop and save at 5:00. You can rename, play, download and delete memos.
- **Files**: upload demos, recordings, PDFs, images or chart files by dropping them in or picking them. Audio and video play inline. A text or ChordPro file can become the song's chart in one click.
- **Lyrics & notes**: a scratch pad for drafts and the story behind the song.
- **Light ("Daybreak") and dark ("Campfire night") themes**. By default the app follows your device setting, and the header button switches theme.
- **Backups**: export a single project or all of them to a `.json` file that includes the audio, and import it on any device.

## Where recordings are stored

Right now everything (songs, memos and files) is stored in **IndexedDB inside your browser**, on your device. This means:

- ✅ It's free and private, it works offline, and it needs no account or server.
- ⚠️ The data is tied to one browser on one device. Clearing site data deletes it, and there's no sync between your phone and computer yet. The app asks the browser for *persistent storage* so it won't be cleaned up automatically. Use **Settings → Export all projects** for backups.

A 5‑minute memo is about 2–5 MB (Opus/AAC), so a browser has plenty of room for hundreds of them.

### Options for cloud storage and sync (next step)

| Option | Good for | Free tier (approx.) | Notes |
| --- | --- | --- | --- |
| **Supabase** (Postgres + Storage + Auth) | Recommended. Sync across web, desktop and phone; sharing with co-writers later | 1 GB file storage, 500 MB DB | Open source; row-level security keeps each user's songs private |
| **Firebase** (Firestore + Cloud Storage + Auth) | Strong mobile SDKs, offline sync built in | ~5 GB no-cost usage, but Storage requires the pay-as-you-go Blaze plan | Google ecosystem; mature offline support |
| **Cloudflare R2** + a small Worker API | Cheapest at scale; no egress fees | 10 GB storage | More DIY: you build auth and the API |
| **User's own Google Drive / Dropbox** | No backend cost; users own their files | User's own quota | OAuth setup; slower; awkward for sharing |

The storage layer is isolated in `js/db.js`, so adding a sync backend means swapping or extending that one module.

## Running locally

```bash
npm start        # serves the folder at http://localhost:8080
npm test         # runs the chord/transposition unit tests
```

Recording needs a secure context, which means `https://` or `http://localhost`.

## Deploying to GitHub Pages

`.github/workflows/pages.yml` runs the tests and publishes the site on every push to `main`. To turn it on once, go to **Settings → Pages → Build and deployment → Source: GitHub Actions**.

> **Note:** GitHub Pages on a **private** repository requires a paid plan such as GitHub Pro. On the Free plan, either make the repository public or host the static files on Netlify, Vercel or Cloudflare Pages, which support private repos for free.

## Project layout

```
index.html            App shell, icon set, dialogs
css/styles.css        Bonfire theme (light + dark), layout, print styles
js/app.js             Router and views (home, project tabs, chart viewer, settings)
js/chords.js          Chord parsing, chart parsing, transposition, Nashville numbers
js/db.js              IndexedDB storage, backup export/import
js/recorder.js        5-minute voice memo recorder (MediaRecorder)
sw.js                 Offline cache
tests/                Node unit tests for the chord engine
```
