import sample from './bible-sample.json'
import { BOOKS } from './books'
import { db } from './db/db'
import { supabase } from './supabase/client'
import type { Translation } from './types'

export interface Verse {
  v: number
  t: string
}

/** Public-domain translations seeded into Supabase by supabase/seed/seed-bible.mjs. */
export const TRANSLATIONS: { id: Translation; label: string }[] = [
  { id: 'KJV', label: 'King James Version' },
  { id: 'WEB', label: 'World English Bible' },
  { id: 'BSB', label: 'Berean Standard Bible' },
  { id: 'ASV', label: 'American Standard Version' },
  { id: 'YLT', label: "Young's Literal Translation" },
]

export function translationLabel(id: string): string {
  return TRANSLATIONS.find((t) => t.id === id)?.label ?? id
}

/** 1 = Genesis … 66 = Revelation (matches the `book` column in bible_verses). */
export function bookNumber(name: string): number {
  return BOOKS.findIndex((b) => b.name === name) + 1
}

export function bookName(num: number): string {
  return BOOKS[num - 1]?.name ?? `Book ${num}`
}

type SampleShape = Record<string, Record<string, Record<string, Verse[]>>>
const SAMPLE = sample as unknown as SampleShape

/** Five chapters bundled with the app so the reader works offline on first launch. */
export function sampleChapter(tr: Translation, book: string, chapter: number): Verse[] | null {
  return SAMPLE[tr]?.[book]?.[String(chapter)] ?? null
}

export type ChapterSource = 'offline' | 'cache' | 'network' | 'sample'

export interface ChapterResult {
  verses: Verse[]
  source: ChapterSource
}

const NETWORK_TIMEOUT_MS = 8000

/** Resolve with the network result or reject after `ms` so offline reading never hangs. */
function withTimeout<T>(value: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('network timeout')), ms)
    Promise.resolve(value).then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e) => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}

function browserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

const chapterKey = (tr: string, book: number, chapter: number) => `${tr}:${book}:${chapter}`
const bookKey = (tr: string, book: number) => `${tr}:${book}`

/**
 * Load a chapter, in order: downloaded offline pack → chapter cache → Supabase
 * (`bible_verses`, public read) → bundled sample. Works offline after a download or after
 * the chapter has been read once.
 */
export async function loadChapter(
  tr: Translation,
  book: string,
  chapter: number,
): Promise<ChapterResult> {
  const num = bookNumber(book)
  if (!num) throw new Error(`Unknown book: ${book}`)

  try {
    const pack = await db.bible_books.get(bookKey(tr, num))
    const offline = pack?.chapters?.[String(chapter)]
    if (offline && offline.length > 0) return { verses: offline, source: 'offline' }
  } catch {
    // local storage unavailable — fall through to the network
  }

  try {
    const cached = await db.bible_cache.get(chapterKey(tr, num, chapter))
    if (cached?.verses?.length) return { verses: cached.verses, source: 'cache' }
  } catch {
    // ignore cache read errors
  }

  try {
    if (browserOffline()) throw new Error('offline')
    const { data, error } = await withTimeout(
      supabase
        .from('bible_verses')
        .select('verse,text')
        .eq('translation', tr)
        .eq('book', num)
        .eq('chapter', chapter)
        .order('verse', { ascending: true })
        .limit(400),
      NETWORK_TIMEOUT_MS,
    )
    if (error) throw error
    if (data && data.length > 0) {
      const verses = data.map((row) => ({ v: Number(row.verse), t: String(row.text) }))
      void db.bible_cache
        .put({
          key: chapterKey(tr, num, chapter),
          translation: tr,
          book: num,
          chapter,
          verses,
          fetched_at: Date.now(),
        })
        .catch(() => {})
      return { verses, source: 'network' }
    }
  } catch {
    // offline or server error — try the bundled sample below
  }

  const bundled = sampleChapter(tr, book, chapter)
  if (bundled) return { verses: bundled, source: 'sample' }

  throw new Error(
    'Could not load this chapter. Check your connection, or download the translation for offline use.',
  )
}

