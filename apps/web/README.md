# Faith Note — web app (Phase 3: Bible database, search, offline packs, plans, growth)

React 19 + TypeScript + Vite front-end for Faith Note. Local-first: everything is written to
IndexedDB (Dexie) first and works offline; Supabase auth, sync, backups and account
deletion are wired in, and the Bible reader now reads from the self-hosted public-domain
Bible database (KJV, WEB, BSB, ASV, YLT) with full-Bible search and offline packs. The
Cloudflare Worker AI backend lands in Phase 5 (see `../../docs/03-roadmap.md`).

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
- **Prayer journal, reading plans, Growth centre, Tasks, Smart Notes (design preview), Faith
  AI (preview answers with bundled-text citations), Settings, Welcome, Privacy, Install.**
- **Tests (`npm test`):** Vitest + jsdom + fake-indexeddb — **64 tests**: legacy/preview
  migration and untouched old data, backup v2/v1 round-trips and secret stripping, the sync
  engine with an in-memory backend (push/pull, conflicts + attachment copies, LWW,
  tombstones/resurrection, retry/backoff, coalescing, cursor paging/ties, guest claim,
  mid-flight edits, outbox cleanup, Supabase adapter guards), Bible data layer (network →
  cache → offline pack → bundled sample fallbacks, search RPC + offline search), plan
  allocation and schedule helpers, and memory scheduling.

## What is simulated or placeholder

- Smart Notes listening/transcript/suggestions: simulated, labelled in the UI.
- Faith AI: deterministic preview answers for sample questions; any other question says the
  Worker is not connected.
- Bible data: five public-domain translations are seeded in Supabase and used by the app;
  five chapters remain bundled in `bible-sample.json` as a first-launch offline fallback.
  No copyrighted translations (NIV, ESV, NKJV, AMP) are included.
- Reading plans are seeded (Romans in 16 days, Faith 7 days); plan creation is Phase 3.
- Server SQL, RLS and pgTAP tests live in `../../supabase`; migrations 0001–0003 are
  applied to the dev project `iqktavpbqrvfunciqqbb` and the pgTAP suite passes 88/88.
  See `../../supabase/README.md`.

## Structure

```
src/
  App.tsx              routes, lazy screens, SyncLifecycle
  main.tsx             fonts, CSS, PWA registration, bootApp().then(initAuth)
  components/          Shell, Editor (TipTap), DrawingCanvas, AttachmentGallery, Toast,
                       Sheet, Select, PageHeader, SyncStatusSheet, OfflineBanner, …
  screens/             Home, Notes, NoteEditor, SmartNotes, Bible, SavedVerses, Prayer,
                       More, Tasks, FaithAI, Plans, Growth, Settings, Welcome, Privacy, Install
  lib/
    db/                types, db (Dexie), mappers, repository (+outbox), migrate, backup, tests
    sync/              backend, adapters, supabase-backend, engine, service, lifecycle, tests
    supabase/          browser client (publishable key only)
    auth.ts, store.ts, attachments.ts, books.ts, bible.ts, dates.ts, seed.ts, types.ts
  styles/              tokens.css, base.css, components.css, screens.css
  test/                vitest setup (fake-indexeddb, Node Blob)
```

Design system: `../../DESIGN.md`. Product truth: `../../PRODUCT.md`. Plan, audit and
architecture: `../../docs/`.
