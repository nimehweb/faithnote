import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, describe, expect, it } from 'vitest'
import { createDatabase, type FaithNoteDB } from '../db'
import {
  convertLegacyBody,
  convertLegacyDataset,
  htmlToPlainText,
  migrateLegacyLocal,
  readLegacyAttachmentBlobs,
} from '../migrate'
import { createRepository } from '../repository'
import { restoreBackup } from '../backup'
import { LEGACY_DATASET, LEGACY_EXPORT_FILE, LEGACY_NOTE_1_BODY, PREVIEW_PERSIST, memoryStorage } from './fixtures'

let counter = 0
const dbs: FaithNoteDB[] = []
function freshDb(): FaithNoteDB {
  counter += 1
  const instance = createDatabase(`fn-test-migrate-${counter}-${Date.now()}`)
  dbs.push(instance)
  return instance
}

const OLD_ATT_BLOB = new Blob(['PNGDATA-outline'], { type: 'image/png' })

async function seedOldBibleDatabase(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.open('fnbible', 1)
    req.onupgradeneeded = () => {
      const database = req.result
      database.createObjectStore('b')
      database.createObjectStore('att')
    }
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const database = req.result
      const tx = database.transaction(['att', 'b'], 'readwrite')
      // Node's Blob is structured-cloneable by IndexedDB (jsdom's Blob is not).
      tx.objectStore('att').put(new NodeBlob(['PNGDATA-outline'], { type: 'image/png' }), 'att1')
      tx.objectStore('att').put('alarm-meta', 'alarm')
      tx.objectStore('b').put({ verses: ['The LORD is my shepherd'] }, 'KJV:Psalms:23')
      tx.oncomplete = () => {
        database.close()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    }
  })
}

async function readOldBibleState(): Promise<{ attKeys: IDBValidKey[]; chapter: unknown; version: number }> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('fnbible')
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const database = req.result
      const tx = database.transaction(['att', 'b'], 'readonly')
      const keysReq = tx.objectStore('att').getAllKeys()
      const chapterReq = tx.objectStore('b').get('KJV:Psalms:23')
      tx.oncomplete = () => {
        const result = { attKeys: keysReq.result, chapter: chapterReq.result, version: database.version }
        database.close()
        resolve(result)
      }
      tx.onerror = () => reject(tx.error)
    }
  })
}

afterEach(async () => {
  for (const instance of dbs.splice(0)) {
    instance.close()
    await instance.delete()
  }
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('fnbible')
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })
})

describe('convertLegacyBody', () => {
  it('keeps r2 metadata and converts headings, formatting, checklists, tables and links', () => {
    const { html, meta } = convertLegacyBody(LEGACY_NOTE_1_BODY)
    expect(meta.ff).toBe('Literata')
    expect(meta.fs).toBe(18)
    expect(meta.att).toEqual([{ id: 'att1', name: 'outline.png', type: 'image/png', size: 12 }])
    expect(html).toContain('<h2>Main teaching</h2>')
    expect(html).toContain('<strong>teaches</strong>')
    expect(html).toContain('<em>no</em>')
    expect(html).toContain('<ul data-type="taskList">')
    expect(html).toContain('data-checked="false"')
    expect(html).toContain('data-checked="true"')
    // The checkbox marker is not left behind as text.
    expect(htmlToPlainText(html)).not.toContain('cb')
    expect(html).toContain('Read Titus 2 slowly')
    expect(html).toContain('<table><tbody><tr><th><p>Point</p></th><th><p>Reference</p></th></tr>')
    expect(html).toContain('<td><p>Grace</p></td><td><p>Titus 2:11</p></td>')
    // Safe link kept, script-y link unwrapped, onclick stripped.
    expect(html).toContain('href="https://example.org/notes"')
    expect(html).not.toContain('onclick')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('bad')
    expect(htmlToPlainText(html)).toContain('Grace teaches us to say no to ungodliness.')
    expect(htmlToPlainText(html)).toContain('Read Titus 2 slowly')
    expect(htmlToPlainText(html)).toContain('Hope')
  })

  it('converts r-format HTML notes', () => {
    const { html, meta } = convertLegacyBody('<!--r--><p>Read slowly. <em>He restores my soul.</em></p><ul><li>Rest</li></ul>')
    expect(meta).toEqual({})
    expect(html).toBe('<p>Read slowly. <em>He restores my soul.</em></p><ul><li><p>Rest</p></li></ul>')
  })

  it('escapes plain-text notes and keeps line breaks', () => {
    const { html } = convertLegacyBody('Line one\nLine two with <angle> & "quotes"')
    expect(html).toBe('<p>Line one<br>Line two with &lt;angle&gt; &amp; "quotes"</p>')
    expect(htmlToPlainText(html)).toBe('Line one Line two with <angle> & "quotes"')
  })

  it('returns an empty body for empty input', () => {
    expect(convertLegacyBody('')).toEqual({ html: '', meta: {} })
  })
})

