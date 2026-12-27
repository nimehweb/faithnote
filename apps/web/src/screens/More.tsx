import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  CalendarDays,
  ChevronRight,
  Download,
  ListTodo,
  LogIn,
  Mail,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
  Sprout,
} from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { Sheet } from '../components/Sheet'
import { useApp } from '../lib/store'

export function More() {
  const profile = useApp((s) => s.profile)
  const [installOpen, setInstallOpen] = useState(false)

  return (
    <div className="screen">
      <PageHeader title="More" sub="Study tools, account and app settings." />

      <div className="profile-card">
        <div className="avatar" aria-hidden="true">
          {(profile.name || 'G').charAt(0).toUpperCase()}
        </div>
        <div className="profile-card__main">
          <div className="profile-card__name">{profile.name || 'Guest'}</div>
          <div className="profile-card__meta">
            {profile.guest ? 'Guest · on this device' : profile.email || 'Signed in'}
          </div>
        </div>
        {profile.guest ? (
          <Link to="/welcome" className="btn btn--secondary btn--sm">
            <LogIn size={15} aria-hidden="true" />
            Sign in
          </Link>
        ) : null}
      </div>

      <nav className="menu" aria-label="Study tools">
        <Link to="/faith-ai" className="menu-row">
          <span className="menu-row__icon">
            <Sparkles size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Faith AI</span>
            <span className="menu-row__desc">Explain passages, find related scriptures, study a topic</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </Link>
        <Link to="/plans" className="menu-row">
          <span className="menu-row__icon">
            <CalendarDays size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Reading plans</span>
            <span className="menu-row__desc">Keep a daily rhythm in the Word</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </Link>
        <Link to="/tasks" className="menu-row">
          <span className="menu-row__icon">
            <ListTodo size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Tasks</span>
            <span className="menu-row__desc">Actions and steps from your notes and studies</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </Link>
        <Link to="/growth" className="menu-row">
          <span className="menu-row__icon">
            <Sprout size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Growth centre</span>
            <span className="menu-row__desc">Memorisation, meditation and weekly reflection</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </Link>
      </nav>

      <nav className="menu mt-16" aria-label="App">
        <Link to="/settings" className="menu-row">
          <span className="menu-row__icon">
            <SettingsIcon size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Settings</span>
            <span className="menu-row__desc">Appearance, account, sync, Bible and data</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </Link>
        <button type="button" className="menu-row" onClick={() => setInstallOpen(true)}>
          <span className="menu-row__icon">
            <Download size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Install app</span>
            <span className="menu-row__desc">Add Faith Note to your home screen</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </button>
        <Link to="/privacy" className="menu-row">
          <span className="menu-row__icon">
            <Shield size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Privacy</span>
            <span className="menu-row__desc">What we keep, and how AI handles audio</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </Link>
        <a href="mailto:faithnote.contact@gmail.com" className="menu-row">
          <span className="menu-row__icon">
            <Mail size={18} aria-hidden="true" />
          </span>
          <span className="menu-row__main">
            <span className="menu-row__title">Help &amp; contact</span>
            <span className="menu-row__desc">Questions, ideas or a problem to report</span>
          </span>
          <ChevronRight size={18} className="menu-row__chev" aria-hidden="true" />
        </a>
      </nav>

      <p className="home-foot">Faith Note · version 0.2 · works offline, syncs when signed in</p>

      <Sheet open={installOpen} onClose={() => setInstallOpen(false)} title="Install Faith Note">
        <p className="muted small">
          Faith Note works as an installed app and keeps working offline once you have opened it.
        </p>
        <div className="mt-16">
          <p className="field__label">Android · Chrome</p>
          <p className="small muted mt-8">
            Open the browser menu ⋮ and choose <strong>Add to Home screen</strong> or{' '}
            <strong>Install app</strong>.
          </p>
        </div>
        <div className="mt-16">
          <p className="field__label">iPhone · Safari</p>
          <p className="small muted mt-8">
            Tap the Share button, then <strong>Add to Home Screen</strong>.
          </p>
        </div>
        <p className="dim small mt-16">
          A QR code can link to this site, but the install step itself always happens in the browser.
        </p>
      </Sheet>
    </div>
  )
}
