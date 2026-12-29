import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { Editor as TiptapEditor } from '@tiptap/react'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Editor } from '../components/Editor'
import { Select } from '../components/Select'
import { Sheet } from '../components/Sheet'
import { AttachmentGallery } from '../components/AttachmentGallery'
import { useApp, useUI } from '../lib/store'
import { useNoteAutosave } from '../lib/useNoteAutosave'
import { formatClock, formatDate } from '../lib/dates'
import { parseReferences } from '../lib/books'
import { repo } from '../lib/db/repository'
import type { AiSuggestionRow, SermonRow, TranscriptRow } from '../lib/db/types'
import { CATEGORIES, type Category } from '../lib/types'
import {
  KIND_LABEL,
  SOURCE_LABEL,
  buildSessionExport,
  clockText,
  groupSessionSuggestions,
  suggestionAskInput,
  suggestionHtml,
  type SessionSuggestion,
} from '../lib/faith-ai'

type SessionTab = 'notes' | 'summary' | 'transcript' | 'teachings' | 'scriptures' | 'prayer' | 'action'

interface SessionState {
  sermon: SermonRow | null
  transcript: TranscriptRow | null
  suggestions: AiSuggestionRow[]
}

function bibleHref(ref: string): string {
  const parsed = parseReferences(ref)[0]
  if (!parsed) return '/bible'
  return `/bible?book=${encodeURIComponent(parsed.book)}&chapter=${parsed.chapter}${
    parsed.verse ? `&verse=${parsed.verse}` : ''
  }`
}

export function NoteEditor() {
  const { noteId } = useParams<{ noteId: string }>()
  return <NoteEditorInner key={noteId} noteId={noteId ?? ''} />
}