describe('convertLegacyDataset', () => {
  it('maps categories, fields, highlights, plans, activity and tasks', () => {
    const data = convertLegacyDataset(LEGACY_DATASET, {
      ownerId: 'guest',
      now: 1769000000000,
      attachmentBlobs: new Map([['att1', OLD_ATT_BLOB]]),
    })
    expect(data.skipped).toBe(0)
    expect(data.notes).toHaveLength(6)
    expect(data.verses).toHaveLength(2)
    expect(data.prayers).toHaveLength(3)
    expect(data.tasks).toHaveLength(2)
    expect(data.highlights).toHaveLength(4)
    expect(data.plans).toHaveLength(2)
    expect(data.activity).toHaveLength(1)
    expect(data.attachments).toHaveLength(1)
    expect(data.attachments[0].blob).toBe(OLD_ATT_BLOB)

    const byId = new Map(data.notes.map((n) => [n.id, n]))
    const note1 = byId.get('legacy-note-1')!
    expect(note1.category).toBe('sermon')
    expect(note1.pinned).toBe(1)
    expect(note1.note_date).toBe('2026-01-04')
    expect(note1.scriptures).toBe('Titus 2:11-12')
    expect(note1.created_at).toBe(1767571200000)
    expect(note1.updated_at).toBe(1767578400000)
    expect(note1.trashed_at).toBeNull()
    expect(note1.deleted_at).toBeNull()
    expect(note1.body).toContain('data-type="taskList"')
    expect(note1.meta.font).toBe('Literata')
    expect(note1.meta.size).toBe(18)
    expect(note1.meta.att?.[0]).toMatchObject({ id: 'att1', name: 'outline.png', size: 12, path: '' })
    expect(note1.plain_text).toContain('Grace teaches us')

    expect(byId.get('legacy-note-2')!.category).toBe('study')
    expect(byId.get('legacy-note-2')!.trashed_at).toBe(1767800000000)
    expect(byId.get('legacy-note-3')!.category).toBe('meditation')
    expect(byId.get('legacy-note-3')!.body).toBe('<p>Line one<br>Line two with &lt;angle&gt; &amp; "quotes"</p>')
    expect(byId.get('legacy-note-4')!.category).toBe('general')
    expect(byId.get('legacy-note-4')!.mode).toBe('lines')
    expect(byId.get('legacy-note-5')!.category).toBe('conference')
    expect(byId.get('legacy-note-5')!.trashed_at).toBe(1766400000000)
    expect(byId.get('legacy-note-6')!.category).toBe('teaching')
    expect(byId.get('legacy-note-6')!.deleted_at).toBe(1762000000000)

    const highlights = new Map(data.highlights.map((h) => [h.id, h]))
    expect(highlights.get('KJV:Psalms:23:1')).toMatchObject({ color: 'gold', note: 'Quiet confidence', book: 'Psalms', chapter: 23, verse: 1 })
    expect(highlights.get('KJV:John:3:16')!.color).toBe('green')
    expect(highlights.get('KJV:Proverbs:4:20')!.color).toBe('blue')
    expect(highlights.get('KJV:Proverbs:4:21')!.color).toBe('rose')

    const verses = new Map(data.verses.map((v) => [v.id, v]))
    expect(verses.get('v1')).toMatchObject({ ref: 'Psalms 23:1', translation: 'KJV', book: 'Psalms', chapter: 23, verse_start: 1 })

    const prayers = new Map(data.prayers.map((p) => [p.id, p]))
    expect(prayers.get('pr1')).toMatchObject({ topic: 'Wisdom for the project', category: 'Academics', status: 'ongoing' })
    expect(prayers.get('pr2')).toMatchObject({ status: 'answered', answered_at: 1767200000000 })
    expect(prayers.get('pr3')!.deleted_at).toBe(1759276800000)

    const tasks = new Map(data.tasks.map((t) => [t.id, t]))
    expect(tasks.get('t1')).toMatchObject({ title: 'Read Psalm 23 slowly', done: 0, due: '2026-01-10T08:00', timer_mins: 10 })
    expect(tasks.get('t2')).toMatchObject({ title: 'Call Mum', done: 1, timer_mins: 0 })

    expect(data.activity[0]).toMatchObject({ id: '2026-01-15', day: '2026-01-15', bits: 5 })

    const plans = new Map(data.plans.map((p) => [p.id, p]))
    const faith = plans.get('p-topic-faith')!
    expect(faith).toMatchObject({ type: 'topic', scope: 'faith', days: 7, start: '2026-01-01', done: [0, 1], title: 'Faith' })
    expect(faith.plan_days).toHaveLength(7)
    expect(faith.plan_days[0].ref).toBe('Hebrews 11:1; Romans 10:17')
    const reading = plans.get('p-read-proverbs')!
    expect(reading).toMatchObject({ type: 'reading', scope: '19', days: 16, start: '2026-01-02', done: [0, 1] })
    expect(reading.plan_days).toHaveLength(31)
    expect(reading.plan_days[0].ref).toBe('Proverbs 1')
    expect(reading.plan_days[30].ref).toBe('Proverbs 31')
    expect(reading.title).toContain('Proverbs')
    expect(reading.title).toContain('16 days')
  })

  it('assigns attachment paths to the account when importing while signed in', () => {
    const data = convertLegacyDataset(LEGACY_DATASET, { ownerId: 'user-1', now: 1769000000000 })
    const note1 = data.notes.find((n) => n.id === 'legacy-note-1')!
    expect(note1.meta.att?.[0].path).toBe('user-1/att1')
    expect(data.notes.every((n) => n.user_id === 'user-1')).toBe(true)
  })
})

