import { parseReferences } from './books'
import {
  AiError,
  type AskMode,
  type AskResult,
  type SuggestionKind,
  type SuggestionSource,
} from './ai'
import type { AiSuggestionRow, SermonRow, TranscriptRow } from './db/types'

/**
 * Helpers shared by the Faith AI screen, Smart Notes suggestion cards and the sermon note
 * tabs: mode labels, Bible reference detection, suggestion grouping, HTML building and the
 * plain-text export.
 */

export const ASK_MODE_LIST: AskMode[] = [
  'explain',
  'related',
  'topic',
  'sermon_point',
  'meditation',
  'prayer',
  'action',
  'continue',
]

export const MODE_META: Record<
  AskMode,
  { label: string; chip: string; placeholder: string; description: string }
> = {
  explain: {
    label: 'Explain a passage',
    chip: 'Explain',
    placeholder: 'e.g. Explain Proverbs 4:20-22',
    description: 'Meaning, context and application',
  },
  related: {
    label: 'Related Scriptures',
    chip: 'Related',
    placeholder: 'e.g. What is related to Proverbs 4:20?',
    description: 'Passages that speak to the same theme',
  },
  topic: {
    label: 'Study a topic',
    chip: 'Topic',
    placeholder: 'e.g. Why did Moses plead with God for Israel?',
    description: 'Trace a question through the Bible',
  },
  sermon_point: {
    label: 'From a sermon note',
    chip: 'From a note',
    placeholder: 'Paste a line from your note or something you heard…',
    description: 'Explain a point you heard or wrote',
  },
  meditation: {
    label: 'Meditation questions',
    chip: 'Meditation',
    placeholder: 'e.g. Meditation questions from Proverbs 4:20-22',
    description: 'Questions to sit with from a passage',
  },
  prayer: {
    label: 'Prayer points',
    chip: 'Prayer',
    placeholder: 'e.g. Turn Proverbs 4:20-22 into prayer',
    description: 'Turn a passage into prayer',
  },
  action: {
    label: 'Action points',
    chip: 'Action',
    placeholder: 'e.g. Practical steps from Proverbs 4:20-22',
    description: 'Put a teaching into practice',
  },
  continue: {
    label: 'Continue studying',
    chip: 'Continue',
    placeholder: 'e.g. Where should I read next after Proverbs 4?',
    description: 'Next passages and topics',
  },
}

export const KIND_LABEL: Record<SuggestionKind, string> = {
  teaching: 'Main teaching',
  point: 'Key point',
  scripture: 'Scripture',
  definition: 'Explanation',
  prayer: 'Prayer point',
  action: 'Action point',
  question: 'Meditation question',
  topic: 'Topic to study',
}

export const SOURCE_LABEL: Record<SuggestionSource, string> = {
  said: 'from what was said',
  inferred: 'inferred from the transcript',
  recommended: 'AI recommendation',
}

export const TO_DB_KIND: Record<SuggestionKind, AiSuggestionRow['kind']> = {
  teaching: 'teaching',
  point: 'point',
  scripture: 'reference',
  definition: 'explanation',
  prayer: 'prayer',
  action: 'action',
  question: 'question',
  topic: 'topic',
}

