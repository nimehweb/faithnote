/** Minimal shape of the Workers AI binding used by this Worker (keeps tests simple). */
export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>
}

export interface Env {
  AI: AiBinding
  /** https://<project-ref>.supabase.co — public, from wrangler vars. */
  SUPABASE_URL: string
  /** Service-role key. Secret: `wrangler secret put SUPABASE_SERVICE_ROLE_KEY`. */
  SUPABASE_SERVICE_ROLE_KEY: string
  /** Comma-separated browser origins allowed to call this Worker. */
  ALLOWED_ORIGINS: string
  WHISPER_MODEL: string
  LLM_MODEL: string
  DEFAULT_TRANSLATION?: string
  /** Per-IP request limit per window (all AI endpoints). 0 disables. */
  IP_RATE_LIMIT?: string
  IP_RATE_WINDOW_SECONDS?: string
  /** Secret used to HMAC client IPs before storing counters. Falls back to the service key. */
  IP_HASH_SECRET?: string
  /** Optional: inline JWKS JSON (tests / key rotation). Normally fetched from Supabase. */
  SUPABASE_JWKS?: string
}
