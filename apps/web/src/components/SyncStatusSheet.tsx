import { useEffect } from 'react'
import { AlertTriangle, Check, CloudOff, RefreshCw, UserPlus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Sheet } from './Sheet'
import { useAuth } from '../lib/auth'
import { refreshSyncCounters, syncNow, useSync } from '../lib/sync/service'
import { formatRelativeTime } from '../lib/dates'

export function SyncStatusSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const status = useSync((s) => s.status)
  const lastSyncAt = useSync((s) => s.lastSyncAt)
  const lastError = useSync((s) => s.lastError)
  const lastSummary = useSync((s) => s.lastSummary)
  const pending = useSync((s) => s.pending)
  const retrying = useSync((s) => s.retrying)
  const failed = useSync((s) => s.failed)
  const nextAttemptAt = useSync((s) => s.nextAttemptAt)
  const autoSync = useSync((s) => s.autoSync)
  const setAutoSync = useSync((s) => s.setAutoSync)
  const userId = useAuth((s) => s.userId)
  const email = useAuth((s) => s.email)

  useEffect(() => {
    if (open) void refreshSyncCounters()
  }, [open])

  const conflicts = lastSummary?.conflictsCreated ?? []
  const syncing = status === 'syncing'
  const offline = status === 'offline'
  const totalPending = pending + retrying + failed

  return (
    <Sheet open={open} onClose={onClose} title="Sync">
      {userId ? (
        <>
          <div className="sync-status">
            <span className={`sync-status__icon sync-status__icon--${status}`} aria-hidden="true">
              {offline ? (
                <CloudOff size={20} />
              ) : status === 'error' || failed > 0 ? (
                <AlertTriangle size={20} />
              ) : (
                <Check size={20} />
              )}
            </span>
            <div>
              <div className="sync-status__title">
                {syncing
                  ? 'Syncing…'
                  : offline
                    ? 'Offline — saved on this device'
                    : status === 'error'
                      ? 'Sync could not finish'
                      : totalPending > 0
                        ? `${totalPending} ${totalPending === 1 ? 'change' : 'changes'} waiting to sync`
                        : 'All changes synced'}
              </div>
              <div className="sync-status__meta">
                {email || 'Signed in'}
                {lastSyncAt ? ` · last synced ${formatRelativeTime(lastSyncAt)}` : ' · not synced yet'}
              </div>
            </div>
          </div>

          {lastError ? <p className="sync-error small">{lastError}</p> : null}
          {offline ? (
            <p className="muted small mt-8">
              You can keep writing and reading. Everything is saved on this device and uploads
              automatically when you are back online.
            </p>
          ) : null}

          {conflicts.length > 0 ? (
            <div className="sync-note small">
              <strong>
                {conflicts.length === 1 ? '1 conflict copy was made.' : `${conflicts.length} conflict copies were made.`}
              </strong>{' '}
              The same note was edited in two places while offline. Both versions were kept — look
              for notes titled “Conflicted copy” in Notes.
            </div>
          ) : null}

          {totalPending > 0 ? (
            <div className="sync-queue small mt-12">
              <div className="row row--between">
                <span>Waiting to upload</span>
                <span>{pending}</span>
              </div>
              {retrying > 0 ? (
                <div className="row row--between">
                  <span>Retrying after an error</span>
                  <span>
                    {retrying}
                    {nextAttemptAt ? ` · next try ${formatRelativeTime(nextAttemptAt)}` : ''}
                  </span>
                </div>
              ) : null}
              {failed > 0 ? (
                <div className="row row--between">
                  <span>Ready to retry</span>
                  <span>{failed}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="row mt-16">
            <button
              type="button"
              className="btn btn--primary"
              style={{ flex: 1 }}
              disabled={syncing || offline}
              onClick={() => void syncNow({ reason: 'manual' })}
            >
              <RefreshCw size={16} aria-hidden="true" className={syncing ? 'spin' : undefined} />
              {syncing ? 'Syncing…' : 'Sync now'}
            </button>
            <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={onClose}>
              Close
            </button>
          </div>

          <div className="settings-row mt-12">
            <div className="settings-row__main">
              <div className="settings-row__title">Automatic sync</div>
              <div className="settings-row__desc">
                Sync after changes, when back online and while the app is open.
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
        </>
      ) : (
        <>
          <p className="muted small">
            You are using Faith Note as a guest. Everything is saved on this device and works
            offline. Sign in to back up your notes and sync them between devices.
          </p>
          <Link to="/welcome" className="btn btn--primary btn--block mt-16" onClick={onClose}>
            <UserPlus size={16} aria-hidden="true" />
            Sign in or create account
          </Link>
        </>
      )}
    </Sheet>
  )
}
