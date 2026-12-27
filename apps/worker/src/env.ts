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
  /** Text model for the high-frequency /v1/suggest calls (cheap, short JSON). */
  LLM_MODEL: string
  /** Optional stronger model for /v1/ask (Faith AI). Falls back to LLM_MODEL. */
  LLM_MODEL_ASK?: string
  /** Reasoning effort for LLM_MODEL: none | low | high | max. Omit to use the model default. */
  LLM_REASONING_EFFORT?: string
  /** Reasoning effort for LLM_MODEL_ASK: none | low | high | max. */
  LLM_ASK_REASONING_EFFORT?: string
  /** "off" disables thinking tokens on GLM/Qwen-style models (chat_template_kwargs.enable_thinking=false). */
  LLM_THINKING?: string
  /** "off" disables thinking tokens on the ask model. */
  LLM_ASK_THINKING?: string
  DEFAULT_TRANSLATION?: string
  /** Per-IP request limit per window (all AI endpoints). 0 disables. */
  IP_RATE_LIMIT?: string
  IP_RATE_WINDOW_SECONDS?: string
  /** Secret used to HMAC client IPs before storing counters. Falls back to the service key. */
  IP_HASH_SECRET?: string
  /** Optional: inline JWKS JSON (tests / key rotation). Normally fetched from Supabase. */
  SUPABASE_JWKS?: string
}
