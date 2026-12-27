import type { Table } from 'dexie'
import type { FaithNoteDB } from '../db/db'
import { enqueueOutbox, freshSyncFields, getSyncedTable, newId, patchAttachment } from '../db/repository'
import type {
  AttachmentRow,
  NoteRow,
  OutboxRow,
  SyncFields,
  SyncedTableName,
} from '../db/types'
import { GUEST_USER_ID, SYNCED_TABLES } from '../db/types'
import { isoDate } from '../dates'
import { fromRemote, toRemote, type AnySyncedRow, type RemoteRow } from './adapters'
import type { SyncBackend, SyncCursor } from './backend'

export const PULL_PAGE_SIZE = 500
/** Exponential backoff (ms) after a failed push, capped at 5 minutes. */
export const BACKOFF_BASE_MS = 2_000
export const BACKOFF_MAX_MS = 5 * 60_000

export function backoffDelay(attempts: number): number {
  const exponent = Math.max(0, attempts - 1)
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(exponent, 12))
}

export interface SyncSummary {
  skipped: boolean
  reason?: string
  pulled: number
  pushed: number
  conflicts: number
  failed: number
  pages: number
  conflictsCreated: string[]
}

export interface SyncOptions {
  db: FaithNoteDB
  backend: SyncBackend
  userId: string | null | undefined
  now?: number
  pageSize?: number
  /** Max pull pages per table in one run (guards runaway loops). */
  maxPagesPerTable?: number
  onChange?: () => void | Promise<void>
}

function emptySummary(skipped: boolean, reason?: string): SyncSummary {
  return { skipped, reason, pulled: 0, pushed: 0, conflicts: 0, failed: 0, pages: 0, conflictsCreated: [] }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name
  return String(error)
}

function cursorKey(table: SyncedTableName): string {
  return `pull:${table}`
}

async function getCursor(db: FaithNoteDB, table: SyncedTableName): Promise<SyncCursor | null> {
  const row = await db.sync_state.get(cursorKey(table))
  return row?.cursor ?? null
}

async function setCursor(db: FaithNoteDB, table: SyncedTableName, cursor: SyncCursor): Promise<void> {
  await db.sync_state.put({ key: cursorKey(table), cursor, last_sync_at: Date.now() })
}

async function removeOutbox(db: FaithNoteDB, table: SyncedTableName, rowId: string, expectedUpdatedAt?: number): Promise<void> {
  const entries = await db.outbox.where('[table+row_id]').equals([table, rowId]).toArray()
  for (const entry of entries) {
    if (expectedUpdatedAt !== undefined && entry.row_updated_at !== expectedUpdatedAt) continue
    await db.outbox.delete(entry.seq!)
  }
}

function rawUpdatedAt(remote: Record<string, unknown>, fallback: number): string {
  const raw = remote.updated_at
  if (typeof raw === 'string' && raw.trim()) return raw
  const ms = typeof raw === 'number' ? raw : fallback
  return new Date(ms).toISOString()
}

