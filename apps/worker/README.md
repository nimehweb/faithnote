# Faith Note AI Worker (`apps/worker`)

**Deployed:** https://faithnote-ai.nimehweb.workers.dev (Cloudflare account `ab849575f39da47e3bd3fd35a3940765`,
workers.dev subdomain `nimehweb`, Workers **Free** plan). Secrets `SUPABASE_SERVICE_ROLE_KEY`
and `IP_HASH_SECRET` are set on the Worker; local copies live in the git-ignored `.secrets/`.

Cloudflare Worker that sits between the Faith Note app and Workers AI. The browser never
sees an AI key: it sends its Supabase access token, the Worker verifies it, checks the
user's daily quota and the caller's IP rate limit, then calls the model.

Built with Hono + zod + jose. Runs on the Workers free plan (Workers AI free tier:
10,000 neurons/day on the account).

## Endpoints

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/v1/health` | none | Liveness + configured model ids. |
| `GET` | `/v1/usage` | Supabase JWT | Today's usage per feature (used / limit / remaining / reset_at). |
| `POST` | `/v1/transcribe` | Supabase JWT | Audio chunk (raw body, `audio/webm` etc., ≤ 10 MB, ≤ 5 min) → Whisper large-v3-turbo → text. |
| `POST` | `/v1/suggest` | Supabase JWT | Transcript slice → structured note suggestions (teaching, point, scripture, definition, prayer, action, question, topic) with every Bible reference verified against `bible_verses`. |
| `POST` | `/v1/ask` | Supabase JWT | Faith AI study assistant (`mode`: `explain`, `related`, `topic`, `sermon_point`, `meditation`, `prayer`, `action`, `continue`). Grounded in verified Scripture text; every quoted verse is replaced by the database text. |

Errors are JSON `{ error, message, ...extra }`:

- `400 invalid_request | invalid_json | invalid_reference | empty_audio | chunk_too_long`
- `401 unauthorized` (missing / expired / forged token)
- `403 origin_not_allowed`
- `413 audio_too_large`
- `415 unsupported_media_type`
- `429 quota_exceeded | rate_limited` (with `feature`, `used`, `limit`, `remaining`, `reset_at`)
- `502 ai_error | ai_invalid_response | service_error`

### Models

| Role | Var | Model (free plan) | Notes |
| --- | --- | --- | --- |
| Speech | `WHISPER_MODEL` | `@cf/openai/whisper-large-v3-turbo` | Base64 `audio` input, optional `language`, `initial_prompt`. $0.000513 / audio min. |
| Suggestions (`/v1/suggest`) | `LLM_MODEL` | `@cf/zai-org/glm-4.7-flash` + `LLM_THINKING=off` | $0.0605 / M in, $0.40 / M out. ~13 neurons, ~3 s for a typical slice. |
| Faith AI (`/v1/ask`) | `LLM_MODEL_ASK` | `@cf/meta/llama-3.3-70b-instruct-fp8-fast` | 24k context, JSON mode. $0.293 / M in, $2.253 / M out. ~73 neurons, ~6 s for an explanation. Falls back to `LLM_MODEL` if unset. |

**Free plan limit — important:** `@cf/deepseek-ai/deepseek-v4.1-flash-1214` is in the
catalogue (1M context, JSON schema, zero retention) but **not available on the Workers Free
plan**: calls fail with `403 … not available on the Workers Free plan` (code 5035). To use
it, upgrade the plan, set `LLM_MODEL_ASK=@cf/deepseek-ai/deepseek-v4.1-flash-1214` and
`LLM_ASK_REASONING_EFFORT=low` (DeepSeek defaults to `high` reasoning; remove
`LLM_ASK_THINKING`).

**Thinking / reasoning models:** GLM-4.7-Flash, Gemma 4, gpt-oss and DeepSeek default to
heavy hidden reasoning and will spend the whole `max_tokens` budget thinking (empty
`content`). `LLM_THINKING=off` sends `chat_template_kwargs: { enable_thinking: false }`,
which fixed GLM for suggestions (without it the reply was empty). For models that take
`reasoning_effort`, `LLM_REASONING_EFFORT` / `LLM_ASK_REASONING_EFFORT` pass it through
(`none` | `low` | `high` | `max`).

**Free-plan eval (same prompts, measured 2026-12-27):**

| Model | Suggest call | Ask call | Verdict |
| --- | --- | --- | --- |
| `glm-4.7-flash` + thinking off | 13.3 neurons, 3.1 s, valid JSON | 21.9 neurons, 4.8 s | cheapest; used for suggestions |
| `gemma-4-26b-a4b-it` + thinking off | 13.1 neurons, 8.1 s | — | slower |
| `mistral-small-3.1-24b-instruct` | 22.8 neurons, 4.8 s | 42.9 neurons, 10.8 s | good backup |
| `llama-3.3-70b-instruct-fp8-fast` | 58.8 neurons, 7.7 s | 72.9 neurons, 6.1 s | best answer quality; used for Faith AI |
| `gpt-oss-20b` | thinking on by default (empty without off) | — | not evaluated further |
| `deepseek-v4.1-flash-1214` | — | — | **403 on Free plan** |

Neurons are the free-tier unit (10,000/day for the whole account; 1 neuron ≈ $0.000011).
At ~13 neurons per suggestion and ~73 per Faith AI answer, one heavy user can use a few
thousand neurons a day — the per-user limits in `ai_quota_limits` exist to protect the
shared daily budget.

Switch models with the vars in `wrangler.jsonc` — no code change. JSON output is requested
in the prompt and validated with zod (one automatic repair retry on invalid JSON).

### Security model

- **Auth:** Supabase access token verified against the project's JWKS
  (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`, ES256) with issuer + audience checks.
