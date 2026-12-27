import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/**
 * Public client configuration only. The publishable (anon) key is safe in the browser;
 * every table is protected by row-level security and the service-role key is never shipped.
 * Override with VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY for another project.
 */
export const DEFAULT_SUPABASE_URL = 'https://iqktavpbqrvfunciqqbb.supabase.co'
export const DEFAULT_SUPABASE_KEY = 'sb_publishable_5mtmvFmt0Ige2pTmE94SgQ_yNcSxbfk'

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}

export const SUPABASE_URL = env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
export const SUPABASE_PUBLISHABLE_KEY =
  env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_KEY

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
  },
})
