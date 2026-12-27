import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app'
import { aiRunMock, fakeSupabase, jwksJson, makeEnv, okQuota, signToken, USER_ID } from './helpers'

let supa: ReturnType<typeof fakeSupabase>
let token: string
let jwks: string

beforeEach(async () => {
  supa = fakeSupabase()
  token = await signToken()
  jwks = await jwksJson()
  vi.stubGlobal('fetch', supa.fetch)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const VALID_SUGGEST = JSON.stringify({
  summary: 'The speaker says attention shapes understanding and action.',
  suggestions: [
    {
      kind: 'teaching',
      title: 'Attention shapes understanding',
      content: 'What you give your attention to influences what you understand and how you act.',
      source: 'said',
      scripture_ref: null,
    },
    {
      kind: 'scripture',
      title: 'Proverbs 4:20-22',
      content: 'A call to incline the ear and keep the words in the heart.',
      source: 'said',
      scripture_ref: 'Proverbs 4:20-22',
    },
    {
      kind: 'prayer',
      title: 'Pray for attention',
      content: 'Ask God to help you give His Word your attention.',
      source: 'recommended',
      scripture_ref: null,
    },
  ],
})

function postSuggest(env: ReturnType<typeof makeEnv>, body: unknown) {
  return app.request(
    '/v1/suggest',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'cf-connecting-ip': '198.51.100.7',
      },
      body: JSON.stringify(body),
    },
    env,
  )
}

const TRANSCRIPT = 'Pay attention to the Word of God. What you continually give your attention to influences your understanding and actions.'

