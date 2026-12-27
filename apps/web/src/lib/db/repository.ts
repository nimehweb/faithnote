import type { Table } from 'dexie'
import { isoDate } from '../dates'
import { parseReferences } from '../books'
import { db as defaultDb, type FaithNoteDB } from './db'
import type {
  ActivityRow,
  AiSuggestionRow,
  SermonRow,
  TranscriptRow,
  AttachmentMeta,
  AttachmentRow,
  HighlightColor,
  HighlightRow,
  NoteMeta,
  NoteRow,
  OutboxRow,
  PlanDayRecord,
  PlanRow,
  PrayerRow,
  SyncFields,
  SyncedTableName,
  TaskRow,
  VerseRow,
} from './types'
import { GUEST_USER_ID, SYNCED_TABLES } from './types'

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function freshSyncFields(userId: string, now: number): SyncFields {
  return {
    id: newId(),
    user_id: userId,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    base_updated_at: null,
    dirty: 1,
  }
}

/**
 * Add (or coalesce) one outbox entry per (table, row_id). A newer local write replaces the
 * pending entry but resets retry state so the new content is attempted promptly.
 */
export async function enqueueOutbox(
  db: FaithNoteDB,
  table: SyncedTableName,
  rowId: string,
  op: OutboxRow['op'],
  rowUpdatedAt: number,
  now = Date.now(),
): Promise<void> {
  const existing = await db.outbox.where('[table+row_id]').equals([table, rowId]).first()
  if (existing?.seq != null) {
    await db.outbox.update(existing.seq, {
      op,
      queued_at: now,
      row_updated_at: rowUpdatedAt,
      attempts: 0,
      last_error: null,
      next_attempt_at: 0,
    })
  } else {
    await db.outbox.add({
      table,
      row_id: rowId,
      op,
      queued_at: now,
      row_updated_at: rowUpdatedAt,
      attempts: 0,
      last_error: null,
      next_attempt_at: 0,
    })
  }
  localChangeHook?.()
}

let localChangeHook: (() => void) | null = null

/** The sync service subscribes here to debounce a sync after local writes. */
export function setLocalChangeHook(hook: (() => void) | null): void {
  localChangeHook = hook
}

export type NotePatch = Partial<
  Pick<
    NoteRow,
    | 'title'
    | 'church'
    | 'preacher'
    | 'note_date'
    | 'category'
    | 'scriptures'
    | 'body'
    | 'plain_text'
    | 'pinned'
    | 'mode'
    | 'meta'
    | 'trashed_at'
  >
>

interface SyncTable<T> {
  get(id: string): Promise<T | undefined>
  put(row: T): Promise<string>
  update(id: string, changes: Partial<T>): Promise<number>
  delete(id: string): Promise<void>
  toArray(): Promise<T[]>
}

function syncedTable<T extends SyncFields>(db: FaithNoteDB, name: SyncedTableName): Table<T, string> {
  return (db as unknown as Record<string, Table<T, string>>)[name]
}

/**
 * Patch a note_attachments row with a full read-modify-put. Dexie's `Table.update()`
 * deep-clones the existing value, which turns a stored Blob into a plain object; `put()`
 * hands the Blob to IndexedDB's structured clone untouched.
 */
export async function patchAttachment(
  db: FaithNoteDB,
  id: string,
  changes: Partial<Pick<AttachmentRow, 'path' | 'uploaded' | 'blob' | 'name' | 'type' | 'size'>>,
): Promise<void> {
  const row = await db.note_attachments.get(id)
  if (!row) return
  await db.note_attachments.put({ ...row, ...changes })
}

