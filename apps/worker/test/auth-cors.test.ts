import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { app } from '../src/app'
import { fakeSupabase, jwksJson, makeEnv, signToken } from './helpers'

let supa: ReturnType<typeof fakeSupabase>

beforeEach(async () => {
  supa = fakeSupabase()
  vi.stubGlobal('fetch', supa.fetch)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('health and routing', () => {
  it('reports the configured models without auth', async () => {
    const res = await app.request('/v1/health', {}, makeEnv())
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.ok).toBe(true)
    expect(body.models.whisper).toBe('@cf/openai/whisper-large-v3-turbo')
    expect(body.models.llm).toBe('@cf/zai-org/glm-4.7-flash')
    expect(body.models.llm_ask).toBe('@cf/zai-org/glm-4.7-flash')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-request-id')).toBeTruthy()
  })

  it('reports the dedicated ask model when LLM_MODEL_ASK is configured', async () => {
    const res = await app.request(
      '/v1/health',
      {},
      makeEnv({ LLM_MODEL_ASK: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' }),
    )
    const body = (await res.json()) as any
    expect(body.models.llm_ask).toBe('@cf/meta/llama-3.3-70b-instruct-fp8-fast')
  })

  it('returns 404 JSON for unknown endpoints', async () => {
    const res = await app.request('/v1/nope', {}, makeEnv())
    expect(res.status).toBe(404)
    expect(((await res.json()) as any).error).toBe('not_found')
  })
})

describe('CORS allow-list', () => {
  it('allows a configured origin and exposes the preflight', async () => {
    const res = await app.request(
      '/v1/usage',
      { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } },
      makeEnv(),
    )
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')
    expect(res.headers.get('access-control-allow-headers')).toContain('Authorization')
    expect(res.headers.get('access-control-allow-methods')).toContain('POST')
  })

  it('refuses an origin that is not on the list', async () => {
    const res = await app.request(
      '/v1/usage',
      { headers: { Origin: 'https://evil.example' } },
      makeEnv(),
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as any).error).toBe('origin_not_allowed')
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('lets non-browser callers without an Origin header through', async () => {
    const res = await app.request('/v1/health', {}, makeEnv())
    expect(res.status).toBe(200)
  })
})

describe('Supabase JWT verification', () => {
  it('rejects a request with no token', async () => {
    const res = await app.request('/v1/usage', {}, makeEnv())
    expect(res.status).toBe(401)
    const body = (await res.json()) as any
    expect(body.error).toBe('unauthorized')
    expect(body.message).toMatch(/sign in/i)
  })

  it('rejects a malformed or forged token', async () => {
    const res = await app.request('/v1/usage', { headers: { Authorization: 'Bearer not.a.jwt' } }, makeEnv())
    expect(res.status).toBe(401)
    expect(((await res.json()) as any).error).toBe('unauthorized')
  })

  it('rejects an expired token', async () => {
    const token = await signToken({ exp: Math.floor(Date.now() / 1000) - 60 })
    const env = makeEnv({ SUPABASE_JWKS: await jwksJson() })
    const res = await app.request('/v1/usage', { headers: { Authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(401)
  })

  it('rejects a token with the wrong audience', async () => {
    const token = await signToken({ audience: 'anon' })
    const env = makeEnv({ SUPABASE_JWKS: await jwksJson() })
    const res = await app.request('/v1/usage', { headers: { Authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(401)
  })

  it('rejects a token signed by another key', async () => {
    const token = await signToken()
    // Verify against a JWKS that does not contain the signing key.
    const otherJwks = JSON.stringify({ keys: [{ ...JSON.parse(await jwksJson()).keys[0], kid: 'other', x: 'AAAA' }] })
    const env = makeEnv({ SUPABASE_JWKS: otherJwks })
    const res = await app.request('/v1/usage', { headers: { Authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(401)
  })

  it('accepts a valid token and uses its subject as the user id', async () => {
    const token = await signToken()
    const env = makeEnv({ SUPABASE_JWKS: await jwksJson() })
    supa.usageRows = [
      { feature: 'ask', unit_label: 'requests', used: 2, quota_limit: 60, remaining: 58, reset_at: '2026-12-28T00:00:00+00:00' },
    ]
    const res = await app.request('/v1/usage', { headers: { Authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(200)
    const body = (await res.json()) as any
    expect(body.features[0]).toMatchObject({ feature: 'ask', used: 2, limit: 60, remaining: 58 })
    const rpc = supa.calls.find((c) => c.url.pathname === '/rest/v1/rpc/get_ai_usage')
    expect((rpc?.body as { p_user_id: string }).p_user_id).toBe('11111111-1111-4111-8111-111111111111')
  })
})

describe('CORS wildcard origins', () => {
  const env = () =>
    makeEnv({
      ALLOWED_ORIGINS:
        'http://localhost:5173,https://faithnote-*.vercel-preview.test,https://faithnote.example.app',
    })

  it('matches a single-wildcard subdomain origin and echoes it', async () => {
    const res = await app.request(
      '/v1/usage',
      { method: 'OPTIONS', headers: { Origin: 'https://faithnote-abc123-preview.vercel-preview.test' } },
      env(),
    )
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe(
      'https://faithnote-abc123-preview.vercel-preview.test',
    )
    expect(res.headers.get('vary')).toContain('Origin')
  })

  it('refuses look-alike hosts, paths and nested wildcards', async () => {
    for (const origin of [
      'https://evil.vercel-preview.test',
      'https://faithnote-.vercel-preview.test',
      'https://faithnote-a/b.vercel-preview.test',
      'https://faithnote-a.vercel-preview.test.evil.example',
      'http://faithnote-a.vercel-preview.test',
    ]) {
      const res = await app.request('/v1/usage', { headers: { Origin: origin } }, env())
      expect(res.status, origin).toBe(403)
    }
  })

  it('keeps exact matching for plain entries', async () => {
    const ok = await app.request('/v1/usage', { method: 'OPTIONS', headers: { Origin: 'https://faithnote.example.app' } }, env())
    expect(ok.status).toBe(204)
    const bad = await app.request('/v1/usage', { method: 'OPTIONS', headers: { Origin: 'https://faithnote.example.app.evil.test' } }, env())
    expect(bad.status).toBe(403)
  })
})
