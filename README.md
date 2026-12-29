# Faith Note — planning workspace

Working folder for the Faith Note (faithnote.netlify.app) redesign project, Dec 2026.

## Repository and environments (Phase 7)

- **GitHub:** https://github.com/nimehweb/faithnote (public, `main`).
- **Web app (live, Vercel):** https://faithnote-ademan2606-9253s-projects.vercel.app —
  project `faithnote` (team `ademan2606-9253s-projects`) linked to this repo, production
  branch `main`; every push auto-deploys. `vercel.json` (root + `apps/web`) carries the
  monorepo build, SPA rewrite and security headers. Note: the project's Vercel
  Authentication (Deployment Protection) must be disabled in the dashboard for public
  access — see `docs/04-release.md`.
- **Supabase (dev):** project `faithnote`, ref `iqktavpbqrvfunciqqbb`, region eu-west-2 —
  https://iqktavpbqrvfunciqqbb.supabase.co. Migrations 0001–0005 applied; pgTAP suites
  pass 105/105 (88 RLS/storage + 17 Bible search); end-to-end sign-in, RLS isolation,
  `delete_my_account` and Bible search verified against the hosted API.
- **Bible data (Phase 3):** `bible_translations` + `bible_verses` seeded with KJV, WEB,
  BSB, ASV, YLT (~155,500 verses, 1,189 chapters each, public domain) via
  `supabase/seed/seed-bible.mjs`.
- **AI Worker (Phase 4):** `apps/worker` — Cloudflare Worker (Hono) fronting Workers AI,
  **deployed at https://faithnote-ai.nimehweb.workers.dev** (Free plan):
  `/v1/transcribe` (Whisper large-v3-turbo), `/v1/suggest` (glm-4.7-flash with thinking
  off; Scripture refs verified), `/v1/ask` (Faith AI on llama-3.3-70b-instruct-fp8-fast,
  grounded in `bible_verses`), `/v1/usage`. Supabase JWT auth via JWKS, CORS allow-list,
  per-user daily quotas + hashed-IP rate limits (migration 0006). 49 unit tests pass and
  live smoke tests passed (Whisper transcript, verified suggestions, Faith AI answer).
  DeepSeek V4.1 Flash is catalogue-only on the Free plan. See `apps/worker/README.md`.
- **Live Smart Notes (Phase 5):** real microphone capture (12 s chunks, never stored) →
  Worker `/v1/transcribe` → live transcript → `/v1/suggest` every ~450 characters of new
  transcript → suggestions panel with Add / Edit / Save / Reject (nothing is inserted
  automatically), offline/quota/sign-in states, session persisted locally in
  `sermons` / `transcripts` / `ai_suggestions` and restored on reopen. Verified end-to-end
  in a browser against the deployed Worker (17 transcript segments, 11 suggestions, Add to
  note, reload restore). 97 web tests. CSP now allows the Worker origin.
- **Faith AI + sermon note tabs (Phase 6):** Faith AI screen on the Worker's `/v1/ask` (8
  study modes, verified Scripture quotes, context/application/meditation/prayer/follow-up
  sections, Save as note, Copy, usage remaining, deep links from the Bible), inline
  Explain / Related on Smart Notes suggestion cards, and post-sermon note tabs
  (My notes / Summary / Transcript / Teachings / Scriptures / Prayer / Action) with
  add-to-note, add-to-prayer-journal, add-to-tasks and export/share (copy, .txt, Web
  Share). Verified live in the browser (explain Proverbs 4:20-22, related scriptures,
  save-as-note, tab actions, export sheet). 109 web tests.
- **Offline hardening & release (Phase 7):** offline banner in both layouts, Bible
  offline-first fallback with an 8 s network timeout (fixed a hang when offline), service
  worker update prompt ("A new version is ready → Reload"), storage usage row in Settings,
  Privacy policy rewritten for the real architecture, auth hardening (involuntary sign-out
  keeps local notes; deliberate sign-out / account switch clears the device; previous
  account's name never carries over), `netlify.toml`, release runbook
  (`docs/04-release.md`) and final report (`docs/05-final-report.md`). Verified on the
  production build offline: all routes, offline note create/edit/reload, AI offline states,
  offline→online sync (confirmed via REST), conflict drill ("Conflicted copy — …"), SW
  update prompt, three auth paths. 119 web tests.
- **Supabase (legacy, friend's):** `wtaxlzrjnjyqklynefjg` — still holds the original
  production data; not migrated yet.
- **Local secrets:** the dev database password is in `.secrets/supabase-db-password.txt`
  (git-ignored, never commit). The browser only ever receives the publishable key.
- **Deploy:** Netlify can build from `apps/web` (`npm run build`, publish `dist`); env vars
  `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are optional because the dev
  project's public URL and publishable key are the built-in defaults.

| Path | What it is |
|---|---|
| `apps/web/` | **New React 19 + TypeScript + Vite front-end** (Phase 1 shell + Phase 2 data layer: Dexie, legacy migration, local-first sync, auth, notes parity). Run `npm run dev` inside it. |
| `supabase/` | Phase 2 SQL migrations (sync tables, triggers, RLS, storage, `delete_my_account`), pgTAP RLS tests and apply/verify steps. See `supabase/README.md`. |
| `PRODUCT.md` | Product truth captured for design work (impeccable init schema). |
| `DESIGN.md` | Navy-and-gold design system: tokens, type, layout, components, known gaps. |
| `baseline/` | The zip your friend sent, extracted untouched (index.html v13, sw.js, manifest, `_headers`, icons). Reference only — do not edit. |
| `docs/01-audit.md` | Audit of the existing app: what it does, how it is built, every data store that must be preserved, findings by severity, what is good. |
| `docs/02-architecture.md` | Target architecture: tech decisions and why, local data model, migration, sync protocol, Supabase schema + RLS, Cloudflare Worker API, quotas, cost numbers, Bible data plan, PWA/offline, testing. |
| `docs/03-roadmap.md` | Phased roadmap with exit criteria, acceptance-criteria mapping, decisions needed, expansion ideas. |
| `architecture.html` | One-page visual architecture diagram + summary cards (open in a browser). |

## Key facts found in the audit (2026-12-26)

- The app is one 139 KB `index.html` with 13 layers of monkey-patching (51 wrapper
  chains, 40+ functions redefined 2–10 times). The live site is 75 KB — older than the
  zip, so the zip contains v10–v13 features not yet deployed.
- Data lives in localStorage key `fn` (one JSON blob), 28 localStorage keys in total,
  IndexedDB `fnbible` (`b` = Bible downloads, `att` = attachments), and Supabase tables
  `profiles, notes, verses, prayers, tasks, marks, contact_requests, referrals` +
  storage bucket `attachments` + RPC `delete_my_account`.
- `_headers` sets `Permissions-Policy: microphone=()` — this **blocks Smart Notes on the
  deployed site** until changed to `microphone=(self)`.
- Sync does `select('*')` on 5 tables with no user filter or pagination (1,000-row cap,
  full download every 30 s), last-write-wins without conflict copies.
- Cloudflare's `@cf/meta/llama-3.2-3b-instruct` (the brief's candidate) is deprecated and
  no longer in the Workers AI catalogue; use `@cf/qwen/qwen3-30b-a3b-fp8` (same price,
  stronger) or `@cf/meta/llama-3.1-8b-instruct-fp8-fast`.
- Workers AI free tier = 10,000 neurons/day ≈ 3 full 45-minute sermons with live analysis
  per day across all users; $5/month Workers Paid ≈ 130 sermons/month.
