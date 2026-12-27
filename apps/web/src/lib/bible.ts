import sample from './bible-sample.json'
import type { Translation } from './types'

export interface Verse {
  v: number
  t: string
}

type SampleShape = Record<string, Record<string, Record<string, Verse[]>>>

const SAMPLE = sample as unknown as SampleShape
const CACHE_KEY = 'faithnote-preview-bible-cache-v1'

export const TRANSLATIONS: { id: Translation; label: string }[] = [
  { id: 'KJV', label: 'King James Version' },
  { id: 'WEB', label: 'World English Bible' },
]

export function sampleChapter(tr: Translation, book: string, chapter: number): Verse[] | null {
  return SAMPLE[tr]?.[book]?.[String(chapter)] ?? null
}

function readCache(): Record<string, Verse[]> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') as Record<string, Verse[]>
  } catch {
    return {}
  }
}

function writeCache(cache: Record<string, Verse[]>) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache))
  } catch {
    // storage full — the chapter simply stays uncached
  }
}

export interface ChapterResult {
  verses: Verse[]
  source: 'sample' | 'cache' | 'network'
}

export interface SampleSearchHit {
  book: string
  chapter: number
  verse: number
  text: string
}

export function searchSample(translation: Translation, query: string): SampleSearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const out: SampleSearchHit[] = []
  const books = SAMPLE[translation] ?? {}
  for (const [book, chapters] of Object.entries(books)) {
    for (const [chapter, verses] of Object.entries(chapters)) {
      for (const v of verses) {
        const text = v.t.toLowerCase()
        if (words.every((w) => text.includes(w))) {
          out.push({ book, chapter: Number(chapter), verse: v.v, text: v.t })
          if (out.length >= 20) return out
        }
      }
    }
  }
  return out
}

export async function loadChapter(
  tr: Translation,
  book: string,
  chapter: number,
): Promise<ChapterResult> {
  const sampleVerses = sampleChapter(tr, book, chapter)
  if (sampleVerses) return { verses: sampleVerses, source: 'sample' }

  const key = `${tr}:${book}:${chapter}`
  const cache = readCache()
  if (cache[key]) return { verses: cache[key], source: 'cache' }

  const url = `https://bible-api.com/${encodeURIComponent(`${book} ${chapter}`)}?translation=${
    tr === 'WEB' ? 'web' : 'kjv'
  }`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Bible server returned ${res.status}`)
  const data = (await res.json()) as { verses?: { verse: number; text: string }[] }
  if (!data.verses || data.verses.length === 0) throw new Error('No verses returned')
  const verses: Verse[] = data.verses.map((v) => ({
    v: v.verse,
    t: v.text.replace(/\s+/g, ' ').trim(),
  }))
  cache[key] = verses
  writeCache(cache)
  return { verses, source: 'network' }
}
