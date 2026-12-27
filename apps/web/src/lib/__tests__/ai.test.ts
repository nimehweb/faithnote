import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }))
vi.mock('../supabase/client', () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}))

import {
  AiError,
  askFaithAi,
  getAiUsage,
  suggestFromTranscript,
  transcribeChunk,
} from '../ai'

const fetchMock = vi.fn()

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'tok-123' } } })
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
})

describe('auth and connectivity guards', () => {
  it('requires a signed-in session before calling the Worker', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } })
    const err = await transcribeChunk(new Blob(['a'], { type: 'audio/webm' }), { durationMs: 5000 }).catch((e) => e)
    expect(err).toBeInstanceOf(AiError)
    expect(err.code).toBe('sign_in_required')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fails fast when the browser is offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const err = await suggestFromTranscript({ transcript: 'hello' }).catch((e) => e)
    expect(err.code).toBe('offline')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps a network failure to a friendly error', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    const err = await getAiUsage().catch((e) => e)
    expect(err.code).toBe('network')
    expect(err.message).toMatch(/could not reach/i)
  })

  it('maps an aborted request to a timeout error', async () => {
    fetchMock.mockRejectedValue(new DOMException('aborted', 'AbortError'))
    const err = await getAiUsage().catch((e) => e)
    expect(err.code).toBe('timeout')
  })
})

describe('transcribeChunk', () => {
  it('posts the audio blob with duration header and bearer token', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        text: 'Pay attention to the Word of God.',
        duration_seconds: 11.8,
        language: 'en',
        word_count: 7,
        usage: { feature: 'transcribe', used: 12, limit: 5400, remaining: 5388, reset_at: '2026-12-28T00:00:00+00:00' },
      }),
    )
    const blob = new Blob(['audio-bytes'], { type: 'audio/webm;codecs=opus' })
    const res = await transcribeChunk(blob, { durationMs: 11950 })
    expect(res.text).toMatch(/Pay attention/)
    expect(res.usage.remaining).toBe(5388)

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/v1\/transcribe$/)
    expect(init.method).toBe('POST')
    const headers = init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer tok-123')
    expect(headers['Content-Type']).toBe('audio/webm;codecs=opus')
    expect(headers['X-Audio-Duration-Ms']).toBe('11950')
    expect(init.body).toBe(blob)
  })

  it('maps a 429 quota response with its details', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(429, {
        error: 'quota_exceeded',
        message: "You've reached today's free limit for live listening.",
        feature: 'transcribe',
        reason: 'user_daily_limit',
        used: 5400,
        limit: 5400,
        remaining: 0,
        reset_at: '2026-12-28T00:00:00+00:00',
      }),
    )
    const err = await transcribeChunk(new Blob(['a'], { type: 'audio/webm' }), { durationMs: 1000 }).catch((e) => e)
    expect(err).toBeInstanceOf(AiError)
    expect(err.code).toBe('quota_exceeded')
    expect(err.status).toBe(429)
    expect(err.quota).toMatchObject({ feature: 'transcribe', remaining: 0 })
    expect(err.message).toMatch(/limit/i)
  })

  it('maps 401 to sign_in_required and 502 to an AI error', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(401, { error: 'unauthorized', message: 'Session expired.' }))
    const a = await getAiUsage().catch((e) => e)
    expect(a.code).toBe('sign_in_required')

    fetchMock.mockResolvedValueOnce(
      jsonResponse(502, { error: 'ai_invalid_response', message: 'The AI returned an unexpected answer.' }),
    )
    const b = await getAiUsage().catch((e) => e)
    expect(b.code).toBe('ai_invalid_response')
  })
})

describe('suggestFromTranscript', () => {
  it('sends transcript, context and existing titles as JSON', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        summary: 'The speaker says attention shapes life.',
        suggestions: [
          {
            kind: 'teaching',
            title: 'Attention shapes life',
            content: 'What you give attention to shapes you.',
            source: 'said',
            scripture_ref: null,
            scripture: null,
          },
        ],
        usage: { feature: 'suggest', used: 1, limit: 300, remaining: 299, reset_at: '2026-12-28T00:00:00+00:00' },
      }),
    )
    const res = await suggestFromTranscript({
      transcript: 'Pay attention to the Word of God.',
      context: 'Earlier summary',
      existing: ['Attention shapes life'],
      translation: 'KJV',
    })
    expect(res.suggestions[0].title).toBe('Attention shapes life')
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/v1\/suggest$/)
    const body = JSON.parse(String(init.body))
    expect(body).toEqual({
      transcript: 'Pay attention to the Word of God.',
      context: 'Earlier summary',
      existing: ['Attention shapes life'],
      translation: 'KJV',
    })
  })
})

describe('askFaithAi and getAiUsage', () => {
  it('posts the ask payload and returns the structured answer', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        mode: 'explain',
        answer: 'A father urges his son to attend to wisdom.',
        scriptures: [{ ref: 'Proverbs 4:20-22', quote: 'My son, attend to my words', why: 'The passage.', verified: true, translation: 'KJV' }],
        context: 'Wisdom teaching.',
        application: 'Read slowly.',
        meditation_questions: ['What has my attention?'],
        prayer_points: ['Lord, help me listen.'],
        follow_up: ['Read Proverbs 5.'],
        usage: { feature: 'ask', used: 1, limit: 60, remaining: 59, reset_at: '2026-12-28T00:00:00+00:00' },
      }),
    )
    const res = await askFaithAi({ mode: 'explain', input: 'Explain', ref: 'Proverbs 4:20-22' })
    expect(res.answer).toMatch(/father/)
    expect(res.scriptures[0].verified).toBe(true)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/v1\/ask$/)
    expect(JSON.parse(String(init.body))).toEqual({
      mode: 'explain',
      input: 'Explain',
      ref: 'Proverbs 4:20-22',
    })
  })

  it('fetches usage with GET', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        day: '2026-12-27',
        reset_at: '2026-12-28T00:00:00+00:00',
        features: [{ feature: 'ask', unit_label: 'requests', used: 2, limit: 60, remaining: 58, reset_at: '2026-12-28T00:00:00+00:00' }],
      }),
    )
    const res = await getAiUsage()
    expect(res.features[0].remaining).toBe(58)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toMatch(/\/v1\/usage$/)
    expect(init.method).toBe('GET')
  })
})
