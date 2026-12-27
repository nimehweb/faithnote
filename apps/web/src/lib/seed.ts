import versesOfDay from './verses-of-day.json'
import { daysAgo } from './dates'
import type { Highlight, Note, Plan, Prayer, SavedVerse } from './types'

export interface VerseOfDay {
  ref: string
  text: string
  translation: string
}

export function verseOfDay(): VerseOfDay {
  const list = versesOfDay as VerseOfDay[]
  const now = new Date()
  const dayNumber = Math.floor(
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000) % list.length,
  )
  return list[dayNumber] ?? list[0]
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function stripHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
}

export function seedNotes(): Note[] {
  return [
    {
      id: 'seed-attention',
      title: 'Paying attention to the Word',
      church: 'Grace Chapel',
      preacher: 'Pastor Adebayo',
      date: daysAgo(2),
      category: 'Sermon',
      scriptures: 'Proverbs 4:20-22; Hebrews 2:1',
      pinned: true,
      updatedAt: Date.now() - 2 * 3600000,
      plain:
        'What you continually give your attention to shapes what you understand and how you act. Attention is not passive — it is something we direct. Attention begins with inclination — leaning in, not drifting. Distraction is rarely loud; it is usually small and constant. The Word kept close becomes life and health.',
      body: `<p>Pastor opened with Proverbs 4:20–22 and stayed there for most of the message: <em>“My son, attend to my words; incline thine ear unto my sayings.”</em></p><h2>Main teaching</h2><p>What you continually give your attention to shapes what you understand and how you act. Attention is not passive — it is something we direct.</p><blockquote>Pay attention to the Word of God. What you continually give your attention to influences your understanding and actions.</blockquote><h2>Points to remember</h2><ul><li>Attention begins with inclination — leaning in, not drifting.</li><li>Distraction is rarely loud; it is usually small and constant.</li><li>The Word kept close becomes life and health (v. 22).</li></ul><h2>Action</h2><ul data-type="taskList"><li data-checked="false"><label><input type="checkbox"><span></span></label><div><p>Set aside 20 minutes tomorrow morning for Scripture before opening my phone.</p></div></li><li data-checked="false"><label><input type="checkbox"><span></span></label><div><p>Write down the three things that pull my attention most.</p></div></li></ul>`,
    },
    {
      id: 'seed-psalm23',
      title: 'Psalm 23 — quiet confidence',
      church: '',
      preacher: '',
      date: daysAgo(5),
      category: 'Bible Study',
      scriptures: 'Psalms 23:1-6',
      pinned: false,
      updatedAt: Date.now() - 5 * 86400000,
      plain:
        'Read slowly this morning, with the phone face down. “I shall not want” is not a promise of everything I want — it is the quiet confidence that the shepherd knows what I need. He makes me lie down — rest is part of His leading. He restores my soul.',
      body: `<p>Read slowly this morning, with the phone face down.</p><blockquote>The LORD is my shepherd; I shall not want.</blockquote><p>“I shall not want” is not a promise of everything I want — it is the quiet confidence that the shepherd knows what I need.</p><h2>What stood out</h2><ul><li>He makes me lie down — rest is part of His leading.</li><li>He restores my soul — the Shepherd attends to the inner life, not only the path.</li><li>The table is set in the presence of enemies, not after they leave.</li></ul>`,
    },
    {
      id: 'seed-prayer-walk',
      title: 'Prayer walk: gratitude',
      church: '',
      preacher: '',
      date: daysAgo(9),
      category: 'Meditation',
      scriptures: '1 Thessalonians 5:16-18',
      pinned: false,
      updatedAt: Date.now() - 9 * 86400000,
      plain:
        'Walked around the compound three times and named things I am thankful for out loud. Thankful for health this week, for the quiet at work, for Mum sounding stronger on the phone.',
      body: `<p>Walked around the compound three times and named things I am thankful for out loud.</p><ul><li>Health this week — no headaches.</li><li>Quiet at work, enough time to finish the report.</li><li>Mum sounding stronger on the phone.</li></ul><p>Gratitude made the evening feel lighter. I want to keep this as a Friday habit.</p>`,
    },
    {
      id: 'seed-grace',
      title: 'The grace that teaches',
      church: 'Grace Chapel',
      preacher: 'Pastor Adebayo',
      date: daysAgo(16),
      category: 'Teaching',
      scriptures: 'Titus 2:11-12',
      pinned: false,
      updatedAt: Date.now() - 16 * 86400000,
      plain:
        'Grace is not only forgiveness; it is a teacher. It trains us to say no to ungodliness and yes to self-control, in the ordinary places of life.',
      body: `<p>Grace is not only forgiveness; it is a teacher.</p><blockquote>For the grace of God that bringeth salvation hath appeared to all men, teaching us that, denying ungodliness and worldly lusts, we should live soberly, righteously, and godly, in this present world.</blockquote><h2>Where it lands</h2><p>It trains us in the ordinary places — what I watch, how I speak at work, how I spend Saturday.</p>`,
    },
  ]
}