function remoteUpdatedAtMs(remote: Record<string, unknown>, fallback: number): number {
  const raw = remote.updated_at
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

/** Drop note_attachments rows for a purged note. */
async function removeAttachmentsForNote(db: FaithNoteDB, noteId: string): Promise<void> {
  await db.note_attachments.where('note_id').equals(noteId).delete()
}

/**
 * Mirror the attachment metadata declared in `notes.meta.att` into `note_attachments`
 * so a note arriving from another device shows its attachment list (and can download blobs).
 */
async function reconcileAttachmentRecords(db: FaithNoteDB, note: NoteRow): Promise<void> {
  const declared = note.meta?.att ?? []
  const existing = await db.note_attachments.where('note_id').equals(note.id).toArray()
  const byId = new Map(existing.map((item) => [item.id, item]))
  const declaredIds = new Set(declared.map((item) => item.id))
  const missing: AttachmentRow[] = []
  for (const meta of declared) {
    if (!declaredIds.has(meta.id)) continue
    if (!byId.has(meta.id)) {
      missing.push({
        id: meta.id,
        note_id: note.id,
        name: meta.name,
        type: meta.type,
        size: meta.size,
        path: meta.path,
        uploaded: meta.path ? 1 : 0,
        created_at: note.created_at,
      })
    }
  }
  if (missing.length) await db.note_attachments.bulkPut(missing)
  const stale = existing.filter((item) => !declaredIds.has(item.id)).map((item) => item.id)
  if (stale.length) await db.note_attachments.bulkDelete(stale)
}

/**
 * When both the local and remote version of a note changed since the last sync, keep the
 * remote row as the main note and preserve the local version as a new "Conflicted copy"
 * note that will be pushed on the same cycle.
 */
async function createConflictCopy(
  db: FaithNoteDB,
  local: NoteRow,
  userId: string,
  now: number,
): Promise<NoteRow> {
  const copy: NoteRow = {
    ...freshSyncFields(userId, now),
    title: `Conflicted copy — ${isoDate(new Date(now))} — ${local.title || 'Untitled note'}`,
    church: local.church,
    preacher: local.preacher,
    note_date: local.note_date,
    category: local.category,
    scriptures: local.scriptures,
    body: local.body,
    plain_text: local.plain_text,
    pinned: 0,
    mode: local.mode,
    meta: { ...(local.meta || {}) },
    trashed_at: null,
  }
  // Duplicate attachment metadata (and local blobs) under new ids for the copy.
  const attMeta = local.meta?.att ?? []
  if (attMeta.length) {
    const newMeta: NonNullable<NoteRow['meta']['att']> = []
    for (const meta of attMeta) {
      const newAttId = newId()
      const existing = await db.note_attachments.get(meta.id)
      newMeta.push({ ...meta, id: newAttId, path: `${userId}/${newAttId}` })
      await db.note_attachments.put({
        id: newAttId,
        note_id: copy.id,
        name: meta.name,
        type: meta.type,
        size: meta.size,
        blob: existing?.blob,
        path: `${userId}/${newAttId}`,
        uploaded: 0,
        created_at: now,
      })
    }
    copy.meta = { ...copy.meta, att: newMeta }
  }
  await db.notes.put(copy)
  await enqueueOutbox(db, 'notes', copy.id, 'upsert', copy.updated_at, now)
  return copy
}

interface ApplyResult {
  pulled: number
  conflicts: number
  conflictIds: string[]
}

async function applyRemoteRow(
  db: FaithNoteDB,
  table: SyncedTableName,
  remote: RemoteRow,
  userId: string,
  now: number,
): Promise<ApplyResult> {
  const result: ApplyResult = { pulled: 0, conflicts: 0, conflictIds: [] }
  const localTable = getSyncedTable<SyncFields>(db, table)
  const remoteRow = fromRemote(table, remote, now) as AnySyncedRow
  const local = await localTable.get(remoteRow.id)

  if (!local) {
    await localTable.put(remoteRow)
    await removeOutbox(db, table, remoteRow.id)
    if (table === 'notes') await reconcileAttachmentRecords(db, remoteRow as NoteRow)
    result.pulled = 1
    return result
  }

  const remoteIsNewerThanBase = () => {
    const base = local.base_updated_at ?? 0
    return remoteRow.updated_at > base
  }

  // Remote is an echo of what we already had or older than our base: local is current.
  const localIsClean = local.dirty === 0
  if (localIsClean) {
    await localTable.put(remoteRow)
    await removeOutbox(db, table, remoteRow.id)
    if (table === 'notes') await reconcileAttachmentRecords(db, remoteRow as NoteRow)
    // Keep local attachment rows for dropped tombstones cleared.
    if (table === 'notes' && remoteRow.deleted_at != null) await removeAttachmentsForNote(db, remoteRow.id)
    result.pulled = 1
    return result
  }

  // Local has unpushed changes.
  if (!remoteIsNewerThanBase()) {
    // Remote has not changed since our base → local edit is the only change; it will be pushed.
    return result
  }

  const localDeleted = local.deleted_at != null
  const remoteDeleted = remoteRow.deleted_at != null

  // Both changed since base.
  if (remoteDeleted) {
    if (!localDeleted && local.updated_at > remoteRow.updated_at) {
      // Local edit is newer than the remote tombstone: resurrect the note on push.
      return result
    }
    // Tombstone wins.
    await localTable.put(remoteRow)
    await removeOutbox(db, table, remoteRow.id)
    if (table === 'notes') await removeAttachmentsForNote(db, remoteRow.id)
    result.pulled = 1
    return result
  }

  if (localDeleted) {
    // Remote edit newer than base but local is deleted: local tombstone wins only if newer.
    if (local.updated_at > remoteRow.updated_at) return result
    await localTable.put(remoteRow)
    await removeOutbox(db, table, remoteRow.id)
    if (table === 'notes') await reconcileAttachmentRecords(db, remoteRow as NoteRow)
    result.pulled = 1
    return result
  }

  if (table === 'notes') {
    // Conflict: keep remote as the main note, preserve local as a conflict copy.
    const copy = await createConflictCopy(db, local as NoteRow, userId, now)
    await localTable.put(remoteRow)
    await removeOutbox(db, table, remoteRow.id)
    await reconcileAttachmentRecords(db, remoteRow as NoteRow)
    result.conflicts = 1
    result.conflictIds.push(copy.id)
    result.pulled = 1
    return result
  }

  // Other tables: last-writer-wins by updated_at. Local keeps its dirty flag when it wins.
  if (local.updated_at > remoteRow.updated_at) return result
  await localTable.put(remoteRow)
  await removeOutbox(db, table, remoteRow.id)
  result.pulled = 1
  return result
}

async function pullTable(
  options: SyncOptions,
  table: SyncedTableName,
  userId: string,
  now: number,
  summary: SyncSummary,
): Promise<{ conflicts: number; conflictIds: string[] }> {
  const { db, backend, pageSize = PULL_PAGE_SIZE, maxPagesPerTable = 200 } = options
  let cursor = await getCursor(db, table)
  let conflictCount = 0
  const conflictIds: string[] = []

  for (let page = 0; page < maxPagesPerTable; page += 1) {
    const rows = await backend.pullPage(table, userId, cursor, pageSize)
    summary.pages += 1
    if (rows.length === 0) break

    const txTables = Array.from(new Set<Table>([getSyncedTable(db, table), db.outbox, db.notes, db.note_attachments]))
    const applied = await db.transaction('rw', txTables, async () => {
      let pulled = 0
      let conflicts = 0
      const ids: string[] = []
      for (const raw of rows) {
        if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue
        const remote = raw as RemoteRow
        if (remote.user_id !== userId) continue
        const res = await applyRemoteRow(db, table, remote, userId, now)
        pulled += res.pulled
        conflicts += res.conflicts
        ids.push(...res.conflictIds)
      }
      return { pulled, conflicts, ids }
    })
    summary.pulled += applied.pulled
    conflictCount += applied.conflicts
    conflictIds.push(...applied.ids)

    const last = rows[rows.length - 1] as Record<string, unknown>
    const nextCursor: SyncCursor = {
      u: rawUpdatedAt(last, now),
      id: String(last.id ?? ''),
    }
    const advanced = !cursor || nextCursor.u !== cursor.u || nextCursor.id !== cursor.id
    if (advanced) {
      cursor = nextCursor
      await setCursor(db, table, cursor)
    }
    if (rows.length < pageSize) break
    if (!advanced) break
  }

  return { conflicts: conflictCount, conflictIds }
}

async function uploadNoteAttachments(
  options: SyncOptions,
  note: NoteRow,
  userId: string,
): Promise<NoteRow> {
  const { db, backend } = options
  if (!backend.uploadAttachment) return note
  const declared = note.meta?.att ?? []
  if (declared.length === 0) return note
  let changed = false
  const nextMeta = { ...(note.meta || {}) }
  const nextAtt = [...declared]
  for (let i = 0; i < nextAtt.length; i += 1) {
    const meta = nextAtt[i]
    const row = await db.note_attachments.get(meta.id)
    const path = meta.path && meta.path.startsWith(`${userId}/`) ? meta.path : `${userId}/${meta.id}`
    const needsPathFix = meta.path !== path
    if (row?.uploaded === 1 && row.path === path && !needsPathFix) continue
    const blob = row?.blob
    if (!blob) {
      // Metadata-only attachment without local bytes cannot be uploaded from this device.
      if (needsPathFix) {
        nextAtt[i] = { ...meta, path }
        changed = true
      }
      continue
    }
    await backend.uploadAttachment(path, blob, meta.type || blob.type || 'application/octet-stream')
    if (row) {
      await patchAttachment(db, row.id, { uploaded: 1, path })
    }
    nextAtt[i] = { ...meta, path }
    changed = true
  }
  if (!changed) return note
  nextMeta.att = nextAtt
  return { ...note, meta: nextMeta, updated_at: Date.now(), dirty: 1 }
}

async function pushEntry(
  options: SyncOptions,
  entry: OutboxRow,
  userId: string,
  now: number,
  summary: SyncSummary,
): Promise<void> {
  const { db, backend } = options
  const table = entry.table
  const localTable = getSyncedTable<SyncFields>(db, table)
  let row = (await localTable.get(entry.row_id)) as AnySyncedRow | undefined
  if (!row) {
    await db.outbox.delete(entry.seq!)
    return
  }
  // Never push another account's or guest data under this account.
  if (row.user_id !== userId) return

  // Upload attachment blobs before pushing the note metadata that references them.
  if (table === 'notes') {
    const before = row as NoteRow
    const prepared = await uploadNoteAttachments(options, before, userId)
    if (prepared !== before) {
      await db.notes.put(prepared)
      row = prepared
    }
  }

  const pushedUpdatedAt = row.updated_at
  const remote = await backend.upsert(table, toRemote(table, row, userId))
  const serverMs = remoteUpdatedAtMs(remote, pushedUpdatedAt)

  await db.transaction('rw', [localTable, db.outbox], async () => {
    const current = await localTable.get(entry.row_id)
    const entries = await db.outbox.where('[table+row_id]').equals([table, entry.row_id]).toArray()
    // An entry with a newer row_updated_at means a local write landed while we were uploading.
    const newerQueued = entries.some((item) => item.row_updated_at > pushedUpdatedAt)
    if (current && current.updated_at === pushedUpdatedAt && !newerQueued) {
      // No local write happened while the upload was in flight: adopt server timestamps.
      // Delete every queued entry for this row (its row_updated_at may predate pushedUpdatedAt
      // when attachment upload refreshed the note metadata).
      await localTable.put({
        ...current,
        updated_at: serverMs,
        base_updated_at: serverMs,
        dirty: 0,
      })
      for (const item of entries) await db.outbox.delete(item.seq!)
    } else if (current) {
      // A newer local edit arrived mid-flight: keep it dirty and rebase it on the server row.
      await localTable.put({ ...current, base_updated_at: serverMs })
      // Drop only entries this push covered; the newer edit's entry stays queued.
      for (const item of entries) {
        if (item.row_updated_at <= pushedUpdatedAt) await db.outbox.delete(item.seq!)
      }
      const remaining = await db.outbox.where('[table+row_id]').equals([table, entry.row_id]).count()
      if (remaining === 0) {
        await enqueueOutbox(db, table, entry.row_id, current.deleted_at != null ? 'delete' : 'upsert', current.updated_at, now)
      }
    } else {
      for (const item of entries) {
        if (item.row_updated_at <= pushedUpdatedAt) await db.outbox.delete(item.seq!)
      }
    }
  })
  summary.pushed += 1
}

async function pushOutbox(options: SyncOptions, userId: string, now: number, summary: SyncSummary): Promise<void> {
  const { db } = options
  const due = await db.outbox.orderBy('seq').toArray()
  for (const entry of due) {
    if (entry.next_attempt_at > 0 && entry.next_attempt_at > now && entry.attempts > 0) continue
    try {
      await pushEntry(options, entry, userId, now, summary)
    } catch (error) {
      const attempts = entry.attempts + 1
      const delay = backoffDelay(attempts)
      await db.outbox.update(entry.seq!, {
        attempts,
        last_error: errorMessage(error),
        next_attempt_at: now + delay,
      })
      summary.failed += 1
    }
  }
}

/** One full sync cycle: pull first (so conflicts are detected), then push the outbox. */
export async function runSync(options: SyncOptions): Promise<SyncSummary> {
  const userId = options.userId
  if (!userId || userId === GUEST_USER_ID) {
    return emptySummary(true, 'Sign in to sync across devices')
  }
  const now = options.now ?? Date.now()
  const summary = emptySummary(false)
  const ensureNow = () => options.now ?? Date.now()

  for (const table of SYNCED_TABLES) {
    const res = await pullTable(options, table, userId, now, summary)
    summary.conflicts += res.conflicts
    summary.conflictsCreated.push(...res.conflictIds)
  }

  await pushOutbox(options, userId, now, summary)

  await options.db.sync_state.put({ key: 'last_sync', cursor: null, last_sync_at: ensureNow() })
  await options.db.settings.put({ key: 'last_sync_at', value: ensureNow() })
  await options.onChange?.()
  return summary
}

/** Number of outbox entries that are due now vs waiting for a retry. */
export async function outboxStatus(db: FaithNoteDB, now = Date.now()): Promise<{
  pending: number
  retrying: number
  failed: number
  nextAttemptAt: number | null
}> {
  const rows = await db.outbox.toArray()
  let pending = 0
  let retrying = 0
  let failed = 0
  let nextAttemptAt: number | null = null
  for (const row of rows) {
    if (row.last_error) {
      if (row.next_attempt_at > now) retrying += 1
      else failed += 1
      if (row.next_attempt_at > now) {
        nextAttemptAt = nextAttemptAt === null ? row.next_attempt_at : Math.min(nextAttemptAt, row.next_attempt_at)
      }
    } else pending += 1
  }
  return { pending, retrying, failed, nextAttemptAt }
}

/** Permanently remove tombstones that are older than the retention window. */
export async function purgeOldTombstones(db: FaithNoteDB, olderThanMs = Date.now() - 30 * 86400000): Promise<number> {
  let removed = 0
  const txTables = Array.from(new Set<Table>([db.notes, db.note_attachments, ...SYNCED_TABLES.map((t) => getSyncedTable(db, t))]))
  await db.transaction('rw', txTables, async () => {
    for (const table of SYNCED_TABLES) {
      const local = getSyncedTable<SyncFields>(db, table) as Table<SyncFields, string>
      const tombstones = await local.filter((row) => row.deleted_at != null && row.deleted_at < olderThanMs && row.dirty === 0).toArray()
      for (const row of tombstones) {
        await local.delete(row.id)
        if (table === 'notes') await removeAttachmentsForNote(db, row.id)
        removed += 1
      }
    }
  })
  return removed
}
