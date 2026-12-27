import { BOOKS, parseReferences } from '../books'
import { isoDate } from '../dates'
import { topicPlanDays, TOPIC_PLANS } from '../plans/topic-plans'
import type { Category } from '../types'
import { db as defaultDb, type FaithNoteDB } from './db'
import {
  CATEGORY_TO_KEY,
  legacyHighlightColor,
  legacyTypeToCategory,
} from './mappers'
import { enqueueOutbox, freshSyncFields } from './repository'
import type {
  ActivityRow,
  AttachmentRow,
  CategoryKey,
  HighlightRow,
  NoteMeta,
  NoteRow,
  PlanDayRecord,
  PlanRow,
  PrayerRow,
  TaskRow,
  VerseRow,
} from './types'
import { GUEST_USER_ID, SYNCED_TABLES } from './types'

export const MIGRATION_FLAG = 'fn_migrated_v1'

export interface LegacyNote {
  id?: string
  title?: string
  church?: string
  preacher?: string
  date?: string
  type?: string
  scr?: string
  scriptures?: string
  mode?: string
  body?: string
  pin?: boolean | number
  /** Preview-format notes used `pinned` instead of `pin`. */
  pinned?: boolean | number
  tr?: number
  trashedAt?: number | null
  deleted?: boolean
  created_at?: string | number
  updated_at?: string | number
}

export interface LegacyVerse {
  id?: string
  ref?: string
  text?: string
  translation?: string
  created_at?: string | number
  deleted?: boolean
}

export interface LegacyPrayer {
  id?: string
  topic?: string
  cat?: string
  category?: string
  status?: 'ongoing' | 'answered' | 'archived'
  date?: string
  answeredAt?: number
  answered_at?: string | number
  scripture_refs?: string[]
  reflections?: string
  tr?: number
  deleted?: boolean
  created_at?: string | number
  updated_at?: string | number
}

export interface LegacyTask {
  id?: string
  title?: string
  done?: boolean | number
  due?: string
  mins?: number
  timer_mins?: number
  tr?: number
  deleted?: boolean
  created_at?: string | number
  updated_at?: string | number
}

export interface LegacyMark {
  id: string
  ref?: string
  color?: string
  note?: string
  deleted?: boolean
  created_at?: string | number
  updated_at?: string | number
}

export interface LegacyDataset {
  notes?: LegacyNote[]
  verses?: LegacyVerse[]
  prayers?: LegacyPrayer[]
  tasks?: LegacyTask[]
  marks?: LegacyMark[]
}

export interface MigrationReport {
  notes: number
  verses: number
  prayers: number
  tasks: number
  highlights: number
  plans: number
  activity: number
  attachments: number
  skipped: number
}

interface ConvertedData {
  notes: NoteRow[]
  attachments: AttachmentRow[]
  verses: VerseRow[]
  prayers: PrayerRow[]
  tasks: TaskRow[]
  highlights: HighlightRow[]
  plans: PlanRow[]
  activity: ActivityRow[]
  skipped: number
}

function toMs(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value.trim()) {
    const asNumber = Number(value)
    if (Number.isFinite(asNumber) && /^\d+$/.test(value.trim())) return asNumber
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function legacyId(value: string | undefined, prefix: string): string {
  return value && String(value).trim() ? String(value) : `${prefix}-${Math.random().toString(36).slice(2)}`
}

// ---------------------------------------------------------------------------
// Legacy note HTML → TipTap-safe HTML
// ---------------------------------------------------------------------------

const DROP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'META', 'LINK', 'HEAD', 'TITLE', 'SVG', 'CANVAS'])
const BLOCK_TAGS = new Set([
  'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'HR',
  'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'FIGURE', 'FIGCAPTION',
])
const LIST_TAGS = new Set(['UL', 'OL'])

function isElement(node: Node): node is HTMLElement {
  return node.nodeType === 1
}

function isCkDiv(node: Node): boolean {
  return isElement(node) && node.classList.contains('ck')
}

function safeHref(href: string | null): string | null {
  if (!href) return null
  const trimmed = href.trim()
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed
  return null
}

function transformInlineChildren(source: Node, doc: Document): Node[] {
  const out: Node[] = []
  source.childNodes.forEach((child) => {
    if (child.nodeType === 3) {
      out.push(doc.createTextNode(child.nodeValue || ''))
    } else if (isElement(child)) {
      out.push(...transformInlineElement(child, doc))
    }
  })
  return out
}

function transformInlineElement(el: HTMLElement, doc: Document): Node[] {
  const tag = el.tagName
  if (DROP_TAGS.has(tag)) return []
  if (el.classList.contains('cb')) return []
  switch (tag) {
    case 'BR':
      return [doc.createElement('br')]
    case 'B':
    case 'STRONG': {
      const node = doc.createElement('strong')
      node.append(...transformInlineChildren(el, doc))
      return [node]
    }
    case 'I':
    case 'EM': {
      const node = doc.createElement('em')
      node.append(...transformInlineChildren(el, doc))
      return [node]
    }
    case 'U': {
      const node = doc.createElement('u')
      node.append(...transformInlineChildren(el, doc))
      return [node]
    }
    case 'S':
    case 'STRIKE':
    case 'DEL': {
      const node = doc.createElement('s')
      node.append(...transformInlineChildren(el, doc))
      return [node]
    }
    case 'MARK': {
      const node = doc.createElement('mark')
      node.append(...transformInlineChildren(el, doc))
      return [node]
    }
    case 'CODE': {
      const node = doc.createElement('code')
      node.append(...transformInlineChildren(el, doc))
      return [node]
    }
    case 'A': {
      const href = safeHref(el.getAttribute('href'))
      const nodes = transformInlineChildren(el, doc)
      if (!href) return nodes
      const a = doc.createElement('a')
      a.setAttribute('href', href)
      a.setAttribute('target', '_blank')
      a.setAttribute('rel', 'noopener noreferrer nofollow')
      a.append(...nodes)
      return [a]
    }
    case 'IMG':
      // Legacy inline images were not supported; attachments carry images instead.
      return []
    default:
      // span, font, small, etc. — unwrap and keep the text.
      return transformInlineChildren(el, doc)
  }
}