function NoteEditorInner({ noteId }: { noteId: string }) {
  const navigate = useNavigate()
  const hydrated = useApp((s) => s.hydrated)
  const note = useApp((s) => s.notes.find((n) => n.id === noteId))
  const updateNote = useApp((s) => s.updateNote)
  const trashNote = useApp((s) => s.trashNote)
  const restoreNote = useApp((s) => s.restoreNote)
  const purgeNote = useApp((s) => s.purgeNote)
  const togglePin = useApp((s) => s.togglePin)
  const addNote = useApp((s) => s.addNote)
  const addPrayer = useApp((s) => s.addPrayer)
  const addTask = useApp((s) => s.addTask)
  const showToast = useUI((s) => s.showToast)
  const { status, onChange, flush } = useNoteAutosave(noteId)
  const [confirmPurge, setConfirmPurge] = useState(false)

  const [session, setSession] = useState<SessionState | null>(null)
  const [tab, setTab] = useState<SessionTab>('notes')
  const [editor, setEditor] = useState<TiptapEditor | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [addedPrayers, setAddedPrayers] = useState<Set<string>>(new Set())
  const [addedTasks, setAddedTasks] = useState<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    repo
      .getSermonSession(noteId)
      .then((s) => {
        if (!cancelled) setSession(s)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [noteId])

  const refs = useMemo(() => {
    if (!note) return []
    return parseReferences(`${note.title}\n${note.scriptures}\n${note.plain}`)
  }, [note])

  const groups = useMemo(() => groupSessionSuggestions(session?.suggestions ?? []), [session])
  const segments = session?.transcript?.segments ?? []
  const hasSession = !!session?.sermon

  if (!note) {
    return (
      <div className="screen">
        <div className="topbar">
          <button type="button" className="btn btn--icon" aria-label="Back to notes" onClick={() => navigate('/notes')}>
            <ArrowLeft size={20} />
          </button>
          <span className="topbar__title">{hydrated ? 'Note not found' : 'Loading note…'}</span>
          <span style={{ width: 44 }} />
        </div>
        {hydrated ? (
          <div className="empty">
            <h3>This note is no longer here</h3>
            <p>It may have been deleted on this device or another one.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link to="/notes" className="btn btn--primary">
                Back to notes
              </Link>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  const id = addNote()
                  navigate(`/notes/${id}`, { replace: true })
                }}
              >
                Start a new note
              </button>
            </div>
          </div>
        ) : null}
      </div>
    )
  }

  const trashed = note.trashedAt != null
  const metaSummary = [note.church, note.preacher].filter(Boolean).join(' · ') || 'Add church, preacher or date'

  const moveToTrash = () => {
    flush()
    trashNote(note.id)
    showToast('Note moved to trash', {
      label: 'Undo',
      onClick: () => restoreNote(note.id),
    })
    navigate('/notes')
  }

  // ---- session helpers -----------------------------------------------------------------
  // Serialize writes: saveSermonSession replaces the note's suggestion rows, so overlapping
  // calls could interleave delete/insert and duplicate rows.
  const persistChain = useRef<Promise<void>>(Promise.resolve())

  const persistSession = (cur: SessionState) => {
    if (!cur.sermon) return
    const snapshot = cur
    persistChain.current = persistChain.current
      .then(() => repo.saveSermonSession({
        noteId,
        segments: cur.transcript?.segments ?? [],
        suggestions: cur.suggestions.map((r) => ({
          kind: r.kind,
          title: r.title ?? '',
          text: r.text,
          refs: r.refs,
          source: r.source,
          status: r.status,
        })),
        durationS: snapshot.sermon?.duration_s ?? 0,
        summary: snapshot.sermon?.summary ?? '',
      }))
      .catch(() => {
        // local persistence is best-effort
      })
  }

  const markStatus = (id: string, next: AiSuggestionRow['status']) => {
    setSession((cur) => {
      if (!cur) return cur
      const updated = { ...cur, suggestions: cur.suggestions.map((r) => (r.id === id ? { ...r, status: next } : r)) }
      void persistSession(updated)
      return updated
    })
  }

  const insertSuggestion = (s: SessionSuggestion) => {
    const html = suggestionHtml(s)
    if (editor && !editor.isDestroyed) {
      editor.chain().focus('end').insertContent(html).run()
    } else {
      // The editor is unmounted while another tab is showing; append to the saved body.
      updateNote(noteId, {
        body: `${note.body}${html}`,
        plain: `${note.plain}${note.plain ? '\n\n' : ''}${s.content}`,
      })
    }
    markStatus(s.id, 'accepted')
    showToast('Added to your note')
  }

  const addToPrayers = (s: SessionSuggestion) => {
    addPrayer(s.content, 'Spiritual growth')
    setAddedPrayers((set) => new Set(set).add(s.id))
    showToast('Added to your prayer journal')
  }

  const addToTasks = (s: SessionSuggestion) => {
    addTask(s.content)
    setAddedTasks((set) => new Set(set).add(s.id))
    showToast('Added to your tasks')
  }

  const exportText = () =>
    buildSessionExport({
      title: note.title,
      date: note.date,
      church: note.church,
      preacher: note.preacher,
      plain: note.plain,
      sermon: session?.sermon ?? null,
      transcript: session?.transcript ?? null,
      suggestions: session?.suggestions ?? [],
    })

  const downloadExport = () => {
    const blob = new Blob([exportText()], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    const slug =
      (note.title || 'sermon-note')
        .replace(/[^a-z0-9-_ ]/gi, '')
        .trim()
        .replace(/\s+/g, '-')
        .toLowerCase() || 'sermon-note'
    a.download = `${slug}.txt`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setExportOpen(false)
    showToast('Exported as a text file')
  }

  const shareExport = async () => {
    const text = exportText()
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: note.title || 'Sermon note', text })
        setExportOpen(false)
      } catch {
        // user cancelled the share sheet
      }
    } else {
      showToast('Sharing is not available in this browser — copy or download instead')
    }
  }

  const tabs: { id: SessionTab; label: string; count?: number }[] = [
    { id: 'notes', label: 'My notes' },
    { id: 'summary', label: 'Summary' },
    { id: 'transcript', label: 'Transcript', count: segments.length || undefined },
    { id: 'teachings', label: 'Teachings', count: groups.teachings.length || undefined },
    { id: 'scriptures', label: 'Scriptures', count: groups.scriptures.length || undefined },
    { id: 'prayer', label: 'Prayer', count: groups.prayers.length || undefined },
    { id: 'action', label: 'Action', count: groups.actions.length || undefined },
  ]

  const renderSuggestion = (s: SessionSuggestion) => {
    const askHref =
      s.kind === 'scripture' && s.scripture
        ? `/faith-ai?mode=explain&ref=${encodeURIComponent(s.scripture.ref)}`
        : `/faith-ai?mode=sermon_point&input=${encodeURIComponent(suggestionAskInput(s))}${
            s.scripture?.verified ? `&ref=${encodeURIComponent(s.scripture.ref)}` : ''
          }`
    return (
      <article key={s.id} className="suggestion" data-status={s.status}>
        <div className="suggestion__top">
          <span className="suggestion__kind">{KIND_LABEL[s.kind]}</span>
          {s.status === 'accepted' ? (
            <span className="badge badge--ok">
              <Check size={11} aria-hidden="true" /> In note
            </span>
          ) : null}
        </div>
        <p className="suggestion__title">{s.title}</p>
        <p className="suggestion__text">{s.content}</p>
        {s.scripture ? (
          <div className="suggestion__ref" data-verified={s.scripture.verified}>
            <strong>
              {s.scripture.ref} · {s.scripture.translation}
            </strong>
            <span>
              {s.scripture.verified && s.scripture.text
                ? s.scripture.text
                : 'Not found in the Bible database — check this reference.'}
            </span>
          </div>
        ) : null}
        <p className="suggestion__source">AI suggestion · {SOURCE_LABEL[s.source]}</p>
        {!trashed ? (
          <div className="suggestion__actions">
            {s.status !== 'accepted' ? (
              <button type="button" className="btn btn--primary btn--sm" onClick={() => insertSuggestion(s)}>
                <Plus size={14} aria-hidden="true" />
                Add to note
              </button>
            ) : null}
            {tab === 'prayer' ? (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={addedPrayers.has(s.id)}
                onClick={() => addToPrayers(s)}
              >
                {addedPrayers.has(s.id) ? 'In prayer journal' : 'Add to prayer journal'}
              </button>
            ) : null}
            {tab === 'action' ? (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={addedTasks.has(s.id)}
                onClick={() => addToTasks(s)}
              >
                {addedTasks.has(s.id) ? 'In tasks' : 'Add to tasks'}
              </button>
            ) : null}
            <Link to={askHref} className="btn btn--ghost btn--sm">
              <Sparkles size={13} aria-hidden="true" />
              Ask Faith AI
            </Link>
            {s.kind === 'scripture' && s.scripture ? (
              <Link to={bibleHref(s.scripture.ref)} className="btn btn--ghost btn--sm">
                <BookOpen size={13} aria-hidden="true" />
                Open
              </Link>
            ) : null}
          </div>
        ) : null}
      </article>
    )
  }

  const emptyGroup = (text: string) => <p className="dim small">{text}</p>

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
        <span className="topbar__status" aria-live="polite">
          {trashed ? 'In trash' : status === 'saving' ? 'Saving…' : 'Saved'}
        </span>
        <div className="row" style={{ gap: 2 }}>
          {!trashed ? (
            <>
              {hasSession ? (
                <button
                  type="button"
                  className="btn btn--icon"
                  aria-label="Export or share this note"
                  onClick={() => setExportOpen(true)}
                >
                  <Share2 size={18} />
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn--icon"
                aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                aria-pressed={note.pinned}
                onClick={() => togglePin(note.id)}
              >
                {note.pinned ? <PinOff size={19} /> : <Pin size={19} />}
              </button>
              <button
                type="button"
                className="btn btn--icon"
                aria-label="Move note to trash"
                onClick={moveToTrash}
              >
                <Trash2 size={19} />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn--icon"
              aria-label="Delete note forever"
              onClick={() => setConfirmPurge(true)}
            >
              <Trash2 size={19} />
            </button>
          )}
        </div>
      </div>

      {trashed ? (
        <div className="trash-banner" role="status">
          <span>
            This note is in trash{note.trashedAt ? ` · ${formatDate(new Date(note.trashedAt).toISOString().slice(0, 10))}` : ''}.
            It is removed automatically after 30 days.
          </span>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              restoreNote(note.id)
              showToast('Note restored')
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Restore
          </button>
        </div>
      ) : null}

      <input
        className="editor-title"
        placeholder="Title"
        aria-label="Note title"
        value={note.title}
        readOnly={trashed}
        onChange={(e) => updateNote(note.id, { title: e.target.value })}
      />

      <div className="editor-meta">
        <span className="badge badge--gold">{note.category}</span>
        <span>{formatDate(note.date)}</span>
        {hasSession ? <span className="badge">Smart Notes session</span> : null}
      </div>

      <details className="editor-details">
        <summary>
          <ChevronRight size={16} aria-hidden="true" />
          Sermon details
          <span className="editor-details__sum">{metaSummary}</span>
        </summary>
        <div className="editor-details__body">
          <div className="editor-details__row">
            <label className="field">
              <span className="field__label">Category</span>
              <Select
                ariaLabel="Category"
                value={note.category}
                onChange={(v) => updateNote(note.id, { category: v as Category })}
                options={CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </label>
            <label className="field">
              <span className="field__label">Date</span>
              <input
                className="input"
                type="date"
                value={note.date}
                onChange={(e) => updateNote(note.id, { date: e.target.value })}
              />
            </label>
          </div>
          <div className="editor-details__row">
            <label className="field">
              <span className="field__label">Church</span>
              <input
                className="input"
                placeholder="e.g. Grace Chapel"
                value={note.church}
                onChange={(e) => updateNote(note.id, { church: e.target.value })}
              />
            </label>
            <label className="field">
              <span className="field__label">Preacher</span>
              <input
                className="input"
                placeholder="e.g. Pastor Adebayo"
                value={note.preacher}
                onChange={(e) => updateNote(note.id, { preacher: e.target.value })}
              />
            </label>
          </div>
          <label className="field">
            <span className="field__label">Main scriptures</span>
            <input
              className="input"
              placeholder="e.g. Proverbs 4:20-22; Hebrews 2:1"
              value={note.scriptures}
              onChange={(e) => updateNote(note.id, { scriptures: e.target.value })}
            />
          </label>
        </div>
      </details>

      {hasSession ? (
        <div className="tabs" role="tablist" aria-label="Sermon note views">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className="tab"
              onClick={() => {
                flush()
                setTab(t.id)
              }}
            >
              {t.label}
              {t.count != null ? <span className="tab__count">{t.count}</span> : null}
            </button>
          ))}
        </div>
      ) : null}

      {tab === 'notes' ? (
        <>
          <div className={trashed ? 'editor-readonly' : undefined} aria-readonly={trashed}>
            <Editor
              key={note.id}
              content={note.body}
              placeholder="Start writing your notes…"
              onChange={onChange}
              onReady={(instance) => setEditor(instance)}
            />
          </div>

          {!trashed ? <AttachmentGallery noteId={note.id} /> : null}

          {refs.length > 0 ? (
            <div>
              <p className="section-title">Scriptures in this note</p>
              <div className="scripture-chips">
                {refs.map((r) => (
                  <Link
                    key={r.label}
                    to={`/bible?book=${encodeURIComponent(r.book)}&chapter=${r.chapter}${
                      r.verse ? `&verse=${r.verse}` : ''
                    }`}
                    className="scripture-chip"
                  >
                    <BookOpen size={14} aria-hidden="true" />
                    {r.label}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {hasSession && tab === 'summary' ? (
        <section className="session-panel">
          <h2 className="session-panel__title">Summary</h2>
          {session?.sermon?.summary?.trim() ? (
            <p>{session.sermon.summary}</p>
          ) : (
            <p className="dim small">
              No summary yet. While you listen in Smart Notes, Faith AI writes a short rolling summary
              here as suggestions are generated.
            </p>
          )}
          <p className="dim small mt-8">
            {formatClock(session?.sermon?.duration_s ?? 0)} listened · {segments.length} transcript
            {' '}segments · {groups.total} suggestions
          </p>

          {groups.questions.length > 0 ? (
            <>
              <h3 className="session-panel__sub">For meditation</h3>
              <ul className="session-list">
                {groups.questions.map((q) => (
                  <li key={q.id}>{q.content}</li>
                ))}
              </ul>
            </>
          ) : null}

          {groups.topics.length > 0 ? (
            <>
              <h3 className="session-panel__sub">Topics to study</h3>
              <ul className="session-list">
                {groups.topics.map((q) => (
                  <li key={q.id}>{q.content}</li>
                ))}
              </ul>
            </>
          ) : null}

          {!trashed ? (
            <Link
              to={`/faith-ai?mode=sermon_point&input=${encodeURIComponent(
                `Explain the main point of this sermon note: ${note.title || session?.sermon?.summary || 'sermon'}`,
              )}`}
              className="btn btn--secondary btn--sm"
              style={{ marginTop: 12 }}
            >
              <Sparkles size={14} aria-hidden="true" />
              Ask Faith AI about this sermon
            </Link>
          ) : null}
        </section>
      ) : null}

      {hasSession && tab === 'transcript' ? (
        <section className="session-panel">
          <div className="row row--between">
            <h2 className="session-panel__title">Transcript</h2>
            {segments.length > 0 ? (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  const text = segments
                    .map((seg) => `[${clockText((seg.start_ms ?? 0) / 1000)}] ${seg.text}`)
                    .join('\n')
                  navigator.clipboard
                    .writeText(text)
                    .then(() => showToast('Transcript copied'))
                    .catch(() => showToast('Could not copy'))
                }}
              >
                <Copy size={13} aria-hidden="true" />
                Copy
              </button>
            ) : null}
          </div>
          {segments.length === 0 ? (
            <p className="dim small">
              No transcript for this note yet — start AI listening in Smart Notes.
            </p>
          ) : (
            <div className="transcript session-transcript">
              {segments.map((seg, i) => (
                <p key={i}>
                  <time>{clockText((seg.start_ms ?? 0) / 1000)}</time>
                  <span>{seg.text}</span>
                </p>
              ))}
            </div>
          )}
          <p className="dim small mt-8">No audio was saved with this session.</p>
        </section>
      ) : null}

      {hasSession && tab === 'teachings' ? (
        <section className="session-panel">
          <h2 className="session-panel__title">Main teachings</h2>
          {groups.teachings.length === 0
            ? emptyGroup('No teachings were suggested for this session.')
            : groups.teachings.map(renderSuggestion)}
        </section>
      ) : null}

      {hasSession && tab === 'scriptures' ? (
        <section className="session-panel">
          <h2 className="session-panel__title">Scriptures</h2>
          {groups.scriptures.length === 0
            ? emptyGroup('No scriptures were suggested for this session.')
            : groups.scriptures.map(renderSuggestion)}
        </section>
      ) : null}

      {hasSession && tab === 'prayer' ? (
        <section className="session-panel">
          <h2 className="session-panel__title">Prayer points</h2>
          {groups.prayers.length === 0
            ? emptyGroup('No prayer points were suggested for this session.')
            : groups.prayers.map(renderSuggestion)}
        </section>
      ) : null}

      {hasSession && tab === 'action' ? (
        <section className="session-panel">
          <h2 className="session-panel__title">Action points</h2>
          {groups.actions.length === 0
            ? emptyGroup('No action points were suggested for this session.')
            : groups.actions.map(renderSuggestion)}
        </section>
      ) : null}

      <Sheet open={exportOpen} onClose={() => setExportOpen(false)} title="Export or share">
        <p className="muted small" style={{ marginBottom: 14 }}>
          Includes your notes, the summary, the transcript and the AI suggestions. Audio is never
          included.
        </p>
        <div className="stack" style={{ display: 'grid', gap: 8 }}>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              navigator.clipboard
                .writeText(exportText())
                .then(() => {
                  setExportOpen(false)
                  showToast('Copied to clipboard')
                })
                .catch(() => showToast('Could not copy'))
            }}
          >
            <Copy size={16} aria-hidden="true" />
            Copy as text
          </button>
          <button type="button" className="btn btn--secondary" onClick={downloadExport}>
            <Download size={16} aria-hidden="true" />
            Download .txt
          </button>
          {typeof navigator.share === 'function' ? (
            <button type="button" className="btn btn--primary" onClick={() => void shareExport()}>
              <Share2 size={16} aria-hidden="true" />
              Share…
            </button>
          ) : null}
        </div>
      </Sheet>

      <Sheet open={confirmPurge} onClose={() => setConfirmPurge(false)} title="Delete this note forever?">
        <p className="muted small" style={{ marginBottom: 14 }}>
          “{note.title || 'Untitled note'}” and its attachments will be permanently deleted on this
          device and in your account. This cannot be undone.
        </p>
        <div className="row">
          <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setConfirmPurge(false)}>
            Keep note
          </button>
          <button
            type="button"
            className="btn btn--danger"
            style={{ flex: 1, border: '1px solid var(--line)' }}
            onClick={() => {
              purgeNote(note.id)
              setConfirmPurge(false)
              showToast('Note deleted forever')
              navigate('/notes')
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Delete forever
          </button>
        </div>
      </Sheet>
    </div>
  )
}
