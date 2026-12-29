# Faith Note — Release runbook (Phase 7)

Everything needed to put the rebuilt app in front of real users. Two parts: **A. Deploy**
(what to run, in order) and **B. Production settings** (what to change in Supabase, Cloudflare
and Netlify before announcing the URL).

The new web app lives in `apps/web`; the AI backend in `apps/worker`; the database schema and
tests in `supabase/`. The legacy single-file site stays untouched on Netlify.

## Deployment status (29 Dec 2026 — Vercel)

- **Project:** Vercel `faithnote` (team `ademan2606-9253s-projects`) linked to
  `github.com/nimehweb/faithnote`, production branch `main`. Every push to `main` builds and
  promotes to production automatically.
- **Production URL:** https://faithnote-ademan2606-9253s-projects.vercel.app
  (branch alias https://faithnote-git-main-ademan2606-9253s-projects.vercel.app).
- **Verified on the first deploy** (commit `c6d8383`, state READY): HTML served; CSP,
  `Permissions-Policy: microphone=(self)`, `X-Frame-Options: DENY`, HSTS, nosniff headers
  present; `/notes` rewritten to `index.html`; `/sw.js` served `no-cache`.
- **Worker:** `ALLOWED_ORIGINS` now includes the Vercel production/branch origins plus
  `https://faithnote-*-ademan2606-9253s-projects.vercel.app` (preview deploys) — wildcard
  support added to the Worker and redeployed; CORS preflight from the Vercel origin → 204.
- **Supabase Auth:** Site URL and redirect allow-list now point at the Vercel URL (local
  hosts kept for dev). "Confirm email" is still off (no custom SMTP yet).
- **One manual step left:** the project still has Vercel Authentication (Deployment
  Protection) switched on, so visitors get a 302 to Vercel SSO. Turn it off once:
  **Vercel → faithnote → Settings → Deployment Protection → Vercel Authentication →
  Disabled**. Nothing else is needed for public access.

---

## A. Deploy

### 1. Web app — Vercel (recommended) or Netlify

Both are configured in the repo.

**Vercel.** `vercel.json` exists at the repo root (works when the project's Root Directory is
left at `./`) and in `apps/web` (works when Root Directory is `apps/web`). Both carry the SPA
rewrite and the same headers as `_headers` (CSP, `Permissions-Policy` with
`microphone=(self)`, `sw.js` no-cache, hashed assets immutable) — Vercel ignores Netlify's
`_headers` / `_redirects`, so keep the two `vercel.json` files in sync if headers change.

Dashboard: **vercel.com/new → Import Git Repository → `nimehweb/faithnote`** → leave Root
Directory as `./` (or set `apps/web`) → Framework preset is detected/ignored because the
build command is explicit → add the environment variables below (optional — the app ships
the same defaults) → **Deploy**.

CLI (after `npx vercel login`):

```bash
cd C:/Users/USER/faithnote
npx vercel link --yes --project faithnote
npx vercel env add VITE_SUPABASE_URL production          # paste the value when prompted
npx vercel env add VITE_SUPABASE_PUBLISHABLE_KEY production
npx vercel env add VITE_AI_WORKER_URL production
npx vercel --prod
```

After the first deploy, add the Vercel domain (e.g. `https://faithnote.vercel.app`) to
`ALLOWED_ORIGINS` in `apps/worker/wrangler.jsonc` and run `npx wrangler deploy` in
`apps/worker`, otherwise AI calls from the site get `403 origin_not_allowed`. Preview
deployments (`faithnote-<hash>-<scope>.vercel.app`) are separate origins — add them too if
you want AI on previews. Also update Supabase Auth URLs (B.1) to the Vercel domain.

**Netlify.** `netlify.toml` at the repo root sets `base = "apps/web"`, `command = "npm run build"`,
`publish = "dist"`. Either connect the GitHub repo to Netlify (Site configuration → Build &
deploy → Base directory `apps/web`) or deploy a local build:

```bash
cd apps/web
npm ci
npm run build            # outputs dist/ (includes _headers, _redirects, sw.js, manifest)
npx netlify deploy --prod --dir=dist    # after `npx netlify login` + `netlify link`
```

Set these **environment variables** (Netlify → Site settings → Environment variables):

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://iqktavpbqrvfunciqqbb.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | the project's publishable key (`sb_publishable_…`) |
| `VITE_AI_WORKER_URL` | `https://faithnote-ai.nimehweb.workers.dev` |

Only the publishable (anon) key belongs in the browser; never a service-role key.

The build ships `public/_headers` with the Content-Security-Policy (allows `self`, Supabase,
the Worker origin) and `Permissions-Policy: microphone=(self)` so Smart Notes can record.
`public/_redirects` rewrites every path to `/index.html` for the SPA router.

After the first deploy, check the response headers:

```bash
curl -sI https://faithnote.vercel.app | grep -i "permissions-policy\|content-security-policy"
# Permissions-Policy: …, microphone=(self)
curl -sI https://faithnote.vercel.app/notes | head -1     # 200 (SPA rewrite to index.html)
curl -s -o /dev/null -w "%{http_code}" https://faithnote.vercel.app/sw.js   # 200, Cache-Control: no-cache
```

If the site uses a custom domain (e.g. `app.faithnote.com`), add that origin to
`ALLOWED_ORIGINS` in `apps/worker/wrangler.jsonc`, redeploy the Worker (step 3), and update
the Supabase Auth URL settings (B.1).

### 2. Database — Supabase

Project `iqktavpbqrvfunciqqbb` (EU London). Migrations `0001`–`0007` are already applied to it:

| Migration | What it adds |
|---|---|
| `0001_phase2.sql` | profiles, notes, verses, prayers, tasks, plans, marks, contact_requests, referrals, attachments bucket, RLS policies, sync columns/triggers |
| `0002_delete_account_storage_guard.sql` | storage guard for account deletion |
| `0003_delete_account_revoke_anon.sql` | `delete_my_account` locked down |
| `0004_bible_search_objects.sql` | Bible tables + search objects |
| `0005_bible_search_ranking.sql` | `search_bible` ranking rewrite |
| `0006_ai_quota.sql` | `ai_usage`, `ai_quota_limits`, `ai_ip_usage`, `consume_ai_quota`, `get_ai_usage` |
| `0007_live_notes_columns.sql` | `ai_suggestions.title`, `sermons.summary` |

To apply to another project (e.g. one you control for production), connect through the
pooler (`aws-1-eu-west-2.pooler.supabase.com:5432`, user `postgres.<ref>`), apply the
migrations in order, then re-run the pgTAP suites in `supabase/tests/` (141 tests across
`phase2_rls`, `phase3_bible`, `phase4_ai_quota`, `phase5_sessions`). Bible text is seeded
with `supabase/seed/seed-bible.mjs` (KJV, WEB, BSB, ASV, YLT from bolls.life; cached under
`supabase/seed/.cache/`).

### 3. Worker — Cloudflare

```bash
cd apps/worker
npm ci
npm test                 # 49 tests
npx wrangler deploy      # script faithnote-ai → https://faithnote-ai.nimehweb.workers.dev
```

Secrets (set once per account; never in the repo):

```bash
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put IP_HASH_SECRET
```

`wrangler.jsonc` vars of interest:

| Var | Current value | Note |
|---|---|---|
| `SUPABASE_URL` | project URL | |
| `ALLOWED_ORIGINS` | localhost, `https://faithnote.netlify.app`, Vercel production + branch origins, `https://faithnote-*-ademan2606-9253s-projects.vercel.app` | add a custom domain; `*` entries match one subdomain label |
| `WHISPER_MODEL` | `@cf/openai/whisper-large-v3-turbo` | transcription |
| `LLM_MODEL` | `@cf/zai-org/glm-4.7-flash` | Smart Notes suggestions |
| `LLM_MODEL_ASK` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | Faith AI (works on the Workers **Free** plan) |
| `IP_RATE_LIMIT` / `IP_RATE_WINDOW_SECONDS` | 120 / 3600 | abuse ceiling per hashed IP |

`@cf/deepseek-ai/deepseek-v4.1-flash-1214` (1M context) is wired in as an alternative
`LLM_MODEL_ASK` but returns HTTP 403 `code 5035` on the Workers Free plan. On Workers Paid,
change `LLM_MODEL_ASK` and `LLM_ASK_REASONING_EFFORT=low` and redeploy.

Smoke after deploy:

```bash
curl -s https://faithnote-ai.nimehweb.workers.dev/v1/health
# {"ok":true,...,"models":{"whisper":"…","llm":"…","llm_ask":"…"}}
```

### 4. Order of operations

1. Supabase Auth settings (B.1) → 2. Vercel (or Netlify) build with env vars → 3. Worker
`ALLOWED_ORIGINS` + deploy → 4. Smoke checks (C) → 5. share the URL.

---

## B. Production settings to change before announcing

### B.1 Supabase Auth (Dashboard → Authentication → URL Configuration / Providers → Email)

Current dev-project values (set during Phase 2) are **not production-ready**:

| Setting | Now | Change to |
|---|---|---|
| Site URL | `https://faithnote-ademan2606-9253s-projects.vercel.app` (done) | update if a custom domain is added |
| Redirect URLs | localhost + Vercel production / branch / preview wildcard (done) | add the custom domain if any |
| Confirm email (`mailer_autoconfirm`) | `true` (on) | **off** so new accounts verify their email |

Switching "Confirm email" off requires working email delivery: the built-in Supabase SMTP is
rate-limited to a few messages per hour. Before flipping it, configure custom SMTP
(Authentication → SMTP Settings: e.g. Resend/Brevo/Postmark free tier) so confirmation and
password-reset emails actually arrive. Until then the app works with autoconfirm on —
sign-up logs the user straight in.

### B.2 Workers AI plan and free-tier budget

The Workers Free plan includes 10,000 AI neurons/day shared across the account
(≈ 3 hours of transcription/day in total, not per user). Per-user quotas are already
enforced server-side (`ai_quota_limits`: transcribe 5,400 s, suggest 300 requests, ask 60
requests per day) and can be edited in SQL without a deploy. For more than a pilot group,
move to Workers Paid ($5/month) — it also unlocks the 1M-context DeepSeek model.

### B.3 Monitoring and backups

- **Worker:** Cloudflare dashboard → Workers & Pages → `faithnote-ai` → Logs/metrics
  (requests, errors). Optional uptime check on `/v1/health`.
- **Supabase:** Dashboard → Reports (API, database, auth) and Logs Explorer. Free plan keeps
  daily backups; for point-in-time recovery and guaranteed retention, upgrade the project.
- **Netlify:** deploy notifications + deploy history; roll back by "Publish deploy" on a
  previous deploy.
- **App-level backup:** Settings → Download my data (JSON). The Sync status sheet shows
  pending/failed items.

### B.4 Rollback

- Web: Vercel → Deployments → previous deployment → **Promote to Production** (or
  `npx vercel rollback`); Netlify → Deploys → **Publish deploy**. (The service worker is in
  prompt mode, so open tabs keep working until the user taps Reload on the "A new version of
  Faith Note is ready" toast.)
- Worker: `cd apps/worker && npx wrangler rollback` (or redeploy the previous commit).
- Database: migrations are additive; do not drop columns in a hurry. Restore from backup if
  needed.

---

## C. Release smoke checklist

Run on the deployed URL with the browser devtools:

1. `GET /v1/health` returns 200 with the three model ids.
2. Load the site: service worker installs (`navigator.serviceWorker.controller` set after
   one reload); "Faith Note is ready to work offline" toast appears on the first visit.
3. Go offline (DevTools → Network → Offline): offline banner shows; reload works; Notes,
   Bible (bundled chapter), Prayer, Plans, Growth, Settings all render.
4. Create a note offline, reload, it is still there. Go back online: Sync status shows it
   syncing to the account; the row appears in Supabase `notes`.
5. Faith AI → Explain Proverbs 4:20-22: answer with a **Verified** KJV quote; header shows
   `59/60 left today`.
6. Smart Notes: tap the mic, allow permission, speak one sentence → transcript line appears;
   a suggestion card appears with Explain / Related working; Add inserts it into the note.
7. Install the PWA (Android Chrome menu → Install app; iPhone Safari → Share → Add to Home
   Screen), open it standalone, confirm it loads and the mic works.
8. Settings → Storage on this device shows a usage row; Privacy shows the AI disclosure.

---

## D. What is still open after this phase

See `docs/05-final-report.md` §6 for the full list. The main ones:

- Netlify production deploy and production Supabase Auth settings (needs the site
  owner's accounts — steps above).
- Real-device testing (iPhone Safari, Android Chrome, installed PWA) over mobile data.
- A 45-minute live session on a mid-range Android over 4G.
- Optional "Record & Listen" audio mode and syncing of `sermons` / `transcripts` /
  `ai_suggestions` between devices (currently local-only).
- Migrating the friend's legacy Supabase project (`wtaxlzrjnjyqklynefjg`, inaccessible)
  to this project if that is desired.
