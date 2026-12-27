import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BrandMark } from '../components/BrandMark'
import { useApp, useUI } from '../lib/store'
import { useAuth } from '../lib/auth'

export function Welcome() {
  const navigate = useNavigate()
  const setProfile = useApp((s) => s.setProfile)
  const showToast = useUI((s) => s.showToast)
  const userId = useAuth((s) => s.userId)
  const emailSignedIn = useAuth((s) => s.email)
  const busy = useAuth((s) => s.busy)
  const error = useAuth((s) => s.error)
  const notice = useAuth((s) => s.notice)
  const clearMessages = useAuth((s) => s.clearMessages)
  const signIn = useAuth((s) => s.signIn)
  const signUp = useAuth((s) => s.signUp)
  const resetPassword = useAuth((s) => s.resetPassword)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    clearMessages()
    if (!email.trim() || !password) {
      showToast('Enter your email and password')
      return
    }
    if (mode === 'signin') {
      const ok = await signIn(email, password)
      if (ok) {
        showToast('Signed in — your notes are syncing')
        navigate('/')
      }
      return
    }
    if (password.length < 8) {
      showToast('Use a password of at least 8 characters')
      return
    }
    const result = await signUp(email, password)
    if (result.ok && !result.needsConfirmation) {
      showToast('Account created — your notes are syncing')
      navigate('/')
    }
  }

  const continueAsGuest = () => {
    setProfile({ guest: true })
    clearMessages()
    showToast('Continuing as guest — everything stays on this device')
    navigate('/')
  }

  const onForgot = async () => {
    if (!email.trim()) {
      showToast('Enter your email first, then tap Forgot password')
      return
    }
    clearMessages()
    await resetPassword(email)
  }

  if (userId) {
    return (
      <div className="welcome">
        <div className="welcome__mark">
          <BrandMark size={52} />
        </div>
        <h1>You are signed in</h1>
        <p className="welcome__sub">
          Signed in as <strong>{emailSignedIn}</strong>. Your notes sync to your account and stay
          available offline on this device.
        </p>
        <button type="button" className="btn btn--primary btn--lg btn--block" onClick={() => navigate('/')}>
          Go to Faith Note
        </button>
        <button
          type="button"
          className="btn btn--ghost btn--block mt-12"
          onClick={() => {
            useAuth.getState().signOut()
            navigate('/')
          }}
        >
          Sign out
        </button>
      </div>
    )
  }

  return (
    <div className="welcome">
      <div className="welcome__mark">
        <BrandMark size={52} />
      </div>
      <h1>Write. Study. Meditate. Grow.</h1>
      <p className="welcome__sub">
        Your sermon notes, Bible study and prayers in one calm place — on this device, and in your
        account when you sign in.
      </p>

      <div className="seg welcome__seg" role="group" aria-label="Account action">
        <button
          type="button"
          aria-pressed={mode === 'signin'}
          onClick={() => {
            setMode('signin')
            clearMessages()
          }}
        >
          Sign in
        </button>
        <button
          type="button"
          aria-pressed={mode === 'signup'}
          onClick={() => {
            setMode('signup')
            clearMessages()
          }}
        >
          Create account
        </button>
      </div>

      <form className="welcome__form" onSubmit={onSubmit} noValidate>
        <label className="field">
          <span className="field__label">Email</span>
          <input
            className="input"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={busy}
          />
        </label>
        <label className="field">
          <span className="field__label">Password</span>
          <input
            className="input"
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            placeholder={mode === 'signin' ? 'Your password' : 'At least 8 characters'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />
        </label>

        {error ? (
          <p className="form-message form-message--error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="form-message form-message--info" role="status">
            {notice}
          </p>
        ) : null}

        <button type="submit" className="btn btn--primary btn--lg btn--block" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </button>

        {mode === 'signin' ? (
          <button type="button" className="btn btn--ghost btn--sm btn--block" onClick={() => void onForgot()} disabled={busy}>
            Forgot password?
          </button>
        ) : (
          <p className="dim small" style={{ margin: 0 }}>
            We will email you a link to confirm your address. Notes written on this device as a guest
            are added to your account when you first sign in.
          </p>
        )}
      </form>

      <div className="welcome__divider">or</div>

      <button type="button" className="btn btn--secondary btn--block" onClick={continueAsGuest}>
        Continue as guest
      </button>
      <p className="dim small welcome__guest-note">
        Guest mode keeps everything on this device only. You can create an account later without
        losing what you wrote — your notes move into the account.
      </p>

      <p className="welcome__foot">
        By continuing you agree to our <Link to="/privacy">Privacy notice</Link>. Public-domain Bible
        translations only.
      </p>
    </div>
  )
}
