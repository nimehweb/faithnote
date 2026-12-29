# Faith Note — web app (Phase 7: offline hardening, release)

React 19 + TypeScript + Vite front-end for Faith Note. Local-first: everything is written to
IndexedDB (Dexie) first and works offline; Supabase auth, sync, backups and account
deletion are wired in, and the Bible reader now reads from the self-hosted public-domain
Bible database (KJV, WEB, BSB, ASV, YLT) with full-Bible search and offline packs. AI
(Smart Notes listening, suggestions, Faith AI) runs through the deployed Cloudflare Worker
`faithnote-ai.nimehweb.workers.dev` (see `../worker`). Release steps:
`../../docs/04-release.md`; final report: `../../docs/05-final-report.md`.

## Run it

```bash
cd apps/web
npm install
npm run dev        # http://127.0.0.1:5173
```

```bash
npm run typecheck  # tsc -b
npm test           # vitest run (migration, backup, sync engine)
npm run build      # tsc -b && vite build  → dist/
npm run preview    # serve the production build
```

Public Supabase config defaults to the Faith Note project. Override per environment with
`VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` (see `.env.example`). Only the
publishable key ever goes in the browser; never a `service_role` or AI provider key.

## What works in this build

- **Shell:** Home, Notes, Bible, Prayer, More (bottom tabs on mobile, left rail on desktop
  ≥1024px), plus `/tasks` and Settings. Dark navy-and-gold default, proper light theme,
  installable PWA with offline shell (Workbox), `_headers` CSP for Supabase + blob workers.
- **Local database (`src/lib/db`):** Dexie database `faithnote` with `notes`, attachments
  (`note_attachments`), `verses`, `prayers`, `tasks`, `highlights`, `plans`, `activity`,
  future-phase `sermons`/`transcripts`/`ai_suggestions`, an `outbox`, per-table sync cursors
  and `settings`. Every write bumps the row, marks it dirty and coalesces one outbox entry.
  Zustand (`src/lib/store.ts`) is a hydrated cache over the repository.
- **Legacy migration:** on first boot, `fn` in localStorage (plus `fnbible` attachment blobs
  and old settings keys) is converted — including TipTap bodies from `<!--r2-->` / `<!--r-->`
  / plain-text / checklist / table formats, marks → highlights/activity/plans, and legacy
  attachment metadata. Older preview data (`faithnote-preview-v1`) is picked up when `fn`
  is absent, otherwise a fresh guest starts empty. Old localStorage keys and the `fnbible`
  IndexedDB are left untouched; only the `fn_migrated_v1` guard is written.
- **Auth:** email/password sign in, sign up (with confirmation notice and resend), password
  reset, and "Continue as guest" against Supabase Auth (PKCE, persisted session).
  Guest data is claimed on first sign-in; sign-out clears this device's account data and
  returns to a blank guest. Account deletion calls the `delete_my_account` RPC.
- **Sync engine (`src/lib/sync`):** serialized cycles, 2 s debounce after edits, online
  event, periodic catch-up, manual "Sync now". Pull-before-push with per-table keyset
  cursors (`updated_at`, `id`; raw server timestamp kept), pages of 500, explicit column
  lists and `.eq('user_id', uid)` on every query — never `select('*')`. Pushes run through
  the outbox with exponential backoff (2 s doubling, capped at 5 min) and keep failed items
  visible. Notes conflicts keep both versions (remote becomes the note, local becomes
  "Conflicted copy — date — title" with its attachments re-keyed and uploaded). Other tables
  are last-write-wins; newer tombstones win, newer local edits resurrect. Attachment bytes
  upload to the private `attachments` bucket before the note row. Guests never sync.
- **Sync status:** header icon + sheet showing status, last sync, last summary, pending,
  retrying and failed items with their errors and next retry time.
- **Notes parity:** TipTap editor with headings, lists, checklists, quotes, highlights,
  tables and links; autosave; categories; pin; scripture chips; search; trash with undo
  toast, restore, delete forever and empty trash; soft-deleted trashed notes are hidden from
  every list. Attachments: images (auto-shrunk to ≤1600px JPEG), files and drawings, 8 MB
  each / 12 per note, stored locally first, downloaded from Storage on a new device.
- **Backup:** Download JSON v2 (all data + base64 attachment bytes, safe settings only, no
  PIN/password/secrets) and Import, which accepts v2, legacy v1 exports and preview-format
  arrays and queues restored rows for sync. Reset local data clears the local DB and preview
  keys (old `fn*` keys stay so `fn` can be re-imported).
- **Bible (Phase 3):** reads from Supabase `bible_verses` — five public-domain
  translations (KJV, WEB, BSB, ASV, YLT), 66 books / 1,189 chapters. Search runs through
  the `search_bible` RPC (full-Bible, ranked) with a reference parser (`John 3:16` jumps
  straight there) and an offline fallback over downloaded books. Compare with a second
  translation, highlights (4 colours), verse notes, saved verses, copy, Ask Faith AI.
  Chapters read online are cached in Dexie; "Download for offline" stores all 66 books of
  the current translation (progress shown) and can be removed again. Opening a chapter
  records reading activity.
