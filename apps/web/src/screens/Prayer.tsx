import { useMemo, useState } from 'react'
import { CheckCircle2, Heart, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { EmptyState } from '../components/EmptyState'
import { useApp, useUI } from '../lib/store'
import { formatDate } from '../lib/dates'

const CATEGORIES = ['Personal', 'Family', 'Friends', 'Church', 'Ministry', 'Academics', 'Spiritual growth', 'Thanksgiving']

type Tab = 'ongoing' | 'answered' | 'archived'

export function Prayer() {
  const prayers = useApp((s) => s.prayers)
  const addPrayer = useApp((s) => s.addPrayer)
  const setPrayerStatus = useApp((s) => s.setPrayerStatus)
  const deletePrayer = useApp((s) => s.deletePrayer)
  const showToast = useUI((s) => s.showToast)

  const [topic, setTopic] = useState('')
  const [category, setCategory] = useState('Personal')
  const [tab, setTab] = useState<Tab>('ongoing')

  const counts = useMemo(
    () => ({
      ongoing: prayers.filter((p) => p.status === 'ongoing').length,
      answered: prayers.filter((p) => p.status === 'answered').length,
      archived: prayers.filter((p) => p.status === 'archived').length,
    }),
    [prayers],
  )

  const visible = prayers
    .filter((p) => p.status === tab)
    .sort((a, b) => b.date.localeCompare(a.date))

  const submit = () => {
    const t = topic.trim()
    if (!t) return
    addPrayer(t, category)
    setTopic('')
    setTab('ongoing')
    showToast('Prayer added')
  }

  return (
    <div className="screen">
      <PageHeader title="Prayer" sub="Bring it all to God — and remember what He has done." />

      <div className="prayer-compose">
        <label className="field">
          <span className="field__label">New prayer point</span>
          <textarea
            className="textarea"
            style={{ minHeight: 84 }}
            placeholder="Write your prayer, as long as you need…"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          />
        </label>
        <div className="prayer-compose__row">
          <div className="chips chips--wrap" role="group" aria-label="Prayer category">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                className="chip"
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <button type="button" className="btn btn--primary btn--block" onClick={submit} disabled={!topic.trim()}>
          Add prayer
        </button>
      </div>

      <div className="row row--between mt-16" style={{ marginBottom: 8 }}>
        <div className="seg" role="group" aria-label="Prayer status">
          {(['ongoing', 'answered', 'archived'] as Tab[]).map((t) => (
            <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t === 'ongoing' ? 'Ongoing' : t === 'answered' ? 'Answered' : 'Archived'} ({counts[t]})
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<Heart size={24} aria-hidden="true" />}
          title={
            tab === 'ongoing' ? 'No prayers in this list' : tab === 'answered' ? 'No answered prayers yet' : 'Nothing archived'
          }
          text={
            tab === 'ongoing'
              ? 'Write a prayer point above and keep it here as you pray through the week.'
              : tab === 'answered'
                ? 'When God answers, mark it answered so you can look back and remember.'
                : 'Archived prayers stay here out of the way.'
          }
        />
      ) : (
        <div className="prayer-list">
          {visible.map((p) => (
            <article key={p.id} className="card prayer-item">
              <div className="prayer-item__main">
                <h3 className="prayer-item__topic">{p.topic}</h3>
                <p className="list-row__meta">
                  {p.category} · added {formatDate(p.date)}
                  {p.status === 'answered' && p.answeredAt
                    ? ` · answered ${formatDate(new Date(p.answeredAt).toISOString().slice(0, 10))}`
                    : ''}
                </p>
                <button
                  type="button"
                  className="prayer-status"
                  data-status={p.status}
                  onClick={() => {
                    const next =
                      p.status === 'ongoing' ? 'answered' : p.status === 'answered' ? 'archived' : 'ongoing'
                    setPrayerStatus(p.id, next)
                    if (next === 'answered') {
                      showToast('Marked as answered — thank God for it')
                      setTab('answered')
                    }
                  }}
                >
                  {p.status === 'answered' ? <CheckCircle2 size={14} aria-hidden="true" /> : null}
                  {p.status === 'ongoing' ? 'Mark answered' : p.status === 'answered' ? 'Answered' : 'Archived'}
                </button>
              </div>
              <button
                type="button"
                className="btn btn--icon"
                aria-label={`Delete prayer: ${p.topic}`}
                onClick={() => {
                  deletePrayer(p.id)
                  showToast('Prayer removed')
                }}
              >
                <Trash2 size={17} />
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
