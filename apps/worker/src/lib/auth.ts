import { createLocalJWKSet, createRemoteJWKSet, jwtVerify, type JWK, type JWTVerifyGetKey } from 'jose'
import type { Env } from '../env'
import { HttpError } from './http'

export interface AuthUser {
  id: string
  email?: string
  role?: string
}

const remoteSets = new Map<string, JWTVerifyGetKey>()

function keySet(env: Env, issuer: string): JWTVerifyGetKey {
  if (env.SUPABASE_JWKS) {
    return createLocalJWKSet(JSON.parse(env.SUPABASE_JWKS) as { keys: JWK[] })
  }
  const cached = remoteSets.get(issuer)
  if (cached) return cached
  const set = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))
  remoteSets.set(issuer, set)
  return set
}

/**
 * Verify the Supabase access token sent as `Authorization: Bearer <jwt>`.
 * Uses the project's JWKS (asymmetric ES256/RS256 keys); no shared secret needed.
 */
export async function requireUser(request: Request, env: Env): Promise<AuthUser> {
  const header = request.headers.get('authorization') ?? ''
  const token = /^bearer\s+/i.test(header) ? header.replace(/^bearer\s+/i, '').trim() : ''
  if (!token) {
    throw new HttpError(401, 'unauthorized', 'Sign in to use Faith Note AI.')
  }
  const base = env.SUPABASE_URL.replace(/\/+$/, '')
  const issuer = `${base}/auth/v1`
  try {
    const { payload } = await jwtVerify(token, keySet(env, issuer), {
      issuer,
      audience: 'authenticated',
    })
    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw new Error('missing sub')
    }
    return {
      id: payload.sub,
      email: typeof payload.email === 'string' ? payload.email : undefined,
      role: typeof payload.role === 'string' ? payload.role : undefined,
    }
  } catch {
    throw new HttpError(401, 'unauthorized', 'Your session has expired. Sign in again to continue.')
  }
}
