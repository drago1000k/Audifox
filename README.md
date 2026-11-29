# Audifox

Audifox is a Vietnamese web-novel audio reader built with Next.js. Paste a chapter URL (or send a logged-in chapter with the 1-Click Bookmarklet) and Audifox cleans the content and reads it aloud with natural Microsoft Edge neural voices, highlighting the active paragraph and spoken phrases as it goes.

## Features

- **Read aloud** with Vietnamese neural voices (`vi-VN-HoaiMyNeural`, `vi-VN-NamMinhNeural`), adjustable speed and pitch
- **Chapter fetching** from supported sources (`tieuthuyetmang.com`, `lanagarden.com` via 1-Click Bookmarklet) with next/previous chapter navigation and auto-next
- **Paragraph & live phrase highlighting** locked to actual audio playback (`audio.currentTime / audio.duration`), with smooth auto-scroll, click-to-read-from-here, and a **`Lên đầu trang`** button inside the bottom player bar
- **Clickable brand header** (`/logo.png` + `Audifox`) to stop playback and reset cleanly to the home screen
- **Reader sidebar & Bookshelf (`Tủ truyện`)**:
  - Chapter / sub-chapter index and reading history in the reader sidebar
  - Responsive book grid (`Tủ truyện`) with status badges (`Đang đọc` / `Đã lưu`), progress bars, 40px `Đọc` buttons, three-dot menu with delete confirmation, and account sync status
- **1-click bookmarklet & cross-tab reader bridge** (`PC` & mobile):
  - Extracts logged-in chapters (including `lanagarden.com/reader/*`) with `<Novel Title> - <Chương X + Tên chương>` title formatting and syncs them into Audifox via `BroadcastChannel`, `window.postMessage`, and clipboard fallback
  - Floating control bar on the source page with an **`Auto Next: ON / OFF`** toggle, manual **`Chương tiếp ▶`** button, and live sync status
  - Strict forward chapter progression (`Chương N + 1` in the chapter list or `"Sau"` / `"Chương sau"` button)
  - Automatic click-through for intermediate `"Quảng cáo"` / `"Tiếp tục đọc"` interstitials before syncing fresh chapter text
- **Number pronunciation mode (`Đọc số`)**: switch between **Từng số**, **Triệu - Tỷ** (Vietnamese scale), and **Vạn - Ức** (4-digit Hán-Việt scale) using `BigInt` for plain and thousand-separated numbers (`150.000`, `1,500,000`), with a live preview, chapter-number preservation (`Chương 1171`), and immediate mid-chapter re-synthesis
- **Pronunciation dictionary** to fix how specific words are spoken
- **Text cleanup**: watermark / URL / login-promo / divider removal, Vietnamese diacritic normalization, custom blacklist
- **Bug report & feedback modal (`Báo cáo / Góp ý`)**: send bug reports or suggestions with optional current chapter context via `POST /api/feedback`
- **Sleep timer**, keyboard shortcuts (`Space`, `←`, `→`, `Shift + ←/→`), Media Session controls
- **MP3 export** of the current chapter
- **Themes**: dark, sepia, light; adjustable font and size
- **Sync**: Firebase Auth + Firestore bookshelf, with IndexedDB local cache

## Tech stack

- [Next.js](https://nextjs.org/) (App Router) + React + TypeScript
- Tailwind CSS v4
- [`msedge-tts`](https://www.npmjs.com/package/msedge-tts) for speech synthesis (`/api/tts`)
- [`cheerio`](https://cheerio.js.org/) for chapter scraping (`/api/scrape`)
- Firebase (Auth + Firestore), IndexedDB
- `jszip` for EPUB parsing, `lucide-react` icons

## Project structure

```
app/
  page.tsx              Main reader UI and playback logic
  layout.tsx            Root layout
  globals.css           Global styles
  api/tts/route.ts      POST text -> audio/mpeg (Edge TTS)
  api/scrape/route.ts   POST url -> cleaned chapter content
  api/feedback/route.ts POST feedback -> Resend email delivery
components/             Modals (Auth, Bookmarklet, Bookshelf, Feedback, Pronunciation) and ReaderSidebar
lib/
  textUtils.ts          Text sanitizing, BigInt number formatting, paragraph/chunk splitting, TTS helpers
  db.ts                 IndexedDB helpers
  firebase.ts           Firebase setup
public/logo.png         App logo
.env.example            Environment variable template for feedback email
firestore.rules         Firestore security rules
vercel.json             Vercel function limits
```

## Getting started

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

### Build for production

```bash
npm run build
npm start
```

## API

### `POST /api/tts`

```json
{ "text": "Xin chào", "voice": "vi-VN-HoaiMyNeural", "rate": "+0%", "pitch": "+0Hz" }
```

Returns `audio/mpeg`. `GET /api/tts` returns a health check and the available voices.

### `POST /api/scrape`

```json
{ "url": "https://tieuthuyetmang.com/..." }
```

Returns `{ title, content, nextUrl, prevUrl, sourceDomain }`, or a locked flag when the chapter requires login.

### `POST /api/feedback`

```json
{ "type": "bug", "message": "...", "contactEmail": "user@example.com", "context": { "title": "...", "url": "..." } }
```

Sends bug reports or suggestions to `FEEDBACK_TO_EMAIL` using `RESEND_API_KEY` (see `.env.example`).

## Deployment

The app is set up for [Vercel](https://vercel.com/). `vercel.json` raises the function duration for `/api/tts` (25s) and `/api/scrape` (30s). Deploy Firestore rules from `firestore.rules` to your Firebase project.

## Notes

- Edge TTS is an unofficial endpoint; availability and rate limits may vary.
- Only scrape content you are allowed to access.
