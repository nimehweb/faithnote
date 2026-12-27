import type { Env } from '../env'
import { clientIp, hashIp, HttpError } from './http'
import { consumeQuota, type QuotaResult } from './supabase'

export interface UsageSummary {
  feature: string
  used: number
  limit: number
  remaining: number
  reset_at: string
}

export function usageSummary(q: QuotaResult, feature: string): UsageSummary {
  return {
    feature,
    used: Number(q.used),
    limit: Number(q.quota_limit),
    remaining: Number(q.remaining),
    reset_at: q.reset_at,
  }
}

const FEATURE_LABELS: Record<string, string> = {
  transcribe: 'live listening (90 minutes of audio a day)',
  suggest: 'AI note suggestions',
  ask: 'Faith AI questions',
}

/**
 * Enforce the per-IP window and the per-user daily quota in one Supabase call. The client
 * IP is HMAC-hashed before it leaves the Worker; only the hash is stored.
 */
export async function enforceQuota(
  c: { env: Env; req: { raw: Request } },
  args: { userId: string; feature: string; units: number; model: string },
): Promise<QuotaResult> {
  const env = c.env
  const ip = clientIp(c.req.raw)
  const secret = env.IP_HASH_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || 'faithnote'
  const ipHash = ip ? await hashIp(ip, secret) : null
  const ipLimit = Number(env.IP_RATE_LIMIT ?? 0) || 0
  const ipWindowSeconds = Number(env.IP_RATE_WINDOW_SECONDS ?? 3600) || 3600

  const q = await consumeQuota(env, {
    userId: args.userId,
    feature: args.feature,
    units: args.units,
    model: args.model,
    ipHash,
    ipLimit,
    ipWindowSeconds,
  })
  if (q.allowed) return q

  const extra = {
    feature: args.feature,
    reason: q.reason,
    used: Number(q.used),
    limit: Number(q.quota_limit),
    remaining: Number(q.remaining),
    reset_at: q.reset_at,
  }

  if (q.reason === 'unknown_feature') {
    throw new HttpError(400, 'unknown_feature', 'This AI feature is not configured.')
  }
  if (q.reason === 'ip_rate_limit') {
    throw new HttpError(
      429,
      'rate_limited',
      'Too many AI requests from this connection. Please wait a little and try again.',
      extra,
    )
  }
  throw new HttpError(
    429,
    'quota_exceeded',
    `You've reached today's free limit for ${FEATURE_LABELS[args.feature] ?? 'AI'}. It resets at midnight UTC — your notes keep working.`,
    extra,
  )
}
