import { Hono, type Context } from 'hono'
import type { ZodType } from 'zod'
import type { Env } from './env'
import { requireUser } from './lib/auth'
import { clientIp, HttpError, toBase64 } from './lib/http'
import { runJson } from './lib/llm'
import { ASK_SYSTEM, buildAskUser, buildSuggestUser, SUGGEST_SYSTEM } from './lib/prompts'
import { enforceQuota, usageSummary } from './lib/quota'
import {
  AskOutputSchema,
  AskRequestSchema,
  resolveTranslation,
  SuggestOutputSchema,
  SuggestRequestSchema,
} from './lib/schemas'
import { getUsage, verifyReference } from './lib/supabase'

export type AppEnv = {
  Bindings: Env
  Variables: { requestId: string; userId?: string }
}

const MAX_AUDIO_BYTES = 10 * 1024 * 1024
const MAX_AUDIO_SECONDS = 300

function parseBody<T>(schema: ZodType<T>, body: unknown): T {
  const checked = schema.safeParse(body)
  if (!checked.success) {
    const first = checked.error.issues[0]
    const where = first && first.path.length > 0 ? `${first.path.join('.')}: ` : ''
    throw new HttpError(400, 'invalid_request', `${where}${first?.message ?? 'Invalid request body.'}`)
  }
  return checked.data
}

async function readJson(c: Context<AppEnv>): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    throw new HttpError(400, 'invalid_json', 'The request body must be valid JSON.')
  }
}

function parseOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

/**
 * Allow-list matching: exact origins, `*` for anything, and entries containing `*` as a
 * subdomain wildcard (e.g. `https://faithnote-*-scope.vercel.app` matches preview deploys).
 * `*` never crosses a `/`, so a wildcard entry cannot match a look-alike host path or another domain.
 */
function originAllowed(allowed: string[], origin: string): boolean {
  for (const entry of allowed) {
    if (entry === '*' || entry === origin) return true
    if (!entry.includes('*')) continue
    // Single-wildcard entries match one subdomain segment: https://app-*-scope.vercel.app
    const parts = entry.split('*')
    if (parts.length !== 2) continue
    const [before, after] = parts
    if (origin.length <= before.length + after.length) continue
    if (!origin.startsWith(before) || !origin.endsWith(after)) continue
    const middle = origin.slice(before.length, origin.length - after.length)
    if (middle.length > 0 && middle.length <= 80 && !middle.includes('/')) return true
  }
  return false
}

function estimateAudioSeconds(bytes: number, contentType: string): number {
  if (contentType === 'audio/wav' || contentType === 'audio/x-wav' || contentType === 'audio/wave') {
    return Math.ceil(bytes / 32000)
  }
  if (contentType === 'audio/mpeg' || contentType === 'audio/mp3') return Math.ceil(bytes / 16000)
  return Math.ceil(bytes / 8000) // webm/opus, mp4/aac, ogg ~ 64 kbps
}

export const app = new Hono<AppEnv>()

// ---------------------------------------------------------------------------
// Request id, CORS allow-list, metadata-only logging
// ---------------------------------------------------------------------------

app.use('*', async (c, next) => {
  const requestId = crypto.randomUUID()
  c.set('requestId', requestId)
  c.header('X-Request-Id', requestId)
  c.header('Cache-Control', 'no-store')

  const origin = c.req.header('origin') ?? null
  const allowed = parseOrigins(c.env.ALLOWED_ORIGINS)
  if (origin) {
    const ok = originAllowed(allowed, origin)
    if (!ok) {
      return c.json({ error: 'origin_not_allowed', message: 'This origin is not allowed to call Faith Note AI.' }, 403)
    }
    c.header('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : origin)
    c.header('Vary', 'Origin')
    c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Audio-Duration-Ms')
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    c.header('Access-Control-Max-Age', '86400')
  }
  if (c.req.method === 'OPTIONS') return c.body(null, 204)

  const started = Date.now()
  await next()
  // Metadata only: no transcript, prompt or answer text is ever logged.
  console.log(
    JSON.stringify({
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Date.now() - started,
      userId: c.get('userId') ?? null,
    }),
  )
})

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message, ...(err.extra ?? {}) }, err.status as 400)
  }
  console.error(
    JSON.stringify({
      requestId: c.get('requestId'),
      error: err instanceof Error ? err.name : 'unknown',
      message: err instanceof Error ? err.message.slice(0, 200) : '',
    }),
  )
  return c.json({ error: 'internal_error', message: 'Something went wrong on our side. Please try again.' }, 500)
})

