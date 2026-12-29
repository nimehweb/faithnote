# Faith Note — Roadmap, Decisions and Expansion Ideas

This maps the brief's 8 phases onto a build order that keeps the existing app usable
throughout. The brief's phase list is respected; what changes is *how* Phase 1–2 are done
(a clean port instead of patching the single file).

## 0. Before any code (half a day)

- [ ] Confirm with your friend: live site (75 KB) or the zip (139 KB) is canonical.
- [ ] Get access: Supabase dashboard (or a schema+RLS dump), Netlify site, Cloudflare
      account (Workers AI).
- [ ] Take backups: Netlify deploy history + current zip, Supabase database backup
      (`pg_dump` or dashboard backup), export of one real user's "Download my data" JSON
      as a migration fixture.
- [ ] `git init` the new repo; commit `baseline/` untouched as the first commit.
- [ ] Write the RLS/schema inventory from the dashboard into `docs/01-audit.md` §5.

**Exit:** we can restore the current site and database from backups without help.

## Phase 1 — Foundation (week 1)

- Monorepo (pnpm workspaces), `apps/web` with Vite + React + TS, Tailwind tokens for the
  navy/gold design (dark default, light variant), router with the 5 destinations
  (Home, Notes, Bible, Prayer, More), PWA via vite-plugin-pwa, Netlify `_headers` fixed
  (`microphone=(self)`, new CSP), deploy preview.
- Design system primitives: Button, Card, Sheet, Tabs, Toast, EmptyState, OfflineBanner.
- Auth screens (sign in / sign up / reset / guest) against the existing Supabase project.

**Exit:** preview URL installs as a PWA, shows the 5-tab shell, signs in with a real
existing account, and passes Lighthouse installability.

## Phase 2 — Data layer and migration (week 2)

- Dexie schema; migration from `fn` / `fnbible` with fixtures; old keys left untouched.
- New sync engine (outbox + cursor pull + conflict copies + retry/backoff); sync status
  sheet showing pending/failed items.
- SQL migrations for new tables/columns/triggers; RLS policies + pgTAP tests; storage
  policies; verify `delete_my_account`.
- Notes list, editor (TipTap), autosave, trash, pin, categories, search — parity with the
  current notes features, including attachments and drawings (port the canvas code as a
  small isolated module).

**Exit:** a real exported user dataset imports with 100% of notes/verses/prayers/tasks/
highlights/plans intact; two devices edit the same note offline and both versions survive;
RLS tests pass; no `select('*')` without a user filter.

**Status (2026-12-27):** code complete in `apps/web` (Dexie schema, migration, sync engine +
status sheet, notes parity, auth, backups; `npm run typecheck`, `npm test`, `npm run build`
pass). SQL migration, pgTAP RLS tests and manual steps are in `supabase/`. Still open: apply
`supabase/migrations/0001_phase2.sql` to the hosted project and run `supabase test db` from
a machine with Supabase access, then do the two-device check in `supabase/README.md`.

## Phase 3 — Prayer, Growth, Bible (weeks 3–4)

- Prayer journal (categories, status, answered date, reflections, scripture links).
- Bible reader against own `bible_verses` (seed KJV, WEB, BSB, ASV, YLT), search, compare,
  highlights, verse notes, saved verses, offline packs, reading plans (port the adaptive
  logic), activity tracking without pressure.
- Growth centre skeleton: meditation prompts, memorisation cards (later), study progress.

**Exit:** reader + search work fully offline after one pack download; search returns in
< 300 ms locally; existing highlights from `marks` appear on the right verses.

## Phase 4 — Smart Notes without AI (week 5)

- Note workspace with tabs later (Summary / Transcript / My Notes / Teachings / Scriptures
  / Prayer Points / Action Points) — in this phase: My Notes + transcript placeholder.
- `MediaRecorder` controller: start / pause / resume / stop, visible mic indicator,
  timer, permission handling, error states, iOS Safari format fallback.
- Optional "Record and listen" mode: save blob to IndexedDB, play back, delete, choose
  "keep audio after transcription", upload to `sermon-audio` when on Wi-Fi.
- Upload existing recording for transcription (queued, resumable).

**Exit:** record a 30-minute session in airplane mode, notes and audio survive reload;
nothing is uploaded; mic indicator is visible throughout.

## Phase 5 — AI backend (weeks 6–7)

- Cloudflare Worker with Hono: JWT verification via JWKS, CORS allow-list, zod validation,
  Durable Object quotas, `/v1/usage`, `ai_usage` logging, `/v1/contact`.
- `/v1/transcribe` with Whisper large-v3-turbo; test 10/15/20 s chunks on real sermon
  audio (English + Nigerian-accented English), measure word error rate and latency.
