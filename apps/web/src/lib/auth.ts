import { create } from 'zustand'
import type { User } from '@supabase/supabase-js'
import { supabase } from './supabase/client'
import { repo } from './db/repository'
import { configureSync, syncNow } from './sync/service'
import { createSupabaseBackend } from './sync/supabase-backend'
import { useApp, useUI } from './store'

interface AuthState {
  ready: boolean
  userId: string | null
  email: string
  busy: boolean
  error: string | null
  notice: string | null
  clearMessages: () => void
  signIn: (email: string, password: string) => Promise<boolean>
  signUp: (email: string, password: string) => Promise<{ ok: boolean; needsConfirmation: boolean }>
  resendConfirmation: (email: string) => Promise<boolean>
  resetPassword: (email: string) => Promise<boolean>
  signOut: () => Promise<void>
  deleteAccount: () => Promise<boolean>
}

export const useAuth = create<AuthState>()((set) => ({
  ready: false,
  userId: null,
  email: '',
  busy: false,
  error: null,
  notice: null,

  clearMessages: () => set({ error: null, notice: null }),

  signIn: async (email, password) => {
    set({ busy: true, error: null, notice: null })
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (error) {
        set({ busy: false, error: friendlyAuthError(error.message) })
        return false
      }
      if (data.session?.user) await adoptSession(data.session.user)
      set({ busy: false })
      return true
    } catch (error) {
      set({ busy: false, error: friendlyAuthError(error instanceof Error ? error.message : String(error)) })
      return false
    }
  },

  signUp: async (email, password) => {
    set({ busy: true, error: null, notice: null })
    try {
      const redirect = typeof window !== 'undefined' ? `${window.location.origin}/` : undefined
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: { emailRedirectTo: redirect },
      })
      if (error) {
        set({ busy: false, error: friendlyAuthError(error.message) })
        return { ok: false, needsConfirmation: false }
      }
      if (data.session?.user) {
        await adoptSession(data.session.user)
        set({ busy: false })
        return { ok: true, needsConfirmation: false }
      }
      set({
        busy: false,
        notice: 'Check your email to confirm your address, then sign in. Your notes on this device are kept and will be added to your account when you sign in.',
      })
      return { ok: true, needsConfirmation: true }
    } catch (error) {
      set({ busy: false, error: friendlyAuthError(error instanceof Error ? error.message : String(error)) })
      return { ok: false, needsConfirmation: false }
    }
  },

  resendConfirmation: async (email) => {
    set({ busy: true, error: null, notice: null })
    try {
      const redirect = typeof window !== 'undefined' ? `${window.location.origin}/` : undefined
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: redirect },
      })
      set({
        busy: false,
        error: error ? friendlyAuthError(error.message) : null,
        notice: error ? null : 'Confirmation email sent. Check your inbox and spam folder.',
      })
      return !error
    } catch (error) {
      set({ busy: false, error: friendlyAuthError(error instanceof Error ? error.message : String(error)) })
      return false
    }
  },

  resetPassword: async (email) => {
    set({ busy: true, error: null, notice: null })
    try {
      const redirect = typeof window !== 'undefined' ? `${window.location.origin}/` : undefined
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect })
      set({
        busy: false,
        error: error ? friendlyAuthError(error.message) : null,
        notice: error ? null : 'If an account exists for that email, a password reset link is on its way.',
      })
      return !error
    } catch (error) {
      set({ busy: false, error: friendlyAuthError(error instanceof Error ? error.message : String(error)) })
      return false
    }
  },

  signOut: async () => {
    set({ busy: true, error: null, notice: null })
    intentionalSignOut = true
    try {
      await supabase.auth.signOut()
    } catch {
      /* even if the network call fails, clear this device */
    }
    await handleSignedOut(true)
    intentionalSignOut = false
    set({ busy: false })
  },

  deleteAccount: async () => {
    set({ busy: true, error: null, notice: null })
    try {
      const { error } = await supabase.rpc('delete_my_account')
      if (error) {
        set({ busy: false, error: `Could not delete the account: ${error.message}` })
        return false
      }
      intentionalSignOut = true
      try {
        await supabase.auth.signOut()
      } catch {
        /* session is already invalid after deletion */
      }
      await handleSignedOut(true)
      intentionalSignOut = false
      set({ busy: false, notice: 'Your account and everything stored with it have been deleted.' })
      return true
    } catch (error) {
      set({ busy: false, error: error instanceof Error ? error.message : String(error) })
      return false
    }
  },
}))

