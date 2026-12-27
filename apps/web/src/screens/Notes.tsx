import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Mic, PenLine, RotateCcw, Search, StickyNote, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { NoteRow } from '../components/NoteRow'
import { EmptyState } from '../components/EmptyState'
import { Sheet } from '../components/Sheet'
import { useApp, useUI } from '../lib/store'
import { CATEGORIES, type Category } from '../lib/types'
import { formatRelativeTime } from '../lib/dates'

type Filter = 'All' | Category

export function Notes() {
  const navigate = useNavigate()
  const allNotes = useApp((s) => s.notes)
  const addNote = useApp((s) => s.addNote)
  const restoreNote = useApp((s) => s.restoreNote)
  const purgeNote = useApp((s) => s.purgeNote)
  const emptyTrash = useApp((s) => s.emptyTrash)
  const showToast = useUI((s) => s.showToast)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('All')
  const [view, setView] = useState<'notes' | 'trash'>('notes')
  const [confirmPurge, setConfirmPurge] = useState<string | null>(null)
  const [confirmEmpty, setConfirmEmpty] = useState(false)

  const notes = useMemo(() => allNotes.filter((n) => n.trashedAt == null), [allNotes])
  const trashed = useMemo(
    () =>
      allNotes
        .filter((n) => n.trashedAt != null)
        .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0)),
    [allNotes],
  )

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const source = view === 'trash' ? trashed : notes
    return source
      .filter((n) => (filter === 'All' || view === 'trash' ? true : n.category === filter))
      .filter((n) => {
        if (!q) return true
        const haystack = [n.title, n.plain, n.church, n.preacher, n.scriptures, n.category]
          .join(' ')
          .toLowerCase()
        return q.split(/\s+/).every((word) => haystack.includes(word))
      })
      .sort((a, b) =>
        view === 'trash'
          ? (b.trashedAt ?? 0) - (a.trashedAt ?? 0)
          : Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt,
      )
  }, [notes, trashed, filter, query, view])

  const startNote = () => {
    const id = addNote()
    navigate(`/notes/${id}`)
  }

  const onRestore = (id: string, title: string) => {
    restoreNote(id)
    showToast(`Restored “${title || 'Untitled note'}”`, {
      label: 'Open',
      onClick: () => navigate(`/notes/${id}`),
    })
  }

  const onPurge = (id: string, title: string) => {
    purgeNote(id)
    setConfirmPurge(null)
    showToast(`Deleted “${title || 'Untitled note'}” forever`)
  }

  const purgeTarget = confirmPurge ? allNotes.find((n) => n.id === confirmPurge) : null

  return (
    <div className="screen">
      <PageHeader title="Notes" sub="Sermons, studies and personal meditations." />

      <div className="seg notes-view" role="tablist" aria-label="Notes or trash">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'notes'}
          aria-pressed={view === 'notes'}
          onClick={() => setView('notes')}
        >
          Notes{notes.length ? ` · ${notes.length}` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'trash'}
          aria-pressed={view === 'trash'}
          onClick={() => setView('trash')}
        >
          Trash{trashed.length ? ` · ${trashed.length}` : ''}
        </button>
      </div>

      {view === 'notes' ? (
        <div className="notes-actions">
          <button type="button" className="btn btn--primary" onClick={startNote}>
            <PenLine size={18} aria-hidden="true" />
            New note
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => navigate('/smart-notes')}
          >
            <Mic size={18} aria-hidden="true" />
            Record sermon
          </button>
        </div>
      ) : trashed.length > 0 ? (
        <div className="notes-actions">
          <button type="button" className="btn btn--danger" onClick={() => setConfirmEmpty(true)}>
            <Trash2 size={16} aria-hidden="true" />
            Empty trash
          </button>
          <span className="dim small">Notes in trash are removed automatically after 30 days.</span>
        </div>
      ) : null}

      <div className="notes-tools">
        <label className="search">
          <span className="sr-only">{view === 'trash' ? 'Search trash' : 'Search notes'}</span>
          <Search size={18} aria-hidden="true" />
          <input
            className="input"
            type="search"
            placeholder={view === 'trash' ? 'Search notes in trash' : 'Search notes, preachers, scriptures'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {view === 'notes' ? (
          <div className="chips" role="group" aria-label="Filter by category">
            {(['All', ...CATEGORIES] as Filter[]).map((c) => (
              <button
                key={c}
                type="button"
                className="chip"
                aria-pressed={filter === c}
                onClick={() => setFilter(c)}
              >
                {c}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {visible.length > 0 ? (
        view === 'trash' ? (
          <div className="list">
            {visible.map((note) => (
              <div key={note.id} className="trash-row">
                <div className="trash-row__main">
                  <div className="list-row__title">{note.title || 'Untitled note'}</div>
                  <div className="list-row__meta">
                    Trashed {note.trashedAt ? formatRelativeTime(note.trashedAt) : ''} · {note.category}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => onRestore(note.id, note.title)}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Restore
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon"
                    aria-label={`Delete “${note.title || 'Untitled note'}” forever`}
                    onClick={() => setConfirmPurge(note.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="list">
            {visible.map((note) => (
              <NoteRow key={note.id} note={note} />
            ))}
          </div>
        )
      ) : view === 'trash' && trashed.length === 0 ? (
        <EmptyState
          icon={<Trash2 size={24} aria-hidden="true" />}
          title="Trash is empty"
          text="When you delete a note it waits here for 30 days, so you can restore it if you change your mind."
        />
      ) : (
        <EmptyState
          icon={<StickyNote size={24} aria-hidden="true" />}
          title={query || filter !== 'All' ? 'No notes match' : 'No notes yet'}
          text={
            query || filter !== 'All'
              ? 'Try a different word or category.'
              : 'Start with today’s sermon, a Bible study or a personal meditation. Notes from the old Faith Note app appear here automatically if you used it on this device.'
          }
          action={
            query || filter !== 'All' ? (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => {
                  setQuery('')
                  setFilter('All')
                }}
              >
                Clear filters
              </button>
            ) : (
              <button type="button" className="btn btn--primary" onClick={startNote}>
                <PenLine size={18} aria-hidden="true" />
                New note
              </button>
            )
          }
        />
      )}

      <Sheet open={confirmPurge !== null} onClose={() => setConfirmPurge(null)} title="Delete forever?">
        <p className="muted small" style={{ marginBottom: 14 }}>
          “{purgeTarget?.title || 'Untitled note'}” will be permanently deleted on this device and in
          your account. This cannot be undone.
        </p>
        <div className="row">
          <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setConfirmPurge(null)}>
            Keep note
          </button>
          <button
            type="button"
            className="btn btn--danger"
            style={{ flex: 1, border: '1px solid var(--line)' }}
            onClick={() => {
              if (confirmPurge) onPurge(confirmPurge, purgeTarget?.title || '')
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Delete forever
          </button>
        </div>
      </Sheet>

      <Sheet open={confirmEmpty} onClose={() => setConfirmEmpty(false)} title="Empty trash?">
        <p className="muted small" style={{ marginBottom: 14 }}>
          All {trashed.length} {trashed.length === 1 ? 'note' : 'notes'} in trash will be permanently
          deleted on this device and in your account. This cannot be undone.
        </p>
        <div className="row">
          <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setConfirmEmpty(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--danger"
            style={{ flex: 1, border: '1px solid var(--line)' }}
            onClick={() => {
              void emptyTrash().then((count) => {
                setConfirmEmpty(false)
                showToast(`Trash emptied${count ? ` · ${count} ${count === 1 ? 'note' : 'notes'} deleted` : ''}`)
              })
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Empty trash
          </button>
        </div>
      </Sheet>
    </div>
  )
}