- `/v1/notes/analyze` with Qwen3-30B-A3B, strict JSON schema, source labels
  (`said`/`inferred`/`recommended`), rolling summary, dedupe, Bible reference verifier.
- Seed `bible_verses` + `bible_cross_refs`; write the verification tests.
- Prompt evaluation set: 10 real sermon snippets, score suggestions for usefulness and
  hallucinated references; compare Qwen3-30B vs Llama 3.1 8B vs Mistral Small 24B.

**Exit:** quota-exceeded returns a friendly 429; Worker has no key in client; every
returned reference is either verified against `bible_verses` or marked unverified;
usage table has no transcript text.

**Status (2026-12-29):** done. `apps/worker` (Hono + zod + jose; `/v1/transcribe`,
`/v1/suggest`, `/v1/ask`, `/v1/usage`, `/v1/health`), 49 tests, deployed at
`faithnote-ai.nimehweb.workers.dev`. `0006_ai_quota.sql` + 31 pgTAP tests (quotas
transcribe 5,400 s / suggest 300 / ask 60 per day, hashed-IP ceiling). Models: Whisper
large-v3-turbo, `@cf/zai-org/glm-4.7-flash` for suggestions, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
for Faith AI (DeepSeek v4.1 flash is wired but paid-plan only). Verified live: transcribe,
suggest and ask.

## Phase 6 — Live Smart Notes and Faith AI (weeks 8–9)

- Smart Notes screen: editor + collapsible AI panel (bottom sheet on mobile), live
  transcript, suggestion cards with Add / Edit / Reject / Save for later / Explain /
  Related Scriptures; offline banner pauses listening; manual writing never blocked.
- Note tabs after a session (Summary, Transcript, My Notes, Main Teachings, Scriptures,
  Prayer Points, Action Points); export/share; transcript timestamps linked to audio when
  a recording was kept.
- Faith AI: contextual actions from Bible (explain passage, related, context, words) and
  from notes (explain sermon point); streaming answers with citations and the
  "not a replacement for Scripture" framing; Meditation / Prayer / Action assistants.

**Exit:** acceptance criteria 3–11, 13–16 of the brief pass on a real phone; a 45-minute
sermon runs start to finish on a mid-range Android over 4G without losing a keystroke.

**Status (2026-12-29):** done in `apps/web` — Smart Notes live listening against the real
Worker, inline Explain / Related on suggestion cards, post-sermon note tabs with
add-to-note / prayer journal / tasks and export (copy, .txt, Web Share), Faith AI screen on
`/v1/ask` with 8 modes, verified-Scripture badges, Save as note and deep links. Verified in
the browser (explain, related, save-as-note, inline explain, tabs, export, signed-out /
offline / error states). Open: real-phone 45-minute session (Phase 7 list).

## Phase 7 — Offline hardening, testing, release (week 10)

- Offline matrix tests, interrupted-connection tests, quota/storage pressure, long
  offline period (7 days), sync conflict drills.
- Device matrix: iPhone Safari, Android Chrome, installed PWA, desktop Chrome/Firefox.
- Privacy policy update (AI provider disclosure, audio handling, retention, data
  deletion), install instructions page, final report per brief §16.
- Production deploy: Netlify + Worker, custom domain if available, monitoring
  (Cloudflare analytics + Supabase logs), backup schedule.

**Exit:** brief §16 acceptance criteria all verified with evidence; known limitations
written down.

**Status (2026-12-29):** done in code and docs — offline hardening (offline banner, Bible
offline fallback + 8 s network timeout, involuntary sign-out keeps local notes, account
switch clears previous data/name), service-worker update prompt, storage usage row, Privacy
rewritten, `netlify.toml` + release runbook (`docs/04-release.md`), final report
(`docs/05-final-report.md`). Offline matrix, offline note edit, offline→online sync and a
conflict drill verified in the browser on the production build. Open (needs owner accounts /
real devices): Netlify production deploy, production Supabase Auth settings, real-phone
testing, optional saved-recording mode, syncing of sermon sessions.

## Acceptance criteria map (brief §16)

| # | Criterion | Covered by |
|---|---|---|
| 1 | Existing features preserved | Phase 2 migration + parity checklist |
| 2 | Responsive, uncluttered UI | Phase 1 design system + Phase 3 screens |
| 3 | Manual notes independent of AI | Phase 2/4 |
| 4 | Write while AI listens | Phase 6 |
| 5 | Default listening saves no audio | Phase 4/5 (chunk discard) |
| 6 | Optional saved recordings | Phase 4 |
| 7 | Suggestions separate from notes | Phase 6 (`ai_suggestions`) |
| 8 | User controls what is saved | Phase 6 accept/reject |
| 9 | Explain a sermon teaching | Phase 6 Faith AI |
| 10 | References checked against Scripture | Phase 5 verifier |
| 11 | Contextual Bible study | Phase 6 |
| 12 | Notes offline | Phase 2/7 |
| 13 | AI failure does not crash | Phase 6 error boundaries + offline states |
| 14 | User data protected | Phase 2 RLS + storage policies |
| 15 | No AI credentials in frontend | Phase 5 |
| 16 | Free usage limits | Phase 5 quotas |
| 17 | Installable PWA | Phase 1/7 |
| 18 | Tested on mobile | Phase 7 |

