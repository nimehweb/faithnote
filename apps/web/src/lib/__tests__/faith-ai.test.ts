import { describe, expect, it } from 'vitest'
import { AiError, type AskResult } from '../ai'
import {
  ASK_MODE_LIST,
  MODE_META,
  askAnswerToNote,
  buildSessionExport,
  clockText,
  extractRef,
  faithAiErrorMessage,
  groupSessionSuggestions,
  suggestionAskInput,
  suggestionHtml,
  type SessionSuggestion,
} from '../faith-ai'
import type { AiSuggestionRow } from '../db/types'

function row(over: Partial<AiSuggestionRow>): AiSuggestionRow {
  return {
    id: 'r1',
    user_id: 'u1',
    created_at: 1,
    updated_at: 1,
    deleted_at: null,
    base_updated_at: null,
    dirty: 0,
    note_id: 'n1',
    kind: 'point',
    title: '',
    text: 'text',
    refs: [],
    source: 'said',
    status: 'new',
    ...over,
  }
}

const suggestion: SessionSuggestion = {
  id: 's1',
  kind: 'teaching',
  title: 'Attention shapes life',
  content: 'What you give attention to shapes you.',
  source: 'said',
  scripture: null,
  status: 'new',
}

describe('modes', () => {
  it('has metadata for every ask mode', () => {
    for (const m of ASK_MODE_LIST) {
      expect(MODE_META[m].label).toBeTruthy()
      expect(MODE_META[m].chip).toBeTruthy()
      expect(MODE_META[m].placeholder).toBeTruthy()
    }
  })
})

describe('extractRef', () => {
  it('finds a reference inside a question', () => {
    expect(extractRef('Explain Proverbs 4:20-22')).toBe('Proverbs 4:20-22')
    expect(extractRef('What is related to Proverbs 4:20?')).toBe('Proverbs 4:20')
    expect(extractRef('Tell me about John 3:16 please')).toBe('John 3:16')
    expect(extractRef('Psalm 23')).toBe('Psalms 23')
  })

  it('returns null when there is no reference', () => {
    expect(extractRef('Why did Moses plead with God for Israel?')).toBeNull()
    expect(extractRef('')).toBeNull()
  })
})

describe('suggestionAskInput', () => {
  it('joins title and content and caps the length', () => {
    expect(suggestionAskInput({ title: 'T', content: 'C' })).toBe('T: C')
    expect(suggestionAskInput({ title: '', content: 'C' })).toBe('C')
    expect(suggestionAskInput({ title: 'T', content: 'x'.repeat(2000) }).length).toBe(1200)
  })
})

describe('suggestionHtml', () => {
  it('builds a heading for teachings and a blockquote for verified scripture', () => {
    expect(suggestionHtml(suggestion)).toBe('<h2>Attention shapes life</h2><p>What you give attention to shapes you.</p>')
    const scripture = suggestionHtml({
      ...suggestion,
      kind: 'scripture',
      title: 'Proverbs 4:20-22',
      content: 'A call to listen.',
      scripture: { ref: 'Proverbs 4:20-22', text: 'My son, attend to my words', translation: 'KJV', verified: true },
    })
    expect(scripture).toBe('<blockquote>My son, attend to my words — Proverbs 4:20-22 (KJV)</blockquote>')
  })

  it('does not quote unverified scripture and still escapes HTML', () => {
    const html = suggestionHtml({
      ...suggestion,
      kind: 'scripture',
      title: 'Hezekiah 4:1',
      content: 'Not a real book <script>',
      scripture: { ref: 'Hezekiah 4:1', text: null, translation: 'KJV', verified: false },
    })
    expect(html).toBe('<blockquote>Hezekiah 4:1 — Not a real book &lt;script&gt;</blockquote>')
  })

  it('covers prayer, action, question, definition and topic', () => {
    expect(suggestionHtml({ ...suggestion, kind: 'prayer' })).toContain('<h2>Prayer point</h2>')
    expect(suggestionHtml({ ...suggestion, kind: 'action' })).toContain('<h2>Action point</h2>')
    expect(suggestionHtml({ ...suggestion, kind: 'question' })).toContain('<h2>Meditation</h2>')
    expect(suggestionHtml({ ...suggestion, kind: 'definition' })).toContain('<strong>Attention shapes life</strong>')
    expect(suggestionHtml({ ...suggestion, kind: 'topic' })).toContain('<h2>Topic to study</h2>')
  })
})

describe('groupSessionSuggestions', () => {
  it('hides rejected rows and maps DB kinds into tab groups', () => {
    const groups = groupSessionSuggestions([
      row({ id: 'a', kind: 'teaching', title: 'Main', text: 'T' }),
      row({ id: 'b', kind: 'reference', title: '', text: 'S', refs: [{ ref: 'Proverbs 4:20-22', verified: true, text: 'My son', translation: 'KJV' }] }),
      row({ id: 'c', kind: 'prayer', text: 'P' }),
      row({ id: 'd', kind: 'action', text: 'A' }),
      row({ id: 'e', kind: 'question', text: 'Q' }),
      row({ id: 'f', kind: 'topic', text: 'Tp' }),
      row({ id: 'g', kind: 'prayer', text: 'Rejected', status: 'rejected' }),
    ])
    expect(groups.teachings.map((s) => s.title)).toEqual(['Main'])
    expect(groups.scriptures[0]).toMatchObject({ kind: 'scripture', title: 'Scripture', content: 'S' })
    expect(groups.scriptures[0].scripture).toEqual({ ref: 'Proverbs 4:20-22', text: 'My son', translation: 'KJV', verified: true })
    expect(groups.prayers).toHaveLength(1)
    expect(groups.actions).toHaveLength(1)
    expect(groups.questions).toHaveLength(1)
    expect(groups.topics).toHaveLength(1)
    expect(groups.total).toBe(6)
  })
})