app.notFound((c) => c.json({ error: 'not_found', message: 'Unknown endpoint.' }, 404))

// ---------------------------------------------------------------------------
// Health (no auth)
// ---------------------------------------------------------------------------

app.get('/v1/health', (c) =>
  c.json({
    ok: true,
    service: 'faithnote-ai',
    models: {
      whisper: c.env.WHISPER_MODEL,
      llm: c.env.LLM_MODEL,
      llm_ask: c.env.LLM_MODEL_ASK || c.env.LLM_MODEL,
    },
    time: new Date().toISOString(),
  }),
)

// ---------------------------------------------------------------------------
// Usage (auth)
// ---------------------------------------------------------------------------

app.get('/v1/usage', async (c) => {
  const user = await requireUser(c.req.raw, c.env)
  c.set('userId', user.id)
  const rows = await getUsage(c.env, user.id)
  return c.json({
    day: new Date().toISOString().slice(0, 10),
    reset_at: rows[0]?.reset_at ?? null,
    features: rows.map((r) => ({
      feature: r.feature,
      unit_label: r.unit_label,
      used: Number(r.used),
      limit: Number(r.quota_limit),
      remaining: Number(r.remaining),
      reset_at: r.reset_at,
    })),
  })
})

// ---------------------------------------------------------------------------
// Transcribe: temporary audio chunk → Whisper large-v3-turbo → text
// ---------------------------------------------------------------------------

