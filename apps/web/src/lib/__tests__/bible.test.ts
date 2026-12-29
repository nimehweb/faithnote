import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('../supabase/client', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }))

import { db } from '../db/db'
import {
  bookName,
  bookNumber,
  loadChapter,
  offlineStatus,
  searchBible,
  searchOffline,
} from '../bible'

/** Thenable query-builder stand-in for supabase-js chains. */
function thenable(result: unknown) {
  const b: Record<string, unknown> = {}
  for (const method of ['select', 'eq', 'order', 'limit', 'range']) b[method] = () => b
  b.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject)
  return b
}

const offlineError = { data: null, error: new Error('offline') }

beforeEach(async () => {
  await db.bible_books.clear()
  await db.bible_cache.clear()
  mocks.from.mockReset()
  mocks.rpc.mockReset()
})

describe('book numbering', () => {
  it('maps names to the 1-based bible_verses book column', () => {
    expect(bookNumber('Genesis')).toBe(1)
    expect(bookNumber('Psalms')).toBe(19)
    expect(bookNumber('John')).toBe(43)
    expect(bookNumber('Revelation')).toBe(66)
    expect(bookNumber('Nope')).toBe(0)
    expect(bookName(40)).toBe('Matthew')
  })
})

describe('loadChapter', () => {
  it('loads from Supabase and caches the chapter for offline reading', async () => {
    mocks.from.mockReturnValue(thenable({ data: [{ verse: 1, text: 'In the beginning' }], error: null }))
    const first = await loadChapter('KJV', 'Genesis', 1)
    expect(first.source).toBe('network')
    expect(first.verses).toEqual([{ v: 1, t: 'In the beginning' }])

    const second = await loadChapter('KJV', 'Genesis', 1)
    expect(second.source).toBe('cache')
    expect(second.verses).toEqual(first.verses)
    expect(mocks.from).toHaveBeenCalledTimes(1)
  })

  it('prefers a downloaded offline pack over the network', async () => {
    await db.bible_books.put({
      key: 'KJV:40',
      translation: 'KJV',
      book: 40,
      chapters: { '5': [{ v: 1, t: 'Offline verse' }] },
      downloaded_at: Date.now(),
    })
    const res = await loadChapter('KJV', 'Matthew', 5)
    expect(res.source).toBe('offline')
    expect(res.verses[0].t).toBe('Offline verse')
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('falls back to the bundled sample when the network fails', async () => {
    mocks.from.mockReturnValue(thenable(offlineError))
    const res = await loadChapter('KJV', 'Proverbs', 4)
    expect(res.source).toBe('sample')
    expect(res.verses).toHaveLength(27)
  })

  it('skips the network entirely when the browser is offline', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      const res = await loadChapter('KJV', 'Proverbs', 4)
      expect(res.source).toBe('sample')
      expect(mocks.from).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    }
  })

  it('falls back to the bundled sample when the network call hangs', async () => {
    vi.useFakeTimers()
    try {
      mocks.from.mockReturnValue(thenable(new Promise(() => {})))
      const promise = loadChapter('KJV', 'Proverbs', 4)
      await vi.advanceTimersByTimeAsync(8100)
      const res = await promise
      expect(res.source).toBe('sample')
    } finally {
      vi.useRealTimers()
    }
  })

  it('throws a helpful error when neither network, cache, pack nor sample has the chapter', async () => {
    mocks.from.mockReturnValue(thenable(offlineError))
    await expect(loadChapter('YLT', 'Genesis', 1)).rejects.toThrow(/Could not load this chapter/)
  })
})

describe('searchBible', () => {
  it('searches through the search_bible RPC and maps book names', async () => {
    mocks.rpc.mockReturnValue(
      thenable({ data: [{ book: 19, chapter: 23, verse: 1, text: 'The LORD is my shepherd' }], error: null }),
    )
    const res = await searchBible('KJV', 'shepherd')
    expect(res.source).toBe('network')
    expect(res.hits[0]).toMatchObject({ book: 'Psalms', bookNumber: 19, chapter: 23, verse: 1 })
    expect(mocks.rpc).toHaveBeenCalledWith('search_bible', {
      p_query: 'shepherd',
      p_translation: 'KJV',
      p_limit: 40,
    })
  })

  it('falls back to downloaded books when the RPC fails', async () => {
    await db.bible_books.put({
      key: 'KJV:40',
      translation: 'KJV',
      book: 40,
      chapters: {
        '5': [
          { v: 3, t: 'Blessed are the poor in spirit: for theirs is the kingdom of heaven.' },
          { v: 4, t: 'Blessed are they that mourn: for they shall be comforted.' },
        ],
      },
      downloaded_at: Date.now(),
    })
    mocks.rpc.mockReturnValue(thenable(offlineError))
    const res = await searchBible('KJV', 'poor in spirit')
    expect(res.source).toBe('offline')
    expect(res.hits).toHaveLength(1)
    expect(res.hits[0]).toMatchObject({ book: 'Matthew', chapter: 5, verse: 3 })
  })

  it('returns nothing for a blank query without calling the network', async () => {
    const res = await searchBible('KJV', '   ')
    expect(res.hits).toEqual([])
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('offline packs', () => {
  it('searches downloaded books case-insensitively and ignores other translations', async () => {
    await db.bible_books.put({
      key: 'KJV:40',
      translation: 'KJV',
      book: 40,
      chapters: { '5': [{ v: 3, t: 'Blessed are the poor in spirit' }] },
      downloaded_at: Date.now(),
    })
    await db.bible_books.put({
      key: 'BSB:40',
      translation: 'BSB',
      book: 40,
      chapters: { '5': [{ v: 3, t: 'Blessed are the poor in spirit' }] },
      downloaded_at: Date.now(),
    })
    expect(await searchOffline('KJV', 'POOR in spirit')).toHaveLength(1)
    expect(await searchOffline('WEB', 'poor in spirit')).toHaveLength(0)
  })

  it('reports how many books of a translation are downloaded', async () => {
    expect(await offlineStatus('KJV')).toEqual({ books: 0, total: 66, complete: false })
    await db.bible_books.put({
      key: 'KJV:1',
      translation: 'KJV',
      book: 1,
      chapters: { '1': [{ v: 1, t: 'In the beginning' }] },
      downloaded_at: Date.now(),
    })
    expect(await offlineStatus('KJV')).toEqual({ books: 1, total: 66, complete: false })
  })
})