function transformCkDiv(ck: HTMLElement, doc: Document): HTMLElement {
  const li = doc.createElement('li')
  li.setAttribute('data-type', 'taskItem')
  const done =
    ck.classList.contains('done') ||
    ck.classList.contains('on') ||
    ck.getAttribute('data-checked') === 'true' ||
    !!ck.querySelector('.cb.on')
  li.setAttribute('data-checked', done ? 'true' : 'false')

  const label = doc.createElement('label')
  const input = doc.createElement('input')
  input.setAttribute('type', 'checkbox')
  if (done) input.setAttribute('checked', 'checked')
  const span = doc.createElement('span')
  label.append(input, span)

  const clone = ck.cloneNode(true) as HTMLElement
  clone.querySelectorAll('.cb').forEach((cb) => cb.remove())
  clone.removeAttribute('class')
  const nodes = transformInlineChildren(clone, doc)
  // Strip a leading non-breaking space left by the removed checkbox.
  while (nodes.length && nodes[0].nodeType === 3 && /^[\s\u00a0]+$/.test(nodes[0].nodeValue || '')) {
    const text = nodes[0].nodeValue || ''
    if (text.replace(/[\s\u00a0]/g, '') === '' && text.length <= 2) nodes.shift()
    else break
  }
  if (nodes.length && nodes[0].nodeType === 3) {
    nodes[0].nodeValue = (nodes[0].nodeValue || '').replace(/^[\s\u00a0]+/, '')
  }

  const div = doc.createElement('div')
  const p = doc.createElement('p')
  if (nodes.length === 0) p.appendChild(doc.createElement('br'))
  else p.append(...nodes)
  div.appendChild(p)
  li.append(label, div)
  return li
}

function hasBlockChild(el: HTMLElement): boolean {
  return Array.from(el.children).some((child) => BLOCK_TAGS.has(child.tagName) || isCkDiv(child))
}

function transformBlockChildren(parent: Node, doc: Document): Node[] {
  const out: Node[] = []
  let inlineBuf: Node[] = []

  const flushInline = () => {
    const meaningful = inlineBuf.some((node) => {
      if (node.nodeType === 3) return (node.nodeValue || '').trim() !== ''
      return true
    })
    if (meaningful) {
      stripEdgeWhitespace(inlineBuf)
      const p = doc.createElement('p')
      p.append(...inlineBuf)
      out.push(p)
    }
    inlineBuf = []
  }

  const children = Array.from(parent.childNodes)
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]
    if (child.nodeType === 3) {
      inlineBuf.push(doc.createTextNode(child.nodeValue || ''))
      continue
    }
    if (!isElement(child)) continue
    if (DROP_TAGS.has(child.tagName)) continue
    if (isCkDiv(child)) {
      flushInline()
      const list = doc.createElement('ul')
      list.setAttribute('data-type', 'taskList')
      let j = i
      while (j < children.length) {
        const next = children[j]
        if (isElement(next) && isCkDiv(next)) {
          list.appendChild(transformCkDiv(next, doc))
          j += 1
        } else if (next.nodeType === 3 && !(next.nodeValue || '').trim()) {
          j += 1
        } else {
          break
        }
      }
      out.push(list)
      i = j - 1
      continue
    }
    if (BLOCK_TAGS.has(child.tagName)) {
      flushInline()
      out.push(...transformBlockElement(child, doc))
      continue
    }
    inlineBuf.push(...transformInlineElement(child, doc))
  }
  flushInline()
  return out
}

function stripEdgeWhitespace(nodes: Node[]): void {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]
    if (node.nodeType === 3) {
      if (!(node.nodeValue || '').trim()) continue
      node.nodeValue = (node.nodeValue || '').replace(/^[\s\u00a0]+/, '')
      break
    }
    if (isElement(node) && node.tagName === 'BR') continue
    break
  }
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i]
    if (node.nodeType === 3) {
      if (!(node.nodeValue || '').trim()) continue
      node.nodeValue = (node.nodeValue || '').replace(/[\s\u00a0]+$/, '')
      break
    }
    if (isElement(node) && node.tagName === 'BR') continue
    break
  }
}

function transformList(el: HTMLElement, doc: Document): HTMLElement {
  const list = doc.createElement(el.tagName === 'OL' ? 'ol' : 'ul')
  Array.from(el.children).forEach((child) => {
    if (!isElement(child) || child.tagName !== 'LI') return
    const li = doc.createElement('li')
    const inline: Node[] = []
    Array.from(child.childNodes).forEach((node) => {
      if (isElement(node) && LIST_TAGS.has(node.tagName)) {
        if (inline.length) {
          stripEdgeWhitespace(inline)
          const p = doc.createElement('p')
          p.append(...inline.splice(0))
          li.append(p)
        }
        li.append(transformList(node, doc))
      } else if (node.nodeType === 3) {
        inline.push(doc.createTextNode(node.nodeValue || ''))
      } else if (isElement(node)) {
        if (BLOCK_TAGS.has(node.tagName) && node.tagName !== 'DIV') {
          if (inline.length) {
            stripEdgeWhitespace(inline)
            const p = doc.createElement('p')
            p.append(...inline.splice(0))
            li.append(p)
          }
          li.append(...transformBlockElement(node, doc))
        } else {
          inline.push(...transformInlineElement(node, doc))
        }
      }
    })
    if (inline.length) {
      stripEdgeWhitespace(inline)
      const p = doc.createElement('p')
      p.append(...inline)
      li.append(p)
    }
    if (!li.firstChild) li.appendChild(doc.createElement('p'))
    list.appendChild(li)
  })
  return list
}

