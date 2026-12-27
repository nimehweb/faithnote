import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Bookmark, BookOpen, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { EmptyState } from '../components/EmptyState'
import { useApp, useUI } from '../lib/store'
import { parseReferences } from '../lib/books'

export function SavedVerses() {
  const navigate = useNavigate()
  const verses = useApp((s) => s.verses)
  const removeVerse = useApp((s) => s.removeVerse)
  const showToast = useUI((s) => s.showToast)

  return (
    <div className="screen">
      <div className="topbar">
        <button type="button" className="btn btn--icon" aria-label="Back to Bible" onClick={() => navigate('/bible')}>
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">Saved verses</span>
        <span style={{ width: 44 }} />
      </div>

      <PageHeader title="Saved verses" sub="Scriptures you have kept." />

      {verses.length === 0 ? (
        <EmptyState
          icon={<Bookmark size={24} aria-hidden="true" />}
          title="Nothing saved yet"
          text="Select a verse in the Bible reader and tap Save verse to keep it here."
          action={
            <button type="button" className="btn btn--primary" onClick={() => navigate('/bible')}>
              Open Bible
            </button>
          }
        />
      ) : (
        <div className="list" style={{ gap: 10 }}>
          {verses.map((v) => {
            const ref = parseReferences(v.ref)[0]
            return (
              <article key={v.id} className="card">
                <div className="row row--between">
                  <span className="verse-card__ref">{v.ref}</span>
                  <div className="row" style={{ gap: 2 }}>
                    {ref ? (
                      <button
                        type="button"
                        className="btn btn--icon"
                        aria-label={`Open ${v.ref} in the Bible`}
                        onClick={() =>
                          navigate(
                            `/bible?book=${encodeURIComponent(ref.book)}&chapter=${ref.chapter}${
                              ref.verse ? `&verse=${ref.verse}` : ''
                            }`,
                          )
                        }
                      >
                        <BookOpen size={17} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn--icon"
                      aria-label={`Remove ${v.ref}`}
                      onClick={() => {
                        removeVerse(v.id)
                        showToast('Verse removed')
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </div>
                <p style={{ fontFamily: 'var(--font-serif)', fontSize: '1.05rem', lineHeight: 1.65, marginTop: 6 }}>
                  {v.text}
                </p>
                <p className="dim small mt-8">{v.translation}</p>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
