import { create } from 'zustand'
import { db, type FaithNoteDB } from './db/db'
import { CATEGORY_TO_KEY, KEY_TO_CATEGORY, normalizeCategoryKey } from './db/mappers'
import { migrateLegacyLocal } from './db/migrate'
import { repo, newId } from './db/repository'
import type { NoteRow, PlanDayRecord, PrayerRow, TaskRow } from './db/types'
import { isoDate } from './dates'
import { parseReferences } from './books'
import type {
  BiblePosition,
  Category,
  Highlight,
  HighlightColor,
  Note,
  Plan,
  Prayer,
  Profile,
  SavedVerse,
  Task,
} from './types'

export interface ActivityDay {
  day: string
  bits: number
}

interface AppState {
  hydrated: boolean
  theme: 'dark' | 'light'
  profile: Profile
  notes: Note[]
  verses: SavedVerse[]
  highlights: Highlight[]
  prayers: Prayer[]
  tasks: Task[]
  plans: Plan[]
  activity: ActivityDay[]
  bible: BiblePosition
  trashCount: number

  hydrate: (dbInstance?: FaithNoteDB) => Promise<void>
  refresh: () => Promise<void>

  setTheme: (theme: 'dark' | 'light') => void
  toggleTheme: () => void

  addNote: (patch?: Partial<Note>) => string
  updateNote: (id: string, patch: Partial<Note>) => void
  deleteNote: (id: string) => void
  trashNote: (id: string) => void
  restoreNote: (id: string) => void
  purgeNote: (id: string) => void
  emptyTrash: () => Promise<number>
  togglePin: (id: string) => void

  addPrayer: (topic: string, category: string) => void
  setPrayerStatus: (id: string, status: Prayer['status']) => void
  deletePrayer: (id: string) => void
  updatePrayer: (id: string, patch: Partial<Pick<Prayer, 'topic' | 'category' | 'scriptureRefs' | 'reflections'>>) => void

  addTask: (title: string, due?: string) => string
  updateTask: (id: string, patch: Partial<Pick<Task, 'title' | 'done' | 'due' | 'minutes'>>) => void
  deleteTask: (id: string) => void

  saveVerse: (verse: { ref: string; text: string; translation: string }) => boolean
  removeVerse: (id: string) => void

  setHighlight: (
    translation: string,
    book: string,
    chapter: number,
    verse: number,
    color: HighlightColor | null,
  ) => void
  setVerseNote: (
    translation: string,
    book: string,
    chapter: number,
    verse: number,
    note: string,
  ) => void

  togglePlanDay: (planId: string, index: number) => void
  createPlan: (input: {
    title: string
    description: string
    type: 'topic' | 'reading'
    scope: string
    days: number
    start?: string
    plan_days: PlanDayRecord[]
  }) => Promise<string>
  deletePlan: (id: string) => Promise<void>
  recordReading: () => void

  setBible: (patch: Partial<BiblePosition>) => void
  setProfile: (patch: Partial<Profile>) => void
}

const DEFAULT_PROFILE: Profile = { name: '', email: '', guest: true }
const DEFAULT_BIBLE: BiblePosition = { translation: 'KJV', book: 'Proverbs', chapter: 4 }

function notePatchToRow(patch: Partial<Note>): Partial<NoteRow> {
  const out: Partial<NoteRow> = {}
  if (patch.title !== undefined) out.title = patch.title
  if (patch.church !== undefined) out.church = patch.church
  if (patch.preacher !== undefined) out.preacher = patch.preacher
  if (patch.date !== undefined) out.note_date = patch.date
  if (patch.category !== undefined) out.category = CATEGORY_TO_KEY[patch.category] ?? normalizeCategoryKey(patch.category)
  if (patch.scriptures !== undefined) out.scriptures = patch.scriptures
  if (patch.body !== undefined) out.body = patch.body
  if (patch.plain !== undefined) out.plain_text = patch.plain
  if (patch.pinned !== undefined) out.pinned = patch.pinned ? 1 : 0
  if (patch.trashedAt !== undefined) out.trashed_at = patch.trashedAt ?? null
  if (patch.mode !== undefined) out.mode = patch.mode
  return out
}

function noteToRow(note: Note, id: string): Partial<NoteRow> {
  return {
    id,
    title: note.title,
    church: note.church,
    preacher: note.preacher,
    note_date: note.date,
    category: CATEGORY_TO_KEY[note.category] ?? 'sermon',
    scriptures: note.scriptures,
    body: note.body,
    plain_text: note.plain,
    pinned: note.pinned ? 1 : 0,
    trashed_at: note.trashedAt ?? null,
    mode: note.mode ?? 'text',
  }
}

