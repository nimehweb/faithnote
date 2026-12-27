import { afterEach, describe, expect, it } from 'vitest'
import { BACKUP_APP, BACKUP_FORMAT, base64ToBlob, buildBackup, encodeBlob, restoreBackup } from '../backup'
import { createDatabase, type FaithNoteDB } from '../db'
import { createRepository } from '../repository'
import type { BackupFileV2 } from '../backup'

let counter = 0
const dbs: FaithNoteDB[] = []
function freshDb(): FaithNoteDB {
  counter += 1
  const instance = createDatabase(`fn-test-backup-${counter}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  dbs.push(instance)
  return instance
}

afterEach(async () => {
  for (const instance of dbs.splice(0)) {
    instance.close()
    await instance.delete()
  }
})

async function seedDevice(device: ReturnType<typeof createRepository>) {
  const note = await device.createNote({
    title: 'The grace that teaches',
    body: '<p>Grace <strong>teaches</strong> us.</p>',
    plain_text: 'Grace teaches us.',
    category: 'sermon',
    scriptures: 'Titus 2:11-12',
    church: 'Grace Chapel',
    preacher: 'Pastor Adebayo',
    pinned: 1,
    meta: { font: 'Literata', size: 18 },
    trashed_at: null,
  })
  const trashed = await device.createNote({ title: 'Old draft', body: '<p>old</p>', plain_text: 'old' })
  await device.trashNote(trashed.id)
  const attachmentBytes = new TextEncoder().encode('PNGDATA-outline-bytes')
  const blob = new Blob([attachmentBytes], { type: 'image/png' })
  await device.addAttachment(note.id, { name: 'outline.png', type: 'image/png', size: blob.size, blob })
  // An attachment that arrived from another device: metadata only, bytes still in cloud storage.
  await device.db.note_attachments.put({
    id: 'meta-only-1',
    note_id: note.id,
    name: 'metadata-only.pdf',
    type: 'application/pdf',
    size: 1234,
    path: 'user-1/meta-only-1',
    uploaded: 1,
    created_at: Date.now(),
  })

  await device.createVerse({ ref: 'Psalms 23:1', text: 'The LORD is my shepherd; I shall not want.', translation: 'KJV' })
  await device.createPrayer('Wisdom for the project', 'Academics')
  const answered = await device.createPrayer('Healing for Mum', 'Family')
  await device.setPrayerStatus(answered.id, 'answered')
  await device.createTask({ title: 'Read Psalm 23 slowly', due: '2026-06-10T08:00', timer_mins: 10 })
  await device.setHighlight('KJV', 'Psalms', 23, 1, 'gold')
  await device.setVerseNote('KJV', 'Psalms', 23, 1, 'Quiet confidence')
  const planDays = [
    { title: 'Day 1', ref: 'Romans 1' },
    { title: 'Day 2', ref: 'Romans 2' },
  ]
  const plan = await device.createPlan({
    title: 'Romans in 2 days',
    description: 'A short walk through Romans.',
    type: 'reading',
    scope: '44',
    days: 2,
    start: '2026-06-01',
    plan_days: planDays,
  })
  await device.togglePlanDay(plan.id, 0)
  await device.recordActivity(5, '2026-06-01')

  await device.setSetting('theme', 'light')
  await device.setSetting('profile_name', 'Ada')
  await device.setSetting('bible_position', { translation: 'WEB', book: 'John', chapter: 3 })
  await device.setSetting('bible_cache', { 'KJV:John:3': { verses: ['For God so loved the world'] } })
  // Secrets and sync internals must never be exported.
  await device.setSetting('pin_hash', 'super-secret-hash')
  await device.setSetting('password_reset_token', 'tok_123')
  await device.setSetting('legacy_pin', '1234')
  await device.setSetting('api_secret', 'sk-live')
  await device.setSetting('recovery_hint', 'kept')
  await device.db.sync_state.put({ key: 'pull:notes', cursor: { u: '2026-06-01T10:00:00.000Z', id: 'x' }, last_sync_at: 1 })

  return { note, trashed, attachmentBytes }
}

describe('backup v2 export', () => {
  it('exports every table, attachment bytes and safe settings without secrets', async () => {
    const db = freshDb()
    const repository = createRepository(db)
    repository.setActiveUserId('user-1')
    const { note, trashed, attachmentBytes } = await seedDevice(repository)
    const exportedAt = 1_789_000_000_000

    const backup = await buildBackup(db, exportedAt)
    expect(backup.app).toBe(BACKUP_APP)
    expect(backup.version).toBe(BACKUP_FORMAT)
    expect(backup.version).toBe(2)
    expect(backup.exportedAt).toBe(new Date(exportedAt).toISOString())

    expect(backup.data.notes.map((n) => n.id).sort()).toEqual([note.id, trashed.id].sort())
    expect(backup.data.notes.find((n) => n.id === trashed.id)?.trashed_at).toBeGreaterThan(0)
    expect(backup.data.verses).toHaveLength(1)
    expect(backup.data.prayers).toHaveLength(2)
    expect(backup.data.prayers.find((p) => p.topic === 'Healing for Mum')?.status).toBe('answered')
    expect(backup.data.tasks).toHaveLength(1)
    expect(backup.data.highlights).toHaveLength(1)
    expect(backup.data.highlights[0]).toMatchObject({ color: 'gold', note: 'Quiet confidence' })
    expect(backup.data.plans).toHaveLength(1)
    expect(backup.data.plans[0]).toMatchObject({ done: [0], plan_days: [{ title: 'Day 1', ref: 'Romans 1' }, { title: 'Day 2', ref: 'Romans 2' }] })
    // Today's entry comes from ticking off a plan day; the seeded day is recorded explicitly.
    expect(backup.data.activity).toHaveLength(2)
    expect(backup.data.activity.find((a) => a.day === '2026-06-01')).toMatchObject({ day: '2026-06-01', bits: 5 })
    expect(backup.data.activity.some((a) => a.bits === 1 && a.day !== '2026-06-01')).toBe(true)

    const keys = backup.data.settings.map((s) => s.key)
    expect(keys).toEqual(expect.arrayContaining(['theme', 'profile_name', 'bible_position', 'bible_cache', 'recovery_hint']))
    expect(keys).not.toContain('pin_hash')
    expect(keys).not.toContain('password_reset_token')
    expect(keys).not.toContain('legacy_pin')
    expect(keys).not.toContain('api_secret')
    expect(JSON.stringify(backup)).not.toContain('super-secret-hash')
    expect(JSON.stringify(backup)).not.toContain('tok_123')
    // Sync cursors are rebuilt, not exported.
    expect(keys.some((k) => k.includes('pull:'))).toBe(false)

    expect(backup.attachments).toHaveLength(2)
    const outline = backup.attachments.find((a) => a.name === 'outline.png')!
    expect(outline).toMatchObject({ note_id: note.id, type: 'image/png', size: attachmentBytes.length })
    expect(typeof outline.data).toBe('string')
    const decoded = new Uint8Array(await base64ToBlob(outline.data!, 'image/png').arrayBuffer())
    expect(Array.from(decoded)).toEqual(Array.from(attachmentBytes))
    const metaOnly = backup.attachments.find((a) => a.name === 'metadata-only.pdf')!
    expect(metaOnly).toMatchObject({ note_id: note.id, type: 'application/pdf', size: 1234 })

    // The file is plain JSON: one round trip through JSON keeps it intact.
    const parsed = JSON.parse(JSON.stringify(backup)) as BackupFileV2
    expect(parsed.data.notes).toHaveLength(2)
    expect(parsed.attachments).toHaveLength(2)
  })

  it('encodes blobs consistently for base64 round trips', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
    const encoded = await encodeBlob(new Blob([bytes], { type: 'application/octet-stream' }))
    const decoded = new Uint8Array(await base64ToBlob(encoded, 'application/octet-stream').arrayBuffer())
    expect(Array.from(decoded)).toEqual(Array.from(bytes))
  })
})

describe('backup restore', () => {
  it('restores a v2 backup into a fresh device and queues every row for sync', async () => {
    const sourceDb = freshDb()
    const source = createRepository(sourceDb)
    source.setActiveUserId('user-1')
    const { attachmentBytes } = await seedDevice(source)
    const backup = await buildBackup(sourceDb, 1_789_000_000_000)
    const json = JSON.stringify(backup)

    const targetDb = freshDb()
    const now = 1_790_000_000_000
    const report = await restoreBackup(targetDb, json, { ownerId: 'user-2', now })
    expect(report.format).toBe(2)
    expect(report).toMatchObject({
      notes: 2,
      verses: 1,
      prayers: 2,
      tasks: 1,
      highlights: 1,
      plans: 1,
      activity: 2,
      attachments: 2,
      settings: 5,
      skipped: 0,
    })

    const target = createRepository(targetDb)
    target.setActiveUserId('user-2')
    const notes = await target.listNotes()
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatchObject({
      title: 'The grace that teaches',
      body: '<p>Grace <strong>teaches</strong> us.</p>',
      category: 'sermon',
      scriptures: 'Titus 2:11-12',
      pinned: 1,
      user_id: 'user-2',
      dirty: 1,
      meta: { font: 'Literata', size: 18 },
    })
    const trashed = await target.listNotes({ onlyTrashed: true })
    expect(trashed).toHaveLength(1)
    expect(trashed[0].title).toBe('Old draft')
    expect(trashed[0].user_id).toBe('user-2')

    expect((await target.listVerses())[0]).toMatchObject({ ref: 'Psalms 23:1', translation: 'KJV', book: 'Psalms', chapter: 23, verse_start: 1 })
    expect((await target.listPrayers()).map((p) => p.topic).sort()).toEqual(['Healing for Mum', 'Wisdom for the project'])
    expect((await target.listTasks())[0]).toMatchObject({ title: 'Read Psalm 23 slowly', due: '2026-06-10T08:00', timer_mins: 10 })
    expect((await target.listHighlights())[0]).toMatchObject({ book: 'Psalms', chapter: 23, verse: 1, color: 'gold', note: 'Quiet confidence' })
    const plan = (await target.listPlans())[0]
    expect(plan).toMatchObject({ title: 'Romans in 2 days', done: [0], user_id: 'user-2' })
    expect(plan.plan_days).toHaveLength(2)
    expect((await target.listActivity()).find((a) => a.day === '2026-06-01')).toMatchObject({ day: '2026-06-01', bits: 5 })

    // Attachment bytes come back; metadata-only attachments keep no blob.
    const restoredNote = notes[0]
    const attachments = await target.listAttachments(restoredNote.id)
    expect(attachments).toHaveLength(2)
    const outline = attachments.find((a) => a.name === 'outline.png')!
    expect(outline.size).toBe(attachmentBytes.length)
    expect(outline.type).toBe('image/png')
    expect(outline.blob?.size).toBe(attachmentBytes.length)
    expect(Array.from(new Uint8Array(await outline.blob!.arrayBuffer()))).toEqual(Array.from(attachmentBytes))
    const metaOnly = attachments.find((a) => a.name === 'metadata-only.pdf')!
    expect(metaOnly.size).toBe(1234)
    expect(metaOnly.blob).toBeUndefined()

    // Settings restored, secrets ignored.
    expect(await target.getSetting('theme', 'dark')).toBe('light')
    expect(await target.getSetting('profile_name', '')).toBe('Ada')
    expect(await target.getSetting('bible_position', null)).toEqual({ translation: 'WEB', book: 'John', chapter: 3 })
    expect(await target.getSetting('pin_hash', null)).toBeNull()
    expect(await targetDb.settings.get('api_secret')).toBeUndefined()

    // Every restored row is queued for upload, one coalesced outbox entry each.
    const expectedOutbox = 2 + 1 + 2 + 1 + 1 + 1 + 2
    expect(await targetDb.outbox.count()).toBe(expectedOutbox)
    const outboxTables = (await targetDb.outbox.toArray()).map((e) => e.table)
    expect(outboxTables.filter((t) => t === 'notes')).toHaveLength(2)
    expect(outboxTables.filter((t) => t === 'prayers')).toHaveLength(2)
    expect(outboxTables.filter((t) => t === 'activity')).toHaveLength(2)

    // Restoring the same file again is idempotent and does not duplicate queued uploads.
    const second = await restoreBackup(targetDb, json, { ownerId: 'user-2', now: now + 1000 })
    expect(second).toMatchObject({ notes: 2, verses: 1, prayers: 2, tasks: 1, highlights: 1, plans: 1, activity: 2, attachments: 2, settings: 5 })
    expect(await targetDb.notes.count()).toBe(2)
    expect(await targetDb.note_attachments.count()).toBe(2)
    expect(await targetDb.outbox.count()).toBe(expectedOutbox)
    expect(await targetDb.plans.count()).toBe(1)
    expect(await targetDb.activity.count()).toBe(2)
  })

  it('ignores credential-like settings injected into a backup file', async () => {
    const targetDb = freshDb()
    const crafted = {
      app: 'Faith Note',
      version: 2,
      exportedAt: '2026-06-01T00:00:00.000Z',
      data: {
        notes: [],
        verses: [],
        prayers: [],
        tasks: [],
        highlights: [],
        plans: [],
        activity: [],
        settings: [
          { key: 'theme', value: 'light' },
          { key: 'pin', value: '1234' },
          { key: 'pinHash', value: 'x' },
          { key: 'my_password', value: 'x' },
          { key: 'client_secret', value: 'x' },
          { key: 'auth_token', value: 'x' },
        ],
      },
      attachments: [],
    }
    const report = await restoreBackup(targetDb, crafted)
    expect(report.settings).toBe(1)
    expect(await targetDb.settings.get('theme')).toEqual({ key: 'theme', value: 'light' })
    for (const key of ['pin', 'pinHash', 'my_password', 'client_secret', 'auth_token']) {
      expect(await targetDb.settings.get(key)).toBeUndefined()
    }
  })

  it('restores preview-style backups that carry highlights, plans and activity arrays instead of marks', async () => {
    const targetDb = freshDb()
    const createdAt = 1_767_657_600_000
    const legacyPreview = {
      exported: '2026-01-20T09:00:00.000Z',
      data: {
        notes: [
          {
            id: 'preview-note-9',
            title: 'Paying attention',
            category: 'Sermon',
            scriptures: 'Proverbs 4:20-22',
            body: '<p>Attention is directed.</p>',
            plain: 'Attention is directed.',
            pinned: true,
            created_at: createdAt,
            updated_at: createdAt + 5000,
          },
        ],
        verses: [{ id: 'v9', ref: 'Proverbs 4:20', text: 'My son, attend to my words;', translation: 'KJV', created_at: createdAt }],
        prayers: [],
        tasks: [{ id: 't9', title: 'Read slowly', done: false, due: '', minutes: 5, created_at: createdAt }],
        highlights: [
          { id: 'KJV:Proverbs:4:20', translation: 'KJV', book: 'Proverbs', chapter: 4, verse: 20, color: 'gold', note: 'Lean in', created_at: createdAt, updated_at: createdAt },
        ],
        plans: [
          {
            id: 'plan-9',
            title: 'Romans in 2 days',
            description: 'Short walk.',
            type: 'reading',
            scope: '44',
            days: 2,
            start: '2026-01-02',
            done: [0],
            plan_days: [{ title: 'Day 1', ref: 'Romans 1' }, { title: 'Day 2', ref: 'Romans 2' }],
            created_at: createdAt,
            updated_at: createdAt,
          },
        ],
        activity: [{ id: '2026-01-05', day: '2026-01-05', bits: 5, created_at: createdAt, updated_at: createdAt }],
      },
    }
    const report = await restoreBackup(targetDb, legacyPreview, { now: createdAt })
    expect(report).toMatchObject({ format: 1, notes: 1, verses: 1, tasks: 1, highlights: 1, plans: 1, activity: 1 })
    const repo = createRepository(targetDb)
    const note = (await repo.listNotes())[0]
    expect(note).toMatchObject({ title: 'Paying attention', category: 'sermon', pinned: 1, scriptures: 'Proverbs 4:20-22' })
    expect((await repo.listTasks())[0]).toMatchObject({ title: 'Read slowly', timer_mins: 5 })
    expect((await repo.listHighlights())[0]).toMatchObject({ book: 'Proverbs', chapter: 4, verse: 20, color: 'gold', note: 'Lean in' })
    const plan = (await repo.listPlans())[0]
    expect(plan).toMatchObject({ id: 'plan-9', title: 'Romans in 2 days', done: [0] })
    expect(plan.plan_days.map((d) => d.ref)).toEqual(['Romans 1', 'Romans 2'])
    expect((await repo.listActivity())[0]).toMatchObject({ day: '2026-01-05', bits: 5 })
  })
})
