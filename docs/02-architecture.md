# Faith Note — Target Architecture

Constraints that shape every choice below:

- **Keep Supabase and Netlify.** The brief says so, and there is no technical reason to move.
- **Local-first.** Writing must never depend on the network or on AI. The phone is the
  source of truth until sync succeeds.
- **Mobile-first, low-data, flaky network.** Most users are on Android in Nigeria; every
  sync and download must be incremental and resumable.
- **Free/cheap to run** while proving the idea, with a clear path to a $5–10/month bill.
- **The AI is a helper, not the product.** No AI failure may block notes, Bible or prayer.

## 1. Decision summary

| Layer | Choice | Why | Alternative considered |
|---|---|---|---|
| Frontend | **React 19 + TypeScript + Vite** | Your strongest stack; component model fits dedicated screens; Vite build removes inline scripts so CSP can drop `'unsafe-inline'`. | Patch the existing single file. Rejected: 13 patch layers, 40+ redefined functions, no tests — every new feature would cost more than a clean port. |
| Routing | **React Router v7 (data mode)** | 5-tab shell + nested screens, hash or history with Netlify `_redirects` fallback. | TanStack Router (more types, more setup). |
| Server state | **TanStack Query** | Caching, retries, mutations, offline awareness for anything that is not local-first. | SWR. |
| UI state | **Zustand** (2–3 small stores) | No boilerplate; session/UI/player state only. | Redux Toolkit (overkill). |
| Styling | **Tailwind CSS v4 + CSS variables for the navy/gold tokens** | Fast, consistent, dark mode via class; design tokens in one file. | CSS modules / vanilla CSS. |
| Editor | **TipTap (ProseMirror)** with StarterKit, TaskList, Table, Image, Highlight | Real schema-based editor, reliable on iOS, replaces `execCommand`; sanitisation is the schema, not a regex. | Lexical (lighter, less mature tables); Markdown textarea (most robust but loses drawings/rich blocks). |
| Local DB | **Dexie (IndexedDB)** | Structured tables, indexes, transactions, migrations; replaces the `fn` blob and the `fnbible` ad-hoc stores. | localStorage only (5 MB cap, synchronous). |
| Sync | **Custom outbox + cursor pull engine** (details §5) | Fixes full-table `select('*')`, 1,000-row cap, no retry, LWW-without-metadata. | PowerSync / ElectricSQL (good, but adds a paid service and a Postgres logical-replication setup). |
| Auth / DB / Storage | **Supabase (kept)** — Postgres + RLS + Storage + Auth | Existing data, existing accounts, existing RPC. | Firebase (migration, no reason). |
| AI gateway | **Cloudflare Worker (TypeScript, Hono)** + **Workers AI** | Keys stay server-side; JWT verification, quotas, rate limits, Bible reference checking in one place. | Supabase Edge Functions (Deno; works, but Workers AI is on Cloudflare and free tier is there). |
| Speech-to-text | **`@cf/openai/whisper-large-v3-turbo`** | Available, 46.63 neurons/audio-min ≈ $0.0005/min. | Deepgram Nova-3 (better diarisation, 10× price). |
| Sermon analysis LLM | **`@cf/qwen/qwen3-30b-a3b-fp8`** (first choice), fallback `@cf/meta/llama-3.1-8b-instruct-fp8-fast` | Same price as the brief's Llama 3.2 3B (4,625 in / 30,475 out neurons per M) but much stronger at structured extraction. **`@cf/meta/llama-3.2-3b-instruct` is now deprecated/removed from the Workers AI catalogue — the brief's candidate is no longer available.** | Llama 3.3 70B / DeepSeek V4.1 Flash for Faith AI answers (better quality, 4–10× cost; DeepSeek needs the paid plan). |
| Faith AI (explanations) | **`@cf/meta/llama-3.3-70b-instruct-fp8-fast`** with retrieval, streaming | Better biblical reasoning and fewer invented quotes; still cheap per question (~$0.002). | DeepSeek V4.1 Flash (cheaper per answer, paid plan only). |
| Bible text | **Own Postgres tables** (`bible_translations`, `bible_verses`) seeded from public-domain texts: KJV, WEB, BSB, ASV, YLT | One API for reading, search, cross-refs, offline packs and **AI reference verification**. No third-party SLA. | Keep bible-api.com + bolls.life (free, no SLA, no verification source for AI). |
| PWA | **vite-plugin-pwa (Workbox)** | Precached shell, versioned caches, update prompt, runtime caching rules per origin. | Hand-written `sw.js` (what exists; network-first + unbounded cache). |
| Testing | **Vitest + RTL**, **Playwright** (offline + PWA), **Supabase CLI local + pgTAP** for RLS | The risky parts are sync, migration, RLS and offline. Those get automated tests. | Manual only. |
| Repo | **pnpm workspaces monorepo**: `apps/web`, `workers/ai`, `supabase/`, `packages/shared`, `docs/` | Shared zod schemas and generated DB types between web and worker. | Two separate repos. |

