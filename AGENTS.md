<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Audifox Project Rules & TTS Stability Guardrails

When planning, debugging, or modifying code in **Audifox**, follow the installed skills in `.agents/skills/` (including `using-superpowers` and `systematic-debugging`) and strictly obey these non-negotiable invariants:

### 1. Decouple UI Changes From TTS Playback Logic

- **Never rewrite or refactor `<audio>` lifecycle, queue progression, `sessionId`, or `/api/tts` request logic** when making UI, styling, layout, counter, or text-normalization updates unless explicitly requested.
- Reference commit `18f2245` (`Fix some bug`) as the baseline for clean, low-overhead audio queue behavior.

### 2. Core TTS & Playback Invariants (Do Not Break)

- **Vietnamese Voices Only:** Use `msedge-tts` (`HoaiMy` / `NamMinh`). Never fall back to English voices (`en-US-*`) or browser `speechSynthesis` when `/api/tts` is slow or fails.
- **Sentence Chunking:** Split sentences strictly on single periods (`.`) while ignoring ellipses (`...`) and commas (`,`).
- **Exact Pause / Resume Position:** Pausing and resuming must restore and continue from the exact active `chunkIndex` without restarting the segment or jumping ahead.
- **No Silent Auto-Skip & No Infinite Retry Loops:** Never skip an unplayed chunk just because synthesis is taking a long time, and never trigger unbounded/overlapping retry timers. Always cancel stale timers and invalidate old `sessionId` tokens on pause, seek, dictionary change, or chapter change.
- **No Red Error Banners on Slow Loads:** Never surface red TTS error banners or blocking alert boxes on transient `/api/tts` `500` (`no turn.end received`) or slow responses; handle transient failures quietly in the background so continuous listening stays uninterrupted.
- **Sequential Pacing:** Avoid parallel `/api/tts` request bursts that trigger Microsoft Edge TTS throttling.

### 3. Preserved App Features & Cross-Device Compatibility

- Preserve the **Cozy Dark + Amber** theme, amber `fox` wordmark, floating sync pill (`Auto Next: ON/OFF` & `Chương tiếp ▶`), `Tùy chỉnh đọc` popup, degree/percentage reading (`°C`, `%`), custom pronunciation dictionary overrides (with audio cache invalidation on edit), pause modes (`Liên tục` / ngắt nghỉ), Bookmarklet ingestion (`lanagarden.com` / tiểu thuyết mạng), and ALoS bookshelf sync.
- Every UI and player change must work cleanly on both **desktop browsers** and **vertical mobile screens (iPhone Safari)** without overlapping controls or breaking mobile audio playback.

### 4. Verification Before Finishing

- Run `npm run build` and verify zero TypeScript or build errors before concluding any task.
