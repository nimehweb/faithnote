import { isoDate } from '../dates'
import { topicPlanDays, TOPIC_PLANS } from '../plans/topic-plans'
import type {
  Category,
  Highlight,
  HighlightColor,
  Note,
  Plan,
  Prayer,
  SavedVerse,
  Task,
} from '../types'
import type {
  CategoryKey,
  HighlightRow,
  NoteRow,
  PlanRow,
  PrayerRow,
  TaskRow,
  VerseRow,
} from './types'

export const KEY_TO_CATEGORY: Record<CategoryKey, Category> = {
  sermon: 'Sermon',
  study: 'Bible Study',
  meditation: 'Meditation',
  teaching: 'Teaching',
  conference: 'Conference',
  general: 'General',
}

export const CATEGORY_TO_KEY: Record<Category, CategoryKey> = {
  Sermon: 'sermon',
  'Bible Study': 'study',
  Meditation: 'meditation',
  Teaching: 'teaching',
  Conference: 'conference',
  General: 'general',
}

/** Map the old app's note `type` values to the new category keys. */
export function legacyTypeToCategory(type?: string | null): CategoryKey {
  switch ((type || '').trim().toLowerCase()) {
    case 'sunday service':
    case 'midweek service':
    case 'sermon':
      return 'sermon'
    case 'bible study':
    case 'study':
      return 'study'
    case 'meditation':
      return 'meditation'
    case 'teaching':
      return 'teaching'
    case 'special programme':
    case 'conference':
      return 'conference'
    case 'plain note':
    case 'general':
      return 'general'
    default:
      return 'sermon'
  }
}

/** Old `type` value sent with pushes so a v13 client could still read new rows. */
export function categoryToLegacyType(category: CategoryKey): string {
  switch (category) {
    case 'sermon':
      return 'Sunday Service'
    case 'study':
      return 'Bible Study'
    case 'meditation':
      return 'Meditation'
    case 'teaching':
      return 'Teaching'
    case 'conference':
      return 'Special Programme'
    case 'general':
      return 'Plain note'
  }
}

export function normalizeCategoryKey(value: string | null | undefined): CategoryKey {
  if (!value) return 'sermon'
  if (Object.prototype.hasOwnProperty.call(KEY_TO_CATEGORY, value)) return value as CategoryKey
  const byDisplay = CATEGORY_TO_KEY[value as Category]
  if (byDisplay) return byDisplay
  return legacyTypeToCategory(value)
}

export function noteRowToNote(row: NoteRow): Note {
  return {
    id: row.id,
    title: row.title || '',
    church: row.church || '',
    preacher: row.preacher || '',
    date: row.note_date || isoDate(new Date(row.created_at)),
    category: KEY_TO_CATEGORY[row.category] ?? 'Sermon',
    scriptures: row.scriptures || '',
    body: row.body || '',
    plain: row.plain_text || '',
    pinned: row.pinned === 1,
    updatedAt: row.updated_at,
    trashedAt: row.trashed_at,
    mode: row.mode || 'text',
  }
}

export function verseRowToSavedVerse(row: VerseRow): SavedVerse {
  return {
    id: row.id,
    ref: row.ref,
    text: row.text,
    translation: row.translation || 'KJV',
    savedAt: row.created_at,
  }
}

export function highlightRowToHighlight(row: HighlightRow): Highlight {
  return {
    id: row.id,
    translation: row.translation,
    book: row.book,
    chapter: row.chapter,
    verse: row.verse,
    color: (row.color as HighlightColor) || 'gold',
    note: row.note || '',
  }
}

export function prayerRowToPrayer(row: PrayerRow): Prayer {
  return {
    id: row.id,
    topic: row.topic || '',
    category: row.category || 'Personal',
    status: row.status || 'ongoing',
    date: isoDate(new Date(row.created_at)),
    answeredAt: row.answered_at ?? undefined,
    scriptureRefs: row.scripture_refs ?? [],
    reflections: row.reflections ?? '',
    trashedAt: row.trashed_at,
  }
}

export function taskRowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title || '',
    done: row.done === 1,
    due: row.due || '',
    minutes: row.timer_mins || 0,
    trashedAt: row.trashed_at,
  }
}

export function planRowToPlan(row: PlanRow): Plan {
  let days = row.plan_days || []
  let description = row.description || ''
  let title = row.title || ''
  if ((!days || days.length === 0) && row.type === 'topic') {
    days = topicPlanDays(row.scope) || []
    const definition = TOPIC_PLANS[row.scope]
    if (definition) {
      title = title || definition.title
      description = description || definition.description
    }
  }
  if (!title) title = row.type === 'topic' ? row.scope : 'Reading plan'
  return {
    id: row.id,
    title,
    description,
    days,
    done: Array.isArray(row.done) ? row.done : [],
  }
}

export function legacyHighlightColor(color: string | null | undefined): HighlightColor | '' {
  switch ((color || '').trim()) {
    case 'y':
    case 'gold':
    case 'yellow':
      return 'gold'
    case 'g':
    case 'green':
      return 'green'
    case 'b':
    case 'blue':
      return 'blue'
    case 'p':
    case 'pink':
    case 'rose':
      return 'rose'
    default:
      return ''
  }
}