## 2. System diagram

See `../architecture.html` (open in a browser). In text:

```
[Phone / desktop browser — installed PWA, served by Netlify CDN]
  React + TS UI  →  TipTap editor, Bible reader, Prayer, Smart Notes, More
  Dexie (IndexedDB): notes, verses, prayers, tasks, highlights, plans,
                     transcripts, ai_suggestions, outbox, settings, bible packs
  Sync engine (outbox push / cursor pull)   Service Worker (Workbox)
        │                                          │
        │ HTTPS (JWT)                              │ precache shell + bible packs
        ▼                                          ▼
[Supabase]                                   [Netlify CDN]
  Auth (JWT, JWKS)                             static build, _headers, _redirects
  Postgres + RLS: profiles, notes, verses,
    prayers, tasks, marks, contact_requests,
    referrals, sermons, transcripts, ai_usage,
    bible_translations, bible_verses
  Storage: attachments (private), sermon-audio (private, opt-in)
        ▲
        │ service role (worker only)
[Cloudflare Worker — ai.faithnote…]
  POST /v1/transcribe          → Workers AI Whisper large-v3-turbo
  POST /v1/notes/analyze       → Qwen3-30B-A3B → strict JSON suggestions
  POST /v1/faith-ai/chat (SSE) → Llama 3.3 70B + retrieved Scripture
  GET  /v1/usage               → quota status
  Middleware: verify Supabase JWT, per-user + per-IP rate limit,
              daily quota (Durable Object), zod validation, usage logging
  Bible reference verifier: every reference the model returns is looked up in
  bible_verses; unmatched references are returned as "unverified" and never
  shown as Scripture text.
```

## 3. Frontend structure

```
apps/web/src/
  app/            router, providers, shell (bottom nav: Home, Notes, Bible, Prayer, More)
  features/
    auth/         session, sign-in/up, reset, guest mode
    notes/        list, editor (TipTap), note metadata, search, trash
    smart-notes/  mic controller, live transcript, suggestion panel, recorder
    bible/        reader, search, highlights, verse notes, compare, offline packs
    prayer/       journal, prayer points, answered prayers
    growth/       reading plans, meditation, memorisation
    faith-ai/     chat sheet, passage actions, citation rendering
    settings/     account, theme, app lock, data export, delete account
  lib/
    db/           Dexie schema + migrations
    sync/         outbox, puller, conflict rules
    supabase/     client, typed queries
    ai/           worker client (fetch + SSE), offline state
    bible/        reference parser, book/chapter metadata
  components/     design system primitives (Button, Sheet, Card, Tabs, Toast)
  styles/         tokens.css (navy/gold, light/dark), tailwind entry
```

Rules that prevent the old mess from returning:

- One component per screen; no function patching, no string-built HTML, no inline
  `onclick`. Event handlers are React props; user content renders through React (escaped
  by default) or through the editor schema.
- Every screen has three explicit states: loading, empty, error — and offline is a state,
  not an exception.
- `draw()` disappears. State changes update the smallest component that depends on them.
- Design tokens in `tokens.css` (`--navy-900`, `--gold-500`, surfaces, text, borders);
  Tailwind maps to them; dark mode is the default-approved navy/gold and light mode is a
  proper light variant (not a colour inversion of green).

## 4. Local data model (Dexie)

Every synced table carries: `id` (uuid v7 string, client-generated), `user_id`,
`created_at`, `updated_at` (client ms), `deleted_at` (null or ms), `dirty` (0/1 local
flag, not synced).