export function seedVerses(): SavedVerse[] {
  return [
    {
      id: 'seed-verse-1',
      ref: 'Psalms 23:1',
      text: 'The LORD is my shepherd; I shall not want.',
      translation: 'KJV',
      savedAt: Date.now() - 5 * 86400000,
    },
    {
      id: 'seed-verse-2',
      ref: 'Proverbs 4:20',
      text: 'My son, attend to my words; incline thine ear unto my sayings.',
      translation: 'KJV',
      savedAt: Date.now() - 2 * 86400000,
    },
  ]
}

export function seedHighlights(): Highlight[] {
  return [
    {
      id: 'KJV:Proverbs:4:20',
      translation: 'KJV',
      book: 'Proverbs',
      chapter: 4,
      verse: 20,
      color: 'gold',
      note: 'Attention begins with inclination — leaning in.',
    },
  ]
}

export function seedPrayers(): Prayer[] {
  return [
    {
      id: 'seed-prayer-1',
      topic: 'Wisdom for the final-year project',
      category: 'Academics',
      status: 'ongoing',
      date: daysAgo(1),
    },
    {
      id: 'seed-prayer-2',
      topic: 'Healing for Mum’s knee pain',
      category: 'Family',
      status: 'ongoing',
      date: daysAgo(4),
    },
    {
      id: 'seed-prayer-3',
      topic: 'Thanksgiving for the new role',
      category: 'Thanksgiving',
      status: 'answered',
      date: daysAgo(12),
      answeredAt: Date.now() - 2 * 86400000,
    },
    {
      id: 'seed-prayer-4',
      topic: 'Consistency in personal devotion',
      category: 'Spiritual growth',
      status: 'ongoing',
      date: daysAgo(2),
    },
  ]
}

export function seedPlans(): Plan[] {
  const romansRefs = [
    'Romans 1',
    'Romans 2',
    'Romans 3',
    'Romans 4',
    'Romans 5',
    'Romans 6',
    'Romans 7',
    'Romans 8',
    'Romans 9',
    'Romans 10',
    'Romans 11',
    'Romans 12',
    'Romans 13',
    'Romans 14',
    'Romans 15',
    'Romans 16',
  ]
  const faithRefs = [
    'Hebrews 11:1-6',
    'Mark 11:22-24',
    'James 2:14-17',
    'Romans 4:18-21',
    'Matthew 14:28-31',
    'Hebrews 11:7-12',
    'Hebrews 12:1-2',
  ]
  return [
    {
      id: 'plan-romans',
      title: 'Romans in 16 days',
      description: 'One chapter a day through Paul’s letter to the church in Rome.',
      days: romansRefs.map((ref, i) => ({ title: `Day ${i + 1}`, ref })),
      done: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    },
    {
      id: 'plan-faith',
      title: 'Faith — 7 days',
      description: 'Trust God’s word and walk by faith, one passage a day.',
      days: faithRefs.map((ref, i) => ({ title: `Day ${i + 1}`, ref })),
      done: [0, 1, 2],
    },
  ]
}