function categoryFor(key: string): Category {
  return KEY_TO_CATEGORY[key as keyof typeof KEY_TO_CATEGORY] ?? 'Sermon'
}

function sortNotes(notes: Note[]): Note[] {
  return [...notes].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt,
  )
}

/** Report a persistence failure without blocking the optimistic UI update. */
function reportError(error: unknown) {
  console.error('[faithnote] save failed', error)
  useUI.getState().showToast('Could not save to this device — storage may be full')
}

let hydratePromise: Promise<void> | null = null
let booted = false

export const useApp = create<AppState>()((set, get) => ({
  hydrated: false,
  theme: 'dark',
  profile: DEFAULT_PROFILE,
  notes: [],
  verses: [],
  highlights: [],
  prayers: [],
  tasks: [],
  plans: [],
  activity: [],
  bible: DEFAULT_BIBLE,
  trashCount: 0,

  refresh: async () => {
    const [notes, verses, highlights, prayers, tasks, plans, activity] = await Promise.all([
      repo.listNotes({ includeTrashed: true }),
      repo.listVerses(),
      repo.listHighlights(),
      repo.listPrayers(),
      repo.listTasks(),
      repo.listPlans(),
      repo.listActivity(),
    ])
    set({
      hydrated: true,
      notes: sortNotes(notes.map((row) => noteFromRow(row))),
      verses: verses.map((v) => ({
        id: v.id,
        ref: v.ref,
        text: v.text,
        translation: v.translation || 'KJV',
        savedAt: v.created_at,
      })),
      highlights: highlights.map((h) => ({
        id: h.id,
        translation: h.translation,
        book: h.book,
        chapter: h.chapter,
        verse: h.verse,
        color: h.color,
        note: h.note,
      })),
      prayers: prayers.map(prayerFromRow),
      tasks: tasks.map(taskFromRow),
      plans: plans.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        days: (row.plan_days || []).map((d) => ({
          title: d.title,
          ref: d.ref,
          summary: d.summary,
          action: d.action,
        })),
        done: row.done || [],
        start: row.start || undefined,
        type: row.type,
        scope: row.scope || undefined,
      })),
      activity: activity.map((a) => ({ day: a.day, bits: a.bits })),
      trashCount: notes.filter((n) => n.trashed_at != null).length,
    })
  },

  hydrate: async (dbInstance = db) => {
    if (hydratePromise) return hydratePromise
    hydratePromise = (async () => {
      try {
        await migrateLegacyLocal({ db: dbInstance })
      } catch (error) {
        console.error('[faithnote] legacy migration failed', error)
      }
      try {
        // Settings live alongside the data; they are local-only.
        const [theme, bible, profileName] = await Promise.all([
          repo.getSetting<'dark' | 'light'>('theme', 'dark'),
          repo.getSetting<BiblePosition>('bible_position', DEFAULT_BIBLE),
          repo.getSetting<string>('profile_name', ''),
        ])
        set({
          theme: theme === 'light' ? 'light' : 'dark',
          bible: {
            translation: bible?.translation === 'WEB' ? 'WEB' : 'KJV',
            book: bible?.book || DEFAULT_BIBLE.book,
            chapter: bible?.chapter || DEFAULT_BIBLE.chapter,
          },
          profile: { ...DEFAULT_PROFILE, name: profileName || '' },
        })
      } catch (error) {
        console.error('[faithnote] settings load failed', error)
      }
      await get().refresh()
    })().finally(() => {
      hydratePromise = null
    })
    return hydratePromise
  },

  setTheme: (theme) => {
    set({ theme })
    void repo.setSetting('theme', theme).catch(reportError)
  },
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark'
    get().setTheme(next)
  },

  addNote: (patch = {}) => {
    const id = patch.id ?? newId()
    const now = Date.now()
    const note: Note = {
      id,
      title: '',
      church: '',
      preacher: '',
      date: isoDate(),
      category: 'Sermon',
      scriptures: '',
      body: '',
      plain: '',
      pinned: false,
      updatedAt: now,
      trashedAt: null,
      mode: 'text',
      ...patch,
    }
    set((s) => ({ notes: sortNotes([note, ...s.notes]) }))
    void repo
      .createNote({ ...noteToRow(note, id), created_at: now, updated_at: now })
      .then(() => repo.recordActivity(2))
      .then(() => get().refresh())
      .catch(reportError)
    return id
  },

  updateNote: (id, patch) => {
    const now = Date.now()
    set((s) => ({
      notes: sortNotes(
        s.notes.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: now } : n)),
      ),
      trashCount: s.notes.filter((n) => (n.id === id ? (patch.trashedAt ?? n.trashedAt) : n.trashedAt) != null).length,
    }))
    void repo.updateNote(id, notePatchToRow(patch)).catch(reportError)
  },

  deleteNote: (id) => {
    get().trashNote(id)
  },

  trashNote: (id) => {
    get().updateNote(id, { trashedAt: Date.now() })
  },

  restoreNote: (id) => {
    get().updateNote(id, { trashedAt: null })
  },

  purgeNote: (id) => {
    set((s) => ({
      notes: s.notes.filter((n) => n.id !== id),
      trashCount: s.notes.filter((n) => n.id !== id && n.trashedAt != null).length,
    }))
    void repo.purgeNote(id).catch(reportError)
  },

  emptyTrash: async () => {
    const trashedIds = get().notes.filter((n) => n.trashedAt != null).map((n) => n.id)
    set((s) => ({ notes: s.notes.filter((n) => n.trashedAt == null), trashCount: 0 }))
    try {
      const count = await repo.emptyTrash()
      return count || trashedIds.length
    } catch (error) {
      reportError(error)
      return 0
    }
  },

  togglePin: (id) => {
    const note = get().notes.find((n) => n.id === id)
    if (!note) return
    get().updateNote(id, { pinned: !note.pinned })
  },

  addPrayer: (topic, category) => {
    const id = newId()
    const prayer: Prayer = {
      id,
      topic,
      category,
      status: 'ongoing',
      date: isoDate(),
      scriptureRefs: [],
      reflections: '',
      trashedAt: null,
    }
    set((s) => ({ prayers: [prayer, ...s.prayers] }))
    void repo
      .createPrayer(topic, category, undefined, id)
      .then(() => repo.recordActivity(4))
      .then(() => get().refresh())
      .catch(reportError)
  },

  updatePrayer: (id, patch) => {
    set((s) => ({
      prayers: s.prayers.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }))
    const rowPatch: Partial<PrayerRow> = {}
    if (patch.topic !== undefined) rowPatch.topic = patch.topic
    if (patch.category !== undefined) rowPatch.category = patch.category
    if (patch.scriptureRefs !== undefined) rowPatch.scripture_refs = patch.scriptureRefs
    if (patch.reflections !== undefined) rowPatch.reflections = patch.reflections
    void repo.updatePrayer(id, rowPatch).catch(reportError)
  },

  setPrayerStatus: (id, status) => {
    set((s) => ({
      prayers: s.prayers.map((p) =>
        p.id === id
          ? { ...p, status, answeredAt: status === 'answered' ? Date.now() : undefined }
          : p,
      ),
    }))
    void repo.setPrayerStatus(id, status).catch(reportError)
  },

  deletePrayer: (id) => {
    set((s) => ({ prayers: s.prayers.filter((p) => p.id !== id) }))
    void repo.deletePrayer(id).catch(reportError)
  },

  addTask: (title, due = '') => {
    const id = newId()
    const task: Task = { id, title, done: false, due, minutes: 0, trashedAt: null }
    set((s) => ({ tasks: [task, ...s.tasks] }))
    void repo.createTask({ title, due }, undefined, id).catch(reportError)
    return id
  },

  updateTask: (id, patch) => {
    set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }))
    const rowPatch: Partial<TaskRow> = {}
    if (patch.title !== undefined) rowPatch.title = patch.title
    if (patch.done !== undefined) rowPatch.done = patch.done ? 1 : 0
    if (patch.due !== undefined) rowPatch.due = patch.due
    if (patch.minutes !== undefined) rowPatch.timer_mins = patch.minutes
    void repo.updateTask(id, rowPatch).catch(reportError)
  },

  deleteTask: (id) => {
    set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) }))
    void repo.deleteTask(id).catch(reportError)
  },

  saveVerse: (verse) => {
    const exists = get().verses.some(
      (v) => v.ref === verse.ref && v.translation === verse.translation,
    )
    if (exists) return false
    const id = newId()
    const savedAt = Date.now()
    const next: SavedVerse = { id, savedAt, ...verse }
    set((s) => ({ verses: [next, ...s.verses] }))
    void repo
      .createVerse(verse, undefined, id)
      .then(({ row, existed }) => {
        if (existed) {
          // Another save created this verse first; drop the duplicate optimistic row.
          set((s) => ({
            verses: s.verses.filter((v) => v.id !== id && v.id !== row.id),
          }))
        }
      })
      .catch(reportError)
    return true
  },

  removeVerse: (id) => {
    set((s) => ({ verses: s.verses.filter((v) => v.id !== id) }))
    void repo.removeVerse(id).catch(reportError)
  },

  setHighlight: (translation, book, chapter, verse, color) => {
    const id = `${translation}:${book}:${chapter}:${verse}`
    set((s) => {
      const existing = s.highlights.find((h) => h.id === id)
      if (!existing) {
        if (!color) return s
        const h: Highlight = { id, translation, book, chapter, verse, color, note: '' }
        return { highlights: [...s.highlights, h] }
      }
      const next = { ...existing, color: color ?? existing.color }
      if (!color && !next.note) {
        return { highlights: s.highlights.filter((h) => h.id !== id) }
      }
      return { highlights: s.highlights.map((h) => (h.id === id ? next : h)) }
    })
    void repo.setHighlight(translation, book, chapter, verse, color).catch(reportError)
  },

  setVerseNote: (translation, book, chapter, verse, note) => {
    const id = `${translation}:${book}:${chapter}:${verse}`
    set((s) => {
      const existing = s.highlights.find((h) => h.id === id)
      if (existing) {
        return { highlights: s.highlights.map((h) => (h.id === id ? { ...h, note } : h)) }
      }
      if (!note.trim()) return s
      return {
        highlights: [...s.highlights, { id, translation, book, chapter, verse, color: 'gold', note }],
      }
    })
    void repo.setVerseNote(translation, book, chapter, verse, note).catch(reportError)
  },

  togglePlanDay: (planId, index) => {
    set((s) => ({
      plans: s.plans.map((p) => {
        if (p.id !== planId) return p
        const done = p.done.includes(index)
          ? p.done.filter((i) => i !== index)
          : [...p.done, index]
        return { ...p, done }
      }),
    }))
    void repo.togglePlanDay(planId, index).catch(reportError)
  },

  createPlan: async (input) => {
    const row = await repo.createPlan(input)
    await get().refresh()
    return row.id
  },

  deletePlan: async (id) => {
    await repo.deletePlan(id)
    await get().refresh()
  },

  recordReading: () => {
    void repo
      .recordActivity(1)
      .then(() => get().refresh())
      .catch(reportError)
  },

  setBible: (patch) => {
    const next = { ...get().bible, ...patch }
    set({ bible: next })
    void repo.setSetting('bible_position', next).catch(reportError)
  },

  setProfile: (patch) => {
    const next = { ...get().profile, ...patch }
    set({ profile: next })
    if (patch.name !== undefined) void repo.setSetting('profile_name', patch.name).catch(reportError)
  },
}))

