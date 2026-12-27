import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  Pin,
  PinOff,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { Editor } from '../components/Editor'
import { Select } from '../components/Select'
import { Sheet } from '../components/Sheet'
import { AttachmentGallery } from '../components/AttachmentGallery'
import { useApp, useUI } from '../lib/store'
import { useNoteAutosave } from '../lib/useNoteAutosave'
import { formatDate } from '../lib/dates'
import { parseReferences } from '../lib/books'
import { CATEGORIES, type Category } from '../lib/types'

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
  const showToast = useUI((s) => s.showToast)
  const { status, onChange, flush } = useNoteAutosave(noteId)
  const [confirmPurge, setConfirmPurge] = useState(false)

  const refs = useMemo(() => {
    if (!note) return []
    return parseReferences(`${note.title}\n${note.scriptures}\n${note.plain}`)
  }, [note])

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

      <div className={trashed ? 'editor-readonly' : undefined} aria-readonly={trashed}>
        <Editor
          key={note.id}
          content={note.body}
          placeholder="Start writing your notes…"
          onChange={onChange}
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
