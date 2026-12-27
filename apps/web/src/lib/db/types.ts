/**
 * Local-first data model (Dexie / IndexedDB).
 *
 * Every synced table carries the same bookkeeping columns:
 *   id                client-generated stable id (kept when a guest claims an account)
 *   user_id           owning account id, or GUEST_USER_ID for local-only guest data
 *   created_at        client epoch ms
 *   updated_at        client epoch ms (replaced by the server value after a successful push/pull)
 *   deleted_at        tombstone epoch ms or null (hard delete for sync; never a row drop)
 *   base_updated_at   last server updated_at we saw for this row; the base for conflict detection
 *   dirty             1 when the row has local changes not yet pushed, otherwise 0
 *
 * Column names intentionally match the Postgres tables in `supabase/migrations` so the sync
 * engine can map rows without a second model.
 */

export const GUEST_USER_ID = 'guest'

export interface SyncFields {
  id: string
  user_id: string
  created_at: number
  updated_at: number
  deleted_at: number | null
  base_updated_at: number | null
  dirty: 0 | 1
}

export type CategoryKey = 'sermon' | 'study' | 'meditation' | 'teaching' | 'conference' | 'general'

export interface AttachmentMeta {
  id: string
  name: string
  type: string
  size: number
  /** Storage object path `<user_id>/<attachment_id>`, empty until uploaded. */
  path: string
}

export interface NoteMeta {
  font?: string
  size?: number
  att?: AttachmentMeta[]
}

export interface NoteRow extends SyncFields {
  title: string
  church: string
  preacher: string
  note_date: string
  category: CategoryKey
  scriptures: string
  body: string
  plain_text: string
  pinned: 0 | 1
  mode: 'text' | 'lines'
  meta: NoteMeta
  trashed_at: number | null
}

/**
 * Local attachment blob store. Not a synced table itself: metadata lives in
 * `notes.meta.att`, the bytes live in IndexedDB (and in Supabase Storage once uploaded).
 */
export interface AttachmentRow {
  id: string
  note_id: string
  name: string
  type: string
  size: number
  blob?: Blob
  path: string
  uploaded: 0 | 1
  created_at: number
}

export interface VerseRow extends SyncFields {
  ref: string
  text: string
  translation: string
  book: string
  chapter: number
  verse_start: number | null
  verse_end: number | null
}

export interface PrayerRow extends SyncFields {
  topic: string
  category: string
  status: 'ongoing' | 'answered' | 'archived'
  answered_at: number | null
  scripture_refs: string[]
  reflections: string
  trashed_at: number | null
}

export interface TaskRow extends SyncFields {
  title: string
  done: 0 | 1
  due: string
  timer_mins: number
  trashed_at: number | null
}

export type HighlightColor = 'gold' | 'green' | 'blue' | 'rose'

export interface HighlightRow extends SyncFields {
  translation: string
  book: string
  chapter: number
  verse: number
  color: HighlightColor
  note: string
}

export interface PlanDayRecord {
  title: string
  ref: string
  summary?: string
  action?: string
}

export interface PlanRow extends SyncFields {
  type: 'topic' | 'reading'
  scope: string
  /** Reading plans: number of days the plan was created for. Topic plans: 7. */
  days: number
  start: string
  done: number[]
  title: string
  description: string
  plan_days: PlanDayRecord[]
}

export interface ActivityRow extends SyncFields {
  day: string
  bits: number
}

/** Phase 4–5 tables declared now so the schema and SQL land in one place. */
export interface SermonRow extends SyncFields {
  note_id: string
  title: string
  audio_path: string
  duration_s: number
  recorded_at: number | null
  keep_audio: 0 | 1
  transcript_status: 'none' | 'queued' | 'processing' | 'done' | 'failed'
  /** Rolling AI summary of the session (migration 0007). */
  summary?: string
}

export interface TranscriptRow extends SyncFields {
  sermon_id: string
  segments: { start_ms: number; end_ms: number; text: string }[]
  full_text: string
}

export interface AiSuggestionRow extends SyncFields {
  note_id: string
  kind: 'teaching' | 'point' | 'reference' | 'explanation' | 'prayer' | 'action' | 'question' | 'topic'
  /** Short label above the suggestion text (migration 0007). */
  title?: string
  text: string
  refs: { ref: string; verified: boolean; text?: string; translation?: string }[]
  source: 'said' | 'inferred' | 'recommended'
  status: 'new' | 'accepted' | 'rejected' | 'saved'
}

export interface OutboxRow {
  seq?: number
  table: SyncedTableName
  row_id: string
  op: 'upsert' | 'delete'
  queued_at: number
  /** The row's `updated_at` when this outbox entry was written (guards against mid-push edits). */
  row_updated_at: number
  attempts: number
  last_error: string | null
  next_attempt_at: number
}

export interface SyncStateRow {
  key: string
  cursor: { u: string; id: string } | null
  last_sync_at: number | null
}

export interface SettingRow {
  key: string
  value: unknown
}

export type SyncedTableName =
  | 'notes'
  | 'verses'
  | 'prayers'
  | 'tasks'
  | 'highlights'
  | 'plans'
  | 'activity'

export const SYNCED_TABLES: SyncedTableName[] = [
  'notes',
  'verses',
  'prayers',
  'tasks',
  'highlights',
  'plans',
  'activity',
]

/** IndexedDB cannot use booleans or null as keys, so flags are 0/1 and timestamps are ms|null. */
export interface FaithNoteTables {
  notes: NoteRow
  note_attachments: AttachmentRow
  verses: VerseRow
  prayers: PrayerRow
  tasks: TaskRow
  highlights: HighlightRow
  plans: PlanRow
  activity: ActivityRow
  sermons: SermonRow
  transcripts: TranscriptRow
  ai_suggestions: AiSuggestionRow
  outbox: OutboxRow
  sync_state: SyncStateRow
  settings: SettingRow
}
