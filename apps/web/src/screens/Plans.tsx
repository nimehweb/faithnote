import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, ChevronRight } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { useApp } from '../lib/store'
import { parseReferences } from '../lib/books'

export function Plans() {
  const plans = useApp((s) => s.plans)

  return (
    <div className="screen">
      <PageHeader title="Reading plans" sub="Read with a goal, one day at a time." />

      {plans.map((p) => {
        const pct = Math.round((p.done.length / p.days.length) * 100)
        const complete = p.done.length >= p.days.length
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
            </p>
          </Link>
        )
      })}

      <p className="home-foot">
        Create your own plan from any book of the Bible — arrives with the Bible database in Phase 3.
      </p>
    </div>
  )
}

function bibleLinkFor(ref: string): string {
  const parsed = parseReferences(ref)[0]
  if (!parsed) return '/bible'
  return `/bible?book=${encodeURIComponent(parsed.book)}&chapter=${parsed.chapter}${
    parsed.verse ? `&verse=${parsed.verse}` : ''
  }`
}

export function PlanDetail() {
  const { planId } = useParams<{ planId: string }>()
  const navigate = useNavigate()
  const plan = useApp((s) => s.plans.find((p) => p.id === planId))
  const togglePlanDay = useApp((s) => s.togglePlanDay)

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

  const pct = Math.round((plan.done.length / plan.days.length) * 100)
  const nextIndex = plan.days.findIndex((_, i) => !plan.done.includes(i))
  const next = nextIndex >= 0 ? plan.days[nextIndex] : null

  return (
    <div className="screen">
      <div className="topbar">
        <button type="button" className="btn btn--icon" aria-label="Back to plans" onClick={() => navigate('/plans')}>
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">Reading plan</span>
        <span style={{ width: 44 }} />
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
      </p>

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
          return (
            <div key={i} className="plan-day" data-done={done}>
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
                <div className="plan-day__title">{d.title}</div>
                <div className="plan-day__ref">{d.ref}</div>
              </div>
              <Link to={bibleLinkFor(d.ref)} className="btn btn--secondary btn--sm">
                Read
              </Link>
            </div>
          )
        })}
      </div>
    </div>
  )
}
