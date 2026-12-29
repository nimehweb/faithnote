import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  CloudOff,
  Download,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react'
import { Select } from '../components/Select'
import { Sheet } from '../components/Sheet'
import { useApp, useUI } from '../lib/store'
import { useAuth } from '../lib/auth'
import { db } from '../lib/db/db'
import { buildBackup, backupFileName, restoreBackup } from '../lib/db/backup'
import { repo } from '../lib/db/repository'
import { refreshSyncCounters, scheduleSync, syncNow, useSync } from '../lib/sync/service'
import { TRANSLATIONS } from '../lib/bible'
import { formatRelativeTime } from '../lib/dates'
import { getStorageEstimate, storageSummary, type StorageEstimate } from '../lib/storage'
import type { Translation } from '../lib/types'

const LEGACY_PREVIEW_KEY = 'faithnote-preview-v1'
const LEGACY_BIBLE_CACHE_KEY = 'faithnote-preview-bible-cache-v1'

export function Settings() {
  const navigate = useNavigate()
  const theme = useApp((s) => s.theme)
  const setTheme = useApp((s) => s.setTheme)
  const profile = useApp((s) => s.profile)
  const setProfile = useApp((s) => s.setProfile)
  const bible = useApp((s) => s.bible)
  const setBible = useApp((s) => s.setBible)
  const showToast = useUI((s) => s.showToast)

  const userId = useAuth((s) => s.userId)
  const email = useAuth((s) => s.email)
  const authBusy = useAuth((s) => s.busy)
  const authError = useAuth((s) => s.error)
  const signOut = useAuth((s) => s.signOut)
  const deleteAccount = useAuth((s) => s.deleteAccount)

  const syncStatus = useSync((s) => s.status)
  const syncError = useSync((s) => s.lastError)
  const lastSyncAt = useSync((s) => s.lastSyncAt)
  const pending = useSync((s) => s.pending)
  const retrying = useSync((s) => s.retrying)
  const failed = useSync((s) => s.failed)
  const autoSync = useSync((s) => s.autoSync)
  const setAutoSync = useSync((s) => s.setAutoSync)

  const [resetOpen, setResetOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [storage, setStorage] = useState<StorageEstimate | null | undefined>(undefined)
  const [importing, setImporting] = useState(false)
  const fileRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    let cancelled = false
    getStorageEstimate().then((est) => {
      if (!cancelled) setStorage(est)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    void refreshSyncCounters()
  }, [])

  const downloadData = async () => {
    try {
      const backup = await buildBackup(db)
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = backupFileName()
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      showToast('Backup downloaded')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not create the backup')
    }
  }

  const onPickImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setImporting(true)
    try {
      const text = await file.text()
      const report = await restoreBackup(db, text, { ownerId: repo.getActiveUserId() })
      await useApp.getState().refresh()
      if (userId) scheduleSync(500)
      const parts = [
        report.notes ? `${report.notes} notes` : '',
        report.verses ? `${report.verses} verses` : '',
        report.prayers ? `${report.prayers} prayers` : '',
        report.tasks ? `${report.tasks} tasks` : '',
        report.highlights ? `${report.highlights} highlights` : '',
        report.plans ? `${report.plans} plans` : '',
        report.attachments ? `${report.attachments} attachments` : '',
      ].filter(Boolean)
      showToast(
        parts.length
          ? `Imported ${parts.join(', ')}${report.skipped ? ` · ${report.skipped} already existed and were kept` : ''}`
          : 'Backup had no new items to import',
      )
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'This file could not be imported')
    } finally {
      setImporting(false)
    }
  }

  const onSignOut = async () => {
    await signOut()
    showToast('Signed out — local account data was removed from this device')
  }

  const onDeleteAccount = async () => {
    const ok = await deleteAccount()
    setDeleteOpen(false)
    if (ok) {
      showToast('Account deleted')
      navigate('/')
    } else {
      showToast(useAuth.getState().error || 'Could not delete the account')
    }
  }

  const syncSummaryText = !userId
    ? 'Sign in to sync notes, verses, prayers and plans between your devices.'
    : syncStatus === 'syncing'
      ? 'Syncing…'
      : syncStatus === 'offline'
        ? 'Offline. Changes are saved here and upload automatically when you reconnect.'
        : pending + retrying + failed > 0
          ? `${pending + retrying + failed} ${pending + retrying + failed === 1 ? 'change' : 'changes'} waiting to upload.`
          : lastSyncAt
            ? `Up to date · last synced ${formatRelativeTime(lastSyncAt)}`
            : 'Signed in. Sync has not run yet.'

  return (
    <div className="screen">
      <div className="topbar">
        <button type="button" className="btn btn--icon" aria-label="Back to More" onClick={() => navigate('/more')}>
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">More</span>
        <span style={{ width: 44 }} />
      </div>

      <header className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="page-head__sub">Appearance, account, sync, Bible and data.</p>
        </div>
      </header>

      <section className="settings-group">
        <h2 className="settings-group__title">Appearance</h2>
        <div className="card" style={{ padding: '4px 16px' }}>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">Theme</div>
              <div className="settings-row__desc">Dark navy is the reference; light uses warm paper.</div>
            </div>
            <div className="seg" role="group" aria-label="Theme">
              <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>
                Dark
              </button>
              <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>
                Light
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="settings-group">
        <h2 className="settings-group__title">Account</h2>
        <div className="card" style={{ padding: '14px 16px' }}>
          <label className="field">
            <span className="field__label">Display name</span>
            <input
              className="input"
              value={profile.name}
              placeholder="Your name"
              onChange={(e) => setProfile({ name: e.target.value })}
            />
          </label>
          <label className="field mt-12">
            <span className="field__label">Email</span>
            <input className="input" value={profile.guest ? '' : email || profile.email} readOnly placeholder="Not signed in" />
          </label>

          {authError ? (
            <p className="form-message form-message--error mt-12" role="alert">
              {authError}
            </p>
          ) : null}

          {profile.guest ? (
            <>
              <div className="row row--wrap mt-16">
                <Link to="/welcome" className="btn btn--primary btn--sm">
                  <LogIn size={15} aria-hidden="true" />
                  Sign in or create account
                </Link>
              </div>
              <p className="dim small mt-8">
                You are using guest mode. Everything stays on this device and works offline. When you
                sign in, notes written here move into your account and start syncing.
              </p>
            </>
          ) : (
            <>
              <div className="row row--wrap mt-16">
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => void onSignOut()} disabled={authBusy}>
                  <LogOut size={15} aria-hidden="true" />
                  Sign out
                </button>
                <button
                  type="button"
                  className="btn btn--danger btn--sm"
                  onClick={() => setDeleteOpen(true)}
                  disabled={authBusy}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Delete account
                </button>
              </div>
              <p className="dim small mt-8">
                Signing out removes the account’s local copy from this device; your notes stay safe in
                your account and come back when you sign in again. Deleting your account permanently
                removes everything stored with it.
              </p>
            </>
          )}
        </div>
      </section>

      <section className="settings-group">
        <h2 className="settings-group__title">Sync</h2>
        <div className="card" style={{ padding: '4px 16px' }}>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">
                {userId ? (syncStatus === 'offline' ? 'Offline' : syncStatus === 'error' ? 'Needs attention' : 'Sync status') : 'Not signed in'}
              </div>
              <div className="settings-row__desc">{syncSummaryText}</div>
            </div>
            {userId ? (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={syncStatus === 'syncing'}
                onClick={() => void syncNow({ reason: 'manual' })}
              >
                <RefreshCw size={15} aria-hidden="true" className={syncStatus === 'syncing' ? 'spin' : undefined} />
                {syncStatus === 'syncing' ? 'Syncing…' : 'Sync now'}
              </button>
            ) : (
              <Link to="/welcome" className="btn btn--secondary btn--sm">
                <UserRound size={15} aria-hidden="true" />
                Sign in
              </Link>
            )}
          </div>
          {userId ? (
            <div className="settings-row">
              <div className="settings-row__main">
                <div className="settings-row__title">Automatic sync</div>
                <div className="settings-row__desc">
                  Uploads 2 seconds after a change, when you come back online, and every minute while
                  the app is open.
                </div>
              </div>
              <div className="seg" role="group" aria-label="Automatic sync">
                <button type="button" aria-pressed={autoSync} onClick={() => setAutoSync(true)}>
                  On
                </button>
                <button type="button" aria-pressed={!autoSync} onClick={() => setAutoSync(false)}>
                  Off
                </button>
              </div>
            </div>
          ) : null}
          {syncError ? (
            <div className="settings-row">
              <div className="settings-row__main">
                <div className="settings-row__title" style={{ color: 'var(--danger)' }}>
                  Last sync problem
                </div>
                <div className="settings-row__desc">{syncError}</div>
              </div>
            </div>
          ) : null}
          {!userId ? (
            <div className="settings-row">
              <div className="settings-row__main">
                <div className="settings-row__desc row" style={{ gap: 6 }}>
                  <CloudOff size={14} aria-hidden="true" />
                  Offline writing and reading always work, with or without an account.
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <section className="settings-group">
        <h2 className="settings-group__title">Bible</h2>
        <div className="card" style={{ padding: '4px 16px' }}>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">Default translation</div>
              <div className="settings-row__desc">Public-domain translations only.</div>
            </div>
            <div style={{ width: 130 }}>
              <Select
                ariaLabel="Default Bible translation"
                value={bible.translation}
                onChange={(v) => setBible({ translation: v as Translation })}
                options={TRANSLATIONS.map((t) => ({ value: t.id, label: t.id }))}
              />
            </div>
          </div>
        </div>
      </section>

      <section className="settings-group">
        <h2 className="settings-group__title">Data</h2>
        <div className="card" style={{ padding: '4px 16px' }}>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">Download my data</div>
              <div className="settings-row__desc">
                Notes, verses, prayers, tasks, highlights, plans, activity and attachments as one JSON
                backup file.
              </div>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => void downloadData()}>
              <Download size={15} aria-hidden="true" />
              Download
            </button>
          </div>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">Storage on this device</div>
              <div className="settings-row__desc">
                {storage === undefined ? 'Checking…' : storageSummary(storage ?? null)}{' '}
                Notes, cached chapters and downloaded Bible translations live here; when space runs
                low, remove an offline translation in the Bible screen.
              </div>
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">Import a backup</div>
              <div className="settings-row__desc">
                Restore a backup from this app or an export file from the old Faith Note app.
              </div>
            </div>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={importing}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={15} aria-hidden="true" />
              {importing ? 'Importing…' : 'Import'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Choose a backup file to import"
              onChange={(e) => void onPickImport(e)}
            />
          </div>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">Reset data on this device</div>
              <div className="settings-row__desc">
                Clears everything saved on this device.{' '}
                {userId ? 'Your account copy is not deleted; it downloads again on the next sync.' : 'This cannot be undone.'}
              </div>
            </div>
            <button type="button" className="btn btn--danger btn--sm" onClick={() => setResetOpen(true)}>
              <Trash2 size={15} aria-hidden="true" />
              Reset
            </button>
          </div>
        </div>
      </section>

      <section className="settings-group">
        <h2 className="settings-group__title">About</h2>
        <div className="card" style={{ padding: '4px 16px' }}>
          <div className="settings-row">
            <div className="settings-row__main">
              <div className="settings-row__title">Faith Note</div>
              <div className="settings-row__desc">Version 0.2 · React 19 + TypeScript + Vite · local-first with Supabase sync</div>
            </div>
            <Link to="/privacy" className="btn btn--ghost btn--sm">
              Privacy
            </Link>
          </div>
        </div>
      </section>

      <Sheet open={resetOpen} onClose={() => setResetOpen(false)} title="Reset data on this device?">
        <p className="muted small" style={{ marginBottom: 14 }}>
          {userId
            ? 'This removes the offline copy and unsent queue on this device. Anything already synced to your account comes back on the next sync. Download a backup first if you want to keep a copy.'
            : 'This clears your notes, verses, prayers, tasks, highlights and plans on this device. Download a backup first if you want to keep them. Data from the old Faith Note app that has not been imported yet is left untouched.'}
        </p>
        <div className="row">
          <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setResetOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--danger"
            style={{ flex: 1, border: '1px solid var(--line)' }}
            onClick={() => {
              void (async () => {
                await repo.resetEverything()
                // Phase 1 preview keys are ours to clear; legacy fn* keys and fnbible stay untouched.
                try {
                  localStorage.removeItem(LEGACY_PREVIEW_KEY)
                  localStorage.removeItem(LEGACY_BIBLE_CACHE_KEY)
                } catch {
                  /* ignore */
                }
                window.location.reload()
              })()
            }}
          >
            Reset data
          </button>
        </div>
      </Sheet>

      <Sheet open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete your account?">
        <p className="muted small" style={{ marginBottom: 14 }}>
          This permanently deletes your Faith Note account and every note, verse, prayer, task,
          highlight, plan, activity entry and attachment stored with it, on the server and on this
          device. It cannot be undone. Download a backup first if you want to keep a copy.
        </p>
        <div className="row">
          <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setDeleteOpen(false)}>
            Keep account
          </button>
          <button
            type="button"
            className="btn btn--danger"
            style={{ flex: 1, border: '1px solid var(--line)' }}
            disabled={authBusy}
            onClick={() => void onDeleteAccount()}
          >
            <Trash2 size={16} aria-hidden="true" />
            Delete everything
          </button>
        </div>
      </Sheet>
    </div>
  )
}