- **Secrets in the Worker only:** `SUPABASE_SERVICE_ROLE_KEY` (quota RPC + `bible_verses`
  lookups) and optional `IP_HASH_SECRET`. Nothing secret is in `wrangler.jsonc` vars.
- **CORS allow-list:** `ALLOWED_ORIGINS` (comma-separated). Requests from other browser
  origins get `403`.
- **Quotas (Supabase migration `0006_ai_quota.sql`):** one atomic RPC
  (`consume_ai_quota`) checks a per-IP fixed window (120 req/hour, IP stored only as an
  HMAC-SHA256 hash) and a per-user UTC-day limit, then records usage metadata
  (feature, model, units, tokens, neurons). Defaults: `transcribe` 5,400 s (90 min) of
  audio, `suggest` 300 requests, `ask` 60 requests per user per day. Change the numbers
  in `public.ai_quota_limits` — no deploy needed.
- **No content leaves the Worker to storage:** transcripts, prompts and answers are never
  written to Supabase or logged. Logs carry only request id, path, status, duration and
  user id. Audio is processed by Workers AI and not retained by Cloudflare (zero data
  retention on both models).
- **Input limits:** transcript ≤ 12,000 chars, ask input ≤ 4,000 chars, ≤ 30 existing
  titles, audio ≤ 10 MB / 5 min per chunk.

## Run locally

```bash
cd apps/worker
npm install
npm test              # 49 unit tests, mocked AI + Supabase
npx wrangler dev      # local Worker (AI binding works on the real account once logged in)
```

For local dev put secrets in `apps/worker/.dev.vars` (git-ignored):

```ini
SUPABASE_SERVICE_ROLE_KEY=<service_role key of the Supabase project>
IP_HASH_SECRET=<any long random string>
```

## Deploy

```bash
cd apps/worker
npx wrangler login                       # opens the browser once
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put IP_HASH_SECRET
npx wrangler deploy
```

`wrangler deploy` prints the Worker URL (default `https://faithnote-ai.<subdomain>.workers.dev`).
Then:

1. Add that origin to `ALLOWED_ORIGINS` in `wrangler.jsonc` if the app is served from a
   new domain, and redeploy.
2. Set `VITE_AI_WORKER_URL` in the web app's environment (Netlify + local `.env.local`).

### Smoke tests against the deployed Worker

```bash
curl https://faithnote-ai.<subdomain>.workers.dev/v1/health

TOKEN=<a signed-in user's Supabase access token>
curl -H "Authorization: Bearer $TOKEN" \
     https://faithnote-ai.<subdomain>.workers.dev/v1/usage

# 15 seconds of audio as webm/opus
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: audio/webm" \
     -H "X-Audio-Duration-Ms: 15000" --data-binary @chunk.webm \
     "https://faithnote-ai.<subdomain>.workers.dev/v1/transcribe?language=en"

curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"transcript":"Pay attention to the Word of God. What you give your attention to shapes your life."}' \
     https://faithnote-ai.<subdomain>.workers.dev/v1/suggest

curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
     -d '{"mode":"explain","input":"Explain this passage","ref":"Proverbs 4:20-22"}' \
     https://faithnote-ai.<subdomain>.workers.dev/v1/ask
```

## Live smoke test (2026-12-27, deployed Worker)

| Check | Result |
| --- | --- |
| `GET /v1/health` | 200, models `whisper=…turbo`, `llm=glm-4.7-flash`, `llm_ask=llama-3.3-70b-instruct-fp8-fast` |
| CORS `OPTIONS` from `http://localhost:5173` | 204 with `Access-Control-Allow-Origin` + headers |
| Request from `https://evil.example` | 403 `origin_not_allowed` |
| `GET /v1/usage` without token | 401 `unauthorized` |
| `POST /v1/transcribe` (8.6 s TTS WAV, `audio/wav`, `X-Audio-Duration-Ms`) | 200 in 4.4 s; transcript matched the spoken sentence word for word; charged 9 audio-seconds |
| `POST /v1/suggest` (sermon slice) | 200 in 5.5 s; 5 suggestions (`said`/`recommended`), Proverbs 4:20-22 verified against KJV text |
| `POST /v1/ask` (explain, ref Proverbs 4:20-22) | 200 in 10.5 s; answer + context + application + 2 meditation questions + 2 prayer points + follow-up; scripture quote replaced by the KJV database text and marked `verified: true` |
| `ai_usage` rows | metadata only: feature, model, units (9 s / 1 / 1), tokens, neurons — no transcript, prompt or answer |
| `ai_ip_usage` rows | one HMAC hash (40 hex chars) + window + request count |

Known gaps: `input_tokens` / `output_tokens` / `neurons` are stored as 0 (quota is consumed
before the model call, so usage is enforced by units only); a follow-up update after the
call would fill them in. Whisper accuracy on real Nigerian-accented sermon audio has not
been measured yet (the test used Windows TTS speech). The `workers.dev` certificate takes
about a minute to become valid after first deploy.
