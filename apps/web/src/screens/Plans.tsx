import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, Check, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { Select } from '../components/Select'
import { Sheet } from '../components/Sheet'
import { useApp, useUI } from '../lib/store'
import { BOOKS, parseReferences } from '../lib/books'
import { formatDate, isoDate } from '../lib/dates'
import { buildPlan, planDayState, todayIndex, type PlanScope } from '../lib/plans/allocate'
import { TOPIC_PLANS } from '../lib/plans/topic-plans'

function bibleLinkFor(ref: string): string {
  const parsed = parseReferences(ref)[0]
  if (!parsed) return '/bible'
  return `/bible?book=${encodeURIComponent(parsed.book)}&chapter=${parsed.chapter}${
    parsed.verse ? `&verse=${parsed.verse}` : ''
  }`
}

const SCOPE_OPTIONS: { value: PlanScope; label: string }[] = [
  { value: 'bible', label: 'Whole Bible' },
  { value: 'nt', label: 'New Testament' },
  { value: 'book', label: 'One book' },
  { value: 'topic', label: 'Topic plan (7 days)' },
]

export function Plans() {
  const plans = useApp((s) => s.plans)
  const createPlan = useApp((s) => s.createPlan)
  const showToast = useUI((s) => s.showToast)
  const navigate = useNavigate()

  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<PlanScope>('bible')
  const [days, setDays] = useState(365)
  const [book, setBook] = useState('John')
  const [topic, setTopic] = useState('faith')
  const [start, setStart] = useState(isoDate())
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)

  const built = useMemo(() => {
    try {
      return buildPlan({ scope, days, book, topic })
    } catch {
      return null
    }
  }, [scope, days, book, topic])

  const changeScope = (next: PlanScope) => {
    setScope(next)
    if (next === 'bible') setDays(365)
    if (next === 'nt') setDays(90)
    if (next === 'book') {
      const b = BOOKS.find((x) => x.name === book) ?? BOOKS[0]
      setDays(b.chapters)
    }
  }

  const submit = async () => {
    if (!built || busy) return
    setBusy(true)
    try {
      const id = await createPlan({
        title: title.trim() || built.title,
        description: built.description,
        type: built.type,
        scope: built.scope,
        days: built.days,
        start,
        plan_days: built.planDays,
      })
      setOpen(false)
      setTitle('')
      showToast('Reading plan created')
      navigate(`/plans/${id}`)
    } catch {
      showToast('Could not create the plan')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen">
      <PageHeader
        title="Reading plans"
        sub="Read with a goal, one day at a time."
        actions={
          <button type="button" className="btn btn--primary btn--sm" onClick={() => setOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            New plan
          </button>
        }
      />

      {plans.length === 0 ? (
        <div className="empty">
          <div className="empty__icon">
            <CalendarDays size={24} aria-hidden="true" />
          </div>
          <h3>No plans yet</h3>
          <p>Start with the whole Bible, the New Testament, one book, or a seven-day topic plan.</p>
          <button type="button" className="btn btn--primary" onClick={() => setOpen(true)}>
            <Plus size={16} aria-hidden="true" />
            Create a plan
          </button>
        </div>
      ) : null}

      {plans.map((p) => {
        const pct = Math.round((p.done.length / Math.max(1, p.days.length)) * 100)
        const complete = p.done.length >= p.days.length
        const today = todayIndex({ start: p.start, days: p.days.length, done: p.done })
        return (
          <Link key={p.id} to={`/plans/${p.id}`} className="plan-card">
            <div className="row row--between">
              <span className="plan-card__title">{p.title}</span>
              <ChevronRight size={18} className="list-row__chev" aria-hidden="true" />
            </div>
            <p className="plan-card__meta">{p.description}</p>
            <div className="progress">
              <i style={{ width: `${pct}%` }} />
            </div>
            <p className="dim small mt-8">
              {complete ? 'Complete' : `${p.done.length} of ${p.days.length} days`} · {pct}%
              {today >= 0 && !complete
                ? ` · Today: ${p.days[today]?.title ?? `Day ${today + 1}`}${p.days[today] ? ` — ${p.days[today].ref}` : ''}`
                : ''}
            </p>
          </Link>
        )
      })}

      <Sheet open={open} onClose={() => setOpen(false)} title="New reading plan">
        <div className="stack" style={{ display: 'grid', gap: 12 }}>
          <label className="field">
            <span className="field__label">What do you want to read?</span>
            <Select
              ariaLabel="Plan scope"
              value={scope}
              onChange={(v) => changeScope(v as PlanScope)}
              options={SCOPE_OPTIONS}
            />
          </label>

          {scope === 'book' ? (
            <label className="field">
              <span className="field__label">Book</span>
              <Select
                ariaLabel="Book"
                value={book}
                onChange={(v) => {
                  setBook(v)
                  const b = BOOKS.find((x) => x.name === v)
                  if (b) setDays(b.chapters)
                }}
                options={BOOKS.map((b) => ({ value: b.name, label: `${b.name} (${b.chapters} chapters)` }))}
              />
            </label>
          ) : null}

          {scope === 'topic' ? (
            <label className="field">
              <span className="field__label">Topic</span>
              <Select
                ariaLabel="Topic"
                value={topic}
                onChange={setTopic}
                options={Object.values(TOPIC_PLANS).map((t) => ({ value: t.key, label: t.title }))}
              />
            </label>
          ) : null}

          {scope !== 'topic' ? (
            <label className="field">
              <span className="field__label">Days</span>
              <input
                className="input"
                type="number"
                min={1}
                max={1189}
                value={days}
                onChange={(e) => setDays(Number(e.target.value) || 1)}
              />
            </label>
          ) : null}

          <label className="field">
            <span className="field__label">Start date</span>
            <input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>

          <label className="field">
            <span className="field__label">Plan title (optional)</span>
            <input
              className="input"
              placeholder={built?.title ?? ''}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          {built ? (
            <p className="dim small">
              {built.title} · {built.days} {built.days === 1 ? 'day' : 'days'} · starts{' '}
              {formatDate(start)}
            </p>
          ) : (
            <p className="dim small">Choose a scope and a number of days.</p>
          )}

          <div className="row">
            <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              style={{ flex: 1.4 }}
              disabled={!built || busy}
              onClick={submit}
            >
              {busy ? 'Creating…' : 'Create plan'}
            </button>
          </div>
        </div>
      </Sheet>
    </div>
  )
}

export function PlanDetail() {
  const { planId } = useParams<{ planId: string }>()
  const navigate = useNavigate()
  const plan = useApp((s) => s.plans.find((p) => p.id === planId))
  const togglePlanDay = useApp((s) => s.togglePlanDay)
  const deletePlan = useApp((s) => s.deletePlan)
  const showToast = useUI((s) => s.showToast)
  const [confirmOpen, setConfirmOpen] = useState(false)

  if (!plan) {
    return (
      <div className="screen">
        <div className="topbar">
          <button type="button" className="btn btn--icon" aria-label="Back to plans" onClick={() => navigate('/plans')}>
            <ArrowLeft size={20} />
          </button>
          <span className="topbar__title">Plan not found</span>
          <span style={{ width: 44 }} />
        </div>
        <div className="empty">
          <h3>This plan is not here</h3>
          <Link to="/plans" className="btn btn--primary">
            Back to plans
          </Link>
        </div>
      </div>
    )
  }

  const pct = Math.round((plan.done.length / Math.max(1, plan.days.length)) * 100)
  const nextIndex = plan.days.findIndex((_, i) => !plan.done.includes(i))
  const next = nextIndex >= 0 ? plan.days[nextIndex] : null
  const today = todayIndex({ start: plan.start, days: plan.days.length, done: plan.done })
  const startLabel = plan.start ? formatDate(plan.start) : null

  return (
    <div className="screen">
      <div className="topbar">
        <button type="button" className="btn btn--icon" aria-label="Back to plans" onClick={() => navigate('/plans')}>
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">Reading plan</span>
        <button
          type="button"
          className="btn btn--icon"
          aria-label="Delete plan"
          onClick={() => setConfirmOpen(true)}
        >
          <Trash2 size={19} />
        </button>
      </div>

      <header className="page-head">
        <div>
          <h1>{plan.title}</h1>
          <p className="page-head__sub">{plan.description}</p>
        </div>
      </header>

      <div className="progress">
        <i style={{ width: `${pct}%` }} />
      </div>
      <p className="dim small mt-8">
        {plan.done.length} of {plan.days.length} days complete · {pct}%
        {startLabel ? ` · started ${startLabel}` : ''}
      </p>

      {today >= 0 && next ? (
        <p className="muted small mt-8">
          Today is Day {today + 1} of {plan.days.length}
          {plan.done.includes(today)
            ? ' — already marked done.'
            : ` — ${plan.days[today].ref}.`}
        </p>
      ) : null}

      {next ? (
        <Link to={bibleLinkFor(next.ref)} className="btn btn--primary btn--block mt-16">
          Continue · {next.title} — {next.ref}
        </Link>
      ) : (
        <p className="muted small mt-16">Plan complete. Well done — you can revisit any day below.</p>
      )}

      <div className="plan-days">
        {plan.days.map((d, i) => {
          const done = plan.done.includes(i)
          const state = planDayState({ start: plan.start, days: plan.days.length, done: plan.done }, i)
          return (
            <div key={i} className="plan-day" data-done={done} data-state={state}>
              <button
                type="button"
                className="plan-day__check"
                aria-label={done ? `Mark ${d.title} as not done` : `Mark ${d.title} as done`}
                aria-pressed={done}
                onClick={() => togglePlanDay(plan.id, i)}
              >
                {done ? <Check size={16} aria-hidden="true" /> : null}
              </button>
              <div className="plan-day__main">
                <div className="plan-day__title">
                  {d.title}
                  {state === 'today' && !done ? (
                    <span className="badge badge--gold" style={{ marginLeft: 8 }}>
                      Today
                    </span>
                  ) : null}
                </div>
                <div className="plan-day__ref">{d.ref}</div>
                {d.summary ? <p className="plan-day__summary">{d.summary}</p> : null}
                {d.action ? <p className="plan-day__action">Action: {d.action}</p> : null}
              </div>
              <Link to={bibleLinkFor(d.ref)} className="btn btn--secondary btn--sm">
                Read
              </Link>
            </div>
          )
        })}
      </div>

      <Sheet open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Delete this plan?">
        <p className="muted small" style={{ marginBottom: 14 }}>
          “{plan.title}” and its progress will be removed. Your notes and highlights stay.
        </p>
        <div className="row">
          <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={() => setConfirmOpen(false)}>
            Keep plan
          </button>
          <button
            type="button"
            className="btn btn--danger"
            style={{ flex: 1, border: '1px solid var(--line)' }}
            onClick={() => {
              void deletePlan(plan.id)
              setConfirmOpen(false)
              showToast('Plan deleted')
              navigate('/plans')
            }}
          >
            <Trash2 size={16} aria-hidden="true" />
            Delete
          </button>
        </div>
      </Sheet>
    </div>
  )
}
