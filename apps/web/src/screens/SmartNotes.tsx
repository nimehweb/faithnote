import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Editor as TiptapEditor } from '@tiptap/react'
import {
  ArrowLeft,
  Check,
  Info,
  Mic,
  Pause,
  Play,
  Plus,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import { Editor } from '../components/Editor'
import { Sheet } from '../components/Sheet'
import { useApp, useUI } from '../lib/store'
import { useNoteAutosave } from '../lib/useNoteAutosave'
import { useMediaQuery } from '../lib/useMediaQuery'
import { sampleChapter } from '../lib/bible'
import { formatClock } from '../lib/dates'

type Phase = 'idle' | 'listening' | 'paused'
type SuggestionStatus = 'new' | 'accepted' | 'dismissed'

interface Suggestion {
  id: string
  kind: string
  text: string
  source: 'said' | 'inferred' | 'recommended'
  ref?: { label: string; text: string }
  status: SuggestionStatus
}

const SCRIPT: { at: number; text: string }[] = [
  { at: 2, text: 'Pay attention to the Word of God.' },
  {
    at: 6,
    text: 'What you continually give your attention to influences your understanding and actions.',
  },
  { at: 11, text: 'Incline your ear — lean in to my sayings.' },
  {
    at: 16,
    text: 'Keep them in the midst of thine heart, for they are life to those who find them.',
  },
]

const PROV_TEXT =
  sampleChapter('KJV', 'Proverbs', 4)
    ?.filter((v) => v.v >= 20 && v.v <= 22)
    .map((v) => v.t)
    .join(' ') ?? ''
const HEB_TEXT = sampleChapter('KJV', 'Hebrews', 2)?.find((v) => v.v === 1)?.t ?? ''

const BASE_SUGGESTIONS: Suggestion[] = [
  {
    id: 's1',
    kind: 'Main teaching',
    text: 'Paying attention requires deliberately directing your focus towards God’s Word.',
    source: 'inferred',
    status: 'new',
  },
  {
    id: 's2',
    kind: 'Scripture',
    text: 'Proverbs 4:20–22 speaks directly to inclining the ear and keeping words in the heart.',
    source: 'inferred',
    ref: { label: 'Proverbs 4:20–22 · KJV', text: PROV_TEXT },
    status: 'new',
  },
  {
    id: 's3',
    kind: 'Related Scripture',
    text: 'Hebrews 2:1 echoes the same call — give earnest heed to what you have heard.',
    source: 'recommended',
    ref: { label: 'Hebrews 2:1 · KJV', text: HEB_TEXT },
    status: 'new',
  },
  {
    id: 's4',
    kind: 'Action point',
    text: 'Set aside intentional time to study Scripture without unnecessary distractions.',
    source: 'recommended',
    status: 'new',
  },
  {
    id: 's5',
    kind: 'Prayer point',
    text: 'Lord, help me give Your Word my attention, understand it and live according to what I learn.',
    source: 'recommended',
    status: 'new',
  },
  {
    id: 's6',
    kind: 'Meditation question',
    text: 'What currently receives most of my attention, and how does it influence my spiritual growth?',
    source: 'recommended',
    status: 'new',
  },
]

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function sourceLabel(source: Suggestion['source']): string {
  if (source === 'said') return 'from what was said'
  if (source === 'inferred') return 'inferred from the transcript'
  return 'AI recommendation'
}

export function SmartNotes() {
  const navigate = useNavigate()
  const addNote = useApp((s) => s.addNote)
  const updateNote = useApp((s) => s.updateNote)
  const showToast = useUI((s) => s.showToast)
  const isDesktop = useMediaQuery('(min-width: 1024px)')

  const noteIdRef = useRef<string>('')
  const created = useRef(false)
  const [noteId, setNoteId] = useState<string>('')
  const note = useApp((s) => s.notes.find((n) => n.id === noteId))

  useEffect(() => {
    if (created.current) return
    created.current = true
    const id = addNote({ category: 'Sermon', title: '' })
    noteIdRef.current = id
    setNoteId(id)
  }, [addNote])

  const { status, onChange, flush } = useNoteAutosave(noteId)

  const [phase, setPhase] = useState<Phase>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [lineCount, setLineCount] = useState(0)
  const [suggestions, setSuggestions] = useState<Suggestion[]>(BASE_SUGGESTIONS)
  const [panelOpen, setPanelOpen] = useState(false)
  const [saveAudio, setSaveAudio] = useState(false)
  const [editor, setEditor] = useState<TiptapEditor | null>(null)

  useEffect(() => {
    if (phase !== 'listening') return
    const timer = window.setInterval(() => setElapsed((e) => e + 1), 1000)
    return () => window.clearInterval(timer)
  }, [phase])

  useEffect(() => {
    if (phase === 'idle') return
    const due = SCRIPT.filter((l) => l.at <= elapsed).length
    if (due > lineCount) setLineCount(due)
  }, [elapsed, phase, lineCount])

  const visibleCount = lineCount >= 4 ? 6 : lineCount >= 3 ? 4 : lineCount >= 2 ? 2 : 0

  const shownLines = useMemo(() => SCRIPT.slice(0, lineCount), [lineCount])

  const toggleMic = () => {
    if (phase === 'listening') {
      setPhase('paused')
      return
    }
    if (phase === 'paused') {
      setPhase('listening')
      return
    }
    setElapsed(0)
    setLineCount(0)
    setSuggestions(BASE_SUGGESTIONS)
    setPhase('listening')
  }

  const stopListening = () => {
    setPhase('idle')
  }

  const dismiss = (id: string) => {
    setSuggestions((list) =>
      list.map((s) => (s.id === id ? { ...s, status: 'dismissed' as SuggestionStatus } : s)),
    )
  }

  const addSuggestion = (s: Suggestion) => {
    if (!editor || editor.isDestroyed) {
      showToast('The editor is still loading')
      return
    }
    let html = ''
    switch (s.kind) {
      case 'Main teaching':
        html = `<h2>Main teaching</h2><p>${escapeHtml(s.text)}</p>`
        break
      case 'Scripture':
      case 'Related Scripture':
        html = `<blockquote>${escapeHtml(s.ref?.text ?? '')} — ${escapeHtml(s.ref?.label ?? '')}</blockquote>`
        break
      case 'Action point':
        html = `<h2>Action point</h2><p>${escapeHtml(s.text)}</p>`
        break
      case 'Prayer point':
        html = `<h2>Prayer point</h2><p>${escapeHtml(s.text)}</p>`
        break
      case 'Meditation question':
        html = `<h2>Meditation</h2><p>${escapeHtml(s.text)}</p>`
        break
      default:
        html = `<p>${escapeHtml(s.text)}</p>`
    }
    editor.chain().focus('end').insertContent(html).run()
    updateNote(noteId, { body: editor.getHTML(), plain: editor.getText() })
    setSuggestions((list) =>
      list.map((x) => (x.id === s.id ? { ...x, status: 'accepted' as SuggestionStatus } : x)),
    )
    showToast('Added to your note')
  }

  const panel = (
    <>
      <div className="sn-panel__head">
        <span className="sn-panel__title">Transcript & suggestions</span>
        {visibleCount > 0 ? <span className="badge badge--gold">{visibleCount} suggestions</span> : null}
      </div>

      <div className="transcript" aria-live="polite">
        {shownLines.length === 0 ? (
          <p className="dim">Start listening to see the live transcript here.</p>
        ) : (
          shownLines.map((line) => (
            <p key={line.at}>
              <time>{formatClock(line.at)}</time>
              <span>{line.text}</span>
            </p>
          ))
        )}
      </div>

      <label className="switch" style={{ marginTop: 12 }}>
        <input
          type="checkbox"
          checked={saveAudio}
          onChange={(e) => {
            setSaveAudio(e.target.checked)
            showToast(
              e.target.checked
                ? 'Audio will be kept on this device after transcription'
                : 'Audio will be discarded after each chunk',
            )
          }}
        />
        <span className="switch__track" aria-hidden="true" />
        Save audio after transcription
      </label>

      {visibleCount === 0 ? (
        <p className="dim small" style={{ marginTop: 14 }}>
          Suggestions appear here as the sermon is transcribed — separately from your notes, so
          nothing is added unless you choose Add.
        </p>
      ) : (
        <div className="suggestions">
          {suggestions
            .filter((s) => s.status !== 'dismissed')
            .slice(0, visibleCount)
            .map((s) => (
              <article key={s.id} className="suggestion" data-status={s.status}>
                <div className="suggestion__top">
                  <span className="suggestion__kind">{s.kind}</span>
                  <button
                    type="button"
                    className="btn btn--icon"
                    style={{ width: 30, minHeight: 30 }}
                    aria-label={`Dismiss ${s.kind}`}
                    onClick={() => dismiss(s.id)}
                  >
                    <X size={15} />
                  </button>
                </div>
                <p className="suggestion__text">{s.text}</p>
                {s.ref ? (
                  <div className="suggestion__ref">
                    <strong>{s.ref.label}</strong>
                    <span>{s.ref.text}</span>
                  </div>
                ) : null}
                <p className="suggestion__source">
                  AI suggestion · {sourceLabel(s.source)} · not a quotation of the preacher
                </p>
                <div className="suggestion__actions">
                  {s.status === 'accepted' ? (
                    <span className="badge badge--ok">
                      <Check size={12} aria-hidden="true" /> Added to note
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => addSuggestion(s)}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add to note
                    </button>
                  )}
                </div>
              </article>
            ))}
        </div>
      )}
    </>
  )

  return (
    <div className="screen">
      <div className="topbar">
        <button
          type="button"
          className="btn btn--icon"
          aria-label="Back to notes"
          onClick={() => {
            flush()
            navigate('/notes')
          }}
        >
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">Smart Notes</span>
        <span className="topbar__status">{status === 'saving' ? 'Saving…' : 'Saved'}</span>
      </div>

      <div className="sn-head">
        <div className="sn-preview-note">
          <Info size={15} aria-hidden="true" />
          <span>Preview build — listening, transcript and suggestions are simulated; no audio is captured.</span>
        </div>
        <input
          className="sn-title"
          placeholder="Sermon title"
          aria-label="Sermon title"
          value={note?.title ?? ''}
          onChange={(e) => noteId && updateNote(noteId, { title: e.target.value })}
        />
      </div>

      <div className="sn-layout">
        <div className="sn-editor">
          {noteId ? (
            <Editor
              content={note?.body ?? ''}
              placeholder="Write what you hear, in your own words…"
              onChange={onChange}
              onReady={(instance) => setEditor(instance)}
            />
          ) : null}
        </div>

        {isDesktop ? (
          <aside className="sn-panel" aria-label="AI suggestions">
            {panel}
          </aside>
        ) : null}
      </div>

      <div className="mic-dock">
        <div className="mic-dock__inner">
          <div className="mic-dock__main">
          <button
            type="button"
            className="mic-btn"
            data-state={phase}
            onClick={toggleMic}
            aria-label={
              phase === 'listening'
                ? 'Pause listening'
                : phase === 'paused'
                  ? 'Resume listening'
                  : 'Start listening'
            }
          >
            {phase === 'listening' ? (
              <Pause size={22} aria-hidden="true" />
            ) : phase === 'paused' ? (
              <Play size={22} aria-hidden="true" />
            ) : (
              <Mic size={22} aria-hidden="true" />
            )}
          </button>
          <div className="mic-dock__meta">
            <div className="mic-dock__state">
              {phase === 'listening' ? (
                <>
                  <span className="wave" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  Listening · {formatClock(elapsed)}
                </>
              ) : phase === 'paused' ? (
                <>Paused · {formatClock(elapsed)}</>
              ) : (
                <>Start listening</>
              )}
            </div>
            <div className="mic-dock__hint">
              {phase === 'idle'
                ? 'Preview — no audio is captured'
                : saveAudio
                  ? 'Audio kept on this device'
                  : 'Audio discarded after each chunk'}
            </div>
          </div>
          {phase !== 'idle' ? (
            <button
              type="button"
              className="btn btn--icon"
              aria-label="Stop listening"
              onClick={stopListening}
            >
              <Square size={18} />
            </button>
          ) : null}
        </div>

          {!isDesktop ? (
            <button
              type="button"
              className="btn btn--secondary btn--sm sn-panel-toggle"
              onClick={() => setPanelOpen(true)}
            >
              <Sparkles size={15} aria-hidden="true" />
              AI
              {visibleCount > 0 ? <span className="badge badge--gold">{visibleCount}</span> : null}
              <span className="sr-only"> suggestions</span>
            </button>
          ) : null}
        </div>
      </div>

      <Sheet open={!isDesktop && panelOpen} onClose={() => setPanelOpen(false)} title="AI suggestions">
        {panel}
      </Sheet>
    </div>
  )
}
