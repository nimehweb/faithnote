import { Blob as NodeBlob } from 'node:buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDatabase, type FaithNoteDB } from '../../db/db'
import { createRepository, type createRepository as CreateRepository } from '../../db/repository'
import type { SyncedTableName } from '../../db/types'
import { GUEST_USER_ID } from '../../db/types'
import type { SyncBackend, SyncCursor } from '../backend'
import { backoffDelay, outboxStatus, runSync, type SyncSummary } from '../engine'
import { buildCursorFilter, REMOTE_COLUMNS } from '../supabase-backend'

type Repo = ReturnType<typeof CreateRepository>
type RemoteRow = Record<string, unknown> & { id: string; user_id: string; updated_at: string }

const BASE = 1_780_000_000_000
let clock = BASE

/** Node's Blob survives fake-indexeddb's structured clone (jsdom's Blob does not). */
function makeBlob(parts: string[], type: string): Blob {
  return new NodeBlob(parts, { type }) as unknown as Blob
}

/** In-memory stand-in for the Supabase tables + storage. Server stamps updated_at itself. */
class MemoryBackend implements SyncBackend {
  tables = new Map<SyncedTableName, Map<string, RemoteRow>>()
  blobs = new Map<string, Blob>()
  uploads: { path: string; type: string; size: number }[] = []
  pullCalls: { table: SyncedTableName; userId: string; cursor: SyncCursor | null; limit: number }[] = []
  upsertCalls: { table: SyncedTableName; id: string }[] = []
  beforeUpsert: ((table: SyncedTableName, row: Record<string, unknown>) => Error | null) | null = null
  failUpload: Error | null = null
  onUpsert: ((table: SyncedTableName, row: Record<string, unknown>) => void | Promise<void>) | null = null
  private lastStamp = 0

  private table(name: SyncedTableName): Map<string, RemoteRow> {
    let map = this.tables.get(name)
    if (!map) {
      map = new Map()
      this.tables.set(name, map)
    }
    return map
  }

  private key(userId: string, id: string): string {
    return `${userId}\u0000${id}`
  }

  nextStamp(): string {
    const ms = Math.max(clock, this.lastStamp + 1)
    this.lastStamp = ms
    return new Date(ms).toISOString()
  }

  async pullPage(table: SyncedTableName, userId: string, cursor: SyncCursor | null, limit: number) {
    this.pullCalls.push({ table, userId, cursor, limit })
    const rows = [...this.table(table).values()]
      .filter((row) => row.user_id === userId)
      .sort((a, b) => {
        if (a.updated_at !== b.updated_at) return a.updated_at < b.updated_at ? -1 : 1
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
      })
    const after = cursor
      ? rows.filter((row) => row.updated_at > cursor.u || (row.updated_at === cursor.u && row.id > cursor.id))
      : rows
    return after.slice(0, limit).map((row) => JSON.parse(JSON.stringify(row)) as Record<string, unknown>)
  }

  async upsert(table: SyncedTableName, row: Record<string, unknown>) {
    this.upsertCalls.push({ table, id: String(row.id) })
    const error = this.beforeUpsert?.(table, row) ?? null
    if (error) throw error
    const stored: RemoteRow = {
      ...(JSON.parse(JSON.stringify(row)) as Record<string, unknown>),
      id: String(row.id),
      user_id: String(row.user_id),
      updated_at: this.nextStamp(),
    }
    this.table(table).set(this.key(stored.user_id, stored.id), stored)
    if (this.onUpsert) await this.onUpsert(table, stored)
    return JSON.parse(JSON.stringify(stored)) as Record<string, unknown>
  }

  async uploadAttachment(path: string, blob: Blob, contentType: string) {
    if (this.failUpload) throw this.failUpload
    this.blobs.set(path, blob)
    this.uploads.push({ path, type: contentType, size: blob.size })
  }

  async deleteAttachment(path: string) {
    this.blobs.delete(path)
  }

  /** Insert a row as if another device had pushed it. */
  seed(table: SyncedTableName, userId: string, row: Record<string, unknown>): RemoteRow {
    const stored: RemoteRow = {
      ...row,
      created_at: (row.created_at as string) ?? new Date(BASE).toISOString(),
      deleted: row.deleted ?? false,
      deleted_at: row.deleted_at ?? null,
      id: String(row.id),
      user_id: userId,
      updated_at: (row.updated_at as string) ?? this.nextStamp(),
    }
    this.table(table).set(this.key(userId, stored.id), stored)
    return stored
  }

  /** Update a stored row as if the server or another device changed it. */
  serverPatch(table: SyncedTableName, userId: string, id: string, patch: Record<string, unknown>): RemoteRow {
    const existing = this.table(table).get(this.key(userId, id))
    if (!existing) throw new Error(`missing remote ${table}/${id}`)
    const stored: RemoteRow = { ...existing, ...patch, updated_at: this.nextStamp() }
    this.table(table).set(this.key(userId, id), stored)
    return stored
  }

  row(table: SyncedTableName, userId: string, id: string): RemoteRow | undefined {
    const row = this.table(table).get(this.key(userId, id))
    return row ? (JSON.parse(JSON.stringify(row)) as RemoteRow) : undefined
  }

  rows(table: SyncedTableName, userId: string): RemoteRow[] {
    return [...this.table(table).values()].filter((row) => row.user_id === userId)
  }
}

interface Device {
  db: FaithNoteDB
  repo: Repo
}

let dbCounter = 0
const openDbs: FaithNoteDB[] = []

