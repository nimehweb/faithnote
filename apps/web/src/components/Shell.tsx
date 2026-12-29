import { useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  Check,
  CloudOff,
  Ellipsis,
  Heart,
  Home,
  Moon,
  NotebookPen,
  Plus,
  RefreshCw,
  Sun,
  TriangleAlert,
} from 'lucide-react'
import { BrandMark } from './BrandMark'
import { SyncStatusSheet } from './SyncStatusSheet'
import { useApp } from '../lib/store'
import { useAuth } from '../lib/auth'
import { useSync } from '../lib/sync/service'
import { OfflineBanner } from './OfflineBanner'

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true, match: (p: string) => p === '/' },
  {
    to: '/notes',
    label: 'Notes',
    icon: NotebookPen,
    match: (p: string) => p.startsWith('/notes') || p.startsWith('/smart-notes'),
  },
  { to: '/bible', label: 'Bible', icon: BookOpen, match: (p: string) => p.startsWith('/bible') },
  { to: '/prayer', label: 'Prayer', icon: Heart, match: (p: string) => p.startsWith('/prayer') },
  {
    to: '/more',
    label: 'More',
    icon: Ellipsis,
    match: (p: string) =>
      p.startsWith('/more') ||
      p.startsWith('/plans') ||
      p.startsWith('/growth') ||
      p.startsWith('/settings') ||
      p.startsWith('/privacy') ||
      p.startsWith('/faith-ai'),
  },
]

export function Shell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const theme = useApp((s) => s.theme)
  const toggleTheme = useApp((s) => s.toggleTheme)
  const addNote = useApp((s) => s.addNote)
  const profile = useApp((s) => s.profile)
  const userId = useAuth((s) => s.userId)
  const syncStatus = useSync((s) => s.status)
  const pending = useSync((s) => s.pending + s.retrying + s.failed)
  const failed = useSync((s) => s.failed + s.retrying)
  const [syncOpen, setSyncOpen] = useState(false)

  const startNote = () => {
    const id = addNote()
    navigate(`/notes/${id}`)
  }

  const syncLabel = !userId
    ? 'Guest · saved on this device'
    : syncStatus === 'syncing'
      ? 'Syncing…'
      : syncStatus === 'offline'
        ? pending > 0
          ? `Offline · ${pending} waiting to sync`
          : 'Offline · saved on this device'
        : syncStatus === 'error' || failed > 0
          ? 'Sync needs attention'
          : pending > 0
            ? `${pending} ${pending === 1 ? 'change' : 'changes'} waiting to sync`
            : 'All changes synced'

  return (
    <div className="shell">
      <aside className="rail" aria-label="Faith Note">
        <Link to="/" className="rail__brand" aria-label="Faith Note home">
          <BrandMark size={34} />
          <span>Faith Note</span>
        </Link>
        <button type="button" className="btn btn--primary rail__new" onClick={startNote}>
          <Plus size={18} aria-hidden="true" />
          New note
        </button>
        <nav className="rail__nav" aria-label="Primary">
          {NAV.map((item) => {
            const Icon = item.icon
            const active = item.match(pathname)
            return (
              <Link
                key={item.to}
                to={item.to}
                className="rail__item"
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
                {item.label}
              </Link>
            )
          })}
        </nav>
        <div className="rail__foot">
          <div className="avatar" aria-hidden="true">
            {(profile.name || 'G').charAt(0).toUpperCase()}
          </div>
          <div className="rail__who" title={profile.guest ? 'Guest mode — saved on this device' : profile.email}>
            {profile.name || 'Guest'}
            {profile.guest ? ' · Guest' : ''}
          </div>
          <button
            type="button"
            className="btn btn--icon"
            onClick={() => setSyncOpen(true)}
            aria-label="Sync status and settings"
            title={syncLabel}
          >
            {!userId ? (
              <CloudOff size={19} />
            ) : syncStatus === 'syncing' ? (
              <RefreshCw size={19} className="spin" />
            ) : syncStatus === 'offline' || syncStatus === 'error' || failed > 0 ? (
              <TriangleAlert size={19} />
            ) : (
              <Check size={19} />
            )}
          </button>
          <button
            type="button"
            className="btn btn--icon"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
        </div>
      </aside>

      <main className="app-main">
        <OfflineBanner />
        <button
          type="button"
          className={`sync-bar sync-bar--${userId ? syncStatus : 'guest'}${userId && failed > 0 && syncStatus !== 'syncing' ? ' sync-bar--warn' : ''}`}
          onClick={() => setSyncOpen(true)}
          aria-label={`Sync status: ${syncLabel}. Open sync settings.`}
        >
          {!userId ? (
            <CloudOff size={14} aria-hidden="true" />
          ) : syncStatus === 'syncing' ? (
            <RefreshCw size={14} aria-hidden="true" className="spin" />
          ) : syncStatus === 'offline' || syncStatus === 'error' || failed > 0 ? (
            <TriangleAlert size={14} aria-hidden="true" />
          ) : (
            <Check size={14} aria-hidden="true" />
          )}
          <span>{syncLabel}</span>
        </button>
        <Outlet />
      </main>

      <SyncStatusSheet open={syncOpen} onClose={() => setSyncOpen(false)} />

      <nav className="bottom-nav" aria-label="Primary">
        {NAV.map((item) => {
          const Icon = item.icon
          const active = item.match(pathname)
          return (
            <Link
              key={item.to}
              to={item.to}
              className="bnav-item"
              aria-current={active ? 'page' : undefined}
            >
              <Icon size={22} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              {item.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