function noteFromRow(row: NoteRow): Note {
  return {
    id: row.id,
    title: row.title || '',
    church: row.church || '',
    preacher: row.preacher || '',
    date: row.note_date || isoDate(new Date(row.created_at)),
    category: categoryFor(row.category),
    scriptures: row.scriptures || '',
    body: row.body || '',
    plain: row.plain_text || '',
    pinned: row.pinned === 1,
    updatedAt: row.updated_at,
    trashedAt: row.trashed_at ?? null,
    mode: row.mode || 'text',
  }
}

function prayerFromRow(row: PrayerRow): Prayer {
  return {
    id: row.id,
    topic: row.topic || '',
    category: row.category || 'Personal',
    status: row.status || 'ongoing',
    date: isoDate(new Date(row.created_at)),
    answeredAt: row.answered_at ?? undefined,
    scriptureRefs: row.scripture_refs ?? [],
    reflections: row.reflections ?? '',
    trashedAt: row.trashed_at ?? null,
  }
}

function taskFromRow(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title || '',
    done: row.done === 1,
    due: row.due || '',
    minutes: row.timer_mins || 0,
    trashedAt: row.trashed_at ?? null,
  }
}

/** App startup: migrate legacy data once, then hydrate every screen from Dexie. */
export async function bootApp(): Promise<void> {
  if (booted) return
  booted = true
  await useApp.getState().hydrate()
}

// Keep parseReferences import used for future note indexing helpers.
void parseReferences

// ---------------------------------------------------------------------------
// UI store: toast with optional undo action
// ---------------------------------------------------------------------------

export interface ToastAction {
  label: string
  onClick: () => void
}

interface UIState {
  toast: string | null
  toastId: number
  toastAction: ToastAction | null
  showToast: (message: string, action?: ToastAction) => void
  clearToast: () => void
}

export const useUI = create<UIState>((set) => ({
  toast: null,
  toastId: 0,
  toastAction: null,
  showToast: (message, action) => set((s) => ({ toast: message, toastId: s.toastId + 1, toastAction: action ?? null })),
  clearToast: () => set({ toast: null, toastAction: null }),
}))
