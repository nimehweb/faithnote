import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app'
import { aiRunMock, fakeSupabase, jwksJson, makeEnv, okQuota, signToken, USER_ID } from './helpers'

let supa: ReturnType<typeof fakeSupabase>
let token: string
let jwks: string

beforeEach(async () => {
  supa = fakeSupabase()
  supa.quota = okQuota({ quota_limit: 5400, used: 15, remaining: 5385 })
  token = await signToken()
  jwks = await jwksJson()
  vi.stubGlobal('fetch', supa.fetch)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function postTranscribe(
  env: ReturnType<typeof makeEnv>,
  opts: { bytes?: Uint8Array; contentType?: string; headers?: Record<string, string>; query?: string } = {},
) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': opts.contentType ?? 'audio/webm',
    'cf-connecting-ip': '203.0.113.9',
    ...(opts.headers ?? {}),
  }
  return app.request(
    `/v1/transcribe${opts.query ?? ''}`,
    { method: 'POST', headers, body: opts.bytes ?? new Uint8Array([1, 2, 3, 4]) },
    env,
  )
}

describe('POST /v1/transcribe', () => {
  it('transcribes a chunk with Whisper and charges the audio seconds', async () => {
    const ai = aiRunMock(() => ({
      text: 'Pay attention to the Word of God.',
      word_count: 8,
      transcription_info: { language: 'en', duration: 12.4 },
    }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })

    const res = await postTranscribe(env, {
      headers: { 'X-Audio-Duration-Ms': '15000' },
      query: '?language=en&prompt=Sunday+sermon',
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.text).toBe('Pay attention to the Word of God.')
    expect(body.duration_seconds).toBe(12.4)
    expect(body.language).toBe('en')
    expect(body.usage).toMatchObject({ feature: 'transcribe', limit: 5400 })

    // AI binding received base64 audio, the language and the prompt.
    expect(ai.run).toHaveBeenCalledTimes(1)
    const [model, input] = ai.run.mock.calls[0] as [string, Record<string, unknown>]
    expect(model).toBe('@cf/openai/whisper-large-v3-turbo')
    expect(typeof input.audio).toBe('string')
    expect(atob(String(input.audio))).toBe(String.fromCharCode(1, 2, 3, 4))
    expect(input.language).toBe('en')
    expect(input.initial_prompt).toBe('Sunday sermon')

    // Quota: 15 seconds of audio, user from the JWT, hashed IP (never the raw address).
    const rpc = supa.calls.find((c) => c.url.pathname === '/rest/v1/rpc/consume_ai_quota')
    const args = rpc?.body as Record<string, unknown>
    expect(args).toMatchObject({ p_user_id: USER_ID, p_feature: 'transcribe', p_units: 15, p_model: '@cf/openai/whisper-large-v3-turbo' })
    expect(String(args.p_ip_hash)).toMatch(/^[0-9a-f]{40}$/)
    expect(String(args.p_ip_hash)).not.toContain('203.0.113')
  })

  it('estimates duration from the byte size when no duration header is sent', async () => {
    const ai = aiRunMock(() => ({ text: 'hello' }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    // 24,000 bytes of webm/opus at ~64 kbps ≈ 3 seconds
    const res = await postTranscribe(env, { bytes: new Uint8Array(24000) })
    expect(res.status).toBe(200)
    const rpc = supa.calls.find((c) => c.url.pathname === '/rest/v1/rpc/consume_ai_quota')
    expect((rpc?.body as { p_units: number }).p_units).toBe(3)
  })

  it('rejects non-audio content types', async () => {
    const env = makeEnv({ SUPABASE_JWKS: jwks })
    const res = await postTranscribe(env, { contentType: 'application/json' })
    expect(res.status).toBe(415)
    expect(((await res.json()) as any).error).toBe('unsupported_media_type')
  })

  it('rejects empty audio', async () => {
    const env = makeEnv({ SUPABASE_JWKS: jwks })
    const res = await postTranscribe(env, { bytes: new Uint8Array(0) })
    expect(res.status).toBe(400)
    expect(((await res.json()) as any).error).toBe('empty_audio')
  })

  it('rejects chunks over 10 MB', async () => {
    const env = makeEnv({ SUPABASE_JWKS: jwks })
    const res = await postTranscribe(env, { bytes: new Uint8Array(10 * 1024 * 1024 + 1) })
    expect(res.status).toBe(413)
    expect(((await res.json()) as any).error).toBe('audio_too_large')
  })

  it('rejects chunks longer than 5 minutes', async () => {
    const env = makeEnv({ SUPABASE_JWKS: jwks })
    const res = await postTranscribe(env, { headers: { 'X-Audio-Duration-Ms': '301000' } })
    expect(res.status).toBe(400)
    expect(((await res.json()) as any).error).toBe('chunk_too_long')
  })

  it('requires a signed-in user before touching the AI', async () => {
    const ai = aiRunMock(() => ({ text: 'should not run' }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await app.request(
      '/v1/transcribe',
      { method: 'POST', headers: { 'Content-Type': 'audio/webm' }, body: new Uint8Array([1]) },
      env,
    )
    expect(res.status).toBe(401)
    expect(ai.run).not.toHaveBeenCalled()
    expect(supa.calls.some((c) => c.url.pathname.includes('consume_ai_quota'))).toBe(false)
  })

  it('returns a friendly 429 when the daily audio limit is reached', async () => {
    supa.quota = okQuota({ allowed: false, reason: 'user_daily_limit', used: 5400, quota_limit: 5400, remaining: 0 })
    const ai = aiRunMock(() => ({ text: 'should not run' }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postTranscribe(env)
    expect(res.status).toBe(429)
    const body = (await res.json()) as any
    expect(body.error).toBe('quota_exceeded')
    expect(body.feature).toBe('transcribe')
    expect(body.remaining).toBe(0)
    expect(body.message).toMatch(/limit/i)
    expect(body.message).toMatch(/resets at midnight UTC/i)
    expect(ai.run).not.toHaveBeenCalled()
  })

  it('returns a friendly 429 when the per-IP window is exhausted', async () => {
    supa.quota = okQuota({ allowed: false, reason: 'ip_rate_limit', used: 0, remaining: 0 })
    const env = makeEnv({ SUPABASE_JWKS: jwks })
    const res = await postTranscribe(env)
    expect(res.status).toBe(429)
    const body = (await res.json()) as any
    expect(body.error).toBe('rate_limited')
    expect(body.reason).toBe('ip_rate_limit')
  })

  it('returns 502 when the AI call fails, without leaking details', async () => {
    const ai = aiRunMock(() => {
      throw new Error('internal model failure: secret stack')
    })
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postTranscribe(env)
    expect(res.status).toBe(502)
    const body = (await res.json()) as any
    expect(body.error).toBe('ai_error')
    expect(JSON.stringify(body)).not.toContain('secret stack')
  })
})
