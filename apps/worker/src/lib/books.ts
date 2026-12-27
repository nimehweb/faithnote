/** 66-book Protestant canon, numbered 1–66 to match bible_verses.book. */
export const BOOKS = [
  'Genesis', 'Exodus', 'Leviticus', 'Numbers', 'Deuteronomy', 'Joshua', 'Judges', 'Ruth',
  '1 Samuel', '2 Samuel', '1 Kings', '2 Kings', '1 Chronicles', '2 Chronicles', 'Ezra',
  'Nehemiah', 'Esther', 'Job', 'Psalms', 'Proverbs', 'Ecclesiastes', 'Song of Solomon',
  'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel', 'Daniel', 'Hosea', 'Joel', 'Amos',
  'Obadiah', 'Jonah', 'Micah', 'Nahum', 'Habakkuk', 'Zephaniah', 'Haggai', 'Zechariah',
  'Malachi', 'Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians',
  '2 Corinthians', 'Galatians', 'Ephesians', 'Philippians', 'Colossians', '1 Thessalonians',
  '2 Thessalonians', '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews', 'James',
  '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation',
] as const

const ALIAS_PAIRS: [string, string][] = [
  ['gen', 'Genesis'], ['ex', 'Exodus'], ['exod', 'Exodus'], ['lev', 'Leviticus'], ['num', 'Numbers'],
  ['deut', 'Deuteronomy'], ['dt', 'Deuteronomy'], ['josh', 'Joshua'], ['judg', 'Judges'], ['jud', 'Judges'],
  ['ru', 'Ruth'], ['1sam', '1 Samuel'], ['2sam', '2 Samuel'], ['1kgs', '1 Kings'], ['2kgs', '2 Kings'],
  ['1king', '1 Kings'], ['2kings', '2 Kings'], ['1chr', '1 Chronicles'], ['2chr', '2 Chronicles'],
  ['1chron', '1 Chronicles'], ['2chron', '2 Chronicles'], ['neh', 'Nehemiah'], ['est', 'Esther'],
  ['ps', 'Psalms'], ['psa', 'Psalms'], ['psalm', 'Psalms'], ['pss', 'Psalms'], ['prov', 'Proverbs'],
  ['pr', 'Proverbs'], ['prv', 'Proverbs'], ['eccl', 'Ecclesiastes'], ['ecc', 'Ecclesiastes'],
  ['song', 'Song of Solomon'], ['sos', 'Song of Solomon'], ['songofsongs', 'Song of Solomon'],
  ['isa', 'Isaiah'], ['jer', 'Jeremiah'], ['lam', 'Lamentations'], ['ezek', 'Ezekiel'], ['eze', 'Ezekiel'],
  ['dan', 'Daniel'], ['hos', 'Hosea'], ['obad', 'Obadiah'], ['jon', 'Jonah'], ['mic', 'Micah'],
  ['nah', 'Nahum'], ['hab', 'Habakkuk'], ['zeph', 'Zephaniah'], ['hag', 'Haggai'], ['zech', 'Zechariah'],
  ['mal', 'Malachi'], ['matt', 'Matthew'], ['mt', 'Matthew'], ['mk', 'Mark'], ['mrk', 'Mark'],
  ['lk', 'Luke'], ['jn', 'John'], ['jhn', 'John'], ['rom', 'Romans'], ['ro', 'Romans'],
  ['1cor', '1 Corinthians'], ['2cor', '2 Corinthians'], ['gal', 'Galatians'], ['eph', 'Ephesians'],
  ['phil', 'Philippians'], ['php', 'Philippians'], ['col', 'Colossians'], ['1thess', '1 Thessalonians'],
  ['2thess', '2 Thessalonians'], ['1tim', '1 Timothy'], ['2tim', '2 Timothy'], ['tit', 'Titus'],
  ['phlm', 'Philemon'], ['phm', 'Philemon'], ['heb', 'Hebrews'], ['jas', 'James'], ['jam', 'James'],
  ['1pet', '1 Peter'], ['2pet', '2 Peter'], ['1jn', '1 John'], ['2jn', '2 John'], ['3jn', '3 John'],
  ['rev', 'Revelation'], ['rv', 'Revelation'], ['apoc', 'Revelation'],
]

const LOOKUP: Map<string, string> = (() => {
  const map = new Map<string, string>()
  const norm = (s: string) => s.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim()
  for (const name of BOOKS) map.set(norm(name), name)
  for (const [alias, name] of ALIAS_PAIRS) map.set(norm(alias), name)
  // "1cor" style aliases also work with a space ("1 cor").
  for (const [alias, name] of ALIAS_PAIRS) {
    if (/^[123]/.test(alias)) map.set(`${alias[0]} ${alias.slice(1)}`, name)
  }
  return map
})()

export interface ParsedReference {
  book: string
  bookNumber: number
  chapter: number
  verseStart: number | null
  verseEnd: number | null
}

const REF_RE = /^\s*((?:[1-3]\s*)?[A-Za-z][A-Za-z.\s]*?)\s+(\d{1,3})(?:\s*:\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?\s*$/

/** Parse "Proverbs 4:20-22", "Psalm 23", "1 Cor. 13:4-7", "John 3:16". */
export function parseReference(input: string): ParsedReference | null {
  const m = REF_RE.exec(input ?? '')
  if (!m) return null
  const bookRaw = m[1].replace(/\./g, '').replace(/\s+/g, ' ').trim().toLowerCase()
  const book = LOOKUP.get(bookRaw) ?? LOOKUP.get(bookRaw.replace(/\s+/g, ''))
  if (!book) return null
  const chapter = Number(m[2])
  if (!Number.isFinite(chapter) || chapter < 1) return null
  const verseStart = m[3] ? Number(m[3]) : null
  const verseEnd = m[4] ? Number(m[4]) : null
  if (verseStart != null && (!Number.isFinite(verseStart) || verseStart < 1)) return null
  if (verseEnd != null && verseEnd < (verseStart ?? 0)) return null
  return {
    book,
    bookNumber: BOOKS.indexOf(book as (typeof BOOKS)[number]) + 1,
    chapter,
    verseStart,
    verseEnd,
  }
}

export function formatReference(ref: ParsedReference, lastVerse?: number): string {
  if (ref.verseStart == null) return `${ref.book} ${ref.chapter}`
  const end = lastVerse && lastVerse > ref.verseStart ? lastVerse : ref.verseEnd
  if (end && end > ref.verseStart) return `${ref.book} ${ref.chapter}:${ref.verseStart}-${end}`
  return `${ref.book} ${ref.chapter}:${ref.verseStart}`
}
