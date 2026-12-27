export interface Book {
  name: string
  chapters: number
}

export const BOOKS: Book[] = [
  { name: 'Genesis', chapters: 50 },
  { name: 'Exodus', chapters: 40 },
  { name: 'Leviticus', chapters: 27 },
  { name: 'Numbers', chapters: 36 },
  { name: 'Deuteronomy', chapters: 34 },
  { name: 'Joshua', chapters: 24 },
  { name: 'Judges', chapters: 21 },
  { name: 'Ruth', chapters: 4 },
  { name: '1 Samuel', chapters: 31 },
  { name: '2 Samuel', chapters: 24 },
  { name: '1 Kings', chapters: 22 },
  { name: '2 Kings', chapters: 25 },
  { name: '1 Chronicles', chapters: 29 },
  { name: '2 Chronicles', chapters: 36 },
  { name: 'Ezra', chapters: 10 },
  { name: 'Nehemiah', chapters: 13 },
  { name: 'Esther', chapters: 10 },
  { name: 'Job', chapters: 42 },
  { name: 'Psalms', chapters: 150 },
  { name: 'Proverbs', chapters: 31 },
  { name: 'Ecclesiastes', chapters: 12 },
  { name: 'Song of Solomon', chapters: 8 },
  { name: 'Isaiah', chapters: 66 },
  { name: 'Jeremiah', chapters: 52 },
  { name: 'Lamentations', chapters: 5 },
  { name: 'Ezekiel', chapters: 48 },
  { name: 'Daniel', chapters: 12 },
  { name: 'Hosea', chapters: 14 },
  { name: 'Joel', chapters: 3 },
  { name: 'Amos', chapters: 9 },
  { name: 'Obadiah', chapters: 1 },
  { name: 'Jonah', chapters: 4 },
  { name: 'Micah', chapters: 7 },
  { name: 'Nahum', chapters: 3 },
  { name: 'Habakkuk', chapters: 3 },
  { name: 'Zephaniah', chapters: 3 },
  { name: 'Haggai', chapters: 2 },
  { name: 'Zechariah', chapters: 14 },
  { name: 'Malachi', chapters: 4 },
  { name: 'Matthew', chapters: 28 },
  { name: 'Mark', chapters: 16 },
  { name: 'Luke', chapters: 24 },
  { name: 'John', chapters: 21 },
  { name: 'Acts', chapters: 28 },
  { name: 'Romans', chapters: 16 },
  { name: '1 Corinthians', chapters: 16 },
  { name: '2 Corinthians', chapters: 13 },
  { name: 'Galatians', chapters: 6 },
  { name: 'Ephesians', chapters: 6 },
  { name: 'Philippians', chapters: 4 },
  { name: 'Colossians', chapters: 4 },
  { name: '1 Thessalonians', chapters: 5 },
  { name: '2 Thessalonians', chapters: 3 },
  { name: '1 Timothy', chapters: 6 },
  { name: '2 Timothy', chapters: 4 },
  { name: 'Titus', chapters: 3 },
  { name: 'Philemon', chapters: 1 },
  { name: 'Hebrews', chapters: 13 },
  { name: 'James', chapters: 5 },
  { name: '1 Peter', chapters: 5 },
  { name: '2 Peter', chapters: 3 },
  { name: '1 John', chapters: 5 },
  { name: '2 John', chapters: 1 },
  { name: '3 John', chapters: 1 },
  { name: 'Jude', chapters: 1 },
  { name: 'Revelation', chapters: 22 },
]

const ALIASES: Record<string, string> = {
  ps: 'Psalms',
  psa: 'Psalms',
  pss: 'Psalms',
  psalm: 'Psalms',
  psalms: 'Psalms',
  jn: 'John',
  jhn: 'John',
  mt: 'Matthew',
  matt: 'Matthew',
  mk: 'Mark',
  mrk: 'Mark',
  lk: 'Luke',
  rom: 'Romans',
  prov: 'Proverbs',
  pr: 'Proverbs',
  gen: 'Genesis',
  ex: 'Exodus',
  exo: 'Exodus',
  deut: 'Deuteronomy',
  dt: 'Deuteronomy',
  josh: 'Joshua',
  judg: 'Judges',
  isa: 'Isaiah',
  jer: 'Jeremiah',
  ezek: 'Ezekiel',
  dan: 'Daniel',
  phil: 'Philippians',
  php: 'Philippians',
  col: 'Colossians',
  heb: 'Hebrews',
  jas: 'James',
  rev: 'Revelation',
  song: 'Song of Solomon',
  sos: 'Song of Solomon',
}

const NORMALISED = BOOKS.map((b) => ({
  ...b,
  key: b.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
}))

export function findBook(input: string): Book | null {
  const raw = input.trim().toLowerCase().replace(/\./g, '')
  if (!raw) return null
  const alias = ALIASES[raw.replace(/\s+/g, '')]
  if (alias) return BOOKS.find((b) => b.name === alias) ?? null
  const key = raw.replace(/[^a-z0-9]/g, '')
  if (key.length < 3) return null
  const exact = NORMALISED.find((b) => b.key === key)
  if (exact) return { name: exact.name, chapters: exact.chapters }
  const prefix = NORMALISED.find((b) => b.key.startsWith(key))
  return prefix ? { name: prefix.name, chapters: prefix.chapters } : null
}

export interface ParsedRef {
  book: string
  chapter: number
  verse?: number
  verseEnd?: number
  label: string
}

export function parseReferences(text: string): ParsedRef[] {
  const out: ParsedRef[] = []
  const seen = new Set<string>()
  const re = /(^|[^A-Za-z0-9])((?:[123]\s?)?[A-Za-z]+(?:\s+of\s+Solomon)?)\s*(\d{1,3})(?:\s*:\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?)?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const book = findBook(m[2])
    if (!book) {
      re.lastIndex = m.index + m[1].length + 1
      continue
    }
    let chapter = Number(m[3])
    let verse = m[4] ? Number(m[4]) : undefined
    const verseEnd = m[5] ? Number(m[5]) : undefined
    if (book.chapters === 1 && !verse) {
      verse = chapter
      chapter = 1
    }
    if (chapter < 1 || chapter > book.chapters) continue
    const label = `${book.name} ${chapter}${verse ? `:${verse}${verseEnd ? `-${verseEnd}` : ''}` : ''}`
    if (seen.has(label)) continue
    seen.add(label)
    out.push({ book: book.name, chapter, verse, verseEnd, label })
  }
  return out
}