- **Reading plans (Phase 3):** create your own — whole Bible, New Testament, one book or
  a 7-day topic plan — with a start date and day count; chapters are spread evenly over
  the days (adaptive allocation, `lib/plans/allocate.ts`). Day rows show Today / missed /
  upcoming, topic plans keep their summary and action, progress is stored and synced, and
  plans can be deleted.
- **Growth centre (Phase 3):** scripture memory with a gentle spaced-repetition schedule
  (1, 3, 7, 14, 30, 60, 120 days; add today's verse or any saved verse, reveal, "Remembered"
  / "Still learning"), a daily meditation prompt that opens a reflection note, and a quiet
  "This week" summary from activity/notes/prayers — no streaks.
- **Smart Notes live listening (Phase 5):** real microphone capture in 12-second chunks
  (`lib/recorder.ts`, its own MediaRecorder per chunk, webm/opus with mp4/ogg fallback),
  sent to the Worker's `/v1/transcribe`; the live transcript appears with timestamps.
  Once ~450 characters of new transcript accumulate, `/v1/suggest` is called and the
  suggestions panel fills with cards — main teaching, key point, scripture (reference
  verified against `bible_verses`, with the real text or a clear "not found" state),
  explanation, prayer, action, meditation question, topic. Every card has **Add to note**,
  **Edit** (change the wording before adding), **Save for later** and **Reject**; nothing is
  ever inserted into the note automatically. Manual writing in the TipTap editor continues
  throughout. Pause / resume / stop controls, elapsed timer, and a live state banner.
  Offline → listening pauses with a notice and resumes when the connection returns; quota
  exhausted → listening stops with the friendly limit message (suggestions pause on their
  own while transcription continues); session expired → stops and asks to sign in; not
  signed in → clear sign-in prompt with manual writing unaffected. Transcript segments and
  suggestions (with status) are saved locally in `sermons` / `transcripts` /
  `ai_suggestions` and restored when the screen reopens; "New sermon note" starts a fresh
  one. Audio chunks are never stored.
