import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose'
import { vi } from 'vitest'
import type { Env } from '../src/env'
import type { QuotaResult } from '../src/lib/supabase'

export const USER_ID = '11111111-1111-4111-8111-111111111111'
export const ISSUER = 'https://test.supabase.co/auth/v1'

interface KeyState {
  privateKey: CryptoKey
  jwk: JWK
}

let keyState: KeyState | null = null

async function keys(): Promise<KeyState> {
  if (!keyState) {
    const pair = await generateKeyPair('ES256', { extractable: true })
    const jwk = await exportJWK(pair.publicKey)
    keyState = {
      privateKey: pair.privateKey as CryptoKey,
      jwk: { ...jwk, kid: 'test-key-1', alg: 'ES256', use: 'sig' },
    }
  }
  return keyState
}

export async function jwksJson(): Promise<string> {
  const k = await keys()
  return JSON.stringify({ keys: [k.jwk] })
}

export async function signToken(
  opts: {
    sub?: string | null
    email?: string
    issuer?: string
    audience?: string
    exp?: string | number
    expiresIn?: string | number
  } = {},
): Promise<string> {
  const k = await keys()
  const jwt = new SignJWT({ email: opts.email ?? 'reader@example.test', role: 'authenticated' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1', typ: 'JWT' })
    .setIssuer(opts.issuer ?? ISSUER)
    .setAudience(opts.audience ?? 'authenticated')
    .setIssuedAt()
  if (opts.sub !== null) jwt.setSubject(opts.sub ?? USER_ID)
  jwt.setExpirationTime(opts.exp ?? opts.expiresIn ?? '1h')
  return jwt.sign(k.privateKey)
}

// ---------------------------------------------------------------------------
// Fake Supabase (RPC + bible_verses REST)
// ---------------------------------------------------------------------------

export interface VerseFixture {
  book: number
  chapter: number
  verse: number
  text: string
}

export const VERSE_FIXTURES: VerseFixture[] = [
  { book: 20, chapter: 4, verse: 20, text: 'My son, attend to my words; incline thine ear unto my sayings.' },
  { book: 20, chapter: 4, verse: 21, text: 'Let them not depart from thine eyes; keep them in the midst of thine heart.' },
  { book: 20, chapter: 4, verse: 22, text: 'For they are life unto those that find them, and health to all their flesh.' },
  { book: 43, chapter: 3, verse: 16, text: 'For God so loved the world, that he gave his only begotten Son.' },
  { book: 19, chapter: 23, verse: 1, text: 'The LORD is my shepherd; I shall not want.' },
  { book: 19, chapter: 23, verse: 2, text: 'He maketh me to lie down in green pastures: he leadeth me beside the still waters.' },
]

export function okQuota(over: Partial<QuotaResult> = {}): QuotaResult {
  return {
    allowed: true,
    reason: null,
    used: 1,
    quota_limit: 300,
    remaining: 299,
    reset_at: '2026-12-28T00:00:00+00:00',
    ip_remaining: 119,
    ...over,
  }
}

export interface FakeSupabase {
  calls: { url: URL; method: string; body: unknown }[]
  quota: QuotaResult | (() => QuotaResult)
  usageRows: unknown[]
  verses: VerseFixture[]
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
}

export function fakeSupabase(over: Partial<Pick<FakeSupabase, 'quota' | 'usageRows' | 'verses'>> = {}): FakeSupabase {
  const state: FakeSupabase = {
    calls: [],
    quota: over.quota ?? okQuota(),
    usageRows: over.usageRows ?? [],
    verses: over.verses ?? VERSE_FIXTURES,
    fetch: async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url)
      const method = (init?.method ?? (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase()
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      state.calls.push({ url, method, body })

      if (url.pathname === '/rest/v1/rpc/consume_ai_quota') {
        const result = typeof state.quota === 'function' ? state.quota() : state.quota
        return Response.json([result])
      }
      if (url.pathname === '/rest/v1/rpc/get_ai_usage') {
        return Response.json(state.usageRows)
      }
      if (url.pathname === '/rest/v1/bible_verses') {
        const p = url.searchParams
        const translation = p.get('translation')?.replace('eq.', '')
        if (translation !== 'KJV') return Response.json([])
        const book = Number(p.get('book')?.replace('eq.', ''))
        const chapter = Number(p.get('chapter')?.replace('eq.', ''))
        const verseFilters = p.getAll('verse')
        let rows = state.verses.filter((v) => v.book === book && v.chapter === chapter)
        for (const f of verseFilters) {
          if (f.startsWith('gte.')) rows = rows.filter((v) => v.verse >= Number(f.slice(4)))
          if (f.startsWith('lte.')) rows = rows.filter((v) => v.verse <= Number(f.slice(4)))
        }
        rows = rows.sort((a, b) => a.verse - b.verse).slice(0, Number(p.get('limit') ?? 100))
        return Response.json(rows.map((r) => ({ verse: r.verse, text: r.text })))
      }
      return new Response('not found', { status: 404 })
    },
  }
  return state
}

// ---------------------------------------------------------------------------
// Env + request helpers
// ---------------------------------------------------------------------------

export function makeEnv(over: Partial<Env> = {}): Env {
  return {
    AI: { run: vi.fn(async () => ({ response: '{}' })) },
    SUPABASE_URL: 'https://test.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    ALLOWED_ORIGINS: 'http://localhost:5173,https://faithnote.netlify.app',
    WHISPER_MODEL: '@cf/openai/whisper-large-v3-turbo',
    LLM_MODEL: '@cf/zai-org/glm-4.7-flash',
    DEFAULT_TRANSLATION: 'KJV',
    IP_RATE_LIMIT: '120',
    IP_RATE_WINDOW_SECONDS: '3600',
    ...over,
  }
}

export function aiRunMock(impl: (model: string, inputs: Record<string, unknown>) => Promise<unknown> | unknown) {
  return { run: vi.fn(async (model: string, inputs: Record<string, unknown>) => impl(model, inputs)) }
}