export function createRepository(db: FaithNoteDB) {
  let activeUserId: string = GUEST_USER_ID

  const userId = () => activeUserId

  async function writeSynced<T extends SyncFields>(
    tableName: SyncedTableName,
    row: T,
    op: OutboxRow['op'] = 'upsert',
  ): Promise<T> {
    const table = syncedTable<T>(db, tableName)
    await db.transaction('rw', table, db.outbox, async () => {
      await table.put(row)
      await enqueueOutbox(db, tableName, row.id, op, row.updated_at, row.updated_at)
    })
    return row
  }

  async function patchSynced<T extends SyncFields>(
    tableName: SyncedTableName,
    id: string,
    changes: Partial<T>,
    op: OutboxRow['op'] = 'upsert',
  ): Promise<T | undefined> {
    const table = syncedTable<T>(db, tableName)
    let updated: T | undefined
    await db.transaction('rw', table, db.outbox, async () => {
      const existing = await table.get(id)
      if (!existing) return
      const now = Date.now()
      updated = {
        ...existing,
        ...changes,
        updated_at: now,
        dirty: 1,
      }
      await table.put(updated)
      await enqueueOutbox(db, tableName, id, op, now, now)
    })
    return updated
  }

  // ------------------------------------------------------------------ notes
  async function listNotes(options: { includeTrashed?: boolean; onlyTrashed?: boolean } = {}): Promise<NoteRow[]> {
    const rows = await db.notes.toArray()
    return rows
      .filter((row) => {
        if (row.deleted_at != null) return false
        if (options.onlyTrashed) return row.trashed_at != null
        if (options.includeTrashed) return true
        return row.trashed_at == null
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at - a.updated_at)
  }

  async function getNote(id: string): Promise<NoteRow | undefined> {
    return db.notes.get(id)
  }

  async function createNote(patch: Partial<NoteRow> = {}, owner?: string): Promise<NoteRow> {
    const now = Date.now()
    const row: NoteRow = {
      ...freshSyncFields(owner ?? userId(), now),
      title: '',
      church: '',
      preacher: '',
      note_date: isoDate(),
      category: 'sermon',
      scriptures: '',
      body: '',
      plain_text: '',
      pinned: 0,
      mode: 'text',
      meta: {},
      trashed_at: null,
      ...patch,
      dirty: 1,
    }
    await writeSynced('notes', row)
    return row
  }

  async function updateNote(id: string, patch: NotePatch): Promise<NoteRow | undefined> {
    return patchSynced<NoteRow>('notes', id, patch)
  }

  async function trashNote(id: string): Promise<NoteRow | undefined> {
    return updateNote(id, { trashed_at: Date.now() })
  }

  async function restoreNote(id: string): Promise<NoteRow | undefined> {
    return updateNote(id, { trashed_at: null })
  }

  async function purgeNote(id: string): Promise<void> {
    const row = await db.notes.get(id)
    if (!row) return
    const now = Date.now()
    const next: NoteRow = {
      ...row,
      trashed_at: row.trashed_at ?? now,
      deleted_at: now,
      updated_at: now,
      dirty: 1,
    }
    await db.transaction('rw', db.notes, db.note_attachments, db.outbox, async () => {
      await db.notes.put(next)
      await enqueueOutbox(db, 'notes', id, 'delete', now, now)
      await db.note_attachments.where('note_id').equals(id).delete()
    })
  }

  async function emptyTrash(): Promise<number> {
    const trashed = await listNotes({ onlyTrashed: true })
    for (const row of trashed) await purgeNote(row.id)
    return trashed.length
  }

  /** Old app kept trashed items for 30 days. Returns purged ids. */
  async function autoPurgeTrash(olderThanMs = Date.now() - 30 * 86400000): Promise<string[]> {
    const trashed = await listNotes({ onlyTrashed: true })
    const ids: string[] = []
    for (const row of trashed) {
      if (row.trashed_at != null && row.trashed_at < olderThanMs) {
        await purgeNote(row.id)
        ids.push(row.id)
      }
    }
    return ids
  }

  // ------------------------------------------------------------ attachments
  async function listAttachments(noteId: string): Promise<AttachmentRow[]> {
    const rows = await db.note_attachments.where('note_id').equals(noteId).toArray()
    return rows.sort((a, b) => a.created_at - b.created_at)
  }

  async function getAttachment(id: string): Promise<AttachmentRow | undefined> {
    return db.note_attachments.get(id)
  }

  async function attachmentTotalBytes(): Promise<number> {
    const attachments = await db.note_attachments.toArray()
    return attachments.reduce((sum, item) => sum + (item.size || 0), 0)
  }

  /** Ensure metadata rows exist for attachments described in a note's meta (e.g. pulled from another device). */
  async function ensureAttachmentRecords(noteId: string): Promise<AttachmentRow[]> {
    const note = await db.notes.get(noteId)
    if (!note) return []
    const declared = note.meta?.att ?? []
    const existing = await listAttachments(noteId)
    const byId = new Map(existing.map((item) => [item.id, item]))
    const missing: AttachmentRow[] = []
    for (const meta of declared) {
      if (!byId.has(meta.id)) {
        missing.push({
          id: meta.id,
          note_id: noteId,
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
    // Drop local metadata for attachments removed from the note on another device.
    const declaredIds = new Set(declared.map((item) => item.id))
    const stale = existing.filter((item) => !declaredIds.has(item.id)).map((item) => item.id)
    if (stale.length) await db.note_attachments.bulkDelete(stale)
    return listAttachments(noteId)
  }

  async function addAttachment(
    noteId: string,
    file: { name: string; type: string; size: number; blob: Blob },
  ): Promise<AttachmentRow> {
    const note = await db.notes.get(noteId)
    if (!note) throw new Error('Note not found')
    const meta: NoteMeta = { ...(note.meta || {}) }
    const list = [...(meta.att || [])]
    if (list.length >= 12) throw new Error('Up to 12 attachments per note')
    const total = await attachmentTotalBytes()
    if (total + file.blob.size > 20 * 1024 * 1024) {
      throw new Error('Storage limit reached (20 MB). Remove some attachments.')
    }
    const id = newId()
    const owner = note.user_id || userId()
    const path = owner === GUEST_USER_ID ? '' : `${owner}/${id}`
    const attachmentMeta: AttachmentMeta = {
      id,
      name: file.name,
      type: file.type,
      size: file.blob.size,
      path,
    }
    const attachment: AttachmentRow = {
      id,
      note_id: noteId,
      name: file.name,
      type: file.type,
      size: file.blob.size,
      blob: file.blob,
      path,
      uploaded: 0,
      created_at: Date.now(),
    }
    meta.att = [...list, attachmentMeta]
    const now = Date.now()
    const nextNote: NoteRow = {
      ...note,
      meta,
      updated_at: now,
      dirty: 1,
    }
    await db.transaction('rw', db.notes, db.note_attachments, db.outbox, async () => {
      await db.note_attachments.put(attachment)
      await db.notes.put(nextNote)
      await enqueueOutbox(db, 'notes', noteId, 'upsert', now, now)
    })
    return attachment
  }

  async function removeAttachment(noteId: string, attachmentId: string): Promise<{ path?: string }> {
    const note = await db.notes.get(noteId)
    const attachment = await db.note_attachments.get(attachmentId)
    if (!note) return {}
    const meta: NoteMeta = { ...(note.meta || {}) }
    meta.att = (meta.att || []).filter((item) => item.id !== attachmentId)
    const now = Date.now()
    const nextNote: NoteRow = { ...note, meta, updated_at: now, dirty: 1 }
    await db.transaction('rw', db.notes, db.note_attachments, db.outbox, async () => {
      await db.notes.put(nextNote)
      await enqueueOutbox(db, 'notes', noteId, 'upsert', now, now)
      await db.note_attachments.delete(attachmentId)
    })
    return { path: attachment?.path || undefined }
  }

  async function saveAttachmentBlob(id: string, blob: Blob): Promise<void> {
    await patchAttachment(db, id, { blob, uploaded: 1 })
  }

  /** Remove attachment records whose note no longer exists (cleanup after sync pull). */
  async function pruneOrphanAttachments(): Promise<void> {
    const attachments = await db.note_attachments.toArray()
    for (const item of attachments) {
      const note = await db.notes.get(item.note_id)
      if (!note) await db.note_attachments.delete(item.id)
    }
  }

  // ----------------------------------------------------------------- verses
  async function listVerses(): Promise<VerseRow[]> {
    const rows = await db.verses.toArray()
    return rows.filter((row) => row.deleted_at == null).sort((a, b) => b.created_at - a.created_at)
  }

  async function createVerse(
    input: { ref: string; text: string; translation: string },
    owner?: string,
    id?: string,
  ): Promise<{ row: VerseRow; existed: boolean }> {
    const existing = (await db.verses.toArray()).find(
      (row) =>
        row.deleted_at == null &&
        row.ref === input.ref &&
        (row.translation || 'KJV') === input.translation,
    )
    if (existing) return { row: existing, existed: true }
    const now = Date.now()
    const parsed = parseReferences(input.ref)[0]
    const row: VerseRow = {
      ...freshSyncFields(owner ?? userId(), now),
      ...(id ? { id } : {}),
      ref: input.ref,
      text: input.text,
      translation: input.translation || 'KJV',
      book: parsed?.book ?? '',
      chapter: parsed?.chapter ?? 0,
      verse_start: parsed?.verse ?? null,
      verse_end: parsed?.verseEnd ?? null,
    }
    await writeSynced('verses', row)
    return { row, existed: false }
  }

  async function removeVerse(id: string): Promise<void> {
    await patchSynced<VerseRow>('verses', id, { deleted_at: Date.now() } as Partial<VerseRow>, 'delete')
  }

  // ------------------------------------------------------------- highlights
  async function listHighlights(): Promise<HighlightRow[]> {
    const rows = await db.highlights.toArray()
    return rows.filter((row) => row.deleted_at == null)
  }

  function highlightId(translation: string, book: string, chapter: number, verse: number): string {
    return `${translation}:${book}:${chapter}:${verse}`
  }

  async function upsertHighlight(
    translation: string,
    book: string,
    chapter: number,
    verse: number,
    changes: { color?: HighlightColor | null; note?: string },
    owner?: string,
  ): Promise<void> {
    const id = highlightId(translation, book, chapter, verse)
    const existing = await db.highlights.get(id)
    const now = Date.now()
    if (!existing) {
      const color = changes.color ?? 'gold'
      if (!color) return
      const row: HighlightRow = {
        ...freshSyncFields(owner ?? userId(), now),
        id,
        translation,
        book,
        chapter,
        verse,
        color,
        note: changes.note ?? '',
      }
      await writeSynced('highlights', row)
      return
    }
    const nextColor = changes.color === undefined ? existing.color : changes.color
    const nextNote = changes.note === undefined ? existing.note : changes.note
    if (!nextColor && !nextNote) {
      await patchSynced<HighlightRow>(
        'highlights',
        id,
        { color: existing.color, note: '', deleted_at: now } as Partial<HighlightRow>,
        'delete',
      )
      return
    }
    const patch: Partial<HighlightRow> = { note: nextNote }
    if (nextColor) patch.color = nextColor
    await patchSynced<HighlightRow>('highlights', id, patch)
  }

  async function setHighlight(
    translation: string,
    book: string,
    chapter: number,
    verse: number,
    color: HighlightColor | null,
  ): Promise<void> {
    const existing = await db.highlights.get(highlightId(translation, book, chapter, verse))
    if (!color && existing && !existing.note) {
      await upsertHighlight(translation, book, chapter, verse, { color: null })
      return
    }
    if (!color && !existing) return
    await upsertHighlight(translation, book, chapter, verse, { color })
  }

  async function setVerseNote(
    translation: string,
    book: string,
    chapter: number,
    verse: number,
    note: string,
  ): Promise<void> {
    const existing = await db.highlights.get(highlightId(translation, book, chapter, verse))
    if (!existing && !note.trim()) return
    await upsertHighlight(translation, book, chapter, verse, { note })
  }

  async function updatePrayer(
    id: string,
    patch: Partial<Pick<PrayerRow, 'topic' | 'category' | 'scripture_refs' | 'reflections' | 'trashed_at'>>,
  ): Promise<void> {
    await patchSynced<PrayerRow>('prayers', id, patch)
  }

  // ---------------------------------------------------------------- prayers
  async function listPrayers(): Promise<PrayerRow[]> {
    const rows = await db.prayers.toArray()
    return rows
      .filter((row) => row.deleted_at == null && row.trashed_at == null)
      .sort((a, b) => b.created_at - a.created_at)
  }

  async function createPrayer(topic: string, category: string, owner?: string, id?: string): Promise<PrayerRow> {
    const now = Date.now()
    const row: PrayerRow = {
      ...freshSyncFields(owner ?? userId(), now),
      ...(id ? { id } : {}),
      topic,
      category,
      status: 'ongoing',
      answered_at: null,
      scripture_refs: [],
      reflections: '',
      trashed_at: null,
    }
    await writeSynced('prayers', row)
    return row
  }

  async function setPrayerStatus(id: string, status: PrayerRow['status']): Promise<void> {
    await patchSynced<PrayerRow>('prayers', id, {
      status,
      answered_at: status === 'answered' ? Date.now() : null,
    })
  }

  async function deletePrayer(id: string): Promise<void> {
    await patchSynced<PrayerRow>(
      'prayers',
      id,
      { deleted_at: Date.now(), trashed_at: Date.now() } as Partial<PrayerRow>,
      'delete',
    )
  }

  // ------------------------------------------------------------------ tasks
  async function listTasks(): Promise<TaskRow[]> {
    const rows = await db.tasks.toArray()
    return rows
      .filter((row) => row.deleted_at == null && row.trashed_at == null)
      .sort((a, b) => b.created_at - a.created_at)
  }

  async function createTask(
    input: { title: string; due?: string; timer_mins?: number },
    owner?: string,
    id?: string,
  ): Promise<TaskRow> {
    const now = Date.now()
    const row: TaskRow = {
      ...freshSyncFields(owner ?? userId(), now),
      ...(id ? { id } : {}),
      title: input.title,
      done: 0,
      due: input.due ?? '',
      timer_mins: input.timer_mins ?? 0,
      trashed_at: null,
    }
    await writeSynced('tasks', row)
    return row
  }

  async function updateTask(
    id: string,
    patch: Partial<Pick<TaskRow, 'title' | 'done' | 'due' | 'timer_mins' | 'trashed_at'>>,
  ): Promise<void> {
    await patchSynced<TaskRow>('tasks', id, patch)
  }

  async function deleteTask(id: string): Promise<void> {
    await patchSynced<TaskRow>('tasks', id, { deleted_at: Date.now(), trashed_at: Date.now() } as Partial<TaskRow>, 'delete')
  }

  // ------------------------------------------------------------------ plans
  async function listPlans(): Promise<PlanRow[]> {
    const rows = await db.plans.toArray()
    return rows.filter((row) => row.deleted_at == null).sort((a, b) => a.created_at - b.created_at)
  }

  async function createPlan(
    input: {
      title: string
      description: string
      type: 'topic' | 'reading'
      scope: string
      days: number
      start?: string
      plan_days: PlanDayRecord[]
    },
    owner?: string,
  ): Promise<PlanRow> {
    const now = Date.now()
    const row: PlanRow = {
      ...freshSyncFields(owner ?? userId(), now),
      type: input.type,
      scope: input.scope,
      days: input.days,
      start: input.start ?? isoDate(),
      done: [],
      title: input.title,
      description: input.description,
      plan_days: input.plan_days,
    }
    await writeSynced('plans', row)
    return row
  }

  async function deletePlan(planId: string): Promise<void> {
    await patchSynced<PlanRow>('plans', planId, { deleted_at: Date.now() } as Partial<PlanRow>, 'delete')
  }

  async function togglePlanDay(planId: string, index: number): Promise<void> {
    const row = await db.plans.get(planId)
    if (!row) return
    const done = row.done.includes(index) ? row.done.filter((i) => i !== index) : [...row.done, index]
    await patchSynced<PlanRow>('plans', planId, { done })
    if (!row.done.includes(index)) await recordActivity(1)
  }

  // --------------------------------------------------------------- activity
  async function listActivity(): Promise<ActivityRow[]> {
    const rows = await db.activity.toArray()
    return rows.filter((row) => row.deleted_at == null)
  }

  async function recordActivity(bits: number, day = isoDate(), owner?: string): Promise<void> {
    const id = day
    const existing = await db.activity.get(id)
    const now = Date.now()
    if (!existing) {
      const row: ActivityRow = {
        ...freshSyncFields(owner ?? userId(), now),
        id,
        day,
        bits,
      }
      await writeSynced('activity', row)
      return
    }
    const nextBits = existing.bits | bits
    if (nextBits === existing.bits && existing.deleted_at == null) return
    await patchSynced<ActivityRow>('activity', id, { bits: nextBits, deleted_at: null } as Partial<ActivityRow>)
  }

  // -------------------------------------------------------------- settings
  async function getSetting<T>(key: string, fallback: T): Promise<T> {
    const row = await db.settings.get(key)
    return row ? (row.value as T) : fallback
  }

  async function setSetting(key: string, value: unknown): Promise<void> {
    await db.settings.put({ key, value })
  }

  // --------------------------------------------------------- account state
  function setActiveUserId(id: string | null): void {
    activeUserId = id || GUEST_USER_ID
  }

  function getActiveUserId(): string {
    return activeUserId
  }

  /**
   * Attach local guest rows to a newly signed-in account. Everything the person wrote
   * before signing in is queued for upload so nothing is lost and no account data is wiped.
   */
  async function claimGuestData(uid: string): Promise<{ claimed: number }> {
    let claimed = 0
    await db.transaction(
      'rw',
      [
        db.notes,
        db.note_attachments,
        db.verses,
        db.prayers,
        db.tasks,
        db.highlights,
        db.plans,
        db.activity,
        db.outbox,
        db.sync_state,
      ],
      async () => {
        for (const tableName of SYNCED_TABLES) {
          const table = syncedTable<SyncFields>(db, tableName)
          const guestRows = await table.where('user_id').equals(GUEST_USER_ID).toArray()
          for (const row of guestRows) {
            if (row.deleted_at != null) {
              // Never synced: a guest tombstone has nothing to tell the server about.
              await table.delete(row.id)
              await db.outbox.where('[table+row_id]').equals([tableName, row.id]).delete()
              continue
            }
            const next = { ...row, user_id: uid, dirty: 1 as const, base_updated_at: null }
            if (tableName === 'notes') {
              const note = next as unknown as NoteRow
              const meta: NoteMeta = { ...(note.meta || {}) }
              meta.att = (meta.att || []).map((item) => {
                const path = item.path || `${uid}/${item.id}`
                return { ...item, path }
              })
              note.meta = meta
              const atts = await db.note_attachments.where('note_id').equals(row.id).toArray()
              for (const att of atts) {
                await patchAttachment(db, att.id, {
                  path: att.path || `${uid}/${att.id}`,
                  uploaded: 0,
                })
              }
            }
            await table.put(next)
            await enqueueOutbox(db, tableName, row.id, 'upsert', next.updated_at, Date.now())
            claimed += 1
          }
        }
      },
    )
    return { claimed }
  }

  /** Wipe user content on this device (sign-out). Theme/bible settings are kept. */
  async function clearUserData(): Promise<void> {
    await db.transaction(
      'rw',
      [
        db.notes,
        db.note_attachments,
        db.verses,
        db.prayers,
        db.tasks,
        db.highlights,
        db.plans,
        db.activity,
        db.sermons,
        db.transcripts,
        db.ai_suggestions,
        db.outbox,
        db.sync_state,
      ],
      async () => {
        await Promise.all([
          db.notes.clear(),
          db.note_attachments.clear(),
          db.verses.clear(),
          db.prayers.clear(),
          db.tasks.clear(),
          db.highlights.clear(),
          db.plans.clear(),
          db.activity.clear(),
          db.sermons.clear(),
          db.transcripts.clear(),
          db.ai_suggestions.clear(),
          db.outbox.clear(),
          db.sync_state.clear(),
        ])
      },
    )
    activeUserId = GUEST_USER_ID
  }

  /** Settings → Reset local data: clears user content and local settings. */
  async function resetEverything(): Promise<void> {
    await clearUserData()
    await db.settings.clear()
  }

  // ------------------------------------------------------------------ Smart Notes sessions
  async function getSermonSession(noteId: string): Promise<{
    sermon: SermonRow | null
    transcript: TranscriptRow | null
    suggestions: AiSuggestionRow[]
  }> {
    const sermon = (await db.sermons.where('note_id').equals(noteId).first()) ?? null
    if (!sermon) return { sermon: null, transcript: null, suggestions: [] }
    const transcript = (await db.transcripts.where('sermon_id').equals(sermon.id).first()) ?? null
    const suggestions = (await db.ai_suggestions.where('note_id').equals(noteId).toArray()).sort(
      (a, b) => a.created_at - b.created_at,
    )
    return { sermon, transcript, suggestions }
  }

  /**
   * Persist the live session locally: one sermon row per note, its transcript, and the
   * suggestions with their status (new / accepted / saved / rejected). Not queued for sync
   * yet — sermons, transcripts and ai_suggestions join the sync adapters in a later phase.
   */
  async function saveSermonSession(input: {
    noteId: string
    segments: { start_ms: number; end_ms: number; text: string }[]
    suggestions: {
      kind: AiSuggestionRow['kind']
      title: string
      text: string
      refs: AiSuggestionRow['refs']
      source: AiSuggestionRow['source']
      status: AiSuggestionRow['status']
    }[]
    durationS?: number
    summary?: string
  }): Promise<void> {
    const now = Date.now()
    const owner = userId()
    const existing = await db.sermons.where('note_id').equals(input.noteId).first()
    const sermon: SermonRow = existing
      ? {
          ...existing,
          duration_s: input.durationS ?? existing.duration_s,
          summary: input.summary ?? existing.summary ?? '',
          transcript_status: 'done',
          updated_at: now,
          dirty: 1,
        }
      : {
          ...freshSyncFields(owner, now),
          note_id: input.noteId,
          title: '',
          audio_path: '',
          duration_s: input.durationS ?? 0,
          recorded_at: now,
          keep_audio: 0,
          transcript_status: 'done',
          summary: input.summary ?? '',
        }
    await db.sermons.put(sermon)

    const fullText = input.segments.map((s) => s.text).join(' ')
    const existingTranscript = await db.transcripts.where('sermon_id').equals(sermon.id).first()
    const transcript: TranscriptRow = existingTranscript
      ? {
          ...existingTranscript,
          segments: input.segments,
          full_text: fullText,
          updated_at: now,
          dirty: 1,
        }
      : { ...freshSyncFields(owner, now), sermon_id: sermon.id, segments: input.segments, full_text: fullText }
    await db.transcripts.put(transcript)

    await db.ai_suggestions.where('note_id').equals(input.noteId).delete()
    for (const s of input.suggestions) {
      await db.ai_suggestions.put({
        ...freshSyncFields(owner, now),
        note_id: input.noteId,
        kind: s.kind,
        title: s.title,
        text: s.text,
        refs: s.refs,
        source: s.source,
        status: s.status,
      })
    }
  }

  return {
    db,
    setActiveUserId,
    getActiveUserId,
    userId,
    // notes
    listNotes,
    getNote,
    createNote,
    updateNote,
    trashNote,
    restoreNote,
    purgeNote,
    emptyTrash,
    autoPurgeTrash,
    // attachments
    listAttachments,
    getAttachment,
    ensureAttachmentRecords,
    addAttachment,
    removeAttachment,
    saveAttachmentBlob,
    pruneOrphanAttachments,
    attachmentTotalBytes,
    // verses
    listVerses,
    createVerse,
    removeVerse,
    // highlights
    listHighlights,
    setHighlight,
    setVerseNote,
    highlightId,
    // prayers
    listPrayers,
    createPrayer,
    updatePrayer,
    setPrayerStatus,
    deletePrayer,
    // tasks
    listTasks,
    createTask,
    updateTask,
    deleteTask,
    // plans
    listPlans,
    createPlan,
    togglePlanDay,
    deletePlan,
    // activity
    listActivity,
    recordActivity,
    // Smart Notes sessions
    getSermonSession,
    saveSermonSession,
    // settings
    getSetting,
    setSetting,
    // account
    claimGuestData,
    clearUserData,
    resetEverything,
  }
}

export type Repository = ReturnType<typeof createRepository>

export const repo = createRepository(defaultDb)

export async function countOutbox(db: FaithNoteDB = defaultDb): Promise<{
  pending: number
  failed: number
  items: OutboxRow[]
}> {
  const rows = await db.outbox.orderBy('seq').toArray()
  return {
    pending: rows.filter((row) => !row.last_error).length,
    failed: rows.filter((row) => !!row.last_error).length,
    items: rows,
  }
}

/** Generic access used by the sync engine. */
export function getSyncedTable<T extends SyncFields>(db: FaithNoteDB, name: SyncedTableName): Table<T, string> {
  return syncedTable<T>(db, name)
}

export type { SyncTable }