function makeDevice(userId: string = GUEST_USER_ID): Device {
  dbCounter += 1
  const db = createDatabase(`fn-sync-test-${dbCounter}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  openDbs.push(db)
  const repo = createRepository(db)
  repo.setActiveUserId(userId)
  return { db, repo }
}

function advance(ms = 1_000): number {
  clock += ms
  return clock
}

async function sync(device: Device, backend: SyncBackend, userId = 'user-1'): Promise<SyncSummary> {
  return runSync({ db: device.db, backend, userId, now: clock })
}

function emptyBodyNote(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Remote note',
    body: '<p>From another device</p>',
    plain_text: 'From another device',
    created_at: new Date(BASE - 60_000).toISOString(),
    ...overrides,
  }
}

beforeEach(() => {
  clock = BASE
  vi.spyOn(Date, 'now').mockImplementation(() => clock)
})

afterEach(async () => {
  vi.restoreAllMocks()
  for (const db of openDbs.splice(0)) {
    db.close()
    await db.delete()
  }
})

describe('runSync: push and pull', () => {
  it('pushes local rows and pulls them on another device, clearing the outbox', async () => {
    const backend = new MemoryBackend()
    const a = makeDevice('user-1')
    const b = makeDevice('user-1')

    const note = await a.repo.createNote({
      title: 'Grace',
      body: '<p>Grace teaches us</p>',
      plain_text: 'Grace teaches us',
      category: 'study',
      scriptures: 'Titus 2:11-12',
      church: 'Grace Chapel',
      preacher: 'Pastor Adebayo',
      pinned: 1,
      meta: { font: 'Literata', size: 18 },
    })
    await a.repo.createPrayer('Wisdom', 'Personal')
    await a.repo.createTask({ title: 'Read Titus', due: '2026-06-02' })
    await a.repo.setHighlight('KJV', 'John', 3, 16, 'gold')
    await a.repo.setVerseNote('KJV', 'John', 3, 16, 'Love')
    await a.repo.recordActivity(3, '2026-06-01')

    expect(await a.db.outbox.count()).toBe(5)
    advance()
    const summary = await sync(a, backend)
    expect(summary).toMatchObject({ skipped: false, pushed: 5, failed: 0, conflicts: 0 })
    expect(await a.db.outbox.count()).toBe(0)

    const local = await a.db.notes.get(note.id)
    expect(local?.dirty).toBe(0)
    expect(local?.base_updated_at).toBe(local?.updated_at)
    expect(local?.updated_at).toBeGreaterThanOrEqual(clock)

    const remoteNote = backend.row('notes', 'user-1', note.id)!
    expect(remoteNote).toMatchObject({
      id: note.id,
      user_id: 'user-1',
      title: 'Grace',
      category: 'study',
      type: 'Bible Study',
      pinned: true,
      deleted: false,
      deleted_at: null,
      meta: { font: 'Literata', size: 18 },
      note_date: expect.any(String),
    })
    expect(Object.keys(remoteNote)).not.toContain('dirty')
    expect(Object.keys(remoteNote)).not.toContain('base_updated_at')

    advance(5_000)
    const pull = await sync(b, backend)
    expect(pull).toMatchObject({ skipped: false, pulled: 5, pushed: 0, failed: 0 })

    const pulled = await b.db.notes.get(note.id)
    expect(pulled).toMatchObject({
      user_id: 'user-1',
      title: 'Grace',
      body: '<p>Grace teaches us</p>',
      plain_text: 'Grace teaches us',
      category: 'study',
      scriptures: 'Titus 2:11-12',
      church: 'Grace Chapel',
      preacher: 'Pastor Adebayo',
      pinned: 1,
      dirty: 0,
      deleted_at: null,
      meta: { font: 'Literata', size: 18 },
    })
    expect(pulled?.base_updated_at).toBe(pulled?.updated_at)
    expect((await b.repo.listNotes()).map((n) => n.id)).toEqual([note.id])
    expect((await b.repo.listPrayers())[0]).toMatchObject({ topic: 'Wisdom', category: 'Personal', status: 'ongoing' })
    expect((await b.repo.listTasks())[0]).toMatchObject({ title: 'Read Titus', due: '2026-06-02', done: 0 })
    expect((await b.repo.listHighlights())[0]).toMatchObject({ book: 'John', chapter: 3, verse: 16, color: 'gold', note: 'Love' })
    expect((await b.repo.listActivity())[0]).toMatchObject({ day: '2026-06-01', bits: 3 })
    expect(await b.db.outbox.count()).toBe(0)

    // Syncing again pulls nothing new and pushes nothing.
    advance(1_000)
    const again = await sync(b, backend)
    expect(again).toMatchObject({ pulled: 0, pushed: 0, failed: 0, conflicts: 0 })
  })

  it('skips syncing for guests and signed-out users', async () => {
    const backend = new MemoryBackend()
    const guest = makeDevice(GUEST_USER_ID)
    await guest.repo.createNote({ title: 'Local only' })
    const guestRun = await runSync({ db: guest.db, backend, userId: GUEST_USER_ID, now: clock })
    expect(guestRun).toMatchObject({ skipped: true, pushed: 0, pulled: 0 })
    expect(guestRun.reason).toMatch(/sign in/i)
    const nullRun = await runSync({ db: guest.db, backend, userId: null, now: clock })
    expect(nullRun.skipped).toBe(true)
    expect(backend.pullCalls).toHaveLength(0)
    expect(backend.upsertCalls).toHaveLength(0)
    expect(await guest.db.outbox.count()).toBe(1)
  })

  it('never pulls or pushes rows belonging to another account', async () => {
    const backend = new MemoryBackend()
    backend.seed('notes', 'user-2', emptyBodyNote({ id: 'theirs', title: 'Not mine' }))
    backend.seed('notes', 'user-1', emptyBodyNote({ id: 'mine', title: 'Mine' }))
    const device = makeDevice('user-1')
    // A stray foreign row queued locally must not be uploaded under user-1.
    await device.db.notes.put({
      id: 'stray',
      user_id: 'user-2',
      created_at: BASE,
      updated_at: BASE,
      deleted_at: null,
      base_updated_at: null,
      dirty: 1,
      title: 'Stray',
      church: '',
      preacher: '',
      note_date: '2026-06-01',
      category: 'general',
      scriptures: '',
      body: '',
      plain_text: '',
      pinned: 0,
      mode: 'text',
      meta: {},
      trashed_at: null,
    })
    await device.db.outbox.add({
      table: 'notes',
      row_id: 'stray',
      op: 'upsert',
      queued_at: BASE,
      row_updated_at: BASE,
      attempts: 0,
      last_error: null,
      next_attempt_at: 0,
    })

    await sync(device, backend)
    // The signed-in user's own remote row arrives; nothing foreign is pushed or overwritten.
    expect((await device.repo.listNotes()).map((n) => n.id)).toContain('mine')
    expect((await device.repo.listNotes()).map((n) => n.id)).not.toContain('theirs')
    expect(backend.row('notes', 'user-1', 'theirs')).toBeUndefined()
    expect(backend.row('notes', 'user-2', 'stray')).toBeUndefined()
    expect(backend.upsertCalls).toHaveLength(0)
    // The foreign outbox entry is left alone for its own account (not deleted or pushed).
    expect((await device.db.outbox.toArray()).map((e) => e.row_id)).toEqual(['stray'])
    expect(await device.db.notes.get('stray')).toBeTruthy()
  })
})

describe('runSync: conflicts', () => {
  it('keeps both versions when the same note is edited on two devices, duplicating attachments for the conflict copy', async () => {
    const backend = new MemoryBackend()
    const a = makeDevice('user-1')
    const b = makeDevice('user-1')

    const note = await a.repo.createNote({
      title: 'Shared note',
      body: '<p>Original</p>',
      plain_text: 'Original',
    })
    advance()
    await sync(a, backend)
    advance()
    await sync(b, backend)
    expect((await b.db.notes.get(note.id))?.body).toBe('<p>Original</p>')

    // Device A edits and attaches a photo while online.
    advance(10_000)
    const blobA = makeBlob(['PNG-A'], 'image/png')
    await a.repo.updateNote(note.id, { body: '<p>Version A</p>', plain_text: 'Version A' })
    const attA = await a.repo.addAttachment(note.id, { name: 'outline.png', type: 'image/png', size: blobA.size, blob: blobA })
    advance()
    const resultA = await sync(a, backend)
    expect(resultA).toMatchObject({ pushed: 1, failed: 0, conflicts: 0 })
    expect(backend.uploads).toHaveLength(1)
    expect(backend.uploads[0].path).toBe(`user-1/${attA.id}`)
    expect(backend.blobs.has(`user-1/${attA.id}`)).toBe(true)
    const remoteAfterA = backend.row('notes', 'user-1', note.id)!
    expect((remoteAfterA.meta as { att: { id: string; path: string }[] }).att[0]).toMatchObject({
      id: attA.id,
      path: `user-1/${attA.id}`,
    })
    // The outbox is cleared even though attachment upload refreshed the note timestamp.
    expect(await a.db.outbox.count()).toBe(0)
    expect((await a.db.notes.get(note.id))?.dirty).toBe(0)

    // Device B (offline until now) edits the same note and adds its own attachment.
    advance(20_000)
    const blobB = makeBlob(['JPEG-B'], 'image/jpeg')
    await b.repo.updateNote(note.id, { title: 'Shared note (B)', body: '<p>Version B</p>', plain_text: 'Version B' })
    const attB = await b.repo.addAttachment(note.id, { name: 'notes.jpg', type: 'image/jpeg', size: blobB.size, blob: blobB })
    await b.db.notes.update(note.id, { updated_at: Date.now() })

    advance(5_000)
    const resultB = await sync(b, backend)
    expect(resultB.conflicts).toBe(1)
    expect(resultB.conflictsCreated).toHaveLength(1)
    expect(resultB.failed).toBe(0)
    // Conflict copy and the main note row are both pushed in the same cycle.
    expect(await b.db.outbox.count()).toBe(0)

    const main = await b.db.notes.get(note.id)
    expect(main?.body).toBe('<p>Version A</p>')
    expect(main?.dirty).toBe(0)
    expect(main?.meta.att?.[0]).toMatchObject({ id: attA.id, path: `user-1/${attA.id}` })

    const copyId = resultB.conflictsCreated[0]
    const copy = await b.db.notes.get(copyId)
    expect(copy).toBeTruthy()
    expect(copy?.title).toBe(`Conflicted copy — ${new Date(clock).toISOString().slice(0, 10)} — Shared note (B)`)
    expect(copy?.body).toBe('<p>Version B</p>')
    expect(copy?.plain_text).toBe('Version B')
    expect(copy?.user_id).toBe('user-1')
    expect(copy?.dirty).toBe(0)
    expect(copy?.pinned).toBe(0)
    expect(copy?.trashed_at).toBeNull()
    expect(copy?.id).not.toBe(note.id)

    const copyAttMeta = copy!.meta.att![0]
    expect(copyAttMeta.id).not.toBe(attB.id)
    expect(copyAttMeta.id).not.toBe(attA.id)
    expect(copyAttMeta.path).toBe(`user-1/${copyAttMeta.id}`)
    expect(copyAttMeta.name).toBe('notes.jpg')

    // The conflict copy has its own attachment row with the copied blob, uploaded to storage.
    const copyAttRow = await b.db.note_attachments.get(copyAttMeta.id)
    expect(copyAttRow).toMatchObject({
      note_id: copyId,
      name: 'notes.jpg',
      type: 'image/jpeg',
      path: `user-1/${copyAttMeta.id}`,
      uploaded: 1,
    })
    expect(copyAttRow?.blob?.size).toBe(blobB.size)
    expect(await (copyAttRow!.blob as Blob).text()).toBe('JPEG-B')
    expect(backend.blobs.has(`user-1/${copyAttMeta.id}`)).toBe(true)

    // B's original attachment record for the main note is gone (the remote version won).
    expect(await b.db.note_attachments.get(attB.id)).toBeUndefined()
    // Main note knows about A's attachment (metadata mirrored, no local blob).
    const mainAttRow = await b.db.note_attachments.get(attA.id)
    expect(mainAttRow).toMatchObject({ note_id: note.id, path: `user-1/${attA.id}`, uploaded: 1, size: blobA.size })

    // The conflict copy reached the server.
    const remoteCopy = backend.row('notes', 'user-1', copyId)
    expect(remoteCopy).toBeTruthy()
    expect(remoteCopy?.body).toBe('<p>Version B</p>')
    expect(remoteCopy?.deleted).toBe(false)

    // Device A pulls the conflict copy and sees both notes with their attachments.
    advance(30_000)
    const pullA = await sync(a, backend)
    expect(pullA.pulled).toBeGreaterThanOrEqual(1)
    const aNotes = await a.repo.listNotes()
    expect(aNotes.map((n) => n.id).sort()).toEqual([note.id, copyId].sort())
    expect(aNotes.find((n) => n.id === note.id)?.body).toBe('<p>Version A</p>')
    expect(aNotes.find((n) => n.id === copyId)?.body).toBe('<p>Version B</p>')
    expect((await a.repo.listNotes()).every((n) => n.user_id === 'user-1')).toBe(true)
    const copiedRowOnA = await a.db.note_attachments.get(copyAttMeta.id)
    expect(copiedRowOnA).toMatchObject({ note_id: copyId, name: 'notes.jpg', path: `user-1/${copyAttMeta.id}`, uploaded: 1 })
    expect(copiedRowOnA?.blob).toBeUndefined()
  })

  it('does not create a conflict for a clean local row: the remote edit simply replaces it', async () => {
    const backend = new MemoryBackend()
    const a = makeDevice('user-1')
    const b = makeDevice('user-1')
    const note = await a.repo.createNote({ title: 'Clean copy', body: '<p>v1</p>' })
    await sync(a, backend)
    advance()
    await sync(b, backend)

    advance(5_000)
    await a.repo.updateNote(note.id, { body: '<p>v2 from A</p>' })
    await sync(a, backend)

    advance(5_000)
    const result = await sync(b, backend)
    expect(result).toMatchObject({ conflicts: 0, pushed: 0 })
    expect((await b.db.notes.get(note.id))?.body).toBe('<p>v2 from A</p>')
    expect(await b.db.notes.count()).toBe(1)
  })
})

describe('runSync: last-writer-wins for non-note tables and tombstones', () => {
  it('lets the newer prayer edit win on both devices, whichever side it came from', async () => {
    const backend = new MemoryBackend()
    const a = makeDevice('user-1')
    const b = makeDevice('user-1')

    const remoteWins = await a.repo.createPrayer('Remote wins', 'Personal')
    const localWins = await a.repo.createPrayer('Local wins', 'Personal')
    await sync(a, backend)
    advance()
    await sync(b, backend)

    // B's edit happens later in wall-clock time and is pushed first.
    advance(2_000)
    await b.repo.updatePrayer(remoteWins.id, { topic: 'B newer' })
    await sync(b, backend)

    // A edited earlier (offline), then syncs: its older edit loses to B's remote row.
    clock -= 1_000
    await a.repo.updatePrayer(remoteWins.id, { topic: 'A older' })
    clock += 3_000
    const result = await sync(a, backend)
    expect(result.conflicts).toBe(0)
    expect((await a.db.prayers.get(remoteWins.id))?.topic).toBe('B newer')
    expect((await a.db.prayers.get(remoteWins.id))?.dirty).toBe(0)
    expect(await a.db.outbox.where('table').equals('prayers').count()).toBe(0)

    // For the second prayer, B pushes an older edit while A's local edit is newer.
    advance(1_000)
    await b.repo.updatePrayer(localWins.id, { topic: 'B older' })
    await sync(b, backend)
    advance(5_000)
    await a.repo.updatePrayer(localWins.id, { topic: 'A newer' })
    await sync(a, backend)
    // B now pulls A's newer row.
    advance(1_000)
    await sync(b, backend)
    expect((await b.db.prayers.get(localWins.id))?.topic).toBe('A newer')
    expect(backend.row('prayers', 'user-1', localWins.id)?.topic).toBe('A newer')
    expect(await b.db.notes.count()).toBe(0)
  })

  it('lets a newer remote tombstone win over a clean or older local version', async () => {
    const backend = new MemoryBackend()
    const a = makeDevice('user-1')
    const b = makeDevice('user-1')

    const kept = await a.repo.createNote({ title: 'To delete', body: '<p>bye</p>' })
    const blob = makeBlob(['attach'], 'text/plain')
    await a.repo.addAttachment(kept.id, { name: 'note.txt', type: 'text/plain', size: blob.size, blob })
    const other = await a.repo.createNote({ title: 'Also deleted remotely', body: '<p>x</p>' })
    await sync(a, backend)
    advance()
    await sync(b, backend)
    expect(await b.db.note_attachments.count()).toBe(1)

    advance(5_000)
    await a.repo.purgeNote(kept.id)
    await a.repo.purgeNote(other.id)
    await sync(a, backend)
    const remoteTombstone = backend.row('notes', 'user-1', kept.id)!
    expect(remoteTombstone).toMatchObject({ deleted: true, deleted_at: expect.any(String) })

    // B was offline and edited the second note *before* the tombstone was created.
    clock -= 10_000
    await b.repo.updateNote(other.id, { body: '<p>older local edit</p>' })
    clock += 6_000
    const result = await sync(b, backend)
    expect(result.conflicts).toBe(0)

    // The tombstone for `kept` wins: hidden everywhere and attachment rows are dropped.
    const keptRow = await b.db.notes.get(kept.id)
    expect(keptRow?.deleted_at).toBeGreaterThan(0)
    expect(keptRow?.dirty).toBe(0)
    expect((await b.repo.listNotes()).map((n) => n.id)).not.toContain(kept.id)
    expect(await b.db.note_attachments.where('note_id').equals(kept.id).count()).toBe(0)

    // `other` was edited locally after the base (dirty) but before the tombstone:
    // local edit vs remote tombstone -> local edit is older than the tombstone, so it loses.
    const otherRow = await b.db.notes.get(other.id)
    expect(otherRow?.deleted_at).toBeGreaterThan(0)
    expect((await b.repo.listNotes()).map((n) => n.id)).not.toContain(other.id)
  })

  it('resurrects a note when the local edit is newer than the remote tombstone', async () => {
    const backend = new MemoryBackend()
    const a = makeDevice('user-1')
    const b = makeDevice('user-1')

    const note = await a.repo.createNote({ title: 'Comeback', body: '<p>v1</p>', plain_text: 'v1' })
    await sync(a, backend)
    advance()
    await sync(b, backend)

    // A deletes the note and uploads the tombstone.
    advance(5_000)
    await a.repo.purgeNote(note.id)
    await sync(a, backend)
    const tombstone = backend.row('notes', 'user-1', note.id)!
    expect(tombstone.deleted).toBe(true)

    // B edits offline *after* the tombstone time, then syncs.
    advance(5_000)
    await b.repo.restoreNote(note.id) // no-op-ish, keeps local row
    await b.repo.updateNote(note.id, { title: 'Comeback (rescued)', body: '<p>B rescued it</p>', plain_text: 'B rescued it' })
    advance(1_000)
    const resultB = await sync(b, backend)
    expect(resultB.conflicts).toBe(0)
    expect(resultB.failed).toBe(0)

    const localB = await b.db.notes.get(note.id)
    expect(localB?.deleted_at).toBeNull()
    expect(localB?.trashed_at).toBeNull()
    expect(localB?.title).toBe('Comeback (rescued)')
    expect(localB?.dirty).toBe(0)

    const remoteAfterRescue = backend.row('notes', 'user-1', note.id)!
    expect(remoteAfterRescue).toMatchObject({ deleted: false, deleted_at: null, title: 'Comeback (rescued)' })
    expect(remoteAfterRescue.updated_at > tombstone.updated_at).toBe(true)

    // A pulls the resurrected note back.
    advance(2_000)
    await sync(a, backend)
    const localA = await a.db.notes.get(note.id)
    expect(localA?.deleted_at).toBeNull()
    expect(localA?.title).toBe('Comeback (rescued)')
    expect((await a.repo.listNotes()).map((n) => n.id)).toEqual([note.id])
  })
})

describe('runSync: retries and backoff', () => {
  it('computes exponential backoff capped at five minutes', () => {
    expect(backoffDelay(0)).toBe(2_000)
    expect(backoffDelay(1)).toBe(2_000)
    expect(backoffDelay(2)).toBe(4_000)
    expect(backoffDelay(3)).toBe(8_000)
    expect(backoffDelay(4)).toBe(16_000)
    expect(backoffDelay(7)).toBe(128_000)
    expect(backoffDelay(8)).toBe(256_000)
    // 2s doubled eight times would be 512s, so the five-minute cap applies from here on.
    expect(backoffDelay(9)).toBe(300_000)
    expect(backoffDelay(10)).toBe(300_000)
    expect(backoffDelay(20)).toBe(300_000)
    expect(backoffDelay(100)).toBe(300_000)
  })

  it('retries failed pushes with growing delays and succeeds once the backend recovers', async () => {
    const backend = new MemoryBackend()
    const device = makeDevice('user-1')
    const note = await device.repo.createNote({ title: 'Retry me', body: '<p>draft</p>' })
    const start = clock

    backend.beforeUpsert = () => new Error('network down')
    const first = await runSync({ db: device.db, backend, userId: 'user-1', now: start })
    expect(first).toMatchObject({ pushed: 0, failed: 1 })
    let entry = (await device.db.outbox.toArray())[0]
    expect(entry).toMatchObject({ table: 'notes', row_id: note.id, attempts: 1, last_error: 'network down', next_attempt_at: start + 2_000 })
    expect((await device.db.notes.get(note.id))?.dirty).toBe(1)
    expect(await outboxStatus(device.db, start)).toEqual({ pending: 0, retrying: 1, failed: 0, nextAttemptAt: start + 2_000 })
    expect(await outboxStatus(device.db, start + 2_000)).toEqual({ pending: 0, retrying: 0, failed: 1, nextAttemptAt: null })

    // Before the backoff expires the entry is skipped entirely.
    const callsBefore = backend.upsertCalls.length
    const tooEarly = await runSync({ db: device.db, backend, userId: 'user-1', now: start + 1_000 })
    expect(tooEarly).toMatchObject({ pushed: 0, failed: 0 })
    expect(backend.upsertCalls.length).toBe(callsBefore)

    // Second failure doubles the delay (4s from the second attempt).
    const secondAt = start + 2_000
    const second = await runSync({ db: device.db, backend, userId: 'user-1', now: secondAt })
    expect(second.failed).toBe(1)
    entry = (await device.db.outbox.toArray())[0]
    expect(entry).toMatchObject({ attempts: 2, last_error: 'network down', next_attempt_at: secondAt + 4_000 })

    // Third failure: 8s delay.
    const thirdAt = secondAt + 4_000
    await runSync({ db: device.db, backend, userId: 'user-1', now: thirdAt })
    entry = (await device.db.outbox.toArray())[0]
    expect(entry).toMatchObject({ attempts: 3, next_attempt_at: thirdAt + 8_000 })

    // Backend recovers; before the due time nothing happens, at the due time it pushes.
    backend.beforeUpsert = null
    const skipped = await runSync({ db: device.db, backend, userId: 'user-1', now: thirdAt + 7_999 })
    expect(skipped.pushed).toBe(0)
    const recovered = await runSync({ db: device.db, backend, userId: 'user-1', now: thirdAt + 8_000 })
    expect(recovered).toMatchObject({ pushed: 1, failed: 0 })
    expect(await device.db.outbox.count()).toBe(0)
    const synced = await device.db.notes.get(note.id)
    expect(synced?.dirty).toBe(0)
    expect(synced?.title).toBe('Retry me')
    expect(backend.row('notes', 'user-1', note.id)?.title).toBe('Retry me')
    expect(await outboxStatus(device.db, thirdAt + 8_000)).toEqual({ pending: 0, retrying: 0, failed: 0, nextAttemptAt: null })
  })

  it('keeps the outbox entry when an attachment upload fails, and resets retry state on a new local edit', async () => {
    const backend = new MemoryBackend()
    const device = makeDevice('user-1')
    const note = await device.repo.createNote({ title: 'With photo', body: '' })
    const blob = makeBlob(['photo'], 'image/png')
    await device.repo.addAttachment(note.id, { name: 'photo.png', type: 'image/png', size: blob.size, blob })

    backend.failUpload = new Error('storage unavailable')
    const start = clock
    const failed = await runSync({ db: device.db, backend, userId: 'user-1', now: start })
    expect(failed).toMatchObject({ pushed: 0, failed: 1 })
    expect(backend.upsertCalls).toHaveLength(0)
    let entry = (await device.db.outbox.toArray())[0]
    expect(entry).toMatchObject({ table: 'notes', row_id: note.id, attempts: 1, last_error: 'storage unavailable', next_attempt_at: start + 2_000 })
    expect((await device.db.notes.get(note.id))?.dirty).toBe(1)

    // The note must not be half-synced without its attachment.
    expect(backend.row('notes', 'user-1', note.id)).toBeUndefined()

    // A new local write coalesces into the same entry and resets retry state so it retries now.
    advance(500)
    await device.repo.updateNote(note.id, { title: 'With photo (edited)' })
    const entries = await device.db.outbox.where('[table+row_id]').equals(['notes', note.id]).toArray()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ attempts: 0, last_error: null, next_attempt_at: 0 })

    backend.failUpload = null
    advance(500)
    const ok = await runSync({ db: device.db, backend, userId: 'user-1', now: clock })
    expect(ok).toMatchObject({ pushed: 1, failed: 0 })
    expect(await device.db.outbox.count()).toBe(0)
    expect(backend.uploads.map((u) => u.path)).toEqual([`user-1/${(await device.db.note_attachments.toArray())[0].id}`])
    expect(backend.row('notes', 'user-1', note.id)?.title).toBe('With photo (edited)')
    expect((await device.db.notes.get(note.id))?.dirty).toBe(0)
  })

  it('retries attachment metadata refresh without leaving a stale outbox entry behind', async () => {
    const backend = new MemoryBackend()
    const device = makeDevice('user-1')
    const note = await device.repo.createNote({ title: 'Photo sync', body: '' })
    const blob = makeBlob(['pixels'], 'image/jpeg')
    await device.repo.addAttachment(note.id, { name: 'p.jpg', type: 'image/jpeg', size: blob.size, blob })
    // Force the upload to happen at a later time than the note update so its timestamp is refreshed.
    advance(10)
    const first = await sync(device, backend)
    expect(first).toMatchObject({ pushed: 1, failed: 0 })
    expect(await device.db.outbox.count()).toBe(0)

    advance(10)
    const second = await sync(device, backend)
    expect(second).toMatchObject({ pushed: 0, failed: 0 })
    expect(backend.upsertCalls.filter((c) => c.table === 'notes')).toHaveLength(1)
    const attRow = (await device.db.note_attachments.toArray())[0]
    expect(attRow.uploaded).toBe(1)
    expect(attRow.path).toBe(`user-1/${attRow.id}`)
    expect(backend.blobs.has(attRow.path)).toBe(true)
  })
})

describe('outbox coalescing', () => {
  it('keeps one entry per row, with the latest timestamp and operation', async () => {
    const backend = new MemoryBackend()
    const device = makeDevice('user-1')
    const note = await device.repo.createNote({ title: 'Draft', body: '' })
    advance(100)
    await device.repo.updateNote(note.id, { title: 'Draft 2' })
    advance(100)
    await device.repo.updateNote(note.id, { body: '<p>Body</p>', plain_text: 'Body' })
    const prayer = await device.repo.createPrayer('Help', 'Personal')
    advance(100)
    await device.repo.updatePrayer(prayer.id, { topic: 'Help me' })

    let entries = await device.db.outbox.toArray()
    expect(entries).toHaveLength(2)
    const noteEntry = entries.find((e) => e.table === 'notes')!
    const row = (await device.db.notes.get(note.id))!
    expect(noteEntry).toMatchObject({ row_id: note.id, op: 'upsert', row_updated_at: row.updated_at, attempts: 0 })

    // Purging the note replaces the pending upsert with a single delete entry.
    advance(100)
    await device.repo.purgeNote(note.id)
    entries = await device.db.outbox.where('table').equals('notes').toArray()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ row_id: note.id, op: 'delete' })

    await sync(device, backend)
    expect(await device.db.outbox.count()).toBe(0)
    expect(backend.row('notes', 'user-1', note.id)?.deleted).toBe(true)
    expect(backend.row('prayers', 'user-1', prayer.id)?.topic).toBe('Help me')
  })
})

describe('cursor pagination', () => {
  it('pulls every page in order, breaks timestamp ties by id, and resumes from the saved cursor', async () => {
    const backend = new MemoryBackend()
    const device = makeDevice('user-1')
    const same = new Date(BASE + 1_000).toISOString()
    const later = new Date(BASE + 2_000).toISOString()
    // Four rows share the same timestamp and paging splits them across pages.
    for (const id of ['a', 'b', 'c', 'd']) {
      backend.seed('notes', 'user-1', emptyBodyNote({ id, title: `Note ${id}`, updated_at: same }))
    }
    backend.seed('notes', 'user-1', emptyBodyNote({ id: 'e', title: 'Note e', updated_at: later }))
    // Another user's row must never leak in.
    backend.seed('notes', 'user-2', emptyBodyNote({ id: 'aa', title: 'Other user', updated_at: same }))

    const summary = await runSync({ db: device.db, backend, userId: 'user-1', now: clock, pageSize: 2 })
    expect(summary).toMatchObject({ pulled: 5, failed: 0, pushed: 0, conflicts: 0 })
    expect((await device.repo.listNotes()).map((n) => n.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(await device.db.notes.get('aa')).toBeUndefined()

    const notePages = backend.pullCalls.filter((c) => c.table === 'notes')
    expect(notePages).toHaveLength(3)
    expect(notePages[0]).toMatchObject({ userId: 'user-1', cursor: null, limit: 2 })
    expect(notePages[1].cursor).toEqual({ u: same, id: 'b' })
    expect(notePages[2].cursor).toEqual({ u: same, id: 'd' })

    const cursorRow = await device.db.sync_state.get('pull:notes')
    expect(cursorRow?.cursor).toEqual({ u: later, id: 'e' })

    // A follow-up pull starts from the saved cursor, sees nothing new, and keeps the cursor.
    backend.pullCalls = []
    advance(1_000)
    const second = await runSync({ db: device.db, backend, userId: 'user-1', now: clock, pageSize: 2 })
    expect(second.pulled).toBe(0)
    const nextNotePages = backend.pullCalls.filter((c) => c.table === 'notes')
    expect(nextNotePages).toHaveLength(1)
    expect(nextNotePages[0].cursor).toEqual({ u: later, id: 'e' })

    // A row with the same timestamp as the cursor but a larger id is picked up.
    backend.seed('notes', 'user-1', emptyBodyNote({ id: 'f', title: 'Note f', updated_at: later }))
    // A later row at an identical timestamp and lower id would already be behind the cursor (not expected
    // from a server ordering by updated_at, id).
    backend.seed('notes', 'user-1', emptyBodyNote({ id: 'g', title: 'Note g', updated_at: new Date(BASE + 3_000).toISOString() }))
    advance(1_000)
    const third = await runSync({ db: device.db, backend, userId: 'user-1', now: clock, pageSize: 2 })
    expect(third.pulled).toBe(2)
    expect((await device.repo.listNotes()).map((n) => n.id)).toContain('f')
    expect((await device.repo.listNotes()).map((n) => n.id)).toContain('g')
  })

  it('keeps the raw ISO timestamp in the cursor to avoid millisecond precision loss', async () => {
    const backend = new MemoryBackend()
    const device = makeDevice('user-1')
    backend.seed('notes', 'user-1', emptyBodyNote({ id: 'micro', updated_at: '2026-06-01T10:00:00.123456+00:00' }))
    await runSync({ db: device.db, backend, userId: 'user-1', now: clock })
    const cursorRow = await device.db.sync_state.get('pull:notes')
    expect(cursorRow?.cursor).toEqual({ u: '2026-06-01T10:00:00.123456+00:00', id: 'micro' })
    expect((await device.repo.listNotes()).map((n) => n.id)).toEqual(['micro'])
  })
})

describe('guest data claim', () => {
  it('moves guest rows into the signed-in account, rewrites attachment paths and uploads everything', async () => {
    const backend = new MemoryBackend()
    const guest = makeDevice(GUEST_USER_ID)
    const note = await guest.repo.createNote({ title: 'Written as guest', body: '<p>Offline first</p>', plain_text: 'Offline first' })
    const blob = makeBlob(['guest-photo'], 'image/png')
    const att = await guest.repo.addAttachment(note.id, { name: 'photo.png', type: 'image/png', size: blob.size, blob })
    expect(att.path).toBe('')
    await guest.repo.createTask({ title: 'Guest task' })
    await guest.repo.createPrayer('Guest prayer', 'Personal')
    const tombstone = await guest.repo.createNote({ title: 'Deleted as guest' })
    await guest.repo.purgeNote(tombstone.id)
    // note (+its attachment), task, prayer and the never-synced tombstone each have one coalesced entry.
    expect(await guest.db.outbox.count()).toBe(4)

    guest.repo.setActiveUserId('user-1')
    const { claimed } = await guest.repo.claimGuestData('user-1')
    expect(claimed).toBe(3)

    const claimedNote = await guest.db.notes.get(note.id)
    expect(claimedNote).toMatchObject({ user_id: 'user-1', dirty: 1, title: 'Written as guest' })
    expect(claimedNote?.meta.att?.[0]).toMatchObject({ id: att.id, path: `user-1/${att.id}` })
    const claimedAtt = await guest.db.note_attachments.get(att.id)
    expect(claimedAtt).toMatchObject({ path: `user-1/${att.id}`, uploaded: 0 })
    expect(claimedAtt?.blob?.size).toBe(blob.size)

    // Guest-only tombstones are dropped instead of being uploaded.
    expect(await guest.db.notes.get(tombstone.id)).toBeUndefined()
    const entries = await guest.db.outbox.toArray()
    expect(entries).toHaveLength(3)
    expect(entries.every((e) => e.op === 'upsert')).toBe(true)
    expect(entries.map((e) => e.row_id)).not.toContain(tombstone.id)

    // Nothing is uploaded until sync runs as the signed-in user.
    expect(backend.upsertCalls).toHaveLength(0)
    advance()
    const summary = await sync(guest, backend, 'user-1')
    expect(summary).toMatchObject({ pushed: 3, failed: 0, conflicts: 0 })
    expect(await guest.db.outbox.count()).toBe(0)
    expect(backend.uploads.map((u) => u.path)).toEqual([`user-1/${att.id}`])
    expect(backend.rows('notes', 'user-1').map((r) => r.id)).toEqual([note.id])
    expect(backend.rows('tasks', 'user-1')).toHaveLength(1)
    expect(backend.rows('prayers', 'user-1')).toHaveLength(1)
    expect(backend.rows('notes', GUEST_USER_ID)).toHaveLength(0)

    // Another device signed in to the same account receives the claimed data.
    const phone = makeDevice('user-1')
    advance()
    await sync(phone, backend, 'user-1')
    const phoneNote = await phone.db.notes.get(note.id)
    expect(phoneNote).toMatchObject({ title: 'Written as guest', body: '<p>Offline first</p>', user_id: 'user-1' })
    expect(phoneNote?.meta.att?.[0]).toMatchObject({ id: att.id, path: `user-1/${att.id}` })
    const phoneAtt = await phone.db.note_attachments.get(att.id)
    expect(phoneAtt).toMatchObject({ note_id: note.id, name: 'photo.png', path: `user-1/${att.id}`, uploaded: 1 })
    expect(phoneAtt?.blob).toBeUndefined()
  })
})

describe('local edits while a push is in flight', () => {
  it('keeps the newer edit dirty, rebases it on the server row and uploads it next time', async () => {
    const backend = new MemoryBackend()
    const device = makeDevice('user-1')
    const note = await device.repo.createNote({ title: 'First version', body: '<p>v1</p>' })

    let hookRan = false
    backend.onUpsert = async (table, row) => {
      if (table !== 'notes' || hookRan) return
      hookRan = true
      expect(row.title).toBe('First version')
      advance(250)
      await device.repo.updateNote(note.id, { title: 'Second version', body: '<p>v2</p>' })
    }

    const first = await sync(device, backend)
    expect(first).toMatchObject({ pushed: 1, failed: 0 })
    const remoteAfterFirst = backend.row('notes', 'user-1', note.id)!
    expect(remoteAfterFirst.title).toBe('First version')

    const rebased = await device.db.notes.get(note.id)
    expect(rebased?.title).toBe('Second version')
    expect(rebased?.dirty).toBe(1)
    expect(rebased?.base_updated_at).toBe(Date.parse(remoteAfterFirst.updated_at))
    const queued = await device.db.outbox.where('[table+row_id]').equals(['notes', note.id]).toArray()
    expect(queued).toHaveLength(1)
    expect(queued[0].row_updated_at).toBe(rebased?.updated_at)

    // The next cycle uploads the mid-flight edit and then settles.
    backend.onUpsert = null
    advance(1_000)
    const second = await sync(device, backend)
    expect(second).toMatchObject({ pushed: 1, failed: 0 })
    expect(backend.upsertCalls.filter((c) => c.table === 'notes')).toHaveLength(2)
    const saved = await device.db.notes.get(note.id)
    expect(saved).toMatchObject({ title: 'Second version', dirty: 0, body: '<p>v2</p>' })
    expect(saved?.base_updated_at).toBe(saved?.updated_at)
    expect(await device.db.outbox.count()).toBe(0)

    // The next cycle pulls back the server's echo of the second version and settles.
    advance(1_000)
    const third = await sync(device, backend)
    expect(third).toMatchObject({ pushed: 0 })
    expect(backend.upsertCalls.filter((c) => c.table === 'notes')).toHaveLength(2)
    const settled = await device.db.notes.get(note.id)
    expect(settled).toMatchObject({ title: 'Second version', dirty: 0, body: '<p>v2</p>' })
    expect(await device.db.outbox.count()).toBe(0)

    advance(1_000)
    const fourth = await sync(device, backend)
    expect(fourth).toMatchObject({ pushed: 0, pulled: 0 })
  })
})

describe('Supabase backend adapter', () => {
  it('never selects * and always scopes pulls by user', async () => {
    const [{ readFileSync }, path] = await Promise.all([import('node:fs'), import('node:path')])
    const source = readFileSync(path.resolve(__dirname, '../supabase-backend.ts'), 'utf8')
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    expect(code).not.toMatch(/select\(\s*['"`]\*['"`]\s*\)/)
    expect(code).not.toMatch(/select\(\s*\)/)
    for (const [table, columns] of Object.entries(REMOTE_COLUMNS)) {
      expect(columns.split(',')).toContain('user_id')
      expect(columns.split(',')).toContain('updated_at')
      expect(columns.split(',')).toContain('id')
      // Every column the sync adapter can write has to be selected back for the merge.
      expect(columns.length).toBeGreaterThan(20)
      expect(table.length).toBeGreaterThan(0)
    }
    expect(source).toContain(".eq('user_id', userId)")
  })

  it('builds a keyset cursor filter with quoted values', () => {
    expect(buildCursorFilter({ u: '2026-06-01T10:00:00.000Z', id: 'abc' })).toBe(
      'updated_at.gt."2026-06-01T10:00:00.000Z",and(updated_at.eq."2026-06-01T10:00:00.000Z",id.gt."abc")',
    )
    expect(buildCursorFilter({ u: '2026-06-01T10:00:00+00:00', id: 'a"b,c' })).toBe(
      'updated_at.gt."2026-06-01T10:00:00+00:00",and(updated_at.eq."2026-06-01T10:00:00+00:00",id.gt."a\\"b,c")',
    )
  })
})