- **Smart Notes explanations (Phase 6):** every suggestion card also has **Explain** and
  **Related** — Faith AI answers inline under the card (mode `sermon_point` / `related`,
  grounded in the suggestion's verified Scripture when it has one), with an "Open in Faith
  AI" link for the full conversation. Listening keeps running.
- **Faith AI (Phase 6):** wired to the Worker's `/v1/ask`. Eight study modes as chips
  (Explain, Related, Topic, From a note, Meditation, Prayer, Action, Continue) with starter
  cards; answers render as the main explanation plus only the sections that fit (verified
  Scripture quotes with a Verified / Not verified badge, Context, How it applies, For
  meditation, Prayer, Continue studying chips). Bible references in the question are
  detected client-side (`extractRef`) and sent as `ref` so the Worker grounds the answer in
  real Bible text. Deep links work from the Bible (`?mode=explain&ref=…`) and from note
  tabs. Each answer can be copied or saved as a note (category Bible Study). Typed error
  states: not signed in (banner + error card with Sign in), offline, quota with the reset
  message, invalid reference, AI unavailable; the top bar shows how many questions remain
  today.
- **Post-sermon note tabs (Phase 6):** when a note has a Smart Notes session, the note
  editor shows tabs — **My notes / Summary / Transcript / Teachings / Scriptures / Prayer /
  Action** (with counts). Summary shows the rolling AI summary, listening time, segment and
  suggestion counts, meditation questions and topics, plus "Ask Faith AI about this
  sermon". Transcript shows timestamped segments with Copy. The other tabs list the session
  suggestions with **Add to note** (inserts into the note even from another tab), **Ask
  Faith AI**, **Open** (Bible), and for prayer/action **Add to prayer journal** / **Add to
  tasks**. An export sheet offers Copy as text, Download .txt and Share (Web Share API) with
  notes, summary, transcript and grouped suggestions — audio is never included.
- **AI client (`lib/ai.ts`):** talks to the Cloudflare Worker with the Supabase access
  token (`VITE_AI_WORKER_URL`, default `https://faithnote-ai.nimehweb.workers.dev`), with
  typed errors (`sign_in_required`, `offline`, `quota_exceeded`, `rate_limited`, `timeout`,
  …). CSP in `index.html` / `public/_headers` allows the Worker origin.
- **Offline & PWA (Phase 7):**
  - Service worker (prompt mode): a new deploy shows "A new version of Faith Note is ready →
    Reload" instead of swapping files under an open editor; first install shows "Faith Note
    is ready to work offline". 32 precache entries.
  - `OfflineBanner` (`components/OfflineBanner.tsx`, `lib/useOnline.ts`) appears in the main
    shell and the workspace layouts whenever the browser is offline.
  - Bible reads offline-first: `loadChapter` / `searchBible` skip the network when
    `navigator.onLine === false` and time out after 8 s, so the cached chapter, offline pack
    or bundled sample (Proverbs 4 KJV) shows immediately instead of hanging.
  - Settings → **Storage on this device** shows usage/quota (`lib/storage.ts`).
  - Auth hardening: a deliberate Sign out / Delete account clears this device (privacy); an
    involuntary sign-out (expired/revoked session) keeps local notes and tells the user to
    sign in again; signing in with a different account clears the previous account's rows
    and display name.
  - `../../netlify.toml` sets the base/build/publish for Netlify; `_headers` keeps CSP and
    `Permissions-Policy: microphone=(self)`; `_redirects` gives the SPA fallback.
  - `../../vercel.json` and `vercel.json` (this folder) carry the same headers plus the SPA
    rewrite for Vercel, so the repo deploys as-is with Root Directory `./` or `apps/web`.
- **Privacy:** rewritten for the real architecture — what is stored, the Cloudflare Workers
  AI processing (chunked audio not stored, zero retention for the models used, transcript
  slices, usage metadata and hashed IP), sub-processors, deletion, AI accuracy framing,
  sign-out behaviour.
- **Prayer journal, reading plans, Growth centre, Tasks, Settings, Welcome, Privacy.**
- **Tests (`npm test`):** Vitest + jsdom + fake-indexeddb — **119 tests**: legacy/preview
  migration and untouched old data, backup v2/v1 round-trips and secret stripping, the sync
  engine with an in-memory backend (push/pull, conflicts + attachment copies, LWW,
  tombstones/resurrection, retry/backoff, coalescing, cursor paging/ties, guest claim,
  mid-flight edits, outbox cleanup, Supabase adapter guards), Bible data layer (network →
  cache → offline pack → bundled sample fallbacks, search RPC + offline search), plan
  allocation and schedule helpers, memory scheduling, the AI client (auth/offline guards,
  transcribe/suggest/ask/usage request shapes, 429 quota and 401 mapping), the chunk
  recorder (chunk cadence, pause/resume, permission errors, mime selection), the live
  session controller (transcript pipeline, suggestion buffering + dedupe, quota/offline/
  sign-in handling, pause/tick/status updates) and Faith AI helpers (reference extraction,
  suggestion HTML, session grouping, plain-text export, answer-to-note conversion), storage
  formatting/estimate helpers, and Bible offline skip + network-timeout fallback.

## What is simulated or placeholder

- Smart Notes: the optional "save the audio recording" mode (Record & Listen, playback,
  upload an existing file) is not built yet — default listening never stores audio, and the
  transcript timestamps are not linked to audio.
- Real-device testing (iPhone Safari, Android Chrome, installed PWA) and the production
  Netlify deploy / Supabase Auth settings are listed in `../../docs/05-final-report.md` §6.
- `sermons` / `transcripts` / `ai_suggestions` are saved locally but not yet in the sync
  adapters, so they stay on this device until a later phase.
- Faith AI answers are non-streaming (the Worker returns the full JSON answer at once) and
  conversations are not saved — use "Save as note" to keep an answer.
- Bible data: five public-domain translations are seeded in Supabase and used by the app;
  five chapters remain bundled in `bible-sample.json` as a first-launch offline fallback.
  No copyrighted translations (NIV, ESV, NKJV, AMP) are included.
- Server SQL, RLS and pgTAP tests live in `../../supabase`; migrations 0001–0007 are
  applied to the dev project `iqktavpbqrvfunciqqbb` and the pgTAP suites pass 141/141.
  See `../../supabase/README.md`.

## Structure

```
src/
  App.tsx              routes, lazy screens, SyncLifecycle
  main.tsx             fonts, CSS, PWA registration, bootApp().then(initAuth)
  components/          Shell, Editor (TipTap), DrawingCanvas, AttachmentGallery, Toast,
                       Sheet, Select, PageHeader, SyncStatusSheet, OfflineBanner, …
  screens/             Home, Notes, NoteEditor, SmartNotes, Bible, SavedVerses, Prayer,
                       More, Tasks, FaithAI, Plans, Growth, Settings, Welcome, Privacy
  lib/
    db/                types, db (Dexie), mappers, repository (+outbox), migrate, backup, tests
    sync/              backend, adapters, supabase-backend, engine, service, lifecycle, tests
    supabase/          browser client (publishable key only)
    auth.ts, store.ts, attachments.ts, books.ts, bible.ts, dates.ts, seed.ts, types.ts
    ai.ts (Worker client), recorder.ts (chunked mic capture), live-notes.ts (session pipeline),
    faith-ai.ts (modes, suggestion HTML, grouping, export, answer→note),
    storage.ts (usage/quota helpers), useOnline.ts (connectivity hook)
  styles/              tokens.css, base.css, components.css, screens.css
  test/                vitest setup (fake-indexeddb, Node Blob)
```

Design system: `../../DESIGN.md`. Product truth: `../../PRODUCT.md`. Plan, audit and
architecture: `../../docs/`.