## Decisions needed now

1. **Rebuild vs patch.** Recommendation: rebuild the frontend in React + TS + Vite and
   port features one by one, keeping the Supabase project, accounts and data. The current
   file has 13 patch layers and 40+ redefined functions; patching it further is the more
   expensive path. (Alternative: keep vanilla, but extract modules — slower, riskier.)
2. **First release scope.** Recommendation: Phases 0–4 first (redesign + offline + Smart
   Notes without AI) deployed to real users, then AI behind a feature flag. The brief
   itself says "useful without AI and significantly more helpful with AI".
3. **AI budget.** Free Workers AI tier ≈ 3 sermons/day total. Decide: pilot quotas
   (e.g. 60 min/user/day) on free tier, or $5/month Workers Paid from the start.
4. **Bible translations.** Public domain only (KJV, WEB, BSB, ASV, YLT) unless a licence
   is obtained for NIV/ESV/NKJV. Confirm the friend is happy with that.
5. **Canonical version and access** (see Phase 0).

## Expansion ideas (beyond the brief)

Ordered by value for effort, keeping the "one well-organised platform" philosophy — each
one deepens the study loop rather than adding unrelated features.

### High value, low effort

1. **Sermon series & preacher library.** Group notes into series (auto-suggest from
   title/preacher/date), show "Part 3 of 6", and surface the series' main scriptures
   together. Pure UI on data we already have.
2. **Study guide generator.** Turn a completed sermon note into a 7-day personal study or
   a small-group discussion guide (passages verified, questions generated, user edits).
   Reuses Phase 5 pieces; high perceived value for church leaders.
3. **Share/export summary card.** A clean PDF/image of the user's own summary + key
   verses (never AI content unless chosen) for WhatsApp — the default sharing channel in
   Nigeria. No account needed to view (signed link or file).
4. **Photo of a paper outline → note.** Many churches hand out bulletins; a Workers AI
   vision model (e.g. Llama 3.2 11B Vision / Moondream) OCRs the outline into an editable
   note. Fits "capture what you learn" exactly.
5. **Spaced-repetition Scripture memory.** Simple SM-2-style scheduling for verses the
   user chooses, inside Growth Centre; no streaks, no leaderboards.
6. **Answered-prayer timeline / annual review.** "God answered these 12 prayers this
   year" — a private, meaningful artifact from data already stored.

### High value, more effort

7. **Offline audio Bible.** Public-domain audio recordings (verify licences, e.g.
   LibriVox KJV/WEB) or on-device TTS; download per book; listen with the text following
   along. Big value for commuting and for low-literacy users.
8. **Nigerian-language support.** Yoruba, Hausa, Igbo Bible texts (check each licence —
   some are freely licensed, some are not) + i18n UI. This is the clearest differentiator
   for a Nigerian audience; verify copyright before promising it.
9. **Church / small-group mode.** A leader publishes a sermon outline or series with a
   short code; members take private notes on top and can optionally share their summary
   with the group. Needs moderation and careful privacy defaults.
10. **Second-screen mode.** Cast the Bible passage to a TV/laptop while taking notes on
    the phone (QR pairing + local network or Supabase Realtime channel). Useful for family
    devotions and small groups.
11. **Cross-reference explorer.** A visual graph of related passages from the
    `bible_cross_refs` table — "what else does Scripture say about this?" without asking
    the model.
12. **Voice capture inbox.** Quick record-a-thought button (no live AI) → transcribed
    when online → lands in an Inbox note. Captures meditation thoughts in the moment.

### Monetisation / sustainability (keep honest)

- Free tier: all non-AI features unlimited, AI with daily quota.
- Supporter plan (Paystack/Flutterwave, Nigeria-friendly): higher AI quota, larger
  recording storage, series export. No ads, no selling data, no "unlimited AI" claim.
- Church plan later: group mode, shared series library.
- Keep the support contact and referral system that already exist — they are low-cost
  growth tools.

### Explicitly avoid

- Competitive streaks/leaderboards (brief §8 says so).
- A social feed or public note sharing by default.
- Bundling copyrighted translations without a licence.
- On-device LLM for v1.