export interface SearchHit {
  book: string
  bookNumber: number
  chapter: number
  verse: number
  text: string
}

export interface SearchResult {
  hits: SearchHit[]
  source: 'network' | 'offline'
}

/** Full-Bible search through the `search_bible` RPC, falling back to downloaded packs. */
export async function searchBible(
  tr: Translation,
  query: string,
  limit = 40,
): Promise<SearchResult> {
  const q = query.trim()
  if (!q) return { hits: [], source: 'network' }
  try {
    if (browserOffline()) throw new Error('offline')
    const { data, error } = await withTimeout(
      supabase.rpc('search_bible', {
        p_query: q,
        p_translation: tr,
        p_limit: limit,
      }),
      NETWORK_TIMEOUT_MS,
    )
    if (error) throw error
    const rows = (data ?? []) as { book: number; chapter: number; verse: number; text: string }[]
    return {
      hits: rows.map((r) => ({
        book: bookName(Number(r.book)),
        bookNumber: Number(r.book),
        chapter: Number(r.chapter),
        verse: Number(r.verse),
        text: String(r.text),
      })),
      source: 'network',
    }
  } catch {
    return { hits: await searchOffline(tr, q, limit), source: 'offline' }
  }
}

/** Search inside the books that have been downloaded for offline use. */
export async function searchOffline(tr: Translation, query: string, limit = 40): Promise<SearchHit[]> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const books = await db.bible_books.where('translation').equals(tr).toArray()
  const hits: SearchHit[] = []
  for (const pack of books) {
    for (const [chapter, verses] of Object.entries(pack.chapters)) {
      for (const v of verses) {
        const text = v.t.toLowerCase()
        if (words.every((w) => text.includes(w))) {
          hits.push({
            book: bookName(pack.book),
            bookNumber: pack.book,
            chapter: Number(chapter),
            verse: v.v,
            text: v.t,
          })
          if (hits.length >= limit) return hits
        }
      }
    }
  }
  return hits
}

export interface OfflineStatus {
  books: number
  total: number
  complete: boolean
}

export async function offlineStatus(tr: Translation): Promise<OfflineStatus> {
  const books = await db.bible_books.where('translation').equals(tr).count()
  return { books, total: BOOKS.length, complete: books >= BOOKS.length }
}

const PAGE = 1000

/**
 * Download one translation for offline reading: 66 books, paginated 1,000 rows per request
 * (PostgREST caps responses), stored per book in Dexie so a chapter opens instantly and
 * search can run offline.
 */
export async function downloadTranslation(
  tr: Translation,
  onProgress?: (doneBooks: number, totalBooks: number, verses: number) => void,
): Promise<number> {
  const total = BOOKS.length
  let versesCount = 0
  for (let num = 1; num <= total; num++) {
    const chapters: Record<string, Verse[]> = {}
    let from = 0
    for (;;) {
      const { data, error } = await supabase
        .from('bible_verses')
        .select('chapter,verse,text')
        .eq('translation', tr)
        .eq('book', num)
        .order('chapter', { ascending: true })
        .order('verse', { ascending: true })
        .range(from, from + PAGE - 1)
      if (error) throw new Error(error.message)
      if (!data || data.length === 0) break
      for (const row of data) {
        const ch = String(row.chapter)
        if (!chapters[ch]) chapters[ch] = []
        chapters[ch].push({ v: Number(row.verse), t: String(row.text) })
      }
      versesCount += data.length
      if (data.length < PAGE) break
      from += PAGE
    }
    if (Object.keys(chapters).length === 0) {
      throw new Error(`No verses returned for ${tr} ${bookName(num)}`)
    }
    await db.bible_books.put({
      key: bookKey(tr, num),
      translation: tr,
      book: num,
      chapters,
      downloaded_at: Date.now(),
    })
    onProgress?.(num, total, versesCount)
  }
  return versesCount
}

export async function removeOfflineTranslation(tr: Translation): Promise<void> {
  await db.bible_books.where('translation').equals(tr).delete()
}
