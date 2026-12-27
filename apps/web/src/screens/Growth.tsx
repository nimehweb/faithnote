import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookOpen, Check, Eye, EyeOff, PenLine, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { Select } from '../components/Select'
import { useApp, useUI } from '../lib/store'
import { repo } from '../lib/db/repository'
import { verseOfDay } from '../lib/seed'
import { formatDate, isoDate } from '../lib/dates'
import {
  MEMORY_INTERVALS,
  addMemoryItem,
  dueItems,
  newMemoryItem,
  removeMemoryItem,
  reviewItem,
  upcomingItems,
  type MemoryItem,
} from '../lib/memory'

const MEMORY_KEY = 'memory_v1'

const PROMPTS: { title: string; prompt: string }[] = [
  {
    title: 'The Shepherd',
    prompt: '“The LORD is my shepherd; I shall not want.” Where do I need to let Him lead this week?',
  },
  {
    title: 'Attention',
    prompt: '“Incline thine ear unto my sayings.” Which voices have had most of my attention this week, and what did they produce?',
  },
  {
    title: 'Gratitude',
    prompt: 'Name three ordinary things from today that were gifts from God.',
  },
  {
    title: 'Trust',
    prompt: 'What am I carrying that God has invited me to place in His hands?',
  },
  {
    title: 'Mercy',
    prompt: 'Where do I need to receive God’s mercy — and where do I need to give it?',
  },
  {
    title: 'Presence',
    prompt: 'Where did I notice God at work today, and where did I rush past Him?',
  },
  {
    title: 'Obedience',
    prompt: 'What is one small act of obedience God is asking of me this week?',
  },
]

function promptOfDay() {
  const now = new Date()
  const dayNumber = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000)
  return PROMPTS[dayNumber % PROMPTS.length]
}

