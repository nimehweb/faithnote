import { supabase } from './supabase/client'

/**
 * Client for the Faith Note AI Worker (apps/worker). The browser only ever sends the user's
 * Supabase access token; model keys and the service role live on the Worker.
 */
export const DEFAULT_AI_WORKER_URL = 'https://faithnote-ai.nimehweb.workers.dev'

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}

/** Set VITE_AI_WORKER_URL to point at another Worker; an empty string turns AI features off. */
export const AI_WORKER_URL = (env.VITE_AI_WORKER_URL ?? DEFAULT_AI_WORKER_URL).trim().replace(/\/+$/, '')
export const AI_ENABLED = AI_WORKER_URL.length > 0

export type AiErrorCode =
  | 'offline'
  | 'sign_in_required'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'invalid_reference'
  | 'ai_error'
  | 'ai_invalid_response'
  | 'service_unavailable'
  | 'network'
  | 'timeout'
  | 'disabled'
  | 'unknown'

export interface AiQuotaInfo {
  feature?: string
  reason?: string
  used?: number
  limit?: number
  remaining?: number
  reset_at?: string
}

export class AiError extends Error {
  code: AiErrorCode
  status: number
  quota: AiQuotaInfo

  constructor(code: AiErrorCode, message: string, status = 0, quota: AiQuotaInfo = {}) {
    super(message)
    this.name = 'AiError'
    this.code = code
    this.status = status
    this.quota = quota
  }
}

export interface AiUsageSummary {
  feature: string
  used: number
  limit: number
  remaining: number
  reset_at: string
}

export interface TranscribeResult {
  text: string
  duration_seconds: number
  language: string | null
  word_count: number
  usage: AiUsageSummary
}

export type SuggestionKind =
  | 'teaching'
  | 'point'
  | 'scripture'
  | 'definition'
  | 'prayer'
  | 'action'
  | 'question'
  | 'topic'

export type SuggestionSource = 'said' | 'inferred' | 'recommended'

export interface AiScripture {
  ref: string
  text: string | null
  translation: string
  verified: boolean
}

export interface AiSuggestion {
  kind: SuggestionKind
  title: string
  content: string
  source: SuggestionSource
  scripture_ref: string | null
  scripture: AiScripture | null
}

export interface SuggestResult {
  summary: string
  suggestions: AiSuggestion[]
  usage: AiUsageSummary
}

export type AskMode =
  | 'explain'
  | 'related'
  | 'topic'
  | 'sermon_point'
  | 'meditation'
  | 'prayer'
  | 'action'
  | 'continue'

export interface AiAnswerScripture {
  ref: string
  quote: string | null
  why: string | null
  verified: boolean
  translation: string
}

export interface AskResult {
  mode: AskMode
  answer: string
  scriptures: AiAnswerScripture[]
  context: string | null
  application: string | null
  meditation_questions: string[]
  prayer_points: string[]
  follow_up: string[]
  usage: AiUsageSummary
}

export interface AiUsageFeature extends AiUsageSummary {
  unit_label: string
}

export interface AiUsage {
  day: string
  reset_at: string | null
  features: AiUsageFeature[]
}

const KNOWN_ERROR_CODES: AiErrorCode[] = [
  'offline',
  'sign_in_required',
  'quota_exceeded',
  'rate_limited',
  'invalid_reference',
  'ai_error',
  'ai_invalid_response',
  'service_unavailable',
  'network',
  'timeout',
  'disabled',
]

const REQUEST_ERROR_CODES = [
  'invalid_request',
  'invalid_json',
  'audio_too_large',
  'chunk_too_long',
  'unsupported_media_type',
  'empty_audio',
  'unknown_feature',
]

export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

async function accessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession()
    return data.session?.access_token ?? null
  } catch {
    return null
  }
}

