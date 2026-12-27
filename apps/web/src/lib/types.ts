export type Category = 'Sermon' | 'Bible Study' | 'Meditation' | 'Teaching' | 'Conference' | 'General'

export const CATEGORIES: Category[] = [
  'Sermon',
  'Bible Study',
  'Meditation',
  'Teaching',
  'Conference',
  'General',
]

export interface Note {
  id: string
  title: string
  church: string
  preacher: string
  date: string
  category: Category
  scriptures: string
  body: string
  plain: string
  pinned: boolean
  updatedAt: number
  /** Epoch ms when moved to Trash, or null/undefined when active. */
  trashedAt?: number | null
  /** Legacy editor layout flag, preserved on migration. */
  mode?: 'text' | 'lines'
}

export interface SavedVerse {
  id: string
  ref: string
  text: string
  translation: string
  savedAt: number
}

export type HighlightColor = 'gold' | 'green' | 'blue' | 'rose'

export interface Highlight {
  id: string
  translation: string
  book: string
  chapter: number
  verse: number
  color: HighlightColor
  note: string
}

export interface Prayer {
  id: string
  topic: string
  category: string
  status: 'ongoing' | 'answered' | 'archived'
  date: string
  answeredAt?: number
  scriptureRefs?: string[]
  reflections?: string
  trashedAt?: number | null
}

export interface Task {
  id: string
  title: string
  done: boolean
  due: string
  minutes: number
  trashedAt?: number | null
}

export interface PlanDay {
  title: string
  ref: string
  summary?: string
  action?: string
}

export interface Plan {
  id: string
  title: string
  description: string
  days: PlanDay[]
  done: number[]
  /** ISO date the plan started (day 1). */
  start?: string
  type?: 'topic' | 'reading'
  scope?: string
}

export interface Profile {
  name: string
  email: string
  guest: boolean
}

export type Translation = 'KJV' | 'WEB' | 'BSB' | 'ASV' | 'YLT'

export interface BiblePosition {
  translation: Translation
  book: string
  chapter: number
}