app.post('/v1/transcribe', async (c) => {
  const user = await requireUser(c.req.raw, c.env)
  c.set('userId', user.id)

  const contentType = (c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()
  const isAudio = contentType.startsWith('audio/') || contentType === 'application/octet-stream'
  if (!isAudio) {
    throw new HttpError(
      415,
      'unsupported_media_type',
      'Send the audio chunk as audio/webm, audio/mp4, audio/mpeg, audio/wav or audio/ogg.',
    )
  }

  const buffer = await c.req.raw.arrayBuffer()
  if (buffer.byteLength === 0) throw new HttpError(400, 'empty_audio', 'No audio was received.')
  if (buffer.byteLength > MAX_AUDIO_BYTES) {
    throw new HttpError(413, 'audio_too_large', 'Audio chunks must be 10 MB or smaller. Record in shorter chunks.')
  }

  const durationHeader = c.req.header('x-audio-duration-ms') ?? c.req.query('duration_ms')
  let seconds = durationHeader ? Math.ceil(Number(durationHeader) / 1000) : estimateAudioSeconds(buffer.byteLength, contentType)
  if (!Number.isFinite(seconds) || seconds <= 0) seconds = 1
  if (seconds > MAX_AUDIO_SECONDS) {
    throw new HttpError(400, 'chunk_too_long', 'Send audio in chunks of 5 minutes or less.')
  }

  const quota = await enforceQuota(c, {
    userId: user.id,
    feature: 'transcribe',
    units: seconds,
    model: c.env.WHISPER_MODEL,
  })

  const language = (c.req.query('language') ?? '').trim().toLowerCase()
  const initialPrompt = (c.req.query('prompt') ?? '').trim().slice(0, 500)
  const input: Record<string, unknown> = { audio: toBase64(new Uint8Array(buffer)) }
  if (/^[a-z]{2,3}$/.test(language)) input.language = language
  if (initialPrompt) input.initial_prompt = initialPrompt

  let raw: unknown
  try {
    raw = await c.env.AI.run(c.env.WHISPER_MODEL, input)
  } catch {
    throw new HttpError(
      502,
      'ai_error',
      'Transcription is unavailable right now. Keep writing — your notes are safe and listening will resume.',
    )
  }

  const result = (raw ?? {}) as Record<string, unknown>
  const info = (result.transcription_info ?? {}) as Record<string, unknown>
  const text = String(result.text ?? '').trim()
  const actualDuration = Number(info.duration)
  return c.json({
    text,
    duration_seconds: Number.isFinite(actualDuration) && actualDuration > 0 ? actualDuration : seconds,
    language: typeof info.language === 'string' ? info.language : language || null,
    word_count: Number(result.word_count ?? (text ? text.split(/\s+/).length : 0)),
    usage: usageSummary(quota, 'transcribe'),
  })
})

// ---------------------------------------------------------------------------
// Suggest: transcript slice → structured suggestions, refs verified
// ---------------------------------------------------------------------------

app.post('/v1/suggest', async (c) => {
  const user = await requireUser(c.req.raw, c.env)
  c.set('userId', user.id)

  const body = parseBody(SuggestRequestSchema, await readJson(c))
  const translation = resolveTranslation(body.translation, c.env.DEFAULT_TRANSLATION)

  const quota = await enforceQuota(c, {
    userId: user.id,
    feature: 'suggest',
    units: 1,
    model: c.env.LLM_MODEL,
  })

  const run = await runJson(c.env, {
    system: SUGGEST_SYSTEM,
    user: buildSuggestUser({ transcript: body.transcript, context: body.context, existing: body.existing }),
    schema: SuggestOutputSchema,
    model: c.env.LLM_MODEL,
    reasoningEffort: c.env.LLM_REASONING_EFFORT,
    thinking: c.env.LLM_THINKING === 'off' ? 'off' : undefined,
    maxTokens: 900,
  })

  const existing = new Set((body.existing ?? []).map((s) => s.trim().toLowerCase()))
  const seen = new Set<string>()
  const picked = run.data.suggestions
    .filter((s) => {
      if (s.kind === 'scripture' && !s.scripture_ref) return false
      const key = s.title.trim().toLowerCase()
      if (existing.has(key) || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, 6)

  const suggestions = await Promise.all(
    picked.map(async (s) => {
      let scripture: { ref: string; text: string | null; translation: string; verified: boolean } | null = null
      if (s.scripture_ref) {
        const v = await verifyReference(c.env, s.scripture_ref, translation)
        scripture = {
          ref: v.verified ? v.ref : s.scripture_ref,
          text: v.verified ? v.text : null,
          translation,
          verified: v.verified,
        }
      }
      return {
        kind: s.kind,
        title: s.title,
        content: s.content,
        source: s.source,
        scripture_ref: s.scripture_ref ?? null,
        scripture,
      }
    }),
  )

  return c.json({
    summary: run.data.summary,
    suggestions,
    usage: usageSummary(quota, 'suggest'),
  })
})

// ---------------------------------------------------------------------------
// Ask: Faith AI study assistant, grounded in verified Scripture text
// ---------------------------------------------------------------------------

app.post('/v1/ask', async (c) => {
  const user = await requireUser(c.req.raw, c.env)
  c.set('userId', user.id)

  const body = parseBody(AskRequestSchema, await readJson(c))
  const translation = resolveTranslation(body.translation, c.env.DEFAULT_TRANSLATION)

  let scriptureBlock: string | undefined
  if (body.ref) {
    const passage = await verifyReference(c.env, body.ref, translation, 45)
    if (!passage.verified) {
      throw new HttpError(
        400,
        'invalid_reference',
        `I couldn't find "${body.ref}" in the Bible database. Check the book, chapter and verse.`,
      )
    }
    scriptureBlock = `${passage.ref} (${translation}):\n${passage.text}`
  }

  const askModel = c.env.LLM_MODEL_ASK || c.env.LLM_MODEL
  const quota = await enforceQuota(c, {
    userId: user.id,
    feature: 'ask',
    units: 1,
    model: askModel,
  })

  const run = await runJson(c.env, {
    system: ASK_SYSTEM,
    user: buildAskUser({
      mode: body.mode,
      input: body.input,
      translation,
      scriptureBlock,
      context: body.context,
    }),
    schema: AskOutputSchema,
    model: askModel,
    reasoningEffort: c.env.LLM_ASK_REASONING_EFFORT,
    thinking: c.env.LLM_ASK_THINKING === 'off' ? 'off' : undefined,
    maxTokens: 1400,
  })

  const scriptures = await Promise.all(
    run.data.scriptures.slice(0, 5).map(async (s) => {
      const v = await verifyReference(c.env, s.ref, translation)
      if (!v.verified) {
        return { ref: s.ref, quote: null, why: s.why ?? null, verified: false, translation }
      }
      return { ref: v.ref, quote: v.text, why: s.why ?? null, verified: true, translation }
    }),
  )

  return c.json({
    mode: body.mode,
    answer: run.data.answer,
    scriptures,
    context: run.data.context ?? null,
    application: run.data.application ?? null,
    meditation_questions: run.data.meditation_questions ?? [],
    prayer_points: run.data.prayer_points ?? [],
    follow_up: run.data.follow_up ?? [],
    usage: usageSummary(quota, 'ask'),
  })
})

export default app
