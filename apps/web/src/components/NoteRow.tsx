import { Link } from 'react-router-dom'
import { ChevronRight, Pin } from 'lucide-react'
import { formatDate } from '../lib/dates'
import type { Note } from '../lib/types'

export function NoteRow({ note }: { note: Note }) {
  const metaParts = [note.category, formatDate(note.date)]
  if (note.church) metaParts.push(note.church)
  if (note.preacher) metaParts.push(note.preacher)

  return (
    <Link to={`/notes/${note.id}`} className="list-row">
      <span className="list-row__main">
        <span className="list-row__title">{note.title || 'Untitled note'}</span>
        {note.plain ? <span className="list-row__snippet">{note.plain}</span> : null}
        <span className="list-row__meta">{metaParts.join(' · ')}</span>
      </span>
      {note.pinned ? (
        <Pin size={14} className="list-row__pin" aria-label="Pinned" />
      ) : null}
      <ChevronRight size={18} className="list-row__chev" aria-hidden="true" />
    </Link>
  )
}
