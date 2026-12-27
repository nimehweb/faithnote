/**
 * Realistic legacy fixtures mirroring the shapes written by the original Faith Note app
 * (localStorage `fn`, IndexedDB `fnbible`, and the old export file).
 */

export const LEGACY_NOTE_1_BODY =
  '<!--r2{"ff":"Literata","fs":18,"att":[{"id":"att1","name":"outline.png","type":"image/png","size":12}]}-->' +
  '<h2>Main teaching</h2>' +
  '<p>Grace <b>teaches</b> us to say <i>no</i> to ungodliness.</p>' +
  '<div class="ck"><span class="cb"></span> Read Titus 2 slowly</div>' +
  '<div class="ck done"><span class="cb"></span> Pray for the week</div>' +
  '<table><thead><tr><th>Point</th><th>Reference</th></tr></thead>' +
  '<tbody><tr><td>Grace</td><td>Titus 2:11</td></tr><tr><td>Hope</td><td>Titus 2:13</td></tr></tbody></table>' +
  '<p>Final <a href="https://example.org/notes" onclick="evil()">link</a> and <a href="javascript:alert(1)">bad</a> link.</p>'

export const LEGACY_NOTES = [
  {
    id: 'legacy-note-1',
    title: 'The grace that teaches',
    church: 'Grace Chapel',
    preacher: 'Pastor Adebayo',
    date: '2026-01-04',
    type: 'Sunday Service',
    scr: 'Titus 2:11-12',
    mode: 'text',
    body: LEGACY_NOTE_1_BODY,
    pin: true,
    created_at: 1767571200000,
    updated_at: 1767578400000,
  },
  {
    id: 'legacy-note-2',
    title: 'Psalm 23 study',
    church: '',
    preacher: '',
    date: '2026-01-06',
    type: 'Bible Study',
    scr: 'Psalms 23:1-6',
    mode: 'text',
    body: '<!--r--><p>Read slowly. <em>He restores my soul.</em></p><ul><li>Rest</li><li>Guidance</li></ul>',
    tr: 1767800000000,
    created_at: 1767657600000,
    updated_at: 1767657600000,
  },
  {
    id: 'legacy-note-3',
    title: 'Morning watch',
    church: '',
    preacher: '',
    date: '2026-01-07',
    type: 'Meditation',
    scr: '',
    mode: 'text',
    body: 'Line one\nLine two with <angle> & "quotes"',
    created_at: 1767744000000,
    updated_at: 1767744000000,
  },
  {
    id: 'legacy-note-4',
    title: 'Ideas for the youth class',
    church: 'Grace Chapel',
    preacher: '',
    date: '2026-01-08',
    type: 'Plain note',
    scr: '',
    mode: 'lines',
    body: 'Idea one\nIdea two',
    created_at: 1767830400000,
    updated_at: 1767830400000,
  },
  {
    id: 'legacy-note-5',
    title: 'Workers retreat notes',
    church: 'Grace Chapel',
    preacher: 'Pastor Adebayo',
    date: '2025-12-20',
    type: 'Special Programme',
    scr: 'Colossians 3:23',
    mode: 'text',
    body: '<p>Served with joy.</p>',
    tr: 1766400000000,
    created_at: 1766100000000,
    updated_at: 1766100000000,
  },
  {
    id: 'legacy-note-6',
    title: 'Old draft (deleted)',
    church: '',
    preacher: '',
    date: '2025-11-01',
    type: 'Teaching',
    scr: '',
    mode: 'text',
    body: '<!--r--><p>Removed on another device</p>',
    deleted: true,
    created_at: 1761955200000,
    updated_at: 1762000000000,
  },
]