| Table | Key fields |
|---|---|
| `notes` | title, church, preacher, note_date, category (`sermon`/`study`/`meditation`/`teaching`/`conference`/`general`), scriptures, body (TipTap JSON or HTML), plain_text (for search), pinned, mode, meta (font, size) |
| `note_attachments` | note_id, name, type, size, blob (local), storage_path, uploaded |
| `verses` | ref, book, chapter, verse_start, verse_end, translation, text |
| `highlights` | translation, book, chapter, verse, color, note |
| `prayers` | topic, category, status (`ongoing`/`answered`/`archived`), answered_at, scripture_refs, reflections |
| `tasks` | title, done, due, timer_mins |
| `plans` | type (`topic`/`reading`), scope, days, start, done[], title |
| `activity` | day (YYYY-MM-DD), bits (read/write/pray) — replaces `d…` rows in `marks` |
| `sermons` | note_id, title, audio_path, duration_s, recorded_at, keep_audio, transcript_status |
| `transcripts` | sermon_id, segments[] `{start_ms, end_ms, text}`, full_text |
| `ai_suggestions` | note_id, kind (`teaching`/`point`/`reference`/`explanation`/`prayer`/`action`/`question`/`topic`), text, refs[], source (`said`/`inferred`/`recommended`), status (`new`/`accepted`/`rejected`/`saved`), created_at |
| `bible_packs` | translation, version, downloaded_at, bytes |
| `outbox` | seq, table, row_id, op (`upsert`/`delete`), queued_at, attempts, last_error |
| `sync_state` | table → last_pull_cursor (server `updated_at`), last_sync_at |
| `settings` | key/value (theme, reminder, alarm song ref, pin hash) |

**Migration from the old app** (runs once, on first load, idempotent, guarded by
`fn_migrated_v1` in localStorage):

1. Read `fn` → `notes`, `verses`, `prayers`, `tasks`, `marks`. Parse `<!--r2{meta}-->`,
   `<!--r-->` and plain-text bodies into the new `body` + `meta`. Move `att` metadata into
   `note_attachments`; copy blobs from IndexedDB `fnbible.att` by id.
2. Split `marks`: `b…` → `highlights`; `d…` → `activity`; `p…` (plan JSON) → `plans`.
3. Copy `fnr` → `settings.bible_position`; copy `fnsong`/`fnrem` → settings.
4. Leave every old localStorage key and the `fnbible` DB **untouched** until the user has
   completed a successful sync of the migrated data (then delete only if the user asks).
5. Keep the migration code under test with fixtures taken from real exported data
   (the app already has "Download my data" → JSON).

## 5. Sync protocol

Goal: cheap on data, safe on conflicts, survives weeks offline, never loses a note.

**Push (outbox):**
- Any local write sets `dirty=1`, `updated_at=Date.now()` and inserts one `outbox` row per
  changed record (coalesce by `(table,row_id)`).
- Sync worker drains the outbox in batches of 100, upserting with
  `onConflict: 'user_id,id'` and `ignoreDuplicates:false`. Deletes are tombstones
  (`deleted_at` set), never hard deletes from the client.
- Retry with exponential backoff; failed rows stay in the outbox with `last_error` shown
  in the sync status sheet. Nothing is dropped silently.
- Attachments upload separately, only on Wi-Fi or when `navigator.connection.saveData` is
  false, with resumable chunks (the existing `references/large-drive-uploads.md` pattern
  applies to Supabase Storage too).

**Pull (cursor):**
- Per table, keep `last_pull = max(server updated_at seen)`. Pull
  `select('*').eq('user_id', uid).gt('updated_at', last_pull).order('updated_at').limit(500)`
  in a loop until fewer than 500 rows return. This removes the 1,000-row cap and the
  full-table download.
- Server keeps `updated_at` authoritative via a trigger (`set updated_at = now()` on
  update), so a client clock skew cannot hide changes.
- Apply rows locally inside one transaction; then set `last_pull` to the max `updated_at`
  of the page.

**Conflicts:**
- If a local row is `dirty` and a remote row arrives with a newer `updated_at`: keep both
  — write the remote version to the row and save the local version as a conflict copy
  (`notes` only: "Conflicted copy — <date>") so nothing is lost. For small records
  (tasks, prayers, highlights) last-write-wins by `updated_at` is acceptable.
- Tombstone wins over an older edit; a newer edit after a tombstone resurrects the row
  (explicit, visible in UI as "restored").

