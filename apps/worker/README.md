# Faith Note AI Worker (`apps/worker`)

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

| Role | Model | Notes |
| --- | --- | --- |
| Speech | `@cf/openai/whisper-large-v3-turbo` | Base64 `audio` input, optional `language`, `initial_prompt`. ~46.63 neurons / audio minute; $0.000513 / min. |
| Text | `@cf/zai-org/glm-4.7-flash` | 131k context, $0.0605 / M input tokens, $0.40 / M output tokens. Chosen because `@cf/qwen/qwen3-30b-a3b-fp8` is no longer available and it is ~5× cheaper than `llama-3.3-70b-instruct-fp8-fast`. |

Switch models with the `LLM_MODEL` / `WHISPER_MODEL` vars in `wrangler.jsonc` — no code
change. JSON output is requested in the prompt and validated with zod (one automatic repair
retry on invalid JSON).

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
npm test              # 44 unit tests, mocked AI + Supabase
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

## Not yet verified

The Worker has been tested end-to-end with mocked Workers AI and Supabase responses
(`npm test`). Real-model calls (Whisper accuracy on Nigerian-accented English, LLM
suggestion quality, actual neuron usage) need a Cloudflare account and are the first
thing to run after `wrangler deploy`.