export const LEGACY_DATASET = {
  notes: LEGACY_NOTES,
  verses: [
    { id: 'v1', ref: 'Psalms 23:1', text: 'The LORD is my shepherd; I shall not want.', translation: 'KJV', created_at: 1767657600000 },
    { id: 'v2', ref: 'Titus 2:11', text: 'For the grace of God that bringeth salvation hath appeared to all men,', translation: 'KJV', created_at: 1767571200000 },
  ],
  prayers: [
    { id: 'pr1', topic: 'Wisdom for the project', cat: 'Academics', status: 'ongoing' as const, date: '2026-01-05', created_at: 1767571200000 },
    {
      id: 'pr2',
      topic: 'Healing for Mum',
      cat: 'Family',
      status: 'answered' as const,
      date: '2025-12-28',
      answered: true,
      answeredAt: 1767200000000,
      updated_at: 1767200000000,
    },
    {
      id: 'pr3',
      topic: 'Old prayer',
      cat: 'Personal',
      status: 'ongoing' as const,
      deleted: true,
      date: '2025-10-01',
      created_at: 1759276800000,
      updated_at: 1759300000000,
    },
  ],
  tasks: [
    { id: 't1', title: 'Read Psalm 23 slowly', done: false, due: '2026-01-10T08:00', mins: 10, created_at: 1767657600000 },
    { id: 't2', title: 'Call Mum', done: true, due: '', mins: 0, created_at: 1767571200000, updated_at: 1767600000000 },
  ],
  marks: [
    { id: 'b18.23.1', color: 'y', note: 'Quiet confidence', created_at: 1767657600000, updated_at: 1767660000000 },
    { id: 'b42.3.16', color: 'g', note: '', created_at: 1767571200000, updated_at: 1767571200000 },
    { id: 'b19.4.20', color: 'b', note: 'Attention', created_at: 1767400000000, updated_at: 1767400000000 },
    { id: 'b19.4.21', color: 'p', note: '', created_at: 1767300000000, updated_at: 1767300000000 },
    { id: 'd2026-01-15', color: '', note: '5', created_at: 1768435200000, updated_at: 1768435200000 },
    {
      id: 'p-topic-faith',
      ref: 'plan',
      color: '',
      note: JSON.stringify({ t: 'topic', k: 'faith', start: '2026-01-01', done: [0, 1] }),
      created_at: 1767225600000,
      updated_at: 1767400000000,
    },
    {
      id: 'p-read-proverbs',
      ref: 'plan',
      color: '',
      note: JSON.stringify({ t: 'read', scope: '19', days: 16, start: '2026-01-02', done: [0, 1] }),
      created_at: 1767312000000,
      updated_at: 1767312000000,
    },
  ],
}

/** The old app's `exportData()` file format. */
export const LEGACY_EXPORT_FILE = {
  exported: '2026-01-20T09:00:00.000Z',
  data: LEGACY_DATASET,
}

export const PREVIEW_PERSIST = {
  state: {
    theme: 'light',
    profile: { name: 'Ada', email: '', guest: true },
    bible: { translation: 'WEB', book: 'John', chapter: 3 },
    notes: [
      {
        id: 'preview-note-1',
        title: 'Paying attention',
        church: 'Grace Chapel',
        preacher: 'Pastor Adebayo',
        date: '2026-01-10',
        category: 'Sermon',
        scriptures: 'Proverbs 4:20-22',
        body: '<p>Attention is directed.</p><ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>Read slowly</p></div></li></ul>',
        plain: 'Attention is directed. Read slowly',
        pinned: true,
        updatedAt: 1768000000000,
        trashedAt: null,
      },
      {
        id: 'preview-note-2',
        title: 'Trashed preview note',
        church: '',
        preacher: '',
        date: '2026-01-01',
        category: 'General',
        scriptures: '',
        body: '<p>Old</p>',
        plain: 'Old',
        pinned: false,
        updatedAt: 1767200000000,
        trashedAt: 1767300000000,
      },
    ],
    verses: [
      { id: 'pv1', ref: 'Proverbs 4:20', text: 'My son, attend to my words;', translation: 'KJV', savedAt: 1767900000000 },
    ],
    highlights: [
      { id: 'KJV:Proverbs:4:20', translation: 'KJV', book: 'Proverbs', chapter: 4, verse: 20, color: 'gold', note: 'Lean in' },
    ],
    prayers: [
      { id: 'pp1', topic: 'Grace to focus', category: 'Spiritual growth', status: 'ongoing', date: '2026-01-09' },
    ],
    plans: [
      {
        id: 'plan-preview-romans',
        title: 'Romans in 3 days',
        description: 'A short walk through Romans.',
        days: [
          { title: 'Day 1', ref: 'Romans 1' },
          { title: 'Day 2', ref: 'Romans 2' },
          { title: 'Day 3', ref: 'Romans 3' },
        ],
        done: [0],
      },
    ],
  },
  version: 0,
}

export function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial))
  return {
    map,
    getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null
    },
    setItem(key: string, value: string) {
      map.set(key, String(value))
    },
    removeItem(key: string) {
      map.delete(key)
    },
  }
}
