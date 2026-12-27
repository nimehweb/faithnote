import { BOOKS } from '../books'
import type { FaithNoteDB } from './db'
import { db as defaultDb } from './db'
import { importLegacyDataset, type LegacyDataset, type MigrationReport } from './migrate'
import { enqueueOutbox } from './repository'
import type {
  ActivityRow,
  AttachmentRow,
  HighlightRow,
  NoteRow,
  PlanRow,
  PrayerRow,
  TaskRow,
  VerseRow,
} from './types'
import { GUEST_USER_ID, SYNCED_TABLES } from './types'

export const BACKUP_FORMAT = 2
export const BACKUP_APP = 'Faith Note'

export interface BackupAttachment {
  id: string
  note_id: string
  name: string
  type: string
  size: number
  /** Base64-encoded bytes when the blob is stored on this device. */
  data?: string
}

export interface BackupFileV2 {
  app: typeof BACKUP_APP
  version: typeof BACKUP_FORMAT
  exportedAt: string
  data: {
    notes: NoteRow[]
    verses: VerseRow[]
    prayers: PrayerRow[]
    tasks: TaskRow[]
    highlights: HighlightRow[]
    plans: PlanRow[]
    activity: ActivityRow[]
    settings: { key: string; value: unknown }[]
  }
  attachments: BackupAttachment[]
}

export interface LegacyBackupFile {
  exported?: string
  data: LegacyDataset & {
    // Preview backup or old app export may also carry these:
    highlights?: HighlightRow[]
    plans?: PlanRow[]
    activity?: ActivityRow[]
  }
}

export interface RestoreReport extends MigrationReport {
  settings: number
  format: 1 | 2
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as unknown as number[])
  }
  return btoa(binary)
}

export function base64ToBlob(base64: string, type: string): Blob {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type })
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)))
  }
  return btoa(binary)
}

/** Node-safe base64 helper for environments without Blob.arrayBuffer (older jsdom). */
export async function encodeBlob(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === 'function') {
    try {
      return await blobToBase64(blob)
    } catch {
      /* fall through to FileReader */
    }
  }
  if (typeof FileReader !== 'undefined') {
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = String(reader.result || '')
        const comma = result.indexOf(',')
        resolve(comma >= 0 ? result.slice(comma + 1) : result)
      }
      reader.onerror = () => reject(reader.error || new Error('Could not read attachment'))
      reader.readAsDataURL(blob)
    })
  }
  throw new Error('This environment cannot read attachment data')
}

/**
 * Export everything this device holds as a versioned JSON backup, including task,
 * activity and attachment data. Password/PIN hashes and sync cursors are not exported.
 */
export async function buildBackup(db: FaithNoteDB = defaultDb, now = Date.now()): Promise<BackupFileV2> {
  const [notes, verses, prayers, tasks, highlights, plans, activity, attachmentRows, settings] = await Promise.all([
    db.notes.toArray(),
    db.verses.toArray(),
    db.prayers.toArray(),
    db.tasks.toArray(),
    db.highlights.toArray(),
    db.plans.toArray(),
    db.activity.toArray(),
    db.note_attachments.toArray(),
    db.settings.toArray(),
  ])

  const attachments: BackupAttachment[] = []
  for (const row of attachmentRows) {
    const item: BackupAttachment = {
      id: row.id,
      note_id: row.note_id,
      name: row.name,
      type: row.type,
      size: row.size,
    }
    if (row.blob) {
      try {
        item.data = await encodeBlob(row.blob)
      } catch {
        /* metadata-only when the blob cannot be read */
      }
    }
    attachments.push(item)
  }

  const safeSettings = settings.filter(
    (row) => !/pin|password|secret|token/i.test(row.key),
  )

  return {
    app: BACKUP_APP,
    version: BACKUP_FORMAT,
    exportedAt: new Date(now).toISOString(),
    data: {
      notes: notes.sort((a, b) => a.created_at - b.created_at),
      verses,
      prayers,
      tasks,
      highlights,
      plans,
      activity,
      settings: safeSettings,
    },
    attachments,
  }
}