function transformTable(el: HTMLElement, doc: Document): HTMLElement {
  const table = doc.createElement('table')
  const tbody = doc.createElement('tbody')
  const addRow = (tr: HTMLElement) => {
    const row = doc.createElement('tr')
    Array.from(tr.children).forEach((cell) => {
      if (!isElement(cell) || (cell.tagName !== 'TD' && cell.tagName !== 'TH')) return
      const out = doc.createElement(cell.tagName === 'TH' ? 'th' : 'td')
      const colspan = cell.getAttribute('colspan')
      const rowspan = cell.getAttribute('rowspan')
      if (colspan && /^\d+$/.test(colspan)) out.setAttribute('colspan', colspan)
      if (rowspan && /^\d+$/.test(rowspan)) out.setAttribute('rowspan', rowspan)
      const blocks = transformBlockChildren(cell, doc)
      if (blocks.length === 0) {
        const p = doc.createElement('p')
        p.appendChild(doc.createElement('br'))
        out.appendChild(p)
      } else {
        out.append(...blocks)
      }
      row.appendChild(out)
    })
    tbody.appendChild(row)
  }
  Array.from(el.children).forEach((child) => {
    if (!isElement(child)) return
    if (child.tagName === 'TR') addRow(child)
    else if (child.tagName === 'THEAD' || child.tagName === 'TBODY' || child.tagName === 'TFOOT') {
      Array.from(child.children).forEach((tr) => {
        if (isElement(tr) && tr.tagName === 'TR') addRow(tr)
      })
    }
  })
  if (tbody.children.length) table.appendChild(tbody)
  return table
}

function transformBlockElement(el: HTMLElement, doc: Document): Node[] {
  const tag = el.tagName
  if (DROP_TAGS.has(tag)) return []
  if (tag === 'HR') return [doc.createElement('hr')]
  if (tag === 'P') {
    const p = doc.createElement('p')
    const nodes = transformInlineChildren(el, doc)
    if (nodes.length === 0) p.appendChild(doc.createElement('br'))
    else p.append(...nodes)
    return [p]
  }
  if (tag === 'DIV') {
    if (hasBlockChild(el)) return transformBlockChildren(el, doc)
    const nodes = transformInlineChildren(el, doc)
    if (!nodes.some((n) => (n.nodeType === 3 ? (n.nodeValue || '').trim() !== '' : true))) return []
    stripEdgeWhitespace(nodes)
    const p = doc.createElement('p')
    p.append(...nodes)
    return [p]
  }
  if (/^H[1-6]$/.test(tag)) {
    const heading = doc.createElement(tag === 'H3' ? 'h3' : 'h2')
    const nodes = transformInlineChildren(el, doc)
    heading.append(...nodes)
    return [heading]
  }
  if (tag === 'UL' || tag === 'OL') return [transformList(el, doc)]
  if (tag === 'BLOCKQUOTE') {
    const quote = doc.createElement('blockquote')
    const blocks = transformBlockChildren(el, doc)
    if (blocks.length === 0) {
      const p = doc.createElement('p')
      p.appendChild(doc.createElement('br'))
      quote.appendChild(p)
    } else quote.append(...blocks)
    return [quote]
  }
  if (tag === 'PRE') {
    const pre = doc.createElement('pre')
    const code = doc.createElement('code')
    code.textContent = el.textContent || ''
    pre.appendChild(code)
    return [pre]
  }
  if (tag === 'TABLE') return [transformTable(el, doc)]
  // Section/article wrappers: unwrap.
  return transformBlockChildren(el, doc)
}

/**
 * Convert the old app's note body into editor-safe TipTap HTML and metadata.
 * Handles all three legacy formats: `<!--r2{meta}-->html`, `<!--r-->html`, and plain text.
 */
export function convertLegacyBody(body: string): {
  html: string
  meta: { ff?: string; fs?: number; att?: { id: string; name: string; type: string; size: number; path?: string }[] }
} {
  const raw = body || ''
  let html = ''
  let meta: { ff?: string; fs?: number; att?: { id: string; name: string; type: string; size: number; path?: string }[] } = {}
  const r2 = raw.match(/^<!--r2([\s\S]*?)-->/)
  if (r2) {
    try {
      const parsed = JSON.parse(r2[1])
      if (parsed && typeof parsed === 'object') meta = parsed
    } catch {
      meta = {}
    }
    html = raw.slice(r2[0].length)
  } else if (raw.startsWith('<!--r-->')) {
    html = raw.slice(8)
  } else {
    // Plain text: escape, keep line breaks, wrap as a paragraph.
    const escaped = raw
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
    html = escaped ? `<p>${escaped.replace(/\r?\n/g, '<br>')}</p>` : ''
  }
  if (!html.trim()) return { html: '', meta }

  const parsed = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html')
  const doc = parsed
  const out = doc.createElement('div')
  out.append(...transformBlockChildren(parsed.body, doc))
  return { html: out.innerHTML, meta }
}

/** Extract searchable plain text from HTML (block boundaries become spaces). */
export function htmlToPlainText(html: string): string {
  if (!html) return ''
  const parsed = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html')
  const parts: string[] = []
  const blockBoundary = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TR', 'PRE'])
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue || '')
      return
    }
    if (!isElement(node)) return
    if (node.tagName === 'BR') {
      parts.push('\n')
      return
    }
    node.childNodes.forEach(walk)
    if (blockBoundary.has(node.tagName)) parts.push(' ')
  }
  parsed.body.childNodes.forEach(walk)
  return parts.join('').replace(/\s+/g, ' ').trim()
}

