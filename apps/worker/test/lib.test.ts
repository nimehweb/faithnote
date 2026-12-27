import { describe, expect, it } from 'vitest'
import { formatReference, parseReference } from '../src/lib/books'
import { extractJson } from '../src/lib/llm'
import { resolveTranslation } from '../src/lib/schemas'

describe('parseReference', () => {
  it('parses a verse range', () => {
    expect(parseReference('Proverbs 4:20-22')).toEqual({
      book: 'Proverbs',
      bookNumber: 20,
      chapter: 4,
      verseStart: 20,
      verseEnd: 22,
    })
  })

  it('parses a single verse and a whole chapter', () => {
    expect(parseReference('John 3:16')).toMatchObject({ book: 'John', bookNumber: 43, chapter: 3, verseStart: 16, verseEnd: null })
    expect(parseReference('Psalm 23')).toMatchObject({ book: 'Psalms', bookNumber: 19, chapter: 23, verseStart: null, verseEnd: null })
  })

  it('understands common abbreviations and numbered books', () => {
    expect(parseReference('1 Cor. 13:4-7')).toMatchObject({ book: '1 Corinthians', bookNumber: 46, chapter: 13, verseStart: 4, verseEnd: 7 })
    expect(parseReference('1cor 13:4')).toMatchObject({ book: '1 Corinthians', bookNumber: 46 })
    expect(parseReference('Jn 3:16')).toMatchObject({ book: 'John', bookNumber: 43 })
    expect(parseReference('Ps 23:1')).toMatchObject({ book: 'Psalms', bookNumber: 19 })
    expect(parseReference('Song of Solomon 2:1')).toMatchObject({ book: 'Song of Solomon', bookNumber: 22 })
    expect(parseReference('Rev 22:21')).toMatchObject({ book: 'Revelation', bookNumber: 66 })
    expect(parseReference('Heb 2:1')).toMatchObject({ book: 'Hebrews', bookNumber: 58 })
  })

  it('returns null for books that do not exist or malformed input', () => {
    expect(parseReference('Hezekiah 4:1')).toBeNull()
    expect(parseReference('Genesis')).toBeNull()
    expect(parseReference('John 3:16-14')).toBeNull()
    expect(parseReference('')).toBeNull()
    expect(parseReference('John 0:1')).toBeNull()
  })
})

describe('formatReference', () => {
  it('formats chapter, single verse and range', () => {
    expect(formatReference(parseReference('Psalm 23')!)).toBe('Psalms 23')
    expect(formatReference(parseReference('John 3:16')!)).toBe('John 3:16')
    expect(formatReference(parseReference('Proverbs 4:20-22')!)).toBe('Proverbs 4:20-22')
  })

  it('uses the last verse that actually exists when the range is shorter', () => {
    expect(formatReference(parseReference('Psalms 23:1-6')!, 2)).toBe('Psalms 23:1-2')
  })
})

describe('resolveTranslation', () => {
  it('accepts the public-domain translations and falls back safely', () => {
    expect(resolveTranslation('bsb', 'KJV')).toBe('BSB')
    expect(resolveTranslation('NIV', 'WEB')).toBe('WEB')
    expect(resolveTranslation(undefined, 'nope')).toBe('KJV')
  })
})

describe('extractJson', () => {
  it('handles bare JSON, fenced JSON and chatter around an object', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
    expect(extractJson('```json\n{"a":2}\n```')).toEqual({ a: 2 })
    expect(extractJson('Here you go: {"a":{"b":3}} — hope that helps')).toEqual({ a: { b: 3 } })
  })

  it('throws when there is no JSON object', () => {
    expect(() => extractJson('nothing here')).toThrow()
    expect(() => extractJson('')).toThrow()
  })
})
