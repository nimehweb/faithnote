# Faith Note — Final report (brief §16)

Status as of **29 December 2026**. This report answers the brief's closing section: what
changed, what was preserved, what is implemented and tested, what still needs the site
owner's attention, tests performed, and known limitations.

The rebuilt app lives in this repository; the legacy single-file site is untouched on
Netlify until the new build is deployed (steps in `docs/04-release.md`).

---

## 1. What changed

Faith Note went from one 139 KB HTML file with 13 patch layers to a typed, modular,
offline-first PWA:

| Layer | Before | Now |
|---|---|---|
| Frontend | single `index.html`, vanilla JS, 40+ redefined functions | `apps/web` — React 19 + TypeScript + Vite 8, 20 screens, design system (navy/gold, dark + light), TipTap notes editor |
| Storage | localStorage `fn` + 28 `fn*` keys, IndexedDB `fnbible` | IndexedDB (Dexie) local-first store + outbox/cursor sync; legacy keys still read and imported, never deleted |
| Backend | friend's Supabase project (legacy tables), unclearly protected | Supabase project `iqktavpbqrvfunciqqbb`, 7 SQL migrations, row-level security on every table, storage policies, 141 pgTAP tests |
| Bible | third-party `bible-api.com` at runtime | own `bible_verses` table: KJV, WEB, BSB, ASV, YLT (public domain), full-text search `search_bible`, offline packs stored in IndexedDB, bundled fallback chapter |
| AI | none | Cloudflare Worker `faithnote-ai` (Hono): `/v1/transcribe` (Whisper large-v3-turbo), `/v1/suggest`, `/v1/ask`, `/v1/usage`, `/v1/health`; JWT verification via JWKS, CORS allow-list, zod schemas, server-side quotas |
| Smart Notes | none | live listening with chunked transcription, suggestion cards (said / inferred / recommended), inline Explain & Related, post-sermon note tabs, export/share |
| Faith AI | none | 8 study modes on `/v1/ask`, answers grounded in the Bible database, verified / unverified Scripture badges, Save as note, deep links from Bible and notes |
| PWA | manifest + service worker, mic blocked by `Permissions-Policy` | vite-plugin-pwa (precache + prompt-mode updates), SPA fallback, offline banner, `microphone=(self)`, install guide |

## 2. What was preserved

- **Legacy local data:** the `fn` key, 28 other `fn*` keys and IndexedDB `fnbible` (`b`, `att`)
  are still read by the migration module (`lib/legacy.ts`) and left in place after import
  (guard `fn_migrated_v1`). The migration maps notes, verses, prayers, tasks, highlights
  (`marks`, including the overloaded kinds), plans, TipTap `<!--r-->` reference markers and
  attachments.
- **Supabase data model:** same table names (`profiles, notes, verses, prayers, tasks, marks,
  contact_requests, referrals`), the `attachments` bucket and the `delete_my_account` RPC;
  new columns are additive (`updated_at`, `deleted_at`, `base_updated_at`, `dirty`, …).
- **Existing features:** sign in / sign up / reset / guest, notes CRUD with autosave, trash,
  pin, categories, search, attachments/drawings, verse saving, highlights, prayer journal,
  Reading plans, Growth centre, Tasks, contact form, account deletion, data export/import.
- **Behaviour promised in the brief:** the user writes, the AI listens and suggests, nothing
  enters the note unless the user taps Add; listening works without AI; default listening
  never stores audio.

## 3. What is implemented and verified

| Area | Evidence |
|---|---|
| Notes, prayers, verses, highlights, plans, tasks with sync | Phase 2 unit/E2E tests; pgTAP 88/88 |
| Bible reader, 5 translations, search, offline pack, bundled fallback | Phase 3 browser test (offline Matthew 5 read); search ranking migration 0005; PostgREST checks |
| Reading plans + memorisation (Growth) | Phase 3 browser test (plan "John in 21 days", memory card) |
| Cloudflare Worker: auth, CORS, validation, quotas, grounding, 3 AI endpoints | 49 Worker tests; live smoke: health, OPTIONS, evil-origin 403, no-token 401, usage, real Whisper transcription of an 8.6 s WAV (exact text) |
| Live Smart Notes against the real Worker | Phase 5 browser test: mic start, transcript line, suggestion card, Add to note, reload restore |
| Faith AI on the real Worker | Phase 6 browser test: Explain Proverbs 4:20-22 → verified KJV quote + sections, usage 59/60; Related → 5 verified refs; Save as note; signed-out / offline / error states |
| Inline Explain / Related on suggestion cards | Phase 6 browser test against the Worker |
| Post-sermon note tabs (Summary, Transcript, Teachings, Scriptures, Prayer, Action) + export/share | Phase 6 browser test: tabs/counts, add-to-note, add-to-prayer-journal, add-to-tasks, export sheet |
| PWA offline shell, offline note editing, offline Bible fallback | Phase 7 browser test on the production build (below) |
| Sync after offline + conflict handling | Phase 7 browser drill (below) |
| Privacy policy (AI disclosure, audio handling, retention, deletion) | `apps/web/src/screens/Privacy.tsx` rewritten; visible at `/privacy` |