function parseLegacyMeta(raw: unknown): NoteMeta {
  const meta: NoteMeta = {}
  if (!raw || typeof raw !== 'object') return meta
  const obj = raw as Record<string, unknown>
  if (typeof obj.ff === 'string') meta.font = obj.ff
  if (typeof obj.fs === 'number') meta.size = obj.fs
  const att = (obj.att || obj.attachments) as LegacyAttachmentMeta[] | undefined
  if (Array.isArray(att)) {
    meta.att = att
      .filter((item) => item && typeof item === 'object')
      .map((item) => ({
        id: String(item.id || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`),
        name: String(item.name || 'file'),
        type: String(item.type || 'application/octet-stream'),
        size: Number(item.size) || 0,
        path: String(item.path || ''),
      }))
  }
  return meta
}

interface LegacyAttachmentMeta {
  id?: string
  name?: string
  type?: string
  size?: number
  path?: string
}

// ---------------------------------------------------------------------------
// Dataset conversion
// ---------------------------------------------------------------------------

function convertNotes(dataset: LegacyDataset, ownerId: string, now: number, blobs: Map<string, Blob>) {
  const notes: NoteRow[] = []
  const attachments: AttachmentRow[] = []
  let skipped = 0
  ;(dataset.notes || []).forEach((legacy, index) => {
    if (!legacy || typeof legacy !== 'object') {
      skipped += 1
      return
    }
    const id = legacyId(legacy.id, 'note')
    const parsed = convertLegacyBody(legacy.body || '')
    const parsedMeta = parseLegacyMeta(parsed.meta)
    const meta: NoteMeta = {}
    if (parsedMeta.font) meta.font = parsedMeta.font
    if (parsedMeta.size) meta.size = parsedMeta.size
    if (parsedMeta.att && parsedMeta.att.length) {
      meta.att = parsedMeta.att.map((item) => {
        // Guest data is local-only: no Storage path until the note is claimed by an account.
        let path = ownerId === GUEST_USER_ID ? '' : item.path
        if (path && !path.startsWith(`${ownerId}/`)) path = ''
        if (!path && ownerId !== GUEST_USER_ID) path = `${ownerId}/${item.id}`
        return { ...item, path }
      })
    }
    const createdAt = toMs(legacy.created_at, now - index)
    const updatedAt = toMs(legacy.updated_at, legacy.tr ? toMs(legacy.tr, createdAt) : createdAt)
    const category: CategoryKey = legacyTypeToCategory(legacy.type)
    const row: NoteRow = {
      id,
      user_id: ownerId,
      created_at: createdAt,
      updated_at: updatedAt,
      deleted_at: legacy.deleted ? updatedAt : null,
      base_updated_at: null,
      dirty: 1,
      title: String(legacy.title || ''),
      church: String(legacy.church || ''),
      preacher: String(legacy.preacher || ''),
      note_date: legacy.date || isoDate(new Date(createdAt)),
      category,
      scriptures: String(legacy.scr ?? legacy.scriptures ?? ''),
      body: parsed.html,
      plain_text: htmlToPlainText(parsed.html),
      pinned: legacy.pin || legacy.pinned ? 1 : 0,
      mode: legacy.mode === 'lines' ? 'lines' : 'text',
      meta,
      trashed_at: legacy.tr ? toMs(legacy.tr, 0) || null : legacy.trashedAt ?? null,
    }
    notes.push(row)
    ;(meta.att || []).forEach((att) => {
      const blob = blobs.get(att.id)
      attachments.push({
        id: att.id,
        note_id: id,
        name: att.name,
        type: att.type,
        size: att.size,
        blob,
        path: att.path,
        uploaded: blob ? 1 : att.path ? 1 : 0,
        created_at: createdAt,
      })
    })
  })
  return { notes, attachments, skipped }
}

function convertVerses(dataset: LegacyDataset, ownerId: string, now: number): VerseRow[] {
  return (dataset.verses || [])
    .filter((item): item is LegacyVerse => !!item && typeof item === 'object')
    .map((legacy, index) => {
      const createdAt = toMs(legacy.created_at, now - index)
      const ref = String(legacy.ref || '')
      const parsed = parseReferences(ref)[0]
      return {
        id: legacyId(legacy.id, 'verse'),
        user_id: ownerId,
        created_at: createdAt,
        updated_at: toMs(legacy.created_at, createdAt),
        deleted_at: legacy.deleted ? createdAt : null,
        base_updated_at: null,
        dirty: 1,
        ref,
        text: String(legacy.text || ''),
        translation: legacy.translation || 'KJV',
        book: parsed?.book ?? '',
        chapter: parsed?.chapter ?? 0,
        verse_start: parsed?.verse ?? null,
        verse_end: parsed?.verseEnd ?? null,
      }
    })
}

function convertPrayers(dataset: LegacyDataset, ownerId: string, now: number): PrayerRow[] {
  return (dataset.prayers || [])
    .filter((item): item is LegacyPrayer => !!item && typeof item === 'object')
    .map((legacy, index) => {
      const createdAt = legacy.date ? toMs(legacy.date, now - index) : toMs(legacy.created_at, now - index)
      const answered = legacy.answered_at ?? legacy.answeredAt
      return {
        id: legacyId(legacy.id, 'prayer'),
        user_id: ownerId,
        created_at: createdAt,
        updated_at: toMs(legacy.updated_at, legacy.tr ? toMs(legacy.tr, createdAt) : createdAt),
        deleted_at: legacy.deleted ? createdAt : null,
        base_updated_at: null,
        dirty: 1,
        topic: String(legacy.topic || ''),
        category: String(legacy.cat ?? legacy.category ?? 'Personal'),
        status: legacy.status || 'ongoing',
        answered_at: answered ? toMs(answered, 0) || null : null,
        scripture_refs: Array.isArray(legacy.scripture_refs) ? legacy.scripture_refs : [],
        reflections: String(legacy.reflections || ''),
        trashed_at: legacy.tr ? toMs(legacy.tr, 0) || null : null,
      }
    })
}

function convertTasks(dataset: LegacyDataset, ownerId: string, now: number): TaskRow[] {
  return (dataset.tasks || [])
    .filter((item): item is LegacyTask => !!item && typeof item === 'object')
    .map((legacy, index) => {
      const createdAt = toMs(legacy.created_at, now - index)
      return {
        id: legacyId(legacy.id, 'task'),
        user_id: ownerId,
        created_at: createdAt,
        updated_at: toMs(legacy.updated_at, legacy.tr ? toMs(legacy.tr, createdAt) : createdAt),
        deleted_at: legacy.deleted ? createdAt : null,
        base_updated_at: null,
        dirty: 1,
        title: String(legacy.title || ''),
        done: legacy.done ? 1 : 0,
        due: legacy.due ? String(legacy.due) : '',
        timer_mins: Number(legacy.mins ?? legacy.timer_mins ?? 0) || 0,
        trashed_at: legacy.tr ? toMs(legacy.tr, 0) || null : null,
      }
    })
}

export function buildReadingPlanChapters(scope: string): { book: string; chapter: number }[] {
  if (scope === 'all') {
    const all: { book: string; chapter: number }[] = []
    for (const book of BOOKS) {
      for (let chapter = 1; chapter <= book.chapters; chapter += 1) all.push({ book: book.name, chapter })
    }
    return all
  }
  const index = Number(scope)
  const book = BOOKS[index]
  if (!book) return []
  return Array.from({ length: book.chapters }, (_, i) => ({ book: book.name, chapter: i + 1 }))
}

function chapterLabel(a: { book: string; chapter: number }, b: { book: string; chapter: number }): string {
  if (a.book === b.book) {
    return a.chapter === b.chapter ? `${a.book} ${a.chapter}` : `${a.book} ${a.chapter}-${b.chapter}`
  }
  return `${a.book} ${a.chapter} – ${b.book} ${b.chapter}`
}

function convertPlans(dataset: LegacyDataset, ownerId: string, now: number) {
  const plans: PlanRow[] = []
  const highlights: HighlightRow[] = []
  const activity: ActivityRow[] = []
  ;(dataset.marks || []).forEach((mark) => {
    if (!mark || mark.deleted || typeof mark.id !== 'string') return
    const createdAt = toMs(mark.created_at, now)
    const updatedAt = toMs(mark.updated_at, createdAt)

    if (mark.id.startsWith('b')) {
      const match = mark.id.match(/^b(\d+)\.(\d+)\.(\d+)$/)
      if (!match) return
      const bookIndex = Number(match[1])
      const chapter = Number(match[2])
      const verse = Number(match[3])
      const book = BOOKS[bookIndex]?.name
      const color = legacyHighlightColor(mark.color)
      const note = String(mark.note || '')
      if (!book || (!color && !note.trim())) return
      const translation = 'KJV'
      highlights.push({
        id: `${translation}:${book}:${chapter}:${verse}`,
        user_id: ownerId,
        created_at: createdAt,
        updated_at: updatedAt,
        deleted_at: null,
        base_updated_at: null,
        dirty: 1,
        translation,
        book,
        chapter,
        verse,
        color: color || 'gold',
        note,
      })
      return
    }

    if (mark.id.startsWith('d') && /^\d{4}-\d{2}-\d{2}$/.test(mark.id.slice(1))) {
      const day = mark.id.slice(1)
      const bits = Number(mark.note) || 0
      if (bits <= 0) return
      activity.push({
        id: day,
        user_id: ownerId,
        created_at: createdAt,
        updated_at: updatedAt,
        deleted_at: null,
        base_updated_at: null,
        dirty: 1,
        day,
        bits,
      })
      return
    }

    if (mark.id.startsWith('p') && mark.ref === 'plan') {
      let parsed: Record<string, unknown>
      try {
        parsed = JSON.parse(mark.note || '{}')
      } catch {
        return
      }
      if (!parsed || typeof parsed !== 'object' || typeof parsed.t !== 'string') return
      const id = mark.id
      const done = Array.isArray(parsed.done) ? parsed.done.map(Number).filter(Number.isFinite) : []
      const start = typeof parsed.start === 'string' ? parsed.start : isoDate(new Date(createdAt))
      if (parsed.t === 'topic') {
        const key = String(parsed.k || '')
        const definition = TOPIC_PLANS[key]
        const planDays = topicPlanDays(key) || []
        plans.push({
          id,
          user_id: ownerId,
          created_at: createdAt,
          updated_at: updatedAt,
          deleted_at: null,
          base_updated_at: null,
          dirty: 1,
          type: 'topic',
          scope: key,
          days: 7,
          start,
          done,
          title: definition?.title || 'Topic plan',
          description: definition?.description || '',
          plan_days: planDays,
        })
        return
      }
      if (parsed.t === 'read') {
        const scope = String(parsed.scope ?? 'all')
        const duration = Math.max(1, Number(parsed.days) || 30)
        const chapters = buildReadingPlanChapters(scope)
        const bookTitle = scope === 'all' ? 'Whole Bible' : BOOKS[Number(scope)]?.name || 'Reading plan'
        // Preview-format backups carried the exact day list; old marks only had scope + days.
        const savedDays = Array.isArray(parsed.plan_days)
          ? (parsed.plan_days as unknown[])
              .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
              .map((item) => {
                const day: PlanDayRecord = { title: String(item.title ?? ''), ref: String(item.ref ?? '') }
                if (typeof item.summary === 'string') day.summary = item.summary
                if (typeof item.action === 'string') day.action = item.action
                return day
              })
              .filter((day) => day.title || day.ref)
          : []
        const planDays =
          savedDays.length > 0
            ? savedDays
            : chapters.map((chapter, index) => ({
                title: `Day ${Math.min(duration, Math.floor((index * duration) / Math.max(1, chapters.length)) + 1)}`,
                ref: `${chapter.book} ${chapter.chapter}`,
                summary: chapters[index + 1]
                  ? chapterLabel(chapter, chapters[Math.min(chapters.length - 1, Math.floor(((index + 1) * chapters.length) / duration))])
                  : chapterLabel(chapter, chapter),
              }))
        plans.push({
          id,
          user_id: ownerId,
          created_at: createdAt,
          updated_at: updatedAt,
          deleted_at: null,
          base_updated_at: null,
          dirty: 1,
          type: 'reading',
          scope,
          days: duration,
          start,
          done,
          title:
            typeof parsed.title === 'string' && parsed.title.trim()
              ? parsed.title
              : `${bookTitle} · ${duration} days`,
          description:
            typeof parsed.description === 'string' && parsed.description.trim()
              ? parsed.description
              : `Reading plan · ${chapters.length} chapters in ${duration} days`,
          plan_days: planDays,
        })
      }
    }
  })
  return { plans, highlights, activity }
}

export function convertLegacyDataset(
  dataset: LegacyDataset,
  options: { ownerId?: string; now?: number; attachmentBlobs?: Map<string, Blob> } = {},
): ConvertedData {
  const ownerId = options.ownerId || GUEST_USER_ID
  const now = options.now ?? Date.now()
  const blobs = options.attachmentBlobs ?? new Map<string, Blob>()
  const { notes, attachments, skipped } = convertNotes(dataset, ownerId, now, blobs)
  const verses = convertVerses(dataset, ownerId, now)
  const prayers = convertPrayers(dataset, ownerId, now)
  const tasks = convertTasks(dataset, ownerId, now)
  const { plans, highlights, activity } = convertPlans(dataset, ownerId, now)
  return { notes, attachments, verses, prayers, tasks, highlights, plans, activity, skipped }
}

/**
 * Import a legacy dataset (the old app's `fn` blob or its exported `{data: ...}` file)
 * into Dexie. Existing rows are kept unless `overwrite` is true. Old localStorage keys
 * and the old IndexedDB are never modified.
 */
export async function importLegacyDataset(options: {
  db: FaithNoteDB
  dataset: LegacyDataset
  ownerId?: string
  attachmentBlobs?: Map<string, Blob>
  now?: number
  overwrite?: boolean
  enqueue?: boolean
}): Promise<MigrationReport> {
  const { db } = options
  const converted = convertLegacyDataset(options.dataset, options)
  const overwrite = options.overwrite ?? false
  const enqueue = options.enqueue ?? true
  const report: MigrationReport = {
    notes: 0,
    verses: 0,
    prayers: 0,
    tasks: 0,
    highlights: 0,
    plans: 0,
    activity: 0,
    attachments: 0,
    skipped: converted.skipped,
  }

  const tables = [
    db.notes,
    db.note_attachments,
    db.verses,
    db.prayers,
    db.tasks,
    db.highlights,
    db.plans,
    db.activity,
    db.outbox,
  ]

  await db.transaction('rw', tables, async () => {
    const putSynced = async <T extends { id: string; updated_at: number }>(
      tableName: keyof typeof converted & string,
      rows: T[],
      counter: keyof MigrationReport,
    ) => {
      for (const row of rows) {
        const table = (db as unknown as Record<string, { get(id: string): Promise<T | undefined>; put(row: T): Promise<string> }>)[
          tableName as string
        ]
        const existing = await table.get(row.id)
        if (existing && !overwrite) {
          report.skipped += 1
          continue
        }
        await table.put(row)
        if (enqueue && SYNCED_TABLES.includes(tableName as (typeof SYNCED_TABLES)[number])) {
          await enqueueOutbox(
            db,
            tableName as (typeof SYNCED_TABLES)[number],
            row.id,
            'upsert',
            row.updated_at,
            row.updated_at,
          )
        }
        ;(report[counter] as number) += 1
      }
    }

    await putSynced('notes', converted.notes, 'notes')
    await putSynced('verses', converted.verses, 'verses')
    await putSynced('prayers', converted.prayers, 'prayers')
    await putSynced('tasks', converted.tasks, 'tasks')
    await putSynced('highlights', converted.highlights, 'highlights')
    await putSynced('plans', converted.plans, 'plans')
    await putSynced('activity', converted.activity, 'activity')

    for (const attachment of converted.attachments) {
      const existing = await db.note_attachments.get(attachment.id)
      if (existing && !overwrite) continue
      await db.note_attachments.put(attachment)
      report.attachments += 1
    }
  })

  return report
}

// ---------------------------------------------------------------------------
// Old localStorage / IndexedDB readers (read-only)
// ---------------------------------------------------------------------------

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function readJson<T>(storage: StorageLike, key: string): T | null {
  try {
    const raw = storage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function isBlobLike(value: unknown): value is Blob {
  if (typeof Blob !== 'undefined' && value instanceof Blob) return true
  if (!value || typeof value !== 'object') return false
  // Some IndexedDB implementations (and jsdom/fake-indexeddb) return a Blob from another realm.
  const candidate = value as { size?: unknown; type?: unknown; slice?: unknown; arrayBuffer?: unknown }
  return (
    typeof candidate.size === 'number' &&
    typeof candidate.type === 'string' &&
    (typeof candidate.slice === 'function' || typeof candidate.arrayBuffer === 'function')
  )
}

/** Read attachment blobs from the old `fnbible` IndexedDB without creating or upgrading it. */
export async function readLegacyAttachmentBlobs(): Promise<Map<string, Blob>> {
  const map = new Map<string, Blob>()
  if (typeof indexedDB === 'undefined') return map
  const database = await new Promise<IDBDatabase | null>((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open('fnbible')
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      // The old database does not exist. Abort so we do not create or modify it.
      try {
        request.transaction?.abort()
      } catch {
        /* ignore */
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
  if (!database) return map
  if (!database.objectStoreNames.contains('att')) {
    database.close()
    return map
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction('att', 'readonly')
      const store = tx.objectStore('att')
      const req = store.openCursor()
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor) return
        if (cursor.key !== 'alarm' && isBlobLike(cursor.value)) {
          map.set(String(cursor.key), cursor.value)
        }
        cursor.continue()
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    } catch {
      resolve()
    }
  })
  database.close()
  return map
}

interface PreviewState {
  state?: {
    theme?: 'dark' | 'light'
    profile?: { name?: string; email?: string; guest?: boolean }
    notes?: Array<{
      id: string
      title?: string
      church?: string
      preacher?: string
      date?: string
      category?: string
      scriptures?: string
      body?: string
      plain?: string
      pinned?: boolean
      updatedAt?: number
      trashedAt?: number | null
    }>
    verses?: Array<{ id: string; ref: string; text: string; translation?: string; savedAt?: number }>
    highlights?: Array<{ id: string; translation: string; book: string; chapter: number; verse: number; color?: string; note?: string }>
    prayers?: Array<{
      id: string
      topic: string
      category?: string
      status?: 'ongoing' | 'answered' | 'archived'
      date?: string
      answeredAt?: number
    }>
    plans?: Array<{ id: string; title?: string; description?: string; days?: { title: string; ref: string }[]; done?: number[] }>
    bible?: { translation?: string; book?: string; chapter?: number }
  }
}

function convertPreviewState(preview: PreviewState['state'], ownerId: string, now: number): ConvertedData {
  const notes: NoteRow[] = []
  const verses: VerseRow[] = []
  const highlights: HighlightRow[] = []
  const prayers: PrayerRow[] = []
  const plans: PlanRow[] = []
  if (!preview) return { notes, attachments: [], verses, prayers, tasks: [], highlights, plans, activity: [], skipped: 0 }

  ;(preview.notes || []).forEach((note, index) => {
    const updatedAt = note.updatedAt || now - index
    notes.push({
      id: legacyId(note.id, 'note'),
      user_id: ownerId,
      created_at: updatedAt,
      updated_at: updatedAt,
      deleted_at: null,
      base_updated_at: null,
      dirty: 1,
      title: note.title || '',
      church: note.church || '',
      preacher: note.preacher || '',
      note_date: note.date || isoDate(new Date(updatedAt)),
      category: CATEGORY_TO_KEY[(note.category as Category) || 'Sermon'] || 'sermon',
      scriptures: note.scriptures || '',
      body: note.body || '',
      plain_text: note.plain || htmlToPlainText(note.body || ''),
      pinned: note.pinned ? 1 : 0,
      mode: 'text',
      meta: {},
      trashed_at: note.trashedAt ?? null,
    })
  })
  ;(preview.verses || []).forEach((verse, index) => {
    const savedAt = verse.savedAt || now - index
    const parsed = parseReferences(verse.ref || '')[0]
    verses.push({
      id: legacyId(verse.id, 'verse'),
      user_id: ownerId,
      created_at: savedAt,
      updated_at: savedAt,
      deleted_at: null,
      base_updated_at: null,
      dirty: 1,
      ref: verse.ref || '',
      text: verse.text || '',
      translation: verse.translation || 'KJV',
      book: parsed?.book ?? '',
      chapter: parsed?.chapter ?? 0,
      verse_start: parsed?.verse ?? null,
      verse_end: parsed?.verseEnd ?? null,
    })
  })
  ;(preview.highlights || []).forEach((highlight, index) => {
    const ts = now - index
    const color = legacyHighlightColor(highlight.color) || 'gold'
    highlights.push({
      id: legacyId(highlight.id, 'highlight'),
      user_id: ownerId,
      created_at: ts,
      updated_at: ts,
      deleted_at: null,
      base_updated_at: null,
      dirty: 1,
      translation: highlight.translation || 'KJV',
      book: highlight.book || '',
      chapter: highlight.chapter || 0,
      verse: highlight.verse || 0,
      color,
      note: highlight.note || '',
    })
  })
  ;(preview.prayers || []).forEach((prayer, index) => {
    const createdAt = prayer.date ? toMs(prayer.date, now - index) : now - index
    prayers.push({
      id: legacyId(prayer.id, 'prayer'),
      user_id: ownerId,
      created_at: createdAt,
      updated_at: createdAt,
      deleted_at: null,
      base_updated_at: null,
      dirty: 1,
      topic: prayer.topic || '',
      category: prayer.category || 'Personal',
      status: prayer.status || 'ongoing',
      answered_at: prayer.answeredAt ?? null,
      scripture_refs: [],
      reflections: '',
      trashed_at: null,
    })
  })
  ;(preview.plans || []).forEach((plan, index) => {
    const planDays = (plan.days || []).map((day) => ({ title: day.title, ref: day.ref }))
    plans.push({
      id: legacyId(plan.id, 'plan'),
      user_id: ownerId,
      created_at: now - index,
      updated_at: now - index,
      deleted_at: null,
      base_updated_at: null,
      dirty: 1,
      type: 'reading',
      scope: 'preview',
      days: planDays.length,
      start: isoDate(new Date(now)),
      done: Array.isArray(plan.done) ? plan.done : [],
      title: plan.title || 'Reading plan',
      description: plan.description || '',
      plan_days: planDays,
    })
  })
  return { notes, attachments: [], verses, prayers, tasks: [], highlights, plans, activity: [], skipped: 0 }
}

async function putConverted(
  db: FaithNoteDB,
  converted: ConvertedData,
  report: MigrationReport,
  enqueue: boolean,
): Promise<void> {
  const tables = [
    db.notes,
    db.note_attachments,
    db.verses,
    db.prayers,
    db.tasks,
    db.highlights,
    db.plans,
    db.activity,
    db.outbox,
  ]
  await db.transaction('rw', tables, async () => {
    const rows: [typeof SYNCED_TABLES[number], { id: string; updated_at: number }[], keyof MigrationReport][] = [
      ['notes', converted.notes, 'notes'],
      ['verses', converted.verses, 'verses'],
      ['prayers', converted.prayers, 'prayers'],
      ['tasks', converted.tasks, 'tasks'],
      ['highlights', converted.highlights, 'highlights'],
      ['plans', converted.plans, 'plans'],
      ['activity', converted.activity, 'activity'],
    ]
    for (const [tableName, list, counter] of rows) {
      const table = (db as unknown as Record<string, { put(row: unknown): Promise<string> }>)[tableName]
      for (const row of list) {
        await table.put(row)
        if (enqueue) {
          await enqueueOutbox(db, tableName, row.id, 'upsert', row.updated_at, row.updated_at)
        }
        ;(report[counter] as number) += 1
      }
    }
    for (const attachment of converted.attachments) {
      await db.note_attachments.put(attachment)
      report.attachments += 1
    }
  })
}

function emptyReport(): MigrationReport {
  return { notes: 0, verses: 0, prayers: 0, tasks: 0, highlights: 0, plans: 0, activity: 0, attachments: 0, skipped: 0 }
}

/**
 * One-time migration of data stored by the old app (`fn`, `fnbible`, `fn*` settings)
 * and/or the Phase 1 preview store. Idempotent: guarded by `fn_migrated_v1`; every old
 * key and the old IndexedDB database are left untouched.
 */
export async function migrateLegacyLocal(options: {
  db?: FaithNoteDB
  storage?: StorageLike
  now?: number
  force?: boolean
  readBlobs?: () => Promise<Map<string, Blob>>
} = {}): Promise<{ ran: boolean; report: MigrationReport; sources: string[] }> {
  const db = options.db ?? defaultDb
  const storage = options.storage ?? (typeof localStorage !== 'undefined' ? localStorage : null)
  const report = emptyReport()
  const sources: string[] = []
  if (!storage) return { ran: false, report, sources }
  if (!options.force && storage.getItem(MIGRATION_FLAG) === '1') {
    return { ran: false, report, sources }
  }
  const now = options.now ?? Date.now()
  const legacyRaw = storage.getItem('fn')
  const previewRaw = storage.getItem('faithnote-preview-v1')
  if (!legacyRaw && !previewRaw) {
    storage.setItem(MIGRATION_FLAG, '1')
    return { ran: false, report, sources }
  }

  const ownerId =
    storage.getItem('fnu') && storage.getItem('fnu') !== '' ? String(storage.getItem('fnu')) : GUEST_USER_ID

  if (legacyRaw) {
    const fn = readJson<LegacyDataset>(storage, 'fn')
    if (fn && typeof fn === 'object') {
      let blobs = new Map<string, Blob>()
      try {
        blobs = await (options.readBlobs ? options.readBlobs() : readLegacyAttachmentBlobs())
      } catch {
        blobs = new Map()
      }
      const parsed = JSON.parse(legacyRaw) as LegacyDataset
      // Conversion only needs the dataset; settings are read separately below.
      const converted = convertLegacyDataset(parsed, { ownerId, now, attachmentBlobs: blobs })
      await putConverted(db, converted, report, true)
      sources.push('legacy')
    }
  } else if (previewRaw) {
    const preview = readJson<PreviewState>(storage, 'faithnote-preview-v1')
    if (preview?.state) {
      const converted = convertPreviewState(preview.state, GUEST_USER_ID, now)
      await putConverted(db, converted, report, true)
      sources.push('preview')
      if (preview.state.theme === 'dark' || preview.state.theme === 'light') {
        await db.settings.put({ key: 'theme', value: preview.state.theme })
      }
      if (preview.state.bible) {
        const b = preview.state.bible
        await db.settings.put({
          key: 'bible_position',
          value: {
            translation: b.translation === 'WEB' ? 'WEB' : 'KJV',
            book: b.book || 'Proverbs',
            chapter: b.chapter || 4,
          },
        })
      }
      if (preview.state.profile?.name) {
        const existing = await db.settings.get('profile_name')
        if (!existing) await db.settings.put({ key: 'profile_name', value: preview.state.profile.name })
      }
    }
  }

  if (legacyRaw) {
    // Carry over old settings; raw legacy keys stay where they are.
    const legacySettings = readLegacySettings(storage)
    for (const [key, value] of Object.entries(legacySettings)) {
      const existing = await db.settings.get(key)
      if (!existing) await db.settings.put({ key, value })
    }
  }

  storage.setItem(MIGRATION_FLAG, '1')
  return { ran: true, report, sources }
}

export function readLegacySettings(storage: StorageLike): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const theme = storage.getItem('fnt')
  if (theme === 'dark' || theme === 'light') out.theme = theme
  const name = storage.getItem('fnn')
  if (name) out.profile_name = name
  const bible = readJson<{ b?: number; c?: number; t?: string }>(storage, 'fnr')
  if (bible) {
    const book = typeof bible.b === 'number' ? BOOKS[bible.b]?.name : undefined
    out.bible_position = {
      translation: bible.t === 'WEB' ? 'WEB' : 'KJV',
      book: book || 'Proverbs',
      chapter: bible.c || 4,
    }
  }
  const reminder = readJson<unknown>(storage, 'fnrem')
  if (reminder) out.reminder = reminder
  const song = storage.getItem('fnsong')
  if (song) out.alarm_song_name = song
  const pin = storage.getItem('fnpin')
  const pinSalt = storage.getItem('fnps')
  if (pin) out.legacy_pin_hash = pin
  if (pinSalt) out.legacy_pin_salt = pinSalt
  const downloads = ['KJV', 'WEB', 'BSB', 'ASV', 'YLT'].filter((t) => storage.getItem(`fndl${t}`))
  if (downloads.length) out.legacy_downloaded_translations = downloads
  return out
}

/**
 * Import a user-selected backup file. Accepts the old app's export format
 * `{ exported, data: { notes, verses, prayers, tasks, marks } }` as well as a raw `fn` blob.
 */
export async function importLegacyFile(
  db: FaithNoteDB,
  json: unknown,
  options: { ownerId?: string; attachmentBlobs?: Map<string, Blob>; now?: number } = {},
): Promise<MigrationReport> {
  if (!json || typeof json !== 'object') throw new Error('This file is not a Faith Note backup.')
  const record = json as Record<string, unknown>
  const dataset = (record.data && typeof record.data === 'object' ? record.data : record) as LegacyDataset
  if (!Array.isArray(dataset.notes) && !Array.isArray(dataset.marks) && !Array.isArray(dataset.verses)) {
    throw new Error('No notes, verses or other data were found in this backup.')
  }
  return importLegacyDataset({
    db,
    dataset,
    ownerId: options.ownerId ?? GUEST_USER_ID,
    attachmentBlobs: options.attachmentBlobs,
    now: options.now,
    overwrite: true,
  })
}

export { freshSyncFields }
