import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, Eye, EyeOff, PenLine } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { useApp, useUI } from '../lib/store'
import { verseOfDay } from '../lib/seed'

export function Growth() {
  const navigate = useNavigate()
  const addNote = useApp((s) => s.addNote)
  const showToast = useUI((s) => s.showToast)
  const [hidden, setHidden] = useState(false)
  const [memorised, setMemorised] = useState(false)
  const verse = verseOfDay()

  const startReflection = () => {
    const id = addNote({
      category: 'Meditation',
      title: `Reflection — ${verse.ref}`,
      scriptures: verse.ref,
      body: `<p>${verse.text}</p><h2>What does this mean for me today?</h2><p></p>`,
      plain: verse.text,
    })
    navigate(`/notes/${id}`)
  }

  return (
    <div className="screen">
      <PageHeader title="Growth centre" sub="Ways to stay in the Word this week — no streaks, no pressure." />

      <section className="growth-card">
        <div className="row row--between">
          <span className="growth-card__title">Verse to memorise</span>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setHidden((h) => !h)}
            aria-pressed={hidden}
          >
            {hidden ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
            {hidden ? 'Show verse' : 'Hide verse'}
          </button>
        </div>
        <p className="growth-card__text" style={{ fontFamily: 'var(--font-serif)', fontSize: '1.08rem' }}>
          {hidden ? '•••• •••• ••••' : `“${verse.text}”`}
        </p>
        <p className="verse-card__ref mt-8">
          {verse.ref}
          <span className="verse-card__trans">{verse.translation}</span>
        </p>
        <button
          type="button"
          className={memorised ? 'btn btn--secondary btn--sm mt-12' : 'btn btn--primary btn--sm mt-12'}
          onClick={() => {
            setMemorised((m) => !m)
            showToast(memorised ? 'Marked as still learning' : 'Marked as memorised')
          }}
        >
          <Check size={15} aria-hidden="true" />
          {memorised ? 'Memorised' : 'Mark as memorised'}
        </button>
      </section>

      <section className="growth-card">
        <span className="growth-card__title">Meditation</span>
        <p className="growth-card__text">
          “What does it mean that the Lord is my shepherd — and where do I need to let Him lead this
          week?”
        </p>
        <button type="button" className="btn btn--secondary btn--sm mt-12" onClick={startReflection}>
          <PenLine size={15} aria-hidden="true" />
          Write a reflection
        </button>
      </section>

      <section className="growth-card">
        <span className="growth-card__title">Weekly reflection</span>
        <p className="growth-card__text">
          Look back over your notes from the last seven days: what did God teach you, what did you
          obey, and what still needs prayer?
        </p>
        <p className="dim small mt-8">
          More growth activities — scripture memory scheduling and guided studies — arrive with the
          Growth module.
        </p>
      </section>
    </div>
  )
}