export function Growth() {
  const navigate = useNavigate()
  const addNote = useApp((s) => s.addNote)
  const savedVerses = useApp((s) => s.verses)
  const notes = useApp((s) => s.notes)
  const activity = useApp((s) => s.activity)
  const prayers = useApp((s) => s.prayers)
  const plans = useApp((s) => s.plans)
  const showToast = useUI((s) => s.showToast)

  const today = isoDate()
  const verse = verseOfDay()
  const prompt = useMemo(() => promptOfDay(), [])

  const [items, setItems] = useState<MemoryItem[]>([])
  const [loaded, setLoaded] = useState(false)
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [pickRef, setPickRef] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    repo
      .getSetting<MemoryItem[]>(MEMORY_KEY, [])
      .then((saved) => {
        setItems(Array.isArray(saved) ? saved : [])
        setLoaded(true)
      })
      .catch(() => setLoaded(true))
  }, [])

  const persist = async (next: MemoryItem[]) => {
    setItems(next)
    try {
      await repo.setSetting(MEMORY_KEY, next)
    } catch {
      showToast('Could not save the memory list')
    }
  }

  const addItem = async (v: { ref: string; text: string; translation: string }) => {
    const item = newMemoryItem(v, today)
    const next = addMemoryItem(items, item)
    if (next.length === items.length) {
      showToast('That verse is already in your memory list')
      return
    }
    await persist(next)
    setAdding(false)
    showToast(`Added ${v.ref} — first review tomorrow`)
  }

  const review = async (item: MemoryItem, remembered: boolean) => {
    const updated = reviewItem(item, remembered, today)
    await persist(items.map((i) => (i.id === item.id ? updated : i)))
    const days = MEMORY_INTERVALS[updated.stage]
    showToast(
      remembered
        ? `Well done — next review in ${days} ${days === 1 ? 'day' : 'days'}`
        : 'Back to learning — it will come round again tomorrow',
    )
  }

  const due = dueItems(items, today)
  const upcoming = upcomingItems(items, today)

  // This week (quiet summary, no streaks)
  const weekAgo = isoDate(new Date(Date.now() - 6 * 86400000))
  const readDays = activity.filter((a) => a.day >= weekAgo && (a.bits & 1) !== 0).length
  const notesThisWeek = notes.filter((n) => n.updatedAt >= Date.now() - 7 * 86400000).length
  const answeredThisWeek = prayers.filter((p) => p.answeredAt && p.answeredAt >= Date.now() - 7 * 86400000).length
  const activePlan = plans.find((p) => p.done.length < p.days.length)

  const startReflection = () => {
    const id = addNote({
      category: 'Meditation',
      title: `Reflection — ${prompt.title}`,
      body: `<p><em>${prompt.prompt}</em></p><h2>What is God showing me?</h2><p></p>`,
      plain: prompt.prompt,
    })
    navigate(`/notes/${id}`)
  }

  return (
    <div className="screen">
      <PageHeader
        title="Growth centre"
        sub="Ways to stay in the Word this week — no streaks, no pressure."
      />

      <section className="growth-card">
        <div className="row row--between">
          <span className="growth-card__title">Scripture memory</span>
          {due.length > 0 ? <span className="badge badge--gold">{due.length} to review</span> : null}
        </div>

        {due.length === 0 ? (
          <p className="growth-card__text">
            {items.length === 0
              ? 'Add a verse to start memorising. Reviews come back after 1, 3, 7, 14, 30, 60 and 120 days.'
              : 'Nothing due today.'}
          </p>
        ) : (
          <div className="memory-list">
            {due.map((item) => (
              <article key={item.id} className="memory-item">
                <div className="row row--between">
                  <span className="verse-card__ref">
                    {item.ref}
                    <span className="verse-card__trans">{item.translation}</span>
                  </span>
                  <div className="row" style={{ gap: 2 }}>
                    <button
                      type="button"
                      className="btn btn--icon"
                      aria-label={revealed[item.id] ? `Hide ${item.ref}` : `Show ${item.ref}`}
                      onClick={() =>
                        setRevealed((r) => ({ ...r, [item.id]: !r[item.id] }))
                      }
                    >
                      {revealed[item.id] ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn--icon"
                      aria-label={`Remove ${item.ref} from memory`}
                      onClick={() => void persist(removeMemoryItem(items, item.id))}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <p className="memory-item__text">
                  {revealed[item.id] ? `“${item.text}”` : 'Try to say it from memory, then tap the eye to check.'}
                </p>
                <div className="row row--wrap mt-12">
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    onClick={() => void review(item, true)}
                  >
                    <Check size={15} aria-hidden="true" />
                    Remembered
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => void review(item, false)}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                    Still learning
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        {upcoming.length > 0 ? (
          <p className="dim small mt-12">
            {upcoming.length === 1 ? 'Next review:' : 'Next reviews:'}{' '}
            {upcoming
              .slice(0, 3)
              .map((i) => `${i.ref} (${formatDate(i.due)})`)
              .join(' · ')}
            {upcoming.length > 3 ? ` · +${upcoming.length - 3} more` : ''}
          </p>
        ) : null}

        <div className="row row--wrap mt-12">
          {items.some((i) => i.ref === verse.ref) ? (
            <span className="badge badge--gold">Today’s verse · {verse.ref} is in your memory list</span>
          ) : (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => void addItem({ ref: verse.ref, text: verse.text, translation: verse.translation })}
            >
              <Plus size={15} aria-hidden="true" />
              Add today’s verse ({verse.ref})
            </button>
          )}
          {savedVerses.length > 0 ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setAdding((a) => !a)}
              aria-expanded={adding}
            >
              <BookOpen size={15} aria-hidden="true" />
              Add from saved verses
            </button>
          ) : null}
        </div>

        {adding && savedVerses.length > 0 ? (
          <div className="row row--wrap mt-12">
            <div style={{ flex: 1, minWidth: 180 }}>
              <Select
                ariaLabel="Saved verse to memorise"
                value={pickRef || savedVerses[0].id}
                onChange={setPickRef}
                options={savedVerses.map((v) => ({ value: v.id, label: v.ref }))}
              />
            </div>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => {
                const v = savedVerses.find((x) => x.id === (pickRef || savedVerses[0].id))
                if (v) void addItem({ ref: v.ref, text: v.text, translation: v.translation })
              }}
            >
              Add
            </button>
          </div>
        ) : null}
        {!loaded ? <p className="dim small mt-8">Loading your memory list…</p> : null}
      </section>

      <section className="growth-card">
        <span className="growth-card__title">Meditation · {prompt.title}</span>
        <p className="growth-card__text">“{prompt.prompt}”</p>
        <button type="button" className="btn btn--secondary btn--sm mt-12" onClick={startReflection}>
          <PenLine size={15} aria-hidden="true" />
          Write a reflection
        </button>
      </section>

      <section className="growth-card">
        <span className="growth-card__title">This week</span>
        <p className="growth-card__text">
          {readDays === 0 && notesThisWeek === 0 && answeredThisWeek === 0
            ? 'Nothing recorded yet this week — open the Bible or write a note whenever you are ready.'
            : [
                readDays > 0 ? `You read the Bible on ${readDays} ${readDays === 1 ? 'day' : 'days'}` : null,
                notesThisWeek > 0 ? `wrote ${notesThisWeek} ${notesThisWeek === 1 ? 'note' : 'notes'}` : null,
                answeredThisWeek > 0
                  ? `marked ${answeredThisWeek} ${answeredThisWeek === 1 ? 'prayer' : 'prayers'} answered`
                  : null,
              ]
                .filter(Boolean)
                .join(', ') + '.'}
        </p>
        {activePlan ? (
          <p className="dim small mt-8">
            Current plan: {activePlan.title} · {activePlan.done.length} of {activePlan.days.length} days done.
          </p>
        ) : null}
      </section>
    </div>
  )
}