async function aiRequest<T>(path: string, init: RequestInit, timeoutMs: number): Promise<T> {
  if (!AI_ENABLED) throw new AiError('disabled', 'AI features are turned off in this build.')
  if (isBrowserOffline()) {
    throw new AiError('offline', 'You are offline. AI will pick up again when you reconnect.')
  }
  const token = await accessToken()
  if (!token) {
    throw new AiError(
      'sign_in_required',
      'Sign in to use Faith Note AI. Your notes keep working without it.',
      401,
    )
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetch(`${AI_WORKER_URL}${path}`, {
      ...init,
      headers: {
        ...((init.headers as Record<string, string> | undefined) ?? {}),
        Authorization: `Bearer ${token}`,
      },
      signal: init.signal ?? controller.signal,
    })
  } catch (err) {
    clearTimeout(timer)
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new AiError('timeout', 'The AI took too long to answer. Please try again.', 0)
    }
    if (isBrowserOffline()) {
      throw new AiError('offline', 'You are offline. AI will pick up again when you reconnect.')
    }
    throw new AiError('network', 'Could not reach Faith Note AI. Check your connection and try again.', 0)
  }
  clearTimeout(timer)

  let body: unknown = null
  try {
    body = await res.json()
  } catch {
    body = null
  }

  if (!res.ok) {
    const b = (body ?? {}) as Record<string, unknown>
    const raw = typeof b.error === 'string' ? b.error : 'unknown'
    let code: AiErrorCode
    if (raw === 'unauthorized') code = 'sign_in_required'
    else if (KNOWN_ERROR_CODES.includes(raw as AiErrorCode)) code = raw as AiErrorCode
    else if (REQUEST_ERROR_CODES.includes(raw)) code = 'ai_error'
    else code = 'unknown'
    const message =
      typeof b.message === 'string' ? b.message : 'Faith Note AI could not complete that request.'
    throw new AiError(code, message, res.status, {
      feature: typeof b.feature === 'string' ? b.feature : undefined,
      reason: typeof b.reason === 'string' ? b.reason : undefined,
      used: typeof b.used === 'number' ? b.used : undefined,
      limit: typeof b.limit === 'number' ? b.limit : undefined,
      remaining: typeof b.remaining === 'number' ? b.remaining : undefined,
      reset_at: typeof b.reset_at === 'string' ? b.reset_at : undefined,
    })
  }

  return body as T
}

/** Send one short audio chunk (10–20 s) for transcription. The audio is not stored. */
export function transcribeChunk(
  blob: Blob,
  opts: { durationMs: number; language?: string; prompt?: string; signal?: AbortSignal },
): Promise<TranscribeResult> {
  const params = new URLSearchParams()
  if (opts.language) params.set('language', opts.language)
  if (opts.prompt) params.set('prompt', opts.prompt)
  const qs = params.toString()
  return aiRequest<TranscribeResult>(
    `/v1/transcribe${qs ? `?${qs}` : ''}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': blob.type || 'audio/webm',
        'X-Audio-Duration-Ms': String(Math.max(1, Math.round(opts.durationMs))),
      },
      body: blob,
      signal: opts.signal,
    },
    60_000,
  )
}

/** Turn the unprocessed transcript into suggestions; refs come back verified against the Bible DB. */
export function suggestFromTranscript(args: {
  transcript: string
  context?: string
  existing?: string[]
  translation?: string
}): Promise<SuggestResult> {
  return aiRequest<SuggestResult>(
    '/v1/suggest',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: args.transcript,
        context: args.context,
        existing: args.existing,
        translation: args.translation,
      }),
    },
    60_000,
  )
}

/** Faith AI study assistant (Phase 6 UI). */
export function askFaithAi(args: {
  mode: AskMode
  input: string
  ref?: string
  translation?: string
  context?: string
}): Promise<AskResult> {
  return aiRequest<AskResult>(
    '/v1/ask',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) },
    90_000,
  )
}

/** Today's usage for the signed-in user (audio seconds, suggestions, Faith AI questions). */
export function getAiUsage(): Promise<AiUsage> {
  return aiRequest<AiUsage>('/v1/usage', { method: 'GET' }, 20_000)
}
