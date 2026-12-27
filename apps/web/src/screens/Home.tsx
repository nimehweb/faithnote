import { Link, useNavigate } from 'react-router-dom'
import {
  Bookmark,
  BookmarkCheck,
  ChevronRight,
  Mic,
  Moon,
  PenLine,
  Sun,
} from 'lucide-react'
import { NoteRow } from '../components/NoteRow'
import { useApp, useUI } from '../lib/store'
import { verseOfDay } from '../lib/seed'
import { greeting, longDate } from '../lib/dates'
import { todayIndex } from '../lib/plans/allocate'

export function Home() {
  const navigate = useNavigate()
  const notes = useApp((s) => s.notes)
  const plans = useApp((s) => s.plans)
  const prayers = useApp((s) => s.prayers)
  const verses = useApp((s) => s.verses)
  const profile = useApp((s) => s.profile)
  const theme = useApp((s) => s.theme)
  const toggleTheme = useApp((s) => s.toggleTheme)
  const addNote = useApp((s) => s.addNote)
  const saveVerse = useApp((s) => s.saveVerse)
  const showToast = useUI((s) => s.showToast)

  const verse = verseOfDay()
  const isSaved = verses.some((v) => v.ref === verse.ref && v.translation === verse.translation)
  const activePlan = plans.find((p) => p.done.length < p.days.length) ?? plans[0]
  const nextDayIndex = activePlan ? activePlan.days.findIndex((_, i) => !activePlan.done.includes(i)) : -1
  const planPct = activePlan ? Math.round((activePlan.done.length / activePlan.days.length) * 100) : 0
  const todayPlanIdx = activePlan
    ? todayIndex({ start: activePlan.start, days: activePlan.days.length, done: activePlan.done })
    : -1
  const todayPlanDone = activePlan && todayPlanIdx >= 0 ? activePlan.done.includes(todayPlanIdx) : false
  const activeNotes = notes.filter((n) => n.trashedAt == null)
  const recent = [...activeNotes]
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
    .slice(0, 3)
  const firstName = profile.name.trim().split(/\s+/)[0]
  const ongoingPrayers = prayers.filter((p) => p.status === 'ongoing').length

  const startNote = () => {
    const id = addNote()
    navigate(`/notes/${id}`)
  }

  const onSaveVerse = () => {
    if (isSaved) {
      showToast('Already saved in your verses')
      return
    }
    const ok = saveVerse({
      ref: verse.ref,
      text: verse.text,
      translation: verse.translation,
    })
    showToast(ok ? 'Verse saved' : 'Already saved in your verses')
  }

  return (
    <div className="screen">
      <header className="home-top">
        <div>
          <h1 className="home-greeting">
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
          <p className="home-date">{longDate()}</p>
        </div>
        <div className="home-top__actions">
          <button
            type="button"
            className="btn btn--icon"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <Link to="/more" className="avatar" aria-label="Account and more">
            {(profile.name || 'G').charAt(0).toUpperCase()}
          </Link>
        </div>
      </header>

      <section className="verse-card" aria-label="Verse of the day">
        <div className="verse-card__rule" aria-hidden="true" />
        <p className="verse-card__text">“{verse.text}”</p>
        <div className="verse-card__foot">
          <span>
            <span className="verse-card__ref">{verse.ref}</span>
            <span className="verse-card__trans">{verse.translation}</span>
          </span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onSaveVerse}>
            {isSaved ? (
              <BookmarkCheck size={16} aria-hidden="true" />
            ) : (
              <Bookmark size={16} aria-hidden="true" />
            )}
            {isSaved ? 'Saved' : 'Save'}
          </button>
        </div>
      </section>

      <div className="quick-actions">
        <button type="button" className="btn btn--primary btn--lg" onClick={startNote}>
          <PenLine size={18} aria-hidden="true" />
          New note
        </button>
        <button
          type="button"
          className="btn btn--secondary btn--lg"
          onClick={() => navigate('/smart-notes')}
        >
          <Mic size={18} aria-hidden="true" />
          Record sermon
        </button>
      </div>

      {activePlan ? (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">Continue studying</h2>
            <Link to="/plans" className="section-link">
              All plans <ChevronRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <Link to={`/plans/${activePlan.id}`} className="continue-card">
            <span className="continue-card__main">
              <span className="continue-card__title">{activePlan.title}</span>
              <span className="continue-card__meta">
                {todayPlanIdx >= 0 && !todayPlanDone
                  ? `Today · ${activePlan.days[todayPlanIdx].title} — ${activePlan.days[todayPlanIdx].ref}`
                  : nextDayIndex >= 0
                    ? `Day ${nextDayIndex + 1} of ${activePlan.days.length} · ${activePlan.days[nextDayIndex].ref}`
                    : 'Plan complete'}
              </span>
              <span className="progress">
                <i style={{ width: `${planPct}%` }} />
              </span>
            </span>
            <ChevronRight size={18} className="list-row__chev" aria-hidden="true" />
          </Link>
        </section>
      ) : null}

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Recent notes</h2>
          <Link to="/notes" className="section-link">
            All notes <ChevronRight size={14} aria-hidden="true" />
          </Link>
        </div>
        <div className="list">
          {recent.map((note) => (
            <NoteRow key={note.id} note={note} />
          ))}
        </div>
      </section>

      <p className="home-foot">
        {activeNotes.length} {activeNotes.length === 1 ? 'note' : 'notes'} · {ongoingPrayers} in prayer ·{' '}
        {profile.guest ? 'saved on this device' : 'synced with your account'}
      </p>
    </div>
  )
}