### Phase 7 offline & resilience checks (production build, Chrome via CDP, 390×844)

- Service worker installs and controls the page; 32 precache entries; update prompt observed
  ("A new version of Faith Note is ready → Reload").
- Offline reload works; every route renders (`/notes`, `/bible`, `/prayer`, `/plans`,
  `/growth`, `/tasks`, `/more`, `/settings`, `/smart-notes`, `/faith-ai`, `/privacy`); the
  offline banner appears in both the main shell and the workspace layouts.
- **Bible offline:** found and fixed a hang — the network call had no timeout, so an offline
  start sat on "Loading" forever. `loadChapter` / `searchBible` now skip the network when
  `navigator.onLine === false` and time out after 8 s, falling back to the bundled sample
  (Proverbs 4 shows 27 verses offline, immediately). Two unit tests added.
- **Offline note editing:** created "Offline sermon" with no connection → Saved → survives a
  reload → reopens with its body.
- **AI while offline:** Smart Notes mic start shows "You are offline. AI listening needs a
  connection — your notes keep working." Faith AI shows the offline error card with Try
  again. Nothing crashes.
- **Back online:** queued changes sync automatically ("Offline · 2 waiting to sync" →
  "Syncing…" → "All changes synced"); the note row was confirmed in Supabase `notes`
  through the REST API.
- **Conflict drill:** edited the same note offline as "Device A edit" while the server copy
  was changed to "Device B edit". On reconnect the remote version became the note and the
  local version was kept as **"Conflicted copy — 2026-12-29 — Device A edit"**; both rows
  exist on the server. No data lost.