export function backupFileName(now = new Date()): string {
  return `faith-note-backup-${now.toISOString().slice(0, 10)}.json`
}

function emptyRestoreReport(format: 1 | 2): RestoreReport {
  return {
    notes: 0,
    verses: 0,
    prayers: 0,
    tasks: 0,
    highlights: 0,
    plans: 0,
    activity: 0,
    attachments: 0,
    skipped: 0,
    settings: 0,
    format,
  }
}

function isV2(value: unknown): value is BackupFileV2 {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (record.version !== BACKUP_FORMAT || !record.data || typeof record.data !== 'object') return false
  const data = record.data as Record<string, unknown>
  return Array.isArray(data.notes) && Array.isArray(data.verses)
}

function legacyMarksFromArrays(
  data: NonNullable<LegacyBackupFile['data']>,
  notes: LegacyDataset['notes'],
): LegacyDataset['marks'] {
  const marks: NonNullable<LegacyDataset['marks']> = []
  // Preview-format backups stored highlights/plans/activity as separate arrays.
  for (const h of data.highlights || []) {
    const bookIndex = BOOKS.findIndex((book) => book.name === h.book)
    if (bookIndex < 0) continue
    const colorCode = h.color === 'gold' ? 'y' : h.color === 'green' ? 'g' : h.color === 'blue' ? 'b' : 'p'
    marks.push({
      id: `b${bookIndex}.${h.chapter}.${h.verse}`,
      color: colorCode,
      note: h.note || '',
      created_at: h.created_at,
      updated_at: h.updated_at,
    })
  }
  for (const p of data.plans || []) {
    marks.push({
      id: p.id,
      ref: 'plan',
      note: JSON.stringify({
        t: p.type === 'topic' ? 'topic' : 'read',
        k: p.scope,
        scope: p.scope,
        days: p.days,
        start: p.start,
        done: p.done,
        // Keep user-visible plan text and custom day lists from preview-format backups.
        title: p.title,
        description: p.description,
        plan_days: p.plan_days,
      }),
      created_at: p.created_at,
      updated_at: p.updated_at,
    })
  }
  for (const a of data.activity || []) {
    marks.push({
      id: `d${a.day}`,
      ref: 'activity',
      note: String(a.bits),
      created_at: a.created_at,
      updated_at: a.updated_at,
    })
  }
  void notes
  return marks
}

function normaliseTaskArray(tasks: unknown): LegacyDataset['tasks'] {
  if (!Array.isArray(tasks)) return []
  return tasks.map((task) => {
    if (!task || typeof task !== 'object') return task as never
    const record = task as Record<string, unknown>
    if (record.title !== undefined && record.done !== undefined) {
      // Preview backup used `{title, done, due, minutes}`.
      return {
        id: record.id as string | undefined,
        title: String(record.title),
        done: record.done as boolean | number,
        due: record.due as string | undefined,
        mins: Number(record.minutes ?? record.mins ?? 0) || 0,
        tr: record.trashedAt as number | undefined,
      }
    }
    return record as never
  })
}

/**
 * Restore a backup file created by the old app (v1) or by Faith Note Phase 2 (v2).
 * Accepts both a parsed object and a JSON string. Existing rows with the same ids are
 * replaced so restoring is idempotent; rows are queued for sync.
 */
