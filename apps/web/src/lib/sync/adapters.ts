import { parseReferences } from '../books'
import { isoDate } from '../dates'
import type {
  ActivityRow,
  AttachmentMeta,
  HighlightRow,
  NoteMeta,
  NoteRow,
  PlanDayRecord,
  PlanRow,
  PrayerRow,
  SyncedTableName,
  TaskRow,
  VerseRow,
} from '../db/types'
import {
  categoryToLegacyType,
  legacyHighlightColor,
  legacyTypeToCategory,
  normalizeCategoryKey,
} from '../db/mappers'
import { htmlToPlainText } from '../db/migrate'

export type AnySyncedRow = NoteRow | VerseRow | PrayerRow | TaskRow | HighlightRow | PlanRow | ActivityRow
export type RemoteRow = Record<string, unknown> & { id: string; user_id: string }

export function tsToMs(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
    const numeric = Number(value)
    if (Number.isFinite(numeric)) return numeric
  }
  return null
}

export function msToIso(value: number | null | undefined): string | null {
  if (value == null) return null
  return new Date(value).toISOString()
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value)
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return fallback
}

function bool01(value: unknown): 0 | 1 {
  return value === true || value === 1 || value === '1' || value === 'true' ? 1 : 0
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (value && typeof value === 'object') return value as T
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object') return parsed as T
    } catch {
      /* ignore */
    }
  }
  return fallback
}

function toNumberArray(value: unknown): number[] {
  const raw = Array.isArray(value) ? value : parseJson<unknown>(value, [])
  if (!Array.isArray(raw)) return []
  return raw.map((item) => Number(item)).filter((item) => Number.isFinite(item))
}

function toStringArray(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : parseJson<unknown>(value, [])
  if (!Array.isArray(raw)) return []
  return raw.filter((item) => typeof item === 'string') as string[]
}

function normalizeMeta(value: unknown): NoteMeta {
  const raw = parseJson<Record<string, unknown>>(value, {})
  const meta: NoteMeta = {}
  if (typeof raw.font === 'string') meta.font = raw.font
  if (typeof raw.size === 'number') meta.size = raw.size
  const att = (raw.att || raw.attachments) as unknown
  if (Array.isArray(att)) {
    meta.att = att
      .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      .map((item) => ({
        id: str(item.id),
        name: str(item.name, 'file'),
        type: str(item.type, 'application/octet-stream'),
        size: num(item.size),
        path: str(item.path),
      }))
      .filter((item) => item.id !== '')
  }
  return meta
}

function normalizePlanDays(value: unknown): PlanDayRecord[] {
  const raw = Array.isArray(value) ? value : parseJson<unknown>(value, [])
  if (!Array.isArray(raw)) return []
  return raw
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => {
      const day: PlanDayRecord = {
        title: str(item.title),
        ref: str(item.ref),
      }
      if (typeof item.summary === 'string') day.summary = item.summary
      if (typeof item.action === 'string') day.action = item.action
      return day
    })
}

function deletedAtFromRemote(remote: RemoteRow, updatedAt: number): number | null {
  const deletedAt = tsToMs(remote.deleted_at)
  if (deletedAt != null) return deletedAt
  if (remote.deleted === true) return updatedAt
  return null
}

/** Convert a Supabase row into the local Dexie row. Never keeps local dirty state. */
export function fromRemote(table: SyncedTableName, remote: RemoteRow, now = Date.now()): AnySyncedRow {
  const userId = str(remote.user_id)
  const createdAt = tsToMs(remote.created_at) ?? now
  const updatedAt = tsToMs(remote.updated_at) ?? createdAt
  const deletedAt = deletedAtFromRemote(remote, updatedAt)
  const base = {
    id: str(remote.id),
    user_id: userId,
    created_at: createdAt,
    updated_at: updatedAt,
    deleted_at: deletedAt,
    base_updated_at: updatedAt,
    dirty: 0 as const,
  }

  switch (table) {
    case 'notes': {
      const body = str(remote.body)
      const storedPlain = typeof remote.plain_text === 'string' ? remote.plain_text : undefined
      let plain = storedPlain
      if (plain === undefined) {
        try {
          plain = htmlToPlainText(body)
        } catch {
          plain = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
        }
      }
      const row: NoteRow = {
        ...base,
        title: str(remote.title),
        church: str(remote.church),
        preacher: str(remote.preacher),
        note_date: str(remote.note_date) || isoDate(new Date(createdAt)),
        category: remote.category
          ? normalizeCategoryKey(str(remote.category))
          : legacyTypeToCategory(remote.type == null ? undefined : str(remote.type)),
        scriptures: str(remote.scriptures),
        body,
        plain_text: plain,
        pinned: bool01(remote.pinned),
        mode: remote.mode === 'lines' ? 'lines' : 'text',
        meta: normalizeMeta(remote.meta),
        trashed_at: tsToMs(remote.trashed_at),
      }
      return row
    }
    case 'verses': {
      const ref = str(remote.ref)
      const parsed = parseReferences(ref)[0]
      const row: VerseRow = {
        ...base,
        ref,
        text: str(remote.text),
        translation: str(remote.translation) || 'KJV',
        book: str(remote.book) || parsed?.book || '',
        chapter: num(remote.chapter, parsed?.chapter ?? 0),
        verse_start: remote.verse_start == null ? parsed?.verse ?? null : num(remote.verse_start, 0) || null,
        verse_end: remote.verse_end == null ? parsed?.verseEnd ?? null : num(remote.verse_end, 0) || null,
      }
      return row
    }
    case 'prayers': {
      const status = remote.status === 'answered' || remote.status === 'archived' ? remote.status : 'ongoing'
      const row: PrayerRow = {
        ...base,
        topic: str(remote.topic),
        category: str(remote.category, 'Personal') || 'Personal',
        status,
        answered_at: tsToMs(remote.answered_at),
        scripture_refs: toStringArray(remote.scripture_refs),
        reflections: str(remote.reflections),
        trashed_at: tsToMs(remote.trashed_at),
      }
      return row
    }
    case 'tasks': {
      const row: TaskRow = {
        ...base,
        title: str(remote.title),
        done: bool01(remote.done),
        due: str(remote.due),
        timer_mins: num(remote.timer_mins),
        trashed_at: tsToMs(remote.trashed_at),
      }
      return row
    }
    case 'highlights': {
      const color = legacyHighlightColor(str(remote.color)) || 'gold'
      const row: HighlightRow = {
        ...base,
        translation: str(remote.translation) || 'KJV',
        book: str(remote.book),
        chapter: num(remote.chapter),
        verse: num(remote.verse),
        color,
        note: str(remote.note),
      }
      return row
    }
    case 'plans': {
      const type = remote.type === 'topic' ? 'topic' : 'reading'
      const row: PlanRow = {
        ...base,
        type,
        scope: str(remote.scope),
        days: num(remote.days, 1) || 1,
        start: str(remote.start) || isoDate(new Date(createdAt)),
        done: toNumberArray(remote.done),
        title: str(remote.title),
        description: str(remote.description),
        plan_days: normalizePlanDays(remote.plan_days),
      }
      return row
    }
    case 'activity': {
      const day = str(remote.day) || str(remote.id)
      const row: ActivityRow = {
        ...base,
        day,
        bits: num(remote.bits),
      }
      return row
    }
  }
}