**Triggers:** 2 s debounce after edits (as today), `online` event, every 60 s while the
app is visible, and on app foreground. A manual "Sync now" in the status sheet.

## 6. Supabase schema and security

**Keep** `profiles`, `notes`, `verses`, `prayers`, `tasks`, `marks` (read-only legacy),
`contact_requests`, `referrals`, storage bucket `attachments`, RPC `delete_my_account`.

**Additive migrations** (`supabase/migrations/NNNN_*.sql`, applied with the Supabase CLI):

- `notes`: add `category text default 'sermon'`, `plain_text text`, `pinned boolean
  default false`, `trashed_at timestamptz` (the runtime probe `V3` suggests `pinned` and
  `trashed_at` may already exist — verify first), `meta jsonb default '{}'`.
- New tables: `highlights`, `plans`, `activity`, `sermons`, `transcripts`,
  `ai_suggestions`, `ai_usage`, `bible_translations`, `bible_verses`, `user_settings`.
- `bible_verses`: `(translation, book, chapter, verse, text)` + generated `tsvector`
  column with a GIN index for full-text search; seed script for public-domain texts.
- `updated_at` triggers on every synced table.
- Storage: `attachments` (path must start with `auth.uid()/`), `sermon-audio` (private,
  same rule, 50 MB per-object limit, audio MIME types only).

**RLS (all tables, `enable row level security`, tested with pgTAP):**

- Owner-only for every user table:
  `for all using (auth.uid() = user_id) with check (auth.uid() = user_id)`.
- `profiles`: select/insert/update own row only.
- `contact_requests`: `insert` allowed for `anon` and `authenticated`, **no select/update/
  delete** for anyone but the service role.
- `referrals`: insert own referrer code; select only rows where `referrer = <my code>`.
- `ai_usage`: written by the Worker's service role; users may select their own rows.
- `bible_*`: public read (`select` for anon/authenticated), no write.
- `delete_my_account`: `security definer`, deletes the caller's rows in every table and
  storage objects, then `auth.users` row.

**Secrets:** `service_role` key exists only as a Worker secret and in local `.env`
(git-ignored). The web app only ever holds the publishable key. EmailJS is removed from
the client; contact messages go through a Worker endpoint (`/v1/contact`) that validates
input, rate-limits and sends via Resend/MailChannels (or keeps writing to
`contact_requests` only). Rotate the exposed EmailJS keys.

**CSP / headers** (`_headers` or `netlify.toml`):
- `default-src 'self'`; `script-src 'self'` (no `'unsafe-inline'` after the Vite build);
  `style-src 'self' 'unsafe-inline'` (Tailwind/React inline styles still need it);
  `img-src 'self' data: blob:`; `connect-src 'self' https://<project>.supabase.co
  https://ai.<domain> wss://<project>.supabase.co`;
  `worker-src 'self'`; `frame-ancestors 'none'`; `base-uri 'self'`.
- `Permissions-Policy: microphone=(self), camera=(), geolocation=()`.
- `Cache-Control: no-cache` for `sw.js`; long cache for hashed assets.

## 7. AI service (Cloudflare Worker)

**Auth:** the web app sends the Supabase access token. The Worker verifies it against the
project's JWKS (`https://<project>.supabase.co/auth/v1/.well-known/jwks.json`, cached) and
extracts `sub`. Guests get no AI (or a tiny anonymous trial keyed by IP later — decide
later; default: sign-in required for AI, everything else works as guest).

**Endpoints:**

| Endpoint | Body | Returns |
|---|---|---|
| `POST /v1/transcribe` | audio chunk (WebM/Opus, 10–20 s, ≤ 1 MB) | `{text, duration_ms}` — audio discarded after the call, never written to storage or logs |
| `POST /v1/notes/analyze` | `{delta_text, rolling_summary?, recent_context?, language?}` | `{summary, suggestions:[{kind, text, refs:[{ref, verified, text?, translation}], source}]}` — strict JSON schema validated with zod |
| `POST /v1/faith-ai/chat` | `{mode:'explain'\|'related'\|'topic'\|'sermon_point'\|'meditation'\|'prayer'\|'action', passage?, question?, note_excerpt?}` | SSE stream of text + a final `citations` event |
| `POST /v1/contact` | contact form | `{ok}` (writes `contact_requests`, optional email) |
| `GET /v1/usage` | — | `{transcribe_seconds_left, analyze_calls_left, faith_ai_calls_left, resets_at}` |

