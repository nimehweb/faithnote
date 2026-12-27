// Seed public-domain Bible translations into Supabase.
//
//   cd supabase/seed && npm install
//   node seed-bible.mjs                # all five translations
//   node seed-bible.mjs KJV WEB        # only some
//
// Source: the public-domain translation files at https://bolls.life/static/translations/
// (KJV, WEB, BSB, ASV, YLT are all public domain). Files are cached in ./.cache (git-ignored)
// and cleaned: Strong's numbers (<S>1234</S>) and HTML tags are stripped, deuterocanonical
// books beyond the 66-book Protestant canon are dropped.
//
// Connection: set SUPABASE_DB_URL, or leave it unset to use the dev project's pooler URL with
// the password in ../../.secrets/supabase-db-password.txt. Safe to re-run (per-translation
// delete + insert inside a transaction).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CACHE = path.join(HERE, '.cache')

// Canonical chapter count per book (Protestant 66-book canon), 1 = Genesis … 66 = Revelation.
// KJV files include Esther 11–16 and WEB includes Psalm 151; those are dropped so every
// translation has the same 1,189 chapters the app navigates.
const CANON = [50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4, 28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22]

const TRANSLATIONS = [
  { id: 'KJV', name: 'King James Version', language: 'en' },
  { id: 'WEB', name: 'World English Bible', language: 'en' },
  { id: 'BSB', name: 'Berean Standard Bible', language: 'en' },
  { id: 'ASV', name: 'American Standard Version', language: 'en' },
  { id: 'YLT', name: "Young's Literal Translation", language: 'en' },
]

function dbUrl() {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL
  const pwdPath = path.join(HERE, '..', '..', '.secrets', 'supabase-db-password.txt')
  const pwd = fs.readFileSync(pwdPath, 'utf8').trim()
  return `postgresql://postgres.iqktavpbqrvfunciqqbb:${encodeURIComponent(pwd)}@aws-1-eu-west-2.pooler.supabase.com:5432/postgres`
}

function cleanText(raw) {
  return String(raw ?? '')
    .replace(/<S>\d+<\/S>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function loadTranslation(id) {
  fs.mkdirSync(CACHE, { recursive: true })
  const file = path.join(CACHE, `${id}.json`)
  if (!fs.existsSync(file) || fs.statSync(file).size < 1_000_000) {
    const url = `https://bolls.life/static/translations/${id}.json`
    process.stdout.write(`  downloading ${url} … `)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${id}: download failed (${res.status})`)
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    console.log('ok')
  }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (!Array.isArray(raw) || raw.length < 30000) throw new Error(`${id}: unexpected file shape`)

  const seen = new Map()
  for (const row of raw) {
    const book = Number(row.book)
    const chapter = Number(row.chapter)
    const verse = Number(row.verse)
    const text = cleanText(row.text)
    if (!(book >= 1 && book <= 66) || !(chapter >= 1) || chapter > CANON[book - 1] || !(verse >= 1) || !text) continue
    seen.set(`${book}:${chapter}:${verse}`, { book, chapter, verse, text })
  }
  const rows = [...seen.values()].sort((a, b) => a.book - b.book || a.chapter - b.chapter || a.verse - b.verse)
  if (rows.length < 30000) throw new Error(`${id}: only ${rows.length} usable verses after cleaning`)
  return rows
}

async function main() {
  const wanted = process.argv.slice(2).filter((a) => !a.startsWith('-'))
  const list = wanted.length ? TRANSLATIONS.filter((t) => wanted.includes(t.id)) : TRANSLATIONS
  if (list.length === 0) throw new Error(`Unknown translation. Choose from: ${TRANSLATIONS.map((t) => t.id).join(', ')}`)

  const client = new pg.Client({ connectionString: dbUrl(), ssl: { rejectUnauthorized: false } })
  await client.connect()
  console.log(`connected to ${new URL(dbUrl()).hostname}`)

  for (const tr of list) {
    const started = Date.now()
    const rows = await loadTranslation(tr.id)
    console.log(`${tr.id}: ${rows.length} verses`)

    await client.query('begin')
    try {
      await client.query(
        `insert into public.bible_translations (id, name, language, licence, is_public_domain)
         values ($1, $2, $3, 'public-domain', true)
         on conflict (id) do update
           set name = excluded.name, language = excluded.language,
               licence = excluded.licence, is_public_domain = excluded.is_public_domain`,
        [tr.id, tr.name, tr.language],
      )
      await client.query('delete from public.bible_verses where translation = $1', [tr.id])

      const CHUNK = 2000
      for (let i = 0; i < rows.length; i += CHUNK) {
        const slice = rows.slice(i, i + CHUNK)
        await client.query(
          `insert into public.bible_verses (translation, book, chapter, verse, text)
           select $1, * from unnest($2::int[], $3::int[], $4::int[], $5::text[])`,
          [
            tr.id,
            slice.map((r) => r.book),
            slice.map((r) => r.chapter),
            slice.map((r) => r.verse),
            slice.map((r) => r.text),
          ],
        )
      }
      await client.query('commit')
    } catch (err) {
      await client.query('rollback')
      throw err
    }
    console.log(`  seeded in ${((Date.now() - started) / 1000).toFixed(1)}s`)
  }

  const summary = await client.query(
    `select translation, count(*)::int as verses, min(book)::int as first_book, max(book)::int as last_book,
            count(distinct (book, chapter))::int as chapters
     from public.bible_verses group by translation order by translation`,
  )
  console.table(summary.rows)
  await client.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