describe('POST /v1/suggest', () => {
  it('returns structured suggestions with the scripture reference verified against bible_verses', async () => {
    const ai = aiRunMock(() => ({ response: VALID_SUGGEST, usage: { prompt_tokens: 120, completion_tokens: 80 } }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })

    const res = await postSuggest(env, { transcript: TRANSCRIPT })
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.summary).toMatch(/attention/)
    expect(body.suggestions).toHaveLength(3)
    expect(body.usage).toMatchObject({ feature: 'suggest', limit: 300, remaining: 299 })

    const scripture = body.suggestions[1]
    expect(scripture.kind).toBe('scripture')
    expect(scripture.scripture).toMatchObject({ ref: 'Proverbs 4:20-22', translation: 'KJV', verified: true })
    expect(scripture.scripture.text).toContain('My son, attend to my words')
    expect(body.suggestions[0].scripture).toBeNull()

    // Quota: one request unit for the signed-in user.
    const rpc = supa.calls.find((c) => c.url.pathname === '/rest/v1/rpc/consume_ai_quota')
    expect(rpc?.body).toMatchObject({ p_user_id: USER_ID, p_feature: 'suggest', p_units: 1 })

    // The transcript went to the model, never to Supabase.
    const [model, input] = ai.run.mock.calls[0] as [string, { messages: { role: string; content: string }[]; reasoning_effort?: string }]
    expect(model).toBe('@cf/zai-org/glm-4.7-flash')
    expect(input.messages[0].role).toBe('system')
    expect(input.messages[0].content).not.toContain(TRANSCRIPT)
    expect(input.messages[1].content).toContain(TRANSCRIPT)
    expect(input.reasoning_effort).toBeUndefined()
    const rpcBodies = JSON.stringify(supa.calls.map((c) => c.body))
    expect(rpcBodies).not.toContain('Pay attention to the Word')
  })

  it('disables thinking on GLM when LLM_THINKING=off and parses the OpenAI-style choices shape', async () => {
    const ai = aiRunMock(() => ({
      choices: [{ message: { role: 'assistant', content: VALID_SUGGEST } }],
      usage: { prompt_tokens: 300, completion_tokens: 250, neurons: 13.3 },
    }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks, LLM_THINKING: 'off' })
    const res = await postSuggest(env, { transcript: TRANSCRIPT })
    expect(res.status).toBe(200)
    const [model, input] = ai.run.mock.calls[0] as [string, Record<string, unknown>]
    expect(model).toBe('@cf/zai-org/glm-4.7-flash')
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false })
    expect((await res.json() as any).suggestions).toHaveLength(3)
  })

  it('marks an unknown scripture reference as unverified and withholds text', async () => {
    const ai = aiRunMock(() => ({
      response: JSON.stringify({
        summary: '',
        suggestions: [
          { kind: 'scripture', title: 'Hezekiah 4:1', content: 'A reference that does not exist.', source: 'recommended', scripture_ref: 'Hezekiah 4:1' },
          { kind: 'scripture', title: 'John 3:16', content: 'God gave His Son.', source: 'recommended', scripture_ref: 'John 3:16' },
        ],
      }),
    }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postSuggest(env, { transcript: TRANSCRIPT })
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    const fake = body.suggestions.find((s: { title: string }) => s.title === 'Hezekiah 4:1')
    expect(fake.scripture).toMatchObject({ verified: false, text: null })
    const real = body.suggestions.find((s: { title: string }) => s.title === 'John 3:16')
    expect(real.scripture).toMatchObject({ verified: true })
    expect(real.scripture.text).toContain('For God so loved the world')
  })

  it('drops duplicates, already-suggested titles and scripture items without a reference', async () => {
    const ai = aiRunMock(() => ({
      response: JSON.stringify({
        summary: '',
        suggestions: [
          { kind: 'teaching', title: 'Attention shapes understanding', content: 'dup of existing', source: 'said' },
          { kind: 'point', title: 'Same twice', content: 'first', source: 'said' },
          { kind: 'point', title: 'same twice', content: 'second', source: 'said' },
          { kind: 'scripture', title: 'Vague scripture', content: 'no ref given', source: 'inferred', scripture_ref: null },
          { kind: 'action', title: 'Set aside time', content: 'Study without distractions.', source: 'recommended' },
        ],
      }),
    }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postSuggest(env, {
      transcript: TRANSCRIPT,
      existing: ['attention shapes understanding'],
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.suggestions.map((s: { title: string }) => s.title)).toEqual(['Same twice', 'Set aside time'])
  })

  it('retries once when the model replies with non-JSON and then succeeds', async () => {
    let calls = 0
    const ai = aiRunMock(() => {
      calls += 1
      if (calls === 1) return { response: 'Sure! Here are my suggestions: not json at all' }
      return { response: '```json\n' + VALID_SUGGEST + '\n```' }
    })
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postSuggest(env, { transcript: TRANSCRIPT })
    expect(res.status).toBe(200)
    expect(ai.run).toHaveBeenCalledTimes(2)
    const second = ai.run.mock.calls[1] as [string, { messages: { role: string; content: string }[] }]
    expect(second[1].messages.at(-1)?.content).toMatch(/could not be used/i)
    // Quota is consumed once per request, not once per attempt.
    expect(supa.calls.filter((c) => c.url.pathname.endsWith('consume_ai_quota'))).toHaveLength(1)
  })

  it('returns 502 when the model never produces valid JSON', async () => {
    const ai = aiRunMock(() => ({ response: 'I cannot do that.' }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postSuggest(env, { transcript: TRANSCRIPT })
    expect(res.status).toBe(502)
    const body = (await res.json()) as any
    expect(body.error).toBe('ai_invalid_response')
    expect(ai.run).toHaveBeenCalledTimes(2)
  })

  it('validates the request body', async () => {
    const env = makeEnv({ AI: aiRunMock(() => ({ response: VALID_SUGGEST })), SUPABASE_JWKS: jwks })
    const missing = await postSuggest(env, {})
    expect(missing.status).toBe(400)
    expect(((await missing.json()) as any).error).toBe('invalid_request')

    const tooLong = await postSuggest(env, { transcript: 'a'.repeat(12001) })
    expect(tooLong.status).toBe(400)

    const badJson = await app.request(
      '/v1/suggest',
      { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{nope' },
      env,
    )
    expect(badJson.status).toBe(400)
    expect(((await badJson.json()) as any).error).toBe('invalid_json')
  })

  it('refuses when the daily suggestion quota is spent and does not call the model', async () => {
    supa.quota = okQuota({ allowed: false, reason: 'user_daily_limit', used: 300, quota_limit: 300, remaining: 0 })
    const ai = aiRunMock(() => ({ response: VALID_SUGGEST }))
    const env = makeEnv({ AI: ai, SUPABASE_JWKS: jwks })
    const res = await postSuggest(env, { transcript: TRANSCRIPT })
    expect(res.status).toBe(429)
    const body = (await res.json()) as any
    expect(body.error).toBe('quota_exceeded')
    expect(body.feature).toBe('suggest')
    expect(ai.run).not.toHaveBeenCalled()
  })
})