**Quota & abuse control:**
- Per-user daily counters in a Durable Object (one per user id): e.g. 45 min
  transcription, 60 analysis calls, 40 Faith AI questions per day — configurable, and
  surfaced in the UI before the user hits the wall.
- Per-IP limit at the Worker edge for unauthenticated routes; reject bodies over limits;
  require `Content-Type`; no CORS `*` — allow only the Netlify origin(s).
- Log usage rows (`user_id, endpoint, units, model, created_at`) to `ai_usage` — **never**
  the transcript or note content.
- Handle 429 with `{error:'quota', resets_at}` and a friendly UI message.

**Sermon analysis prompt contract:**
- Input is incremental: only the new transcript since the last call (typically 30–60 s of
  speech, ~120–250 words), plus a short rolling summary (≤ 200 words) the Worker keeps
  client-side and the client sends back, plus the last 2 suggestion IDs to avoid repeats.
- System prompt: you are an assistant helping a Christian listener organise sermon notes;
  never invent quotations; only cite Scripture references you are confident exist; mark
  each item's `source`: `said` (directly in the transcript), `inferred` (reasonable
  summary), `recommended` (your own suggestion). Output JSON only.
- **Reference verification is server-side:** for every `refs[]` the model returns, look up
  the passage in `bible_verses` (KJV/WEB/BSB). If found, attach the text and translation
  label and set `verified:true`. If not found, set `verified:false` and strip any quoted
  text. The UI shows verified references as Scripture cards and unverified ones as
  "reference to check".
- Faith AI answers include a `citations` array built the same way, plus a disclaimer line
  ("AI explanation — compare with Scripture and your church's teaching"). The model may
  not output block quotes of Scripture; the Worker injects verified verse text.

**Audio pipeline (Smart Notes):**
- `MediaRecorder` with `audio/webm;codecs=opus` (Safari: `audio/mp4`) at 16 kHz mono,
  `start(15000)` timeslice → 15 s chunks → queue → `POST /v1/transcribe` (one in flight,
  one queued). If offline or the request fails, the chunk is **discarded** by default
  (matches the brief: no silent permanent storage); a small "AI paused — offline" badge
  shows. Only when the user enabled "Save recording" is the full blob kept (IndexedDB,
  then uploaded to `sermon-audio`).
- Transcript segments are appended with timestamps; every ~45 s (or every 3 new segments)
  the client calls `/v1/notes/analyze` with the new text only.
- Suggestions land in `ai_suggestions` as `new`; the UI panel shows them separately with
  Add / Edit / Reject / Save for later / Explain / Related Scriptures. Nothing is inserted
  into the note body without an explicit tap.
- Audio consent line before first use; a note that recordings may be subject to local
  consent laws; "delete recording after transcription" toggle.

**Cost reality (Workers AI prices checked 2026-12-26):**

| Item | Units | USD |
|---|---|---|
| Free allocation | 10,000 neurons/day | $0 |
| Paid plan | $5/month minimum → ~454,500 neurons | — |
| Whisper large-v3-turbo | 46.63 neurons/audio-min | $0.0005/min → 45-min sermon ≈ $0.023 |
| Qwen3-30B-A3B analysis (90 incremental calls/sermon) | ~1,364 neurons/sermon | ≈ $0.015 |
| Llama 3.3 70B Faith AI answer (1.5k in / 600 out) | ~163 neurons | ≈ $0.0018 |
| **One 45-min sermon with live analysis** | ~3,460 neurons | **≈ $0.038** |

So the free tier covers roughly **3 full sermons per day across all users** — fine for a
pilot with a handful of people, not for a congregation on Sunday morning. On the $5/month
Workers Paid plan that is about **130 sermons/month**. This is the single most important
number for the "don't advertise unlimited free AI" requirement: quotas must be per-user
and conservative (e.g. 60 min transcription + 30 analysis calls/day), with the limit
visible in the app.

## 8. Bible data plan

- Import public-domain translations into `bible_verses`: **KJV, WEB, BSB** (BSB dedicated
  to the public domain 2023), **ASV, YLT**. Do **not** bundle NIV, ESV, NKJV, AMP or any
  copyrighted translation without a licence — the brief explicitly asks for copyright
  checks. Show the translation name and a "public domain" note in the reader.
