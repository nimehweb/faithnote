import { create } from 'zustand'
import { db } from '../db/db'
import { setLocalChangeHook } from '../db/repository'
import { useApp } from '../store'
import type { SyncBackend } from './backend'
import { outboxStatus, runSync, type SyncSummary } from './engine'

export type SyncStatus = 'guest' | 'idle' | 'syncing' | 'offline' | 'error'

interface SyncState {
  status: SyncStatus
  lastSyncAt: number | null
  lastError: string | null
  lastSummary: SyncSummary | null
  pending: number
  retrying: number
  failed: number
  nextAttemptAt: number | null
  /** Set by the scheduler; shows whether background sync is active. */
  autoSync: boolean
  setAutoSync: (on: boolean) => void
}

export const useSync = create<SyncState>()((set) => ({
  status: 'guest',
  lastSyncAt: null,
  lastError: null,
  lastSummary: null,
  pending: 0,
  retrying: 0,
  failed: 0,
  nextAttemptAt: null,
  autoSync: true,
  setAutoSync: (on) => set({ autoSync: on }),
}))

interface SyncConfig {
  backend: SyncBackend
  userId: string
}

let config: SyncConfig | null = null
let chain: Promise<unknown> = Promise.resolve()
let debounceTimer: ReturnType<typeof setTimeout> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null
let onLocalChange: (() => void) | null = null

const DEBOUNCE_MS = 2_000

function isOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

function clearTimer(timer: ReturnType<typeof setTimeout> | null): null {
  if (timer) clearTimeout(timer)
  return null
}

function scheduleRetry(nextAttemptAt: number | null): void {
  retryTimer = clearTimer(retryTimer)
  if (!config || nextAttemptAt == null || !isOnline()) return
  const delay = Math.max(1_000, nextAttemptAt - Date.now())
  retryTimer = setTimeout(() => {
    retryTimer = null
    void syncNow({ reason: 'retry' })
  }, Math.min(delay, 60_000))
}

export function configureSync(next: SyncConfig | null): void {
  config = next
  if (next) {
    if (!onLocalChange) {
      onLocalChange = () => scheduleSync(DEBOUNCE_MS)
      setLocalChangeHook(onLocalChange)
    }
    useSync.setState({ status: 'idle', lastError: null })
  } else {
    debounceTimer = clearTimer(debounceTimer)
    retryTimer = clearTimer(retryTimer)
    useSync.setState({ status: 'guest', pending: 0, retrying: 0, failed: 0, nextAttemptAt: null })
  }
}

export function getSyncUserId(): string | null {
  return config?.userId ?? null
}

/** Debounced sync after local writes. Never blocks the write itself. */
export function scheduleSync(delay = DEBOUNCE_MS): void {
  if (!config) return
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void syncNow({ reason: 'local-change' })
  }, delay)
}

async function refreshCounters(): Promise<void> {
  try {
    const status = await outboxStatus(db)
    useSync.setState({
      pending: status.pending,
      retrying: status.retrying,
      failed: status.failed,
      nextAttemptAt: status.nextAttemptAt,
    })
  } catch {
    /* counters are best-effort */
  }
}

async function doSync(reason: string, now?: number): Promise<SyncSummary> {
  const skipped = (why: string): SyncSummary => ({
    skipped: true,
    reason: why,
    pulled: 0,
    pushed: 0,
    conflicts: 0,
    failed: 0,
    pages: 0,
    conflictsCreated: [],
  })
  if (!config) {
    useSync.setState({ status: 'guest' })
    return skipped('Sign in to sync across devices')
  }
  if (!isOnline()) {
    useSync.setState({ status: 'offline' })
    await refreshCounters()
    return skipped('You are offline. Changes are saved on this device and will sync when you reconnect.')
  }
  useSync.setState({ status: 'syncing', lastError: null })
  try {
    const summary = await runSync({
      db,
      backend: config.backend,
      userId: config.userId,
      now,
      onChange: async () => {
        await useApp.getState().refresh()
      },
    })
    const status = await outboxStatus(db, now)
    const lastSyncAt = Date.now()
    useSync.setState({
      status: 'idle',
      lastSyncAt,
      lastSummary: { ...summary },
      lastError: summary.failed > 0 ? 'Some changes could not be uploaded yet. They will retry automatically.' : null,
      pending: status.pending,
      retrying: status.retrying,
      failed: status.failed,
      nextAttemptAt: status.nextAttemptAt,
    })
    if (summary.pulled > 0 || summary.pushed > 0 || summary.conflicts > 0) {
      await useApp.getState().refresh()
    }
    if (status.retrying > 0 || status.failed > 0) {
      scheduleRetry(status.nextAttemptAt ?? Date.now() + 2_000)
    }
    void reason
    return summary
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    useSync.setState({ status: 'error', lastError: message })
    await refreshCounters()
    return {
      skipped: true,
      reason: message,
      pulled: 0,
      pushed: 0,
      conflicts: 0,
      failed: 0,
      pages: 0,
      conflictsCreated: [],
    }
  }
}

/** Run one sync cycle now. Concurrent calls are queued so cycles never overlap. */
export function syncNow(options: { reason?: string; now?: number } = {}): Promise<SyncSummary> {
  const reason = options.reason ?? 'manual'
  const now = options.now
  const task = chain.then(() => doSync(reason, now))
  chain = task.catch(() => undefined)
  return task
}

/** Called by the online listener: sync immediately. */
export function syncOnReconnect(): void {
  if (!config) return
  void syncNow({ reason: 'online' })
}

/** Refresh outbox counters for the status sheet without starting a sync. */
export async function refreshSyncCounters(): Promise<void> {
  await refreshCounters()
}

/** Visible only for tests: reset module state between cases. */
export function __resetSyncServiceForTests(): void {
  config = null
  chain = Promise.resolve()
  debounceTimer = clearTimer(debounceTimer)
  retryTimer = clearTimer(retryTimer)
  if (onLocalChange) {
    setLocalChangeHook(null)
    onLocalChange = null
  }
  useSync.setState({
    status: 'guest',
    lastSyncAt: null,
    lastError: null,
    lastSummary: null,
    pending: 0,
    retrying: 0,
    failed: 0,
    nextAttemptAt: null,
    autoSync: true,
  })
}
