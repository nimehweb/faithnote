import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app'
import { aiRunMock, fakeSupabase, jwksJson, makeEnv, okQuota, signToken, USER_ID } from './helpers'

let supa: ReturnType<typeof fakeSupabase>
let token: string
let jwks: string

beforeEach(async () => {
  supa = fakeSupabase()
  supa.quota = okQuota({ quota_limit: 60, used: 1, remaining: 59 })
  token = await signToken()
  jwks = await jwksJson()
  vi.stubGlobal('fetch', supa.fetch)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function postAsk(env: ReturnType<typeof makeEnv>, body: unknown) {
  return app.request(
    '/v1/ask',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    env,
  )
}

const ASK_REPLY = JSON.stringify({
  answer: 'Proverbs 4 calls the reader to pay close attention to wisdom.',
  scriptures: [
    { ref: 'Proverbs 4:20-22', quote: 'My son, pay attention to my words (paraphrase)', why: 'The passage itself.' },
    { ref: 'John 3:16', quote: 'For God so loved the world...', why: 'God gives life.' },
    { ref: 'Hezekiah 4:1', quote: 'not a real verse', why: 'Hallucinated reference.' },
  ],
  context: 'Wisdom teaching addressed from a father to a son.',
  application: 'Set aside distraction-free time to read Scripture.',
  meditation_questions: ['What has most of my attention this week?'],
  prayer_points: ['Lord, help me attend to Your Word.'],
  follow_up: ['Read Proverbs 5 next.'],
})

describe('POST /v1/ask', () => {
  it('grounds an explanation in verified Scripture text and replaces any model quote with the database text', async () => {
    const ai = aiRunMock(() => ({ response: ASK_REPLY }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })

    const res = await postAsk(env, {
      mode: 'explain',
      input: 'Explain this passage',
      ref: 'Proverbs 4:20-22',
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.mode).toBe('explain')
    expect(body.answer).toMatch(/Proverbs 4/)
    expect(body.context).toMatch(/father to a son/)
    expect(body.application).toMatch(/distraction-free/)
    expect(body.meditation_questions).toEqual(['What has most of my attention this week?'])
    expect(body.prayer_points).toEqual(['Lord, help me attend to Your Word.'])
    expect(body.usage).toMatchObject({ feature: 'ask', limit: 60, remaining: 59 })

    // Verified scripture: quote is the exact database text, not the model's paraphrase.
    const proverbs = body.scriptures.find((s: { ref: string }) => s.ref === 'Proverbs 4:20-22')
    expect(proverbs.verified).toBe(true)
    expect(proverbs.quote).toContain('My son, attend to my words')
    expect(proverbs.quote).toContain('For they are life unto those that find them')
    expect(proverbs.quote).not.toContain('paraphrase')

    const john = body.scriptures.find((s: { ref: string }) => s.ref === 'John 3:16')
    expect(john.verified).toBe(true)
    expect(john.quote).toContain('For God so loved the world')

    // Unknown reference is marked unverified and its invented quote is removed.
    const fake = body.scriptures.find((s: { ref: string }) => s.ref === 'Hezekiah 4:1')
    expect(fake).toMatchObject({ verified: false, quote: null })

    // The prompt contained the real passage text from bible_verses.
    const [, input] = ai.run.mock.calls[0] as [string, { messages: { role: string; content: string }[] }]
    const userMsg = input.messages[1].content
    expect(userMsg).toContain('SCRIPTURE TEXT (verified from the Faith Note Bible database, KJV)')
    expect(userMsg).toContain('Proverbs 4:20-22')
    expect(userMsg).toContain('20 My son, attend to my words')
    expect(userMsg).toContain('MODE INSTRUCTION: Mode: Scripture explainer')
    expect(userMsg).toContain('Explain this passage')

    // Quota charged once as feature 'ask'.
    const rpc = supa.calls.find((c) => c.url.pathname === '/rest/v1/rpc/consume_ai_quota')
    expect(rpc?.body).toMatchObject({ p_user_id: USER_ID, p_feature: 'ask', p_units: 1 })
  })

  it('uses LLM_MODEL_ASK with its own reasoning/thinking options when configured', async () => {
    const ai = aiRunMock(() => ({ response: JSON.stringify({ answer: 'ok', scriptures: [] }) }))
    const env = makeEnv({
      AI: ai,
      SUPABASE_JWKS: jwks,
      LLM_MODEL: '@cf/zai-org/glm-4.7-flash',
      LLM_MODEL_ASK: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      LLM_ASK_REASONING_EFFORT: 'low',
      LLM_ASK_THINKING: 'off',
    })
    const res = await postAsk(env, { mode: 'explain', input: 'Explain this', ref: 'Proverbs 4:20-22' })
    expect(res.status).toBe(200)
    const [model, input] = ai.run.mock.calls[0] as [string, Record<string, unknown>]
    expect(model).toBe('@cf/meta/llama-3.3-70b-instruct-fp8-fast')
    expect(input.reasoning_effort).toBe('low')
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false })
    const rpc = supa.calls.find((c) => c.url.pathname.endsWith('consume_ai_quota'))
    expect((rpc?.body as { p_model: string }).p_model).toBe('@cf/meta/llama-3.3-70b-instruct-fp8-fast')
  })

  it('reads content from the REST-style { result: { choices } } wrapper', async () => {
    const ai = aiRunMock(() => ({
      result: {
        choices: [{ message: { role: 'assistant', content: JSON.stringify({ answer: 'Wrapped answer.', scriptures: [] }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, neurons: 1.2 },
      },
    }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postAsk(env, { mode: 'explain', input: 'Explain this' })
    expect(res.status).toBe(200)
    expect((await res.json() as any).answer).toBe('Wrapped answer.')
  })

  it('ignores an invalid reasoning effort value', async () => {
    const ai = aiRunMock(() => ({ response: JSON.stringify({ answer: 'ok', scriptures: [] }) }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks, LLM_ASK_REASONING_EFFORT: 'turbo' })
    const res = await postAsk(env, { mode: 'explain', input: 'Explain this' })
    expect(res.status).toBe(200)
    const [, input] = ai.run.mock.calls[0] as [string, Record<string, unknown>]
    expect(input.reasoning_effort).toBeUndefined()
  })

  it('tells the model when no scripture text was supplied', async () => {
    const ai = aiRunMock(() => ({ response: JSON.stringify({ answer: 'A short answer.', scriptures: [] }) }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postAsk(env, { mode: 'topic', input: 'Why did Moses plead with God for Israel?' })
    expect(res.status).toBe(200)
    const [, input] = ai.run.mock.calls[0] as [string, { messages: { role: string; content: string }[] }]
    expect(input.messages[1].content).toContain('No SCRIPTURE TEXT was supplied')
    expect(input.messages[1].content).toContain('Mode: study a topic or question')
  })

  it('rejects a reference that is not in the Bible database before charging quota or calling the model', async () => {
    const ai = aiRunMock(() => ({ response: ASK_REPLY }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postAsk(env, { mode: 'explain', input: 'Explain', ref: 'Hezekiah 4:1' })
    expect(res.status).toBe(400)
    const body = (await res.json()) as any
    expect(body.error).toBe('invalid_reference')
    expect(ai.run).not.toHaveBeenCalled()
    expect(supa.calls.some((c) => c.url.pathname.includes('consume_ai_quota'))).toBe(false)
  })

  it('rejects an unknown mode and an empty input', async () => {
    const env = makeEnv({ SUPABASE_JWKS: jwks })
    const badMode = await postAsk(env, { mode: 'preach', input: 'hello' })
    expect(badMode.status).toBe(400)
    const empty = await postAsk(env, { mode: 'explain', input: '   ' })
    expect(empty.status).toBe(400)
  })

  it('supports every Faith AI mode', async () => {
    const modes = ['explain', 'related', 'topic', 'sermon_point', 'meditation', 'prayer', 'action', 'continue']
    for (const mode of modes) {
      const ai = aiRunMock(() => ({ response: JSON.stringify({ answer: `answer for ${mode}`, scriptures: [] }) }))
      const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
      const res = await postAsk(env, { mode, input: 'Help me study this.' })
      expect(res.status, mode).toBe(200)
      const body = (await res.json()) as any
      expect(body.mode).toBe(mode)
    }
  })

  it('returns 429 when the daily Faith AI quota is spent', async () => {
    supa.quota = okQuota({ allowed: false, reason: 'user_daily_limit', used: 60, quota_limit: 60, remaining: 0 })
    const ai = aiRunMock(() => ({ response: ASK_REPLY }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postAsk(env, { mode: 'explain', input: 'Explain John 1' })
    expect(res.status).toBe(429)
    const body = (await res.json()) as any
    expect(body.error).toBe('quota_exceeded')
    expect(body.feature).toBe('ask')
    expect(ai.run).not.toHaveBeenCalled()
  })

  it('returns 502 when the model cannot produce valid JSON', async () => {
    const ai = aiRunMock(() => ({ response: 'not json' }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postAsk(env, { mode: 'explain', input: 'Explain John 1' })
    expect(res.status).toBe(502)
    expect(((await res.json()) as any).error).toBe('ai_invalid_response')
  })
})