- One read API: `GET /rest/v1/bible_verses?translation=eq.WEB&book=eq.42&chapter=eq.3`
  (RLS public read). Chapter fetch = one request, cacheable.
- Search: Postgres full-text (`plainto_tsquery` on the `tsvector` column), with a
  `rpc/search_bible(q, translation, limit)`.
- Offline pack: one JSON per translation (book → chapter → verses) stored in Dexie
  `bible_packs` + a version stamp; download once over Wi-Fi, resumable per book.
- Cross-references: a `bible_cross_refs` table (from open cross-reference datasets, verify
  licence) so "related Scriptures" can be deterministic and instant, not model-guessed.
- Keep bible-api.com/bolls.life only as a transitional fallback until the DB is seeded.

## 9. PWA and offline

- Workbox precache: app shell, fonts (self-hosted or system), icons. `registerType:
  'prompt'` — a new version waits for the user ("Update available — reload"), never
  swaps under an open editor.
- Runtime caching: `NetworkFirst` with 3 s timeout for Supabase REST GETs (the sync
  engine is the real offline path); `CacheFirst` for Bible pack files and icons.
- Navigation fallback to `index.html` (SPA). `manifest`: name **Faith Note**, theme
  `#0b1b33` (navy), background `#0b1b33`, `display: standalone`, `start_url: '/'`,
  icons 192/512 + maskable, shortcuts (New Note, Bible, Prayer).
- Storage: request `navigator.storage.persist()` after the user's first note; show
  `navigator.storage.estimate()` usage in Settings; warn at 80% and offer to clear Bible
  packs.
- Offline behaviour matrix: notes/prayer/tasks/highlights/plans/Bible packs → full
  offline; search → local index (Dexie `plain_text` / downloaded Bible); sync → queued in
  outbox with a visible "N changes waiting" badge; AI → disabled with a clear banner, no
  blocking of manual writing.

## 10. Testing and quality gates

- **Unit (Vitest):** sync engine (push/pull/conflict/tombstone/retry), migration from
  fixtures of the old `fn` + `fnbible`, reference parser, quota logic, Bible search.
- **Component (RTL):** note editor autosave, suggestion panel accept/reject, offline
  banners, prayer status transitions.
- **E2E (Playwright):** sign in, write note offline → reload → still there → online →
  synced; Smart Notes with a fake mic stream (`--use-fake-device-for-media-stream`);
  Bible download → airplane mode → read + search; install/PWA manifest checks.
- **DB (Supabase CLI + pgTAP):** RLS for every table (owner can, other user cannot),
  contact_requests insert-only, storage path policy.
- **CI:** GitHub Actions — typecheck, lint, unit, build; preview deploy on Netlify for
  PRs. Manual device checklist before each release: iPhone Safari, Android Chrome,
  installed PWA, desktop Chrome.
- Lighthouse PWA/performance budget on the Notes screen and Bible reader.

## 11. Environments and repo layout

```
faithnote/
  apps/web/                  Vite React TS app
  workers/ai/                Cloudflare Worker (Hono, wrangler.toml, src/index.ts)
  packages/shared/           zod schemas, DB types, reference parser
  supabase/
    migrations/              SQL migrations (schema, RLS, triggers, RPC)
    seed/                    bible seed scripts (public-domain texts)
    tests/                   pgTAP RLS tests
  docs/                      this folder
  baseline/                  current production files (read-only reference)
```

- Local: `supabase start` (Docker) + `pnpm dev` + `wrangler dev`.
- Preview: Netlify deploy previews per branch; Worker preview via `wrangler versions`.
- Production: Netlify build from `main`; Worker deployed with `wrangler deploy`.
- Env vars (web): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_AI_WORKER_URL`.
  Worker secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOWED_ORIGINS`.

## 12. What we deliberately do not do

- No offline AI on device (model size vs low-end Android).
- No real-time audio streaming WebSocket for v1 — 15 s chunks are simpler, resumable and
  cheap; revisit if latency feels bad.
- No denoising/voice isolation in v1.
- No group/social features until the single-user loop is solid.
- No streaks-as-pressure: the brief says growth, not gamification — keep the streak
  information-only or remove it in the redesign.