export async function restoreBackup(
  db: FaithNoteDB,
  payload: unknown,
  options: { ownerId?: string; now?: number } = {},
): Promise<RestoreReport> {
  const json = typeof payload === 'string' ? (JSON.parse(payload) as unknown) : payload
  if (!json || typeof json !== 'object') throw new Error('This file is not a Faith Note backup.')
  const ownerId = options.ownerId ?? GUEST_USER_ID
  const now = options.now ?? Date.now()

  if (isV2(json)) {
    const report = emptyRestoreReport(2)
    const data = json.data
    const attachments = Array.isArray(json.attachments) ? json.attachments : []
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
        db.settings,
        db.outbox,
      ],
      async () => {
        const restoreSynced = async <T extends { id: string; user_id: string; updated_at: number; created_at: number }>(
          tableName: (typeof SYNCED_TABLES)[number],
          rows: T[] | undefined,
          counter: keyof RestoreReport,
        ) => {
          for (const raw of rows || []) {
            if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') continue
            const row = { ...raw, user_id: ownerId, dirty: 1 as const }
            const table = (db as unknown as Record<string, { put(row: T): Promise<string> }>)[tableName]
            await table.put(row)
            await enqueueOutbox(db, tableName, row.id, 'upsert', row.updated_at, now)
            ;(report[counter] as number) += 1
          }
        }
        await restoreSynced('notes', data.notes, 'notes')
        await restoreSynced('verses', data.verses, 'verses')
        await restoreSynced('prayers', data.prayers, 'prayers')
        await restoreSynced('tasks', data.tasks, 'tasks')
        await restoreSynced('highlights', data.highlights, 'highlights')
        await restoreSynced('plans', data.plans, 'plans')
        await restoreSynced('activity', data.activity, 'activity')

        for (const meta of attachments) {
          if (!meta || typeof meta.id !== 'string') continue
          const blob = meta.data ? base64ToBlob(meta.data, meta.type || 'application/octet-stream') : undefined
          const row: AttachmentRow = {
            id: meta.id,
            note_id: meta.note_id,
            name: meta.name || 'file',
            type: meta.type || 'application/octet-stream',
            size: meta.size || blob?.size || 0,
            blob,
            path: '',
            uploaded: blob ? 0 : 1,
            created_at: now,
          }
          await db.note_attachments.put(row)
          report.attachments += 1
        }

        for (const setting of data.settings || []) {
          if (!setting || typeof setting.key !== 'string') continue
          if (/pin|password|secret|token/i.test(setting.key)) continue
          await db.settings.put({ key: setting.key, value: setting.value })
          report.settings += 1
        }
      },
    )
    return report
  }

  // v1: old app export `{exported, data:{notes,verses,prayers,tasks,marks}}` or raw dataset.
  if (!json || typeof json !== 'object') throw new Error('This file is not a Faith Note backup.')
  const record = json as Record<string, unknown>
  const rawData = (record.data && typeof record.data === 'object' ? record.data : record) as NonNullable<LegacyBackupFile['data']>
  const hasLegacyArrays = ['notes', 'verses', 'prayers', 'tasks', 'marks', 'highlights', 'plans', 'activity'].some(
    (key) => Array.isArray((rawData as Record<string, unknown>)[key]),
  )
  if (!hasLegacyArrays) {
    const hasDataField = Boolean(record.data && typeof record.data === 'object')
    throw new Error(
      hasDataField
        ? 'No notes, verses or other data were found in this backup.'
        : 'This file is not a Faith Note backup.',
    )
  }
  const dataset: LegacyDataset = {
    notes: rawData.notes,
    verses: rawData.verses,
    prayers: rawData.prayers,
    tasks: normaliseTaskArray(rawData.tasks),
    marks:
      Array.isArray(rawData.marks) && rawData.marks.length > 0
        ? rawData.marks
        : legacyMarksFromArrays(rawData, rawData.notes),
  }
  if (
    !Array.isArray(dataset.notes) &&
    !Array.isArray(dataset.verses) &&
    !Array.isArray(dataset.prayers) &&
    !Array.isArray(dataset.tasks) &&
    !Array.isArray(dataset.marks)
  ) {
    throw new Error('No notes, verses or other data were found in this backup.')
  }
  const legacy = await importLegacyDataset({
    db,
    dataset,
    ownerId,
    now,
    overwrite: true,
    enqueue: true,
  })
  const report = emptyRestoreReport(1)
  Object.assign(report, legacy)
  return report
}

/** Backwards-compatible alias used by older preview code. */
export { bytesToBase64 }