- **Auth hardening (found during testing):** an involuntary sign-out (session/refresh
  rejected) used to wipe local notes through the same path as a deliberate sign-out. Now:
  deliberate Sign out / Delete account still clear the device (toast "Signed out — local
  account data was removed from this device"), while an involuntary sign-out keeps every
  local note and shows "You were signed out. Your notes are still on this device — sign in
  again to keep syncing." Switching to a different account on the same device still clears
  the previous account's rows and no longer carries over its display name. All three paths
  verified in the browser, including a real sign-in through the Welcome form.
- **Settings:** "Storage on this device" row added (usage / quota, e.g. 2.3 MB of 10 GB).
- **Privacy:** page rewritten for the real architecture; corrected the sign-out wording to
  match behaviour (sign-out removes the account's data from a shared device; it stays in the
  account).

## 4. Acceptance criteria (brief §16)

| # | Criterion | Status | Where |
|---|---|---|---|
| 1 | Existing features preserved | ✅ | legacy import + parity screens; migration fixtures in tests |
| 2 | Responsive, uncluttered UI | ✅ | redesign (impeccable discipline); 390×844 and desktop layouts |
| 3 | Manual notes independent of AI | ✅ | notes/editor use no AI; AI disabled state tested |
| 4 | Write while AI listens | ✅ | live session: typing during transcription; editor never blocked |
| 5 | Default listening saves no audio | ✅ | chunks discarded after transcription; nothing in IndexedDB/storage |
| 6 | Optional saved recordings | ⚠️ not built | deferred (see §6) |
| 7 | Suggestions separate from notes | ✅ | `ai_suggestions` + Suggestions panel; note changes only on Add |
| 8 | User controls what is saved | ✅ | Add / Edit / Save / Dismiss; status persisted |
| 9 | Explain a sermon teaching | ✅ | Explain on card + Faith AI `sermon_point` |
| 10 | References checked against Scripture | ✅ | Worker verifies every ref against `bible_verses`; unverified flagged, quote withheld |
| 11 | Contextual Bible study | ✅ | Faith AI modes + Bible → Explain deep link |
| 12 | Notes offline | ✅ | Phase 7 browser tests |
| 13 | AI failure does not crash | ✅ | typed error cards, offline banner, retry; Worker 502/429 handled |
| 14 | User data protected | ✅ | RLS/storage pgTAP 141 tests; service-role key only in Worker; per-account isolation on device |
| 15 | No AI credentials in frontend | ✅ | browser holds only its session JWT; Worker secrets are wrangler secrets |
| 16 | Free usage limits | ✅ | `ai_quota_limits` (transcribe 5,400 s, suggest 300, ask 60 per day) + IP ceiling; usage shown in UI |
| 17 | Installable PWA | ✅ | manifest + icons + service worker + install guide in More (Lighthouse not run) |
| 18 | Tested on mobile | ⚠️ partial | Chrome mobile emulation (390×844) in this environment; real-device matrix pending §6 |

## 5. Tests performed

- **Web:** `npm test` — **119 tests / 11 files** (legacy import, sync engine, repository,
  AI client, live-notes controller, recorder, bible, faith-ai helpers, storage, dates…);
  `tsc --noEmit` clean; `npm run build` OK (32 precache entries).
- **Worker:** `npm test` — **49 tests**; `tsc --noEmit` clean; `wrangler deploy --dry-run` OK;
  live smoke calls against `faithnote-ai.nimehweb.workers.dev` (health, CORS, 401/403, usage,
  transcribe, suggest, ask).
- **Database:** pgTAP — `phase2_rls` 88/88, `phase3_bible` 17/17, `phase4_ai_quota` 31/31,
  `phase5_sessions` 5/5 = **141 tests**.
- **Browser E2E (Chrome via CDP, dev and production builds):** Phases 3, 5, 6 flows; Phase 7
  offline matrix, offline create/edit/reload, Bible offline fallback, AI offline states,
  offline→online sync (confirmed via REST), conflict drill, service-worker update prompt,
  sign-in / sign-out / involuntary sign-out / account switch, storage row, privacy text.
- Test accounts created for the drills were deleted afterwards and usage rows cleared.

## 6. Known limitations and what remains open

1. **Production deploy — done on Vercel** (29 Dec 2026): project `faithnote` linked to
   `nimehweb/faithnote`, production URL
   https://faithnote-ademan2606-9253s-projects.vercel.app, auto-deploys on every push to
   `main`; Worker origins and Supabase Auth URLs updated. Remaining: switch off **Vercel
   Authentication** in the Vercel dashboard (Project → Settings → Deployment Protection) so
   the site stops redirecting visitors to Vercel SSO.
2. **Production Supabase Auth settings:** Site URL + redirect URLs now point at the Vercel
   URL, but "Confirm email" is still off (auto-confirm) because no custom SMTP is set up.
   Before public sign-ups: configure SMTP and enable confirmation (built-in SMTP is heavily
   rate-limited).
3. **Real-phone testing not done here:** iPhone Safari, Android Chrome, installed PWA over
   mobile data; a 45-minute live session on a mid-range Android over 4G; the 7-day offline
   period was reasoned about and partly exercised (reloads after days work the same way —
   precache has no expiry, stores have no TTL) but not literally waited out.
4. **Optional saved-recording mode ("Record & Listen", playback, upload existing audio) is
   not built.** Default listening never stores audio; the transcript is not linked to audio.
5. **Sermon sessions are device-local:** `sermons`, `transcripts` and `ai_suggestions` are
   saved locally but are not part of the sync adapters yet, so they do not appear on a
   second device (notes, prayers, verses, highlights, plans and tasks do sync).
6. **Faith AI** is non-streaming and conversations are not persisted — use "Save as note".
7. **Free-plan AI budget:** Workers Free = 10,000 neurons/day for the whole account
   (≈ 3 h transcription). Pilot-scale only; Workers Paid ($5/mo) raises it and unlocks the
   DeepSeek 1M-context model already wired as an alternative.
8. **Legacy project migration:** the friend's existing Supabase project
   (`wtaxlzrjnjyqklynefjg`) was not reachable (403), so existing accounts/data were not
   migrated automatically. Users moving over either sign up fresh (their old notes stay in
   the old site) or import a "Download my data" JSON into the new app.
9. **Storage eviction:** the browser may evict site data under storage pressure. The app
   shows usage in Settings and works with synced accounts; calling
   `navigator.storage.persist()` is a possible follow-up.
10. **Lighthouse installability/performance audit** was not run in this environment.

## 7. Quick reference

- **Repo layout:** `apps/web` (PWA), `apps/worker` (Cloudflare Worker), `supabase/`
  (migrations, seed, pgTAP tests), `docs/` (audit, architecture, roadmap, release runbook,
  this report), `PRODUCT.md`, `DESIGN.md`, `architecture.html`.
- **Runs:** web `cd apps/web && npm run dev` (5173) / `npm run build` / `npm run preview`;
  worker `cd apps/worker && npm test && npx wrangler deploy`.
- **Migrations:** 0001–0007 applied to `iqktavpbqrvfunciqqbb` (see `docs/04-release.md` §A.2).
- **Environment variables (web):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`,
  `VITE_AI_WORKER_URL` (see `apps/web/.env.example`).
- **Worker vars/secrets:** see `apps/worker/wrangler.jsonc` and `docs/04-release.md` §A.3.
- **Data safety:** legacy localStorage/IndexedDB untouched after import; conflict copies keep
  both versions; involuntary sign-out keeps local notes.