describe('migrateLegacyLocal', () => {
  it('migrates fn, attachments and old settings once, leaving old keys and fnbible untouched', async () => {
    const db = freshDb()
    await seedOldBibleDatabase()
    const oldBibleBefore = await readOldBibleState()
    const fnRaw = JSON.stringify(LEGACY_DATASET)
    const storage = memoryStorage({
      fn: fnRaw,
      fnt: 'light',
      fnn: 'Ada',
      fnr: JSON.stringify({ b: 19, c: 4, t: 'KJV' }),
      fnrem: JSON.stringify({ on: true, time: '06:30' }),
      fnsong: 'Gentle chime',
      fnpin: 'hash',
      fnps: 'salt',
      fndlKJV: '1',
      fndlWEB: '1',
      // Unrelated old keys that must survive untouched.
      fnOther: 'keep me',
    })

    const blobs = await readLegacyAttachmentBlobs()
    expect(blobs.get('att1')).toBeTruthy()
    expect(blobs.has('alarm')).toBe(false)

    const result = await migrateLegacyLocal({ db, storage, now: 1769000000000 })
    expect(result.ran).toBe(true)
    expect(result.sources).toEqual(['legacy'])
    expect(result.report).toMatchObject({
      notes: 6,
      verses: 2,
      prayers: 3,
      tasks: 2,
      highlights: 4,
      plans: 2,
      activity: 1,
      attachments: 1,
    })

    // Old data is untouched and readable.
    expect(storage.getItem('fn')).toBe(fnRaw)
    expect(storage.getItem('fnt')).toBe('light')
    expect(storage.getItem('fnOther')).toBe('keep me')
    expect(storage.getItem('fn_migrated_v1')).toBe('1')
    const oldBibleAfter = await readOldBibleState()
    expect(oldBibleAfter.attKeys.sort()).toEqual(oldBibleBefore.attKeys.sort())
    expect(oldBibleAfter.chapter).toEqual(oldBibleBefore.chapter)
    expect(oldBibleAfter.version).toBe(1)

    const repo = createRepository(db)
    const active = await repo.listNotes()
    expect(active.map((n) => n.id).sort()).toEqual(
      ['legacy-note-1', 'legacy-note-3', 'legacy-note-4'].sort(),
    )
    const trashed = await repo.listNotes({ onlyTrashed: true })
    expect(trashed.map((n) => n.id).sort()).toEqual(['legacy-note-2', 'legacy-note-5'].sort())
    const hidden = await db.notes.get('legacy-note-6')
    expect(hidden?.deleted_at).toBe(1762000000000)

    expect(await repo.listVerses()).toHaveLength(2)
    expect(await repo.listHighlights()).toHaveLength(4)
    expect(await repo.listPrayers()).toHaveLength(2)
    expect(await repo.listTasks()).toHaveLength(2)
    expect(await repo.listPlans()).toHaveLength(2)
    expect(await repo.listActivity()).toHaveLength(1)

    const attachment = await repo.listAttachments('legacy-note-1')
    expect(attachment).toHaveLength(1)
    expect(attachment[0]).toMatchObject({ id: 'att1', name: 'outline.png', type: 'image/png', note_id: 'legacy-note-1' })
    expect(attachment[0].blob).toBeTruthy()
    expect(attachment[0].blob?.size).toBe(OLD_ATT_BLOB.size)

    // Settings carried over.
    expect(await repo.getSetting('theme', 'dark')).toBe('light')
    expect(await repo.getSetting('profile_name', '')).toBe('Ada')
    expect(await repo.getSetting('bible_position', null)).toEqual({ translation: 'KJV', book: 'Proverbs', chapter: 4 })
    expect(await repo.getSetting('alarm_song_name', '')).toBe('Gentle chime')
    expect(await repo.getSetting('legacy_downloaded_translations', [])).toEqual(['KJV', 'WEB'])

    // Everything is queued for sync once, coalesced per row.
    const expectedOutbox = 6 + 2 + 3 + 2 + 4 + 2 + 1
    expect(await db.outbox.count()).toBe(expectedOutbox)
    expect(await db.sync_state.count()).toBe(0)

    // Second run is a no-op.
    const again = await migrateLegacyLocal({ db, storage, now: 1769000001000 })
    expect(again.ran).toBe(false)
    expect(again.report.notes).toBe(0)
    expect(await db.notes.count()).toBe(6)
    expect(await db.outbox.count()).toBe(expectedOutbox)
  })

  it('migrates Phase 1 preview data (notes, verses, highlights, prayers, plans, settings) when no legacy data exists', async () => {
    const db = freshDb()
    const storage = memoryStorage({ 'faithnote-preview-v1': JSON.stringify(PREVIEW_PERSIST) })
    const result = await migrateLegacyLocal({ db, storage, now: 1769000000000 })
    expect(result.ran).toBe(true)
    expect(result.sources).toEqual(['preview'])
    expect(result.report).toMatchObject({ notes: 2, verses: 1, highlights: 1, prayers: 1, plans: 1 })

    const repo = createRepository(db)
    const notes = await repo.listNotes({ includeTrashed: true })
    expect(notes).toHaveLength(2)
    expect(notes.find((n) => n.id === 'preview-note-1')).toMatchObject({ pinned: 1, category: 'sermon', title: 'Paying attention' })
    expect(notes.find((n) => n.id === 'preview-note-2')).toMatchObject({ category: 'general' })
    expect(notes.find((n) => n.id === 'preview-note-2')?.trashed_at).toBe(1767300000000)
    expect(await repo.getSetting('theme', 'dark')).toBe('light')
    expect(await repo.getSetting('profile_name', '')).toBe('Ada')
    expect(await repo.getSetting('bible_position', null)).toEqual({ translation: 'WEB', book: 'John', chapter: 3 })
    const plan = (await repo.listPlans())[0]
    expect(plan.title).toBe('Romans in 3 days')
    expect(plan.plan_days.map((d) => d.ref)).toEqual(['Romans 1', 'Romans 2', 'Romans 3'])
    expect(plan.done).toEqual([0])
    // Preview key is preserved (only our migration flag is added).
    expect(storage.getItem('faithnote-preview-v1')).toBe(JSON.stringify(PREVIEW_PERSIST))
  })

  it('starts empty on a fresh install and remembers that it ran', async () => {
    const db = freshDb()
    const storage = memoryStorage()
    const result = await migrateLegacyLocal({ db, storage })
    expect(result.ran).toBe(false)
    expect(storage.getItem('fn_migrated_v1')).toBe('1')
    expect(await db.notes.count()).toBe(0)
  })
})