describe('buildSessionExport', () => {
  it('includes summary, notes, transcript and grouped suggestions with timestamps', () => {
    const text = buildSessionExport({
      title: 'Sunday service',
      date: '2026-12-27',
      church: 'Grace Chapel',
      preacher: 'Pastor A',
      plain: 'My own note.',
      sermon: { ...row({}), id: 's', note_id: 'n', title: '', audio_path: '', duration_s: 600, recorded_at: null, keep_audio: 0, transcript_status: 'done', summary: 'A summary.' },
      transcript: { ...row({}), id: 't', sermon_id: 's', segments: [{ start_ms: 0, end_ms: 15000, text: 'First words' }, { start_ms: 65000, end_ms: 80000, text: 'Later words' }], full_text: 'First words Later words' },
      suggestions: [
        row({ id: 'a', kind: 'teaching', title: 'Main', text: 'Teaching text' }),
        row({ id: 'b', kind: 'reference', text: 'Scripture text', refs: [{ ref: 'Proverbs 4:20-22', verified: true, text: 'My son', translation: 'KJV' }] }),
        row({ id: 'c', kind: 'prayer', text: 'Prayer text' }),
        row({ id: 'd', kind: 'prayer', text: 'Rejected text', status: 'rejected' }),
      ],
    })
    expect(text).toContain('Sunday service')
    expect(text).toContain('2026-12-27 · Grace Chapel · Pastor A')
    expect(text).toContain('SUMMARY\nA summary.')
    expect(text).toContain('MY NOTES\nMy own note.')
    expect(text).toContain('[0:00] First words')
    expect(text).toContain('[1:05] Later words')
    expect(text).toContain('MAIN TEACHINGS\n- Teaching text')
    expect(text).toContain('SCRIPTURES\n- Scripture text\n  Proverbs 4:20-22 — My son')
    expect(text).toContain('PRAYER POINTS\n- Prayer text')
    expect(text).not.toContain('Rejected text')
    expect(text).not.toContain('ACTION POINTS')
  })
})

describe('askAnswerToNote', () => {
  const result: AskResult = {
    mode: 'explain',
    answer: 'First paragraph.\n\nSecond paragraph.',
    scriptures: [
      { ref: 'Proverbs 4:20-22', quote: '20 My son, attend to my words', why: 'The passage.', verified: true, translation: 'KJV' },
      { ref: 'Hezekiah 4:1', quote: null, why: 'Hallucinated.', verified: false, translation: 'KJV' },
    ],
    context: 'Wisdom teaching.',
    application: 'Read slowly.',
    meditation_questions: ['What has my attention?'],
    prayer_points: ['Lord, help me listen.'],
    follow_up: ['Read Proverbs 5.'],
    usage: { feature: 'ask', used: 1, limit: 60, remaining: 59, reset_at: '2026-12-28T00:00:00+00:00' },
  }

  it('turns an answer into a titled note with sections and escaped text', () => {
    const note = askAnswerToNote(result, { question: 'Explain Proverbs 4:20-22', modeLabel: 'Explain a passage' })
    expect(note.title).toBe('Faith AI — Explain Proverbs 4:20-22')
    expect(note.html).toContain('<p>First paragraph.</p><p>Second paragraph.</p>')
    expect(note.html).toContain('<blockquote>20 My son, attend to my words — Proverbs 4:20-22 (KJV)</blockquote>')
    expect(note.html).toContain('<h2>Context</h2><p>Wisdom teaching.</p>')
    expect(note.html).toContain('<h2>Application</h2><p>Read slowly.</p>')
    expect(note.html).toContain('<li>What has my attention?</li>')
    expect(note.html).toContain('<li>Lord, help me listen.</li>')
    expect(note.html).toContain('<li>Read Proverbs 5.</li>')
    expect(note.html).toContain('Hezekiah 4:1')
    expect(note.html).not.toContain('20 My son, attend to my words — Hezekiah')
    expect(note.plain).toContain('SCRIPTURES')
    expect(note.plain).toContain('Proverbs 4:20-22 (KJV): 20 My son, attend to my words')
    expect(note.plain).toContain('FOR MEDITATION\n- What has my attention?')

    const short = askAnswerToNote(result, { question: 'x'.repeat(80), modeLabel: 'Explain a passage' })
    expect(short.title.length).toBeLessThan(80)
    expect(short.title.endsWith('…')).toBe(true)
  })
})

describe('small helpers', () => {
  it('formats clock text', () => {
    expect(clockText(0)).toBe('0:00')
    expect(clockText(65)).toBe('1:05')
    expect(clockText(3599)).toBe('59:59')
    expect(clockText(-3)).toBe('0:00')
  })

  it('returns friendly error messages', () => {
    expect(faithAiErrorMessage(new AiError('quota_exceeded', 'Limit reached.'))).toBe('Limit reached.')
    expect(faithAiErrorMessage(new Error('boom'))).toMatch(/could not answer/i)
  })
})
