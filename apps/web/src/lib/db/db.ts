import Dexie, { type Table } from 'dexie'
import type {
  ActivityRow,
  AiSuggestionRow,
  AttachmentRow,
  HighlightRow,
  NoteRow,
  OutboxRow,
  PlanRow,
  PrayerRow,
  SermonRow,
  SettingRow,
  SyncStateRow,
  TaskRow,
  TranscriptRow,
  VerseRow,
} from './types'

export const DB_NAME = 'faithnote'
export const DB_VERSION = 2

/** A downloaded book of a Bible translation (offline pack). Local-only, never synced. */
export interface BibleBookRow {
  /** `${translation}:${bookNumber}` */
  key: string
  translation: string
  book: number
  /** chapter number (string) → verses */
  chapters: Record<string, { v: number; t: string }[]>
  downloaded_at: number
}

/** A chapter cached after reading online. Local-only, never synced. */
export interface BibleCacheRow {
  /** `${translation}:${bookNumber}:${chapter}` */
  key: string
  translation: string
  book: number
  chapter: number
  verses: { v: number; t: string }[]
  fetched_at: number
}

export class FaithNoteDB extends Dexie {
  notes!: Table<NoteRow, string>
  note_attachments!: Table<AttachmentRow, string>
  verses!: Table<VerseRow, string>
  prayers!: Table<PrayerRow, string>
  tasks!: Table<TaskRow, string>
  highlights!: Table<HighlightRow, string>
  plans!: Table<PlanRow, string>
  activity!: Table<ActivityRow, string>
  sermons!: Table<SermonRow, string>
  transcripts!: Table<TranscriptRow, string>
  ai_suggestions!: Table<AiSuggestionRow, string>
  outbox!: Table<OutboxRow, number>
  sync_state!: Table<SyncStateRow, string>
  settings!: Table<SettingRow, string>
  bible_books!: Table<BibleBookRow, string>
  bible_cache!: Table<BibleCacheRow, string>

  constructor(name = DB_NAME) {
    super(name)
    this.version(DB_VERSION).stores({
      notes: 'id, user_id, updated_at, dirty, trashed_at, deleted_at, pinned, category, note_date',
      note_attachments: 'id, note_id, uploaded',
      verses: 'id, user_id, updated_at, dirty, deleted_at',
      prayers: 'id, user_id, updated_at, dirty, deleted_at, trashed_at',
      tasks: 'id, user_id, updated_at, dirty, deleted_at, trashed_at',
      highlights: 'id, user_id, updated_at, dirty, deleted_at',
      plans: 'id, user_id, updated_at, dirty, deleted_at',
      activity: 'id, user_id, updated_at, dirty, deleted_at',
      sermons: 'id, user_id, note_id, updated_at, dirty, deleted_at',
      transcripts: 'id, user_id, sermon_id, updated_at, dirty, deleted_at',
      ai_suggestions: 'id, user_id, note_id, updated_at, dirty, deleted_at',
      outbox: '++seq, table, row_id, next_attempt_at, [table+row_id]',
      sync_state: 'key',
      settings: 'key',
      bible_books: 'key, translation',
      bible_cache: 'key, fetched_at',
    })
  }
}

export function createDatabase(name: string): FaithNoteDB {
  return new FaithNoteDB(name)
}

export const db = createDatabase(DB_NAME)