/** Convert a local row into the Supabase row sent by the outbox push. */
export function toRemote(table: SyncedTableName, row: AnySyncedRow, userId: string): RemoteRow {
  const common = {
    id: row.id,
    user_id: userId,
    created_at: msToIso(row.created_at),
    updated_at: msToIso(row.updated_at),
    deleted_at: msToIso(row.deleted_at),
    deleted: row.deleted_at != null,
  }
  switch (table) {
    case 'notes': {
      const note = row as NoteRow
      return {
        ...common,
        title: note.title,
        church: note.church,
        preacher: note.preacher,
        note_date: note.note_date || null,
        type: categoryToLegacyType(note.category),
        category: note.category,
        scriptures: note.scriptures,
        mode: note.mode,
        body: note.body,
        plain_text: note.plain_text,
        pinned: note.pinned === 1,
        meta: note.meta || {},
        trashed_at: msToIso(note.trashed_at),
      }
    }
    case 'verses': {
      const verse = row as VerseRow
      return {
        ...common,
        ref: verse.ref,
        text: verse.text,
        translation: verse.translation,
        book: verse.book,
        chapter: verse.chapter,
        verse_start: verse.verse_start,
        verse_end: verse.verse_end,
      }
    }
    case 'prayers': {
      const prayer = row as PrayerRow
      return {
        ...common,
        topic: prayer.topic,
        category: prayer.category,
        status: prayer.status,
        answered_at: msToIso(prayer.answered_at),
        scripture_refs: prayer.scripture_refs || [],
        reflections: prayer.reflections || '',
        trashed_at: msToIso(prayer.trashed_at),
      }
    }
    case 'tasks': {
      const task = row as TaskRow
      return {
        ...common,
        title: task.title,
        done: task.done === 1,
        due: task.due,
        timer_mins: task.timer_mins,
        trashed_at: msToIso(task.trashed_at),
      }
    }
    case 'highlights': {
      const highlight = row as HighlightRow
      return {
        ...common,
        translation: highlight.translation,
        book: highlight.book,
        chapter: highlight.chapter,
        verse: highlight.verse,
        color: highlight.color,
        note: highlight.note,
      }
    }
    case 'plans': {
      const plan = row as PlanRow
      return {
        ...common,
        type: plan.type,
        scope: plan.scope,
        days: plan.days,
        start: plan.start,
        done: plan.done,
        title: plan.title,
        description: plan.description,
        plan_days: plan.plan_days,
      }
    }
    case 'activity': {
      const activity = row as ActivityRow
      return {
        ...common,
        day: activity.day,
        bits: activity.bits,
      }
    }
  }
}

/** Human-readable label for the sync status sheet. */
export function outboxLabel(table: SyncedTableName, row: AnySyncedRow | undefined, rowId: string): string {
  if (!row) return `${table} · ${rowId.slice(0, 8)}`
  switch (table) {
    case 'notes': {
      const note = row as NoteRow
      return note.title ? `Note: ${note.title}` : 'New note'
    }
    case 'verses':
      return `Saved verse: ${(row as VerseRow).ref || 'verse'}`
    case 'prayers':
      return `Prayer: ${(row as PrayerRow).topic || 'prayer'}`
    case 'tasks':
      return `Task: ${(row as TaskRow).title || 'task'}`
    case 'highlights': {
      const highlight = row as HighlightRow
      return `Highlight: ${highlight.book} ${highlight.chapter}:${highlight.verse}`
    }
    case 'plans':
      return `Plan: ${(row as PlanRow).title || 'reading plan'}`
    case 'activity':
      return `Activity: ${(row as ActivityRow).day}`
  }
}

export function isSyncedTableName(value: string): value is SyncedTableName {
  return (
    value === 'notes' ||
    value === 'verses' ||
    value === 'prayers' ||
    value === 'tasks' ||
    value === 'highlights' ||
    value === 'plans' ||
    value === 'activity'
  )
}

export type { NoteMeta, AttachmentMeta }