export const FROM_DB_KIND: Record<AiSuggestionRow['kind'], SuggestionKind> = {
  teaching: 'teaching',
  point: 'point',
  reference: 'scripture',
  explanation: 'definition',
  prayer: 'prayer',
  action: 'action',
  question: 'question',
  topic: 'topic',
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** First Bible reference found in a question, e.g. "Explain Proverbs 4:20-22" → "Proverbs 4:20-22". */
export function extractRef(text: string): string | null {
  const refs = parseReferences(text ?? '')
  return refs.length > 0 ? refs[0].label : null
}

/** Turn a suggestion into the question text used for "Explain" / "Related" calls. */
export function suggestionAskInput(s: { title: string; content: string }): string {
  return [s.title?.trim(), s.content?.trim()].filter(Boolean).join(': ').slice(0, 1200)
}

export function faithAiErrorMessage(err: unknown): string {
  if (err instanceof AiError) return err.message
  return 'Faith AI could not answer right now. Please try again.'
}

export interface LiveSuggestionLike {
  id: string
  kind: SuggestionKind
  title: string
  content: string
  source: SuggestionSource
  scripture: { ref: string; text: string | null; translation: string; verified: boolean } | null
  status: 'new' | 'accepted' | 'saved' | 'rejected'
}

/** HTML inserted into the note when the user taps Add to note. */
export function suggestionHtml(s: LiveSuggestionLike): string {
  const title = escapeHtml(s.title)
  const body = escapeHtml(s.content)
  if (s.kind === 'scripture' && s.scripture?.verified && s.scripture.text) {
    return `<blockquote>${escapeHtml(s.scripture.text)} — ${escapeHtml(s.scripture.ref)} (${escapeHtml(s.scripture.translation)})</blockquote>`
  }
  switch (s.kind) {
    case 'teaching':
      return `<h2>${title}</h2><p>${body}</p>`
    case 'scripture':
      return `<blockquote>${title} — ${body}</blockquote>`
    case 'prayer':
      return `<h2>Prayer point</h2><p>${body}</p>`
    case 'action':
      return `<h2>Action point</h2><p>${body}</p>`
    case 'question':
      return `<h2>Meditation</h2><p>${body}</p>`
    case 'definition':
      return `<h2>Explanation</h2><p><strong>${title}</strong> — ${body}</p>`
    case 'topic':
      return `<h2>Topic to study</h2><p><strong>${title}</strong> — ${body}</p>`
    default:
      return `<h2>Key point</h2><p><strong>${title}</strong> — ${body}</p>`
  }
}

// ---------------------------------------------------------------------------
// Sermon session tabs
// ---------------------------------------------------------------------------

export type SessionSuggestion = LiveSuggestionLike

export interface SessionGroups {
  teachings: SessionSuggestion[]
  scriptures: SessionSuggestion[]
  prayers: SessionSuggestion[]
  actions: SessionSuggestion[]
  questions: SessionSuggestion[]
  topics: SessionSuggestion[]
  total: number
}

/** Group saved ai_suggestions rows for the note tabs, hiding rejected ones. */
export function groupSessionSuggestions(rows: AiSuggestionRow[]): SessionGroups {
  const base: SessionSuggestion[] = rows
    .filter((r) => r.status !== 'rejected')
    .map((r) => {
      const kind = FROM_DB_KIND[r.kind] ?? 'point'
      const ref = r.refs?.[0]
      return {
        id: r.id,
        kind,
        title: r.title || KIND_LABEL[kind],
        content: r.text,
        source: r.source,
        status: r.status,
        scripture: ref
          ? {
              ref: ref.ref,
              text: ref.text ?? null,
              translation: ref.translation ?? 'KJV',
              verified: !!ref.verified,
            }
          : null,
      }
    })
  const pick = (...kinds: SuggestionKind[]) => base.filter((s) => kinds.includes(s.kind))
  return {
    teachings: pick('teaching', 'point', 'definition'),
    scriptures: pick('scripture'),
    prayers: pick('prayer'),
    actions: pick('action'),
    questions: pick('question'),
    topics: pick('topic'),
    total: base.length,
  }
}

export function clockText(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export interface SessionExportInput {
  title: string
  date: string
  church: string
  preacher: string
  plain: string
  sermon: SermonRow | null
  transcript: TranscriptRow | null
  suggestions: AiSuggestionRow[]
}

/** Plain-text export of a sermon session: summary, notes, transcript and grouped suggestions. */
export function buildSessionExport(input: SessionExportInput): string {
  const groups = groupSessionSuggestions(input.suggestions)
  const lines: string[] = []
  lines.push(input.title.trim() || 'Untitled sermon note')
  const meta = [input.date, input.church, input.preacher].filter(Boolean).join(' · ')
  if (meta) lines.push(meta)
  lines.push('')

  if (input.sermon?.summary?.trim()) {
    lines.push('SUMMARY')
    lines.push(input.sermon.summary.trim())
    lines.push('')
  }

  if (input.plain.trim()) {
    lines.push('MY NOTES')
    lines.push(input.plain.trim())
    lines.push('')
  }

  const segments = input.transcript?.segments ?? []
  if (segments.length > 0) {
    lines.push(`TRANSCRIPT (${segments.length} segments)`)
    for (const seg of segments) {
      lines.push(`[${clockText((seg.start_ms ?? 0) / 1000)}] ${seg.text}`)
    }
    lines.push('')
  }

  const section = (heading: string, items: SessionSuggestion[]) => {
    if (items.length === 0) return
    lines.push(heading)
    for (const s of items) {
      lines.push(`- ${s.content}`)
      if (s.scripture?.ref) lines.push(`  ${s.scripture.ref}${s.scripture.verified && s.scripture.text ? ` — ${s.scripture.text}` : ''}`)
    }
    lines.push('')
  }
  section('MAIN TEACHINGS', groups.teachings)
  section('SCRIPTURES', groups.scriptures)
  section('PRAYER POINTS', groups.prayers)
  section('ACTION POINTS', groups.actions)
  section('MEDITATION QUESTIONS', groups.questions)
  section('TOPICS TO STUDY', groups.topics)

  return lines.join('\n').trimEnd() + '\n'
}

// ---------------------------------------------------------------------------
// Turning a Faith AI answer into a note
// ---------------------------------------------------------------------------

function paragraphs(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p)}</p>`)
    .join('')
}

function listHtml(items: string[]): string {
  return `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`
}

export function askAnswerToNote(
  result: AskResult,
  meta: { question: string; modeLabel: string },
): { title: string; html: string; plain: string } {
  const parts: string[] = []
  const plain: string[] = []

  parts.push(`<p><em>${escapeHtml(meta.question)}</em></p>`)
  plain.push(meta.question, '')

  parts.push(paragraphs(result.answer))
  plain.push(result.answer, '')

  if (result.scriptures.length > 0) {
    parts.push('<h2>Scriptures</h2>')
    plain.push('SCRIPTURES')
    for (const s of result.scriptures) {
      if (s.verified && s.quote) {
        parts.push(
          `<blockquote>${escapeHtml(s.quote)} — ${escapeHtml(s.ref)} (${escapeHtml(s.translation)})</blockquote>`,
        )
        plain.push(`${s.ref} (${s.translation}): ${s.quote}`)
      } else {
        parts.push(
          `<p><strong>${escapeHtml(s.ref)}</strong>${s.why ? ` — ${escapeHtml(s.why)}` : ''}</p>`,
        )
        plain.push(`${s.ref}${s.why ? ` — ${s.why}` : ''}`)
      }
    }
    plain.push('')
  }

  if (result.context) {
    parts.push(`<h2>Context</h2>${paragraphs(result.context)}`)
    plain.push('CONTEXT', result.context, '')
  }
  if (result.application) {
    parts.push(`<h2>Application</h2>${paragraphs(result.application)}`)
    plain.push('APPLICATION', result.application, '')
  }
  if (result.meditation_questions.length > 0) {
    parts.push(`<h2>For meditation</h2>${listHtml(result.meditation_questions)}`)
    plain.push('FOR MEDITATION', ...result.meditation_questions.map((q) => `- ${q}`), '')
  }
  if (result.prayer_points.length > 0) {
    parts.push(`<h2>Prayer</h2>${listHtml(result.prayer_points)}`)
    plain.push('PRAYER', ...result.prayer_points.map((q) => `- ${q}`), '')
  }
  if (result.follow_up.length > 0) {
    parts.push(`<h2>Continue studying</h2>${listHtml(result.follow_up)}`)
    plain.push('CONTINUE STUDYING', ...result.follow_up.map((q) => `- ${q}`), '')
  }

  parts.push(`<p><em>AI study help (${escapeHtml(meta.modeLabel)}) — check Scripture and your church’s teaching.</em></p>`)

  const short = meta.question.length > 56 ? `${meta.question.slice(0, 53)}…` : meta.question
  return {
    title: `Faith AI — ${short}`,
    html: parts.join(''),
    plain: plain.join('\n').trim(),
  }
}