function friendlyAuthError(message: string): string {
  const lower = message.toLowerCase()
  if (lower.includes('invalid login credentials')) return 'That email and password do not match. Check them and try again.'
  if (lower.includes('email not confirmed')) return 'Please confirm your email address first. Check your inbox for the link.'
  if (lower.includes('already registered') || lower.includes('already been registered')) {
    return 'An account with this email already exists. Try signing in instead.'
  }
  if (lower.includes('password should be at least') || lower.includes('password is too short')) {
    return 'Use a password of at least 8 characters.'
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid email')) return 'Enter a valid email address.'
  if (lower.includes('rate limit') || lower.includes('too many')) return 'Too many attempts. Wait a minute and try again.'
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Could not reach the server. Check your connection and try again.'
  }
  return message
}

let activeUid: string | null = null
let authStarted = false
/** True only while the user (or account deletion) is deliberately signing out. */
let intentionalSignOut = false

async function adoptSession(user: User): Promise<void> {
  const email = user.email ?? ''
  if (activeUid === user.id) {
    useAuth.setState({ userId: user.id, email })
    return
  }
  const previousStored = await repo.getSetting<string>('account_uid', '')
  // If a different account left rows on this device, never mix them with the new account.
  const switchedAccount = previousStored !== '' && previousStored !== user.id
  if (switchedAccount) {
    await repo.clearUserData()
    // The previous account's display name must not carry over to the new one.
    await repo.setSetting('profile_name', '')
  }
  activeUid = user.id
  repo.setActiveUserId(user.id)
  useAuth.setState({ userId: user.id, email })

  let claimed = 0
  try {
    const result = await repo.claimGuestData(user.id)
    claimed = result.claimed
  } catch (error) {
    console.error('[faithnote] claim guest data failed', error)
  }
  await repo.setSetting('account_uid', user.id)

  configureSync({ backend: createSupabaseBackend(supabase), userId: user.id })

  const meta = (user.user_metadata ?? {}) as Record<string, unknown>
  const metaName = typeof meta.full_name === 'string' ? meta.full_name.trim() : typeof meta.name === 'string' ? meta.name.trim() : ''
  const current = useApp.getState().profile
  const baseName = switchedAccount ? '' : current.name.trim()
  const name = baseName || metaName || (email ? email.split('@')[0] : '')
  useApp.getState().setProfile({ email, guest: false, name })
  await useApp.getState().refresh()
  if (claimed > 0) {
    useAuth.setState({ notice: `${claimed} ${claimed === 1 ? 'item' : 'items'} from this device ${claimed === 1 ? 'was' : 'were'} added to your account.` })
  }
  void syncNow({ reason: 'sign-in' })
}

/**
 * Leave the signed-in state. `clearLocal` is true only for a deliberate sign-out or account
 * deletion (privacy: the next person on this device starts blank). An involuntary sign-out
 * (expired/revoked session, failed refresh while offline) keeps every local note and the
 * unsent queue so nothing written on this device is lost.
 */
async function handleSignedOut(clearLocal = false): Promise<void> {
  const stored = await repo.getSetting<string>('account_uid', '')
  const wasSignedIn = activeUid != null
  const hadAccount = wasSignedIn || stored !== ''
  activeUid = null
  configureSync(null)
  if (clearLocal && hadAccount) {
    await repo.clearUserData()
    await repo.setSetting('account_uid', '')
  }
  useAuth.setState({ userId: null, email: '' })
  if (clearLocal) {
    // Clear the previous account's name as well; a guest starts with a blank profile on this device.
    useApp.getState().setProfile({ name: '', email: '', guest: true })
  } else {
    const current = useApp.getState().profile
    useApp.getState().setProfile({ name: current.name, email: '', guest: true })
    if (wasSignedIn) {
      const message =
        'You were signed out. Your notes are still on this device — sign in again to keep syncing.'
      useAuth.setState({ notice: message })
      useUI.getState().showToast(message)
    }
  }
  await useApp.getState().refresh()
}

/**
 * Start listening for auth changes. Session persistence means a returning user is restored
 * offline from the cached session; sync simply waits until the network is back.
 */
export function initAuth(): void {
  if (authStarted) return
  authStarted = true
  supabase.auth.onAuthStateChange((event, session) => {
    // Supabase warns against awaiting other Supabase calls inside this callback.
    void Promise.resolve().then(async () => {
      if (event === 'SIGNED_OUT') {
        const deliberate = intentionalSignOut
        intentionalSignOut = false
        await handleSignedOut(deliberate)
        useAuth.setState({ ready: true })
        return
      }
      if (session?.user) {
        await adoptSession(session.user)
      }
      if (event === 'INITIAL_SESSION') useAuth.setState({ ready: true })
    })
  })
  void supabase.auth
    .getSession()
    .then(async ({ data }) => {
      if (data.session?.user) await adoptSession(data.session.user)
      else await handleSignedOut(false)
    })
    .catch((error) => {
      console.error('[faithnote] session restore failed', error)
    })
    .finally(() => {
      useAuth.setState({ ready: true })
    })
}

/** Visible for tests: reset module state. */
export function __resetAuthForTests(): void {
  authStarted = false
  activeUid = null
}

export { handleSignedOut as __handleSignedOutForTests }