describe('restoreBackup with the old export format', () => {
  it('imports 100% of the exported notes, verses, prayers, tasks, highlights, plans and activity', async () => {
    const db = freshDb()
    const repo = createRepository(db)
    const report = await restoreBackup(db, LEGACY_EXPORT_FILE, { now: 1769000000000 })
    expect(report.format).toBe(1)
    expect(report).toMatchObject({ notes: 6, verses: 2, prayers: 3, tasks: 2, highlights: 4, plans: 2, activity: 1 })

    // Every exported record survives with its content; counts match the source exactly.
    expect(await db.notes.count()).toBe(LEGACY_DATASET.notes.length)
    expect(await db.verses.count()).toBe(LEGACY_DATASET.verses.length)
    expect(await db.prayers.count()).toBe(LEGACY_DATASET.prayers.length)
    expect(await db.tasks.count()).toBe(LEGACY_DATASET.tasks.length)
    const sourceHighlights = LEGACY_DATASET.marks.filter((m) => m.id.startsWith('b')).length
    const sourcePlans = LEGACY_DATASET.marks.filter((m) => m.id.startsWith('p')).length
    const sourceDays = LEGACY_DATASET.marks.filter((m) => m.id.startsWith('d')).length
    expect(await db.highlights.count()).toBe(sourceHighlights)
    expect(await db.plans.count()).toBe(sourcePlans)
    expect(await db.activity.count()).toBe(sourceDays)

    const note1 = (await repo.listNotes({ includeTrashed: true })).find((n) => n.title === 'The grace that teaches')
    expect(note1).toBeTruthy()
    expect(note1?.scriptures).toBe('Titus 2:11-12')
    expect(note1?.pinned).toBe(1)
    expect(note1?.plain_text.length).toBeGreaterThan(40)
    expect(note1?.meta.font).toBe('Literata')
    expect(note1?.body).toContain('<table>')

    const allTasks = await db.tasks.toArray()
    expect(allTasks.find((t) => t.id === 't1')).toMatchObject({ title: 'Read Psalm 23 slowly', due: '2026-01-10T08:00', timer_mins: 10, done: 0 })
    expect(allTasks.find((t) => t.id === 't2')).toMatchObject({ done: 1 })

    const faith = await db.plans.get('p-topic-faith')
    expect(faith?.done).toEqual([0, 1])
    expect(faith?.plan_days).toHaveLength(7)

    // Restored rows are queued for sync.
    expect(await db.outbox.count()).toBe(6 + 2 + 3 + 2 + 4 + 2 + 1)
  })

  it('rejects files that are not Faith Note backups', async () => {
    const db = freshDb()
    await expect(restoreBackup(db, { hello: 'world' })).rejects.toThrow(/not a Faith Note backup/i)
    await expect(restoreBackup(db, { data: { foo: [] } })).rejects.toThrow(/No notes, verses or other data/i)
  })
})
