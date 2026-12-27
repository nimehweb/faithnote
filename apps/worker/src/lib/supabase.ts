import type { Env } from '../env'
import { formatReference, parseReference } from './books'
import { HttpError } from './http'

const MAX_REFERENCE_VERSES = 15

function baseUrl(env: Env): string {
  return env.SUPABASE_URL.replace(/\/+$/, '')
}

function serviceHeaders(env: Env): Record<string, string> {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    Accept: 'application/json',
  }
}

export async function sbRpc<T>(env: Env, fn: string, body: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${baseUrl(env)}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { ...serviceHeaders(env), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new HttpError(502, 'service_unavailable', 'Could not reach the Faith Note service. Please try again.')
  }
  if (!res.ok) {
    throw new HttpError(502, 'service_error', 'The Faith Note service returned an error. Please try again.', {
      status: res.status,
    })
  }
  return (await res.json()) as T
}

export async function sbSelect<T>(env: Env, pathAndQuery: string): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${baseUrl(env)}/rest/v1/${pathAndQuery}`, {
      method: 'GET',
      headers: serviceHeaders(env),
    })
  } catch {
    throw new HttpError(502, 'service_unavailable', 'Could not reach the Faith Note service. Please try again.')
  }
  if (!res.ok) {
    throw new HttpError(502, 'service_error', 'The Faith Note service returned an error. Please try again.', {
      status: res.status,
    })
  }
  return (await res.json()) as T
}

// ---------------------------------------------------------------------------
// Quota
// ---------------------------------------------------------------------------

export interface QuotaResult {
  allowed: boolean
  reason: string | null
  used: number
  quota_limit: number
  remaining: number
  reset_at: string
  ip_remaining: number | null
}

export interface ConsumeParams {
  userId: string
  feature: string
  units: number
  model?: string
  inputTokens?: number
  outputTokens?: number
  neurons?: number
  ipHash?: string | null
  ipLimit?: number
  ipWindowSeconds?: number
}

export async function consumeQuota(env: Env, p: ConsumeParams): Promise<QuotaResult> {
  const rows = await sbRpc<QuotaResult[] | QuotaResult>(env, 'consume_ai_quota', {
    p_user_id: p.userId,
    p_feature: p.feature,
    p_units: p.units,
    p_model: p.model ?? '',
    p_input_tokens: p.inputTokens ?? 0,
    p_output_tokens: p.outputTokens ?? 0,
    p_neurons: p.neurons ?? 0,
    p_ip_hash: p.ipHash ?? null,
    p_ip_limit: p.ipLimit ?? 0,
    p_ip_window_seconds: p.ipWindowSeconds ?? 3600,
  })
  const row = Array.isArray(rows) ? rows[0] : rows
  if (!row || typeof row.allowed !== 'boolean') {
    throw new HttpError(502, 'service_error', 'The Faith Note service returned an unexpected response.')
  }
  return row
}

export interface UsageRow {
  feature: string
  unit_label: string
  used: number
  quota_limit: number
  remaining: number
  reset_at: string
}

export async function getUsage(env: Env, userId: string): Promise<UsageRow[]> {
  const rows = await sbRpc<UsageRow[]>(env, 'get_ai_usage', { p_user_id: userId })
  return Array.isArray(rows) ? rows : []
}

// ---------------------------------------------------------------------------
// Scripture verification against bible_verses
// ---------------------------------------------------------------------------

export interface VerifiedScripture {
  ref: string
  book: string
  chapter: number
  verses: { v: number; t: string }[]
  /** "20 My son, attend to my words; ... 21 ..." — verse numbers included for prompts. */
  text: string
  translation: string
  verified: boolean
}

export async function verifyReference(
  env: Env,
  rawRef: string,
  translation: string,
  maxVerses: number = MAX_REFERENCE_VERSES,
): Promise<VerifiedScripture> {
  const parsed = parseReference(rawRef)
  const fallback: VerifiedScripture = {
    ref: rawRef.trim(),
    book: parsed?.book ?? '',
    chapter: parsed?.chapter ?? 0,
    verses: [],
    text: '',
    translation,
    verified: false,
  }
  if (!parsed) return fallback

  let query =
    `bible_verses?select=verse,text&translation=eq.${encodeURIComponent(translation)}` +
    `&book=eq.${parsed.bookNumber}&chapter=eq.${parsed.chapter}`
  if (parsed.verseStart != null) {
    const end = parsed.verseEnd ?? parsed.verseStart
    query += `&verse=gte.${parsed.verseStart}&verse=lte.${end}`
  }
  query += `&order=verse.asc&limit=${maxVerses}`

  try {
    const rows = await sbSelect<{ verse: number; text: string }[]>(env, query)
    if (!Array.isArray(rows) || rows.length === 0) return fallback
    const verses = rows.map((r) => ({ v: Number(r.verse), t: String(r.text) }))
    return {
      ref: formatReference(parsed, verses[verses.length - 1].v),
      book: parsed.book,
      chapter: parsed.chapter,
      verses,
      text: verses.map((v) => `${v.v} ${v.t}`).join(' '),
      translation,
      verified: true,
    }
  } catch {
    return fallback
  }
}
