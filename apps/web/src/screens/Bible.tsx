import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  HardDriveDownload,
  MessageCircle,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { Select } from '../components/Select'
import { Sheet } from '../components/Sheet'
import { useApp, useUI } from '../lib/store'
import {
  downloadTranslation,
  loadChapter,
  offlineStatus,
  removeOfflineTranslation,
  searchBible,
  TRANSLATIONS,
  translationLabel,
  type OfflineStatus,
  type SearchHit,
  type Verse,
} from '../lib/bible'
import { BOOKS, findBook, parseReferences } from '../lib/books'
import type { HighlightColor, Translation } from '../lib/types'

const COLORS: { id: HighlightColor; label: string; css: string }[] = [
  { id: 'gold', label: 'Gold', css: 'var(--hl-gold)' },
  { id: 'green', label: 'Green', css: 'var(--hl-green)' },
  { id: 'blue', label: 'Blue', css: 'var(--hl-blue)' },
  { id: 'rose', label: 'Rose', css: 'var(--hl-rose)' },
]

export function Bible() {
  const [params, setParams] = useSearchParams()
  const bible = useApp((s) => s.bible)
  const setBible = useApp((s) => s.setBible)
  const highlights = useApp((s) => s.highlights)
  const setHighlight = useApp((s) => s.setHighlight)
  const setVerseNote = useApp((s) => s.setVerseNote)
  const savedVerses = useApp((s) => s.verses)
  const saveVerse = useApp((s) => s.saveVerse)
  const recordReading = useApp((s) => s.recordReading)
  const showToast = useUI((s) => s.showToast)

  const { translation, book, chapter } = bible
  const [verses, setVerses] = useState<Verse[] | null>(null)
  const [chapterSource, setChapterSource] = useState<string | null>(null)
  const [compareVerses, setCompareVerses] = useState<Verse[] | null>(null)
  const [compare, setCompare] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [selectedVerse, setSelectedVerse] = useState<number | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')

  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchSource, setSearchSource] = useState<'network' | 'offline' | null>(null)

  const [offline, setOffline] = useState<OfflineStatus | null>(null)
  const [downloading, setDownloading] = useState<{ done: number; total: number; verses: number } | null>(null)

  const bookRef = findBook(book) ?? BOOKS[0]
  const otherTr: Translation = translation === 'WEB' ? 'KJV' : 'WEB'
  const appliedParams = useRef(false)

  // Deep links: /bible?book=Proverbs&chapter=4&verse=20
  useEffect(() => {
    if (appliedParams.current) return
    appliedParams.current = true
    const b = params.get('book')
    const c = params.get('chapter')
    const v = params.get('verse')
    if (!b || !c) return
    const parsedBook = findBook(b)
    if (!parsedBook) return
    const ch = Math.max(1, Math.min(parsedBook.chapters, Number(c) || 1))
    setBible({ book: parsedBook.name, chapter: ch })
    if (v) setSelectedVerse(Number(v) || null)
    setParams({}, { replace: true })
  }, [params, setParams, setBible])

  // Offline pack status for the current translation
  useEffect(() => {
    let cancelled = false
    offlineStatus(translation)
      .then((s) => {
        if (!cancelled) setOffline(s)
      })
      .catch(() => {
        if (!cancelled) setOffline(null)
      })
    return () => {
      cancelled = true
    }
  }, [translation, downloading])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    loadChapter(translation, book, chapter)
      .then((res) => {
        if (cancelled) return
        setVerses(res.verses)
        setChapterSource(res.source)
        setLoading(false)
        recordReading()
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setVerses(null)
        setError(err instanceof Error ? err.message : 'Could not load this chapter')
        setLoading(false)
      })

    if (compare) {
      loadChapter(otherTr, book, chapter)
        .then((res) => {
          if (!cancelled) setCompareVerses(res.verses)
        })
        .catch(() => {
          if (!cancelled) setCompareVerses(null)
        })
    } else {
      setCompareVerses(null)
    }

    return () => {
      cancelled = true
    }
    // recordReading is stable in the store
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [translation, book, chapter, compare, otherTr, reloadKey])

  useEffect(() => {
    if (!selectedVerse || loading || !verses) return
    const el = document.getElementById(`v-${selectedVerse}`)
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [selectedVerse, loading, verses])

  const chapterOptions = useMemo(
    () => Array.from({ length: bookRef.chapters }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
    [bookRef.chapters],
  )

  const goTo = (nextBook: string, nextChapter: number) => {
    const b = findBook(nextBook) ?? BOOKS[0]
    const ch = Math.max(1, Math.min(b.chapters, nextChapter))
    setSelectedVerse(null)
    setSheetOpen(false)
    setBible({ book: b.name, chapter: ch })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const stepChapter = (delta: number) => {
    let idx = BOOKS.findIndex((b) => b.name === bookRef.name)
    let ch = chapter + delta
    if (ch > bookRef.chapters) {
      idx = Math.min(BOOKS.length - 1, idx + 1)
      ch = 1
    } else if (ch < 1) {
      idx = Math.max(0, idx - 1)
      ch = BOOKS[idx].chapters
    }
    goTo(BOOKS[idx].name, ch)
  }

  const onSearch = async (e: FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (!q) return
    const refs = parseReferences(q)
    if (refs.length > 0) {
      const r = refs[0]
      setQuery('')
      setBible({ book: r.book, chapter: r.chapter })
      setSelectedVerse(r.verse ?? null)
      return
    }
    setSearching(true)
    setHits(null)
    try {
      const res = await searchBible(translation, q)
      setHits(res.hits)
      setSearchSource(res.source)
      if (res.hits.length === 0) {
        showToast(
          res.source === 'offline'
            ? 'No matches in your downloaded books'
            : 'No verses match that search',
        )
      }
    } catch {
      showToast('Search failed — try again when online')
    } finally {
      setSearching(false)
    }
  }

  const onDownload = async () => {
    if (downloading) return
    setDownloading({ done: 0, total: BOOKS.length, verses: 0 })
    try {
      const versesCount = await downloadTranslation(translation, (done, total, versesSoFar) =>
        setDownloading({ done, total, verses: versesSoFar }),
      )
      showToast(`${translation} saved for offline reading (${versesCount.toLocaleString()} verses)`)
    } catch (err) {
      showToast(err instanceof Error ? `Download failed: ${err.message}` : 'Download failed')
    } finally {
      setDownloading(null)
    }
  }

  const onRemoveOffline = async () => {
    try {
      await removeOfflineTranslation(translation)
      setOffline(await offlineStatus(translation))
      showToast(`${translation} offline copy removed`)
    } catch {
      showToast('Could not remove the offline copy')
    }
  }

  const selected = selectedVerse ? verses?.find((v) => v.v === selectedVerse) : null
  const hl = selectedVerse
    ? highlights.find((h) => h.id === `${translation}:${book}:${chapter}:${selectedVerse}`)
    : undefined
  const refLabel = selectedVerse ? `${book} ${chapter}:${selectedVerse}` : ''
  const isSaved = selectedVerse
    ? savedVerses.some((v) => v.ref === refLabel && v.translation === translation)
    : false

  const openVerse = (verse: number) => {
    setSelectedVerse(verse)
    const existing = highlights.find((h) => h.id === `${translation}:${book}:${chapter}:${verse}`)
    setNoteDraft(existing?.note ?? '')
    setSheetOpen(true)
  }

  return (
    <div className="screen">
      <PageHeader
        title="Bible"
        sub="Read, search and keep what speaks to you."
        actions={
          <Link to="/verses" className="btn btn--secondary btn--sm">
            <Bookmark size={15} aria-hidden="true" />
            Saved ({savedVerses.length})
          </Link>
        }
      />

      <form className="search" role="search" onSubmit={onSearch}>
        <span className="sr-only">Search the Bible</span>
        <Search size={18} aria-hidden="true" />
        <input
          className="input"
          type="search"
          placeholder="Search a word, phrase or reference"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            if (hits) setHits(null)
          }}
        />
      </form>

      {searching ? (
        <p className="muted small mt-12" aria-busy="true">
          Searching {translation}…
        </p>
      ) : null}

      {hits !== null ? (
        <div className="card mt-12">
          <div className="row row--between" style={{ marginBottom: 6 }}>
            <span className="section-title">
              Search results · {hits.length}
              {searchSource === 'offline' ? ' · offline' : ''}
            </span>
            <button type="button" className="btn btn--icon" aria-label="Close results" onClick={() => setHits(null)}>
              <X size={18} />
            </button>
          </div>
          {hits.length === 0 ? (
            <p className="muted small">
              {searchSource === 'offline'
                ? 'No matches in your downloaded books. Download the translation for offline search, or try when online.'
                : 'No verses match that search. Try fewer or different words.'}
            </p>
          ) : (
            <div className="list">
              {hits.map((h) => (
                <button
                  key={`${h.bookNumber}-${h.chapter}-${h.verse}`}
                  type="button"
                  className="list-row"
                  onClick={() => {
                    setHits(null)
                    setQuery('')
                    setBible({ book: h.book, chapter: h.chapter })
                    setSelectedVerse(h.verse)
                  }}
                >
                  <span className="list-row__main">
                    <span className="list-row__title">
                      {h.book} {h.chapter}:{h.verse}
                    </span>
                    <span className="list-row__snippet">{h.text}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <div className="bible-bar mt-12">
        <Select
          ariaLabel="Book"
          value={bookRef.name}
          onChange={(v) => goTo(v, 1)}
          options={BOOKS.map((b) => ({ value: b.name, label: b.name }))}
        />
        <Select
          ariaLabel="Chapter"
          value={String(chapter)}
          onChange={(v) => goTo(bookRef.name, Number(v))}
          options={chapterOptions}
        />
      </div>

      <div className="row row--between row--wrap">
        <Select
          ariaLabel="Translation"
          value={translation}
          onChange={(v) => setBible({ translation: v as Translation })}
          options={TRANSLATIONS.map((t) => ({ value: t.id, label: t.id }))}
          className="bible-tr"
        />
        <button
          type="button"
          className="chip"
          aria-pressed={compare}
          onClick={() => setCompare((c) => !c)}
        >
          Compare {otherTr}
        </button>
      </div>

      <div className="bible-nav">
        <button
          type="button"
          className="btn btn--icon"
          aria-label="Previous chapter"
          onClick={() => stepChapter(-1)}
        >
          <ChevronLeft size={20} />
        </button>
        <div style={{ textAlign: 'center' }}>
          <h2>
            {bookRef.name} {chapter}
          </h2>
          <p className="bible-nav__meta">
            {translationLabel(translation)}
            {compare ? ` · with ${otherTr}` : ''}
            {chapterSource === 'offline' || chapterSource === 'cache' ? ' · offline' : ''}
          </p>
        </div>
        <button
          type="button"
          className="btn btn--icon"
          aria-label="Next chapter"
          onClick={() => stepChapter(1)}
        >
          <ChevronRight size={20} />
        </button>
      </div>

      {loading ? (
        <p className="muted small mt-24" aria-busy="true">
          Loading {bookRef.name} {chapter}…
        </p>
      ) : error ? (
        <div className="card mt-16">
          <p className="small">
            {bookRef.name} {chapter} could not load. You may be offline and this chapter is not
            downloaded yet.
          </p>
          <p className="dim small mt-8">{error}</p>
          <button
            type="button"
            className="btn btn--secondary btn--sm mt-12"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Try again
          </button>
        </div>
      ) : verses ? (
        <div className="bible-verses">
          {verses.map((v) => {
            const h = highlights.find((x) => x.id === `${translation}:${book}:${chapter}:${v.v}`)
            const cv = compareVerses?.find((x) => x.v === v.v)
            return (
              <button
                key={v.v}
                id={`v-${v.v}`}
                type="button"
                className="verse"
                aria-pressed={selectedVerse === v.v}
                onClick={() => openVerse(v.v)}
              >
                <span className="verse__text">
                  <span className="verse__num">{v.v}</span>
                  <span className={h ? `hl-${h.color}` : undefined}>{v.t}</span>
                </span>
                {cv ? (
                  <span className="verse__compare">
                    <small>{otherTr}</small>
                    {cv.t}
                  </span>
                ) : null}
                {h?.note ? (
                  <span className="verse__note">
                    <StickyNote size={13} aria-hidden="true" />
                    {h.note}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="bible-foot">
        {downloading ? (
          <>
            <button type="button" className="btn btn--secondary btn--sm" disabled>
              <HardDriveDownload size={15} aria-hidden="true" />
              Saving {translation}… {downloading.done}/{downloading.total} books
            </button>
            <div className="progress" aria-hidden="true">
              <i style={{ width: `${Math.round((downloading.done / downloading.total) * 100)}%` }} />
            </div>
            <p className="dim small">
              {downloading.verses.toLocaleString()} verses stored on this device. Keep the app open.
            </p>
          </>
        ) : offline?.complete ? (
          <div className="row row--wrap">
            <span className="badge badge--ok">
              <Check size={12} aria-hidden="true" /> {translation} available offline
            </span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={onRemoveOffline}>
              <Trash2 size={14} aria-hidden="true" />
              Remove offline copy
            </button>
          </div>
        ) : (
          <button type="button" className="btn btn--secondary btn--sm" onClick={onDownload}>
            <Download size={15} aria-hidden="true" />
            Download {translation} for offline
          </button>
        )}
        <p className="dim small">
          {offline && offline.books > 0 && !offline.complete
            ? `${offline.books} of ${offline.total} books saved offline. `
            : ''}
          Public-domain translations: KJV, WEB, BSB, ASV, YLT. Chapters you open are kept for
          offline reading.
        </p>
      </div>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={refLabel}>
        {selected ? (
          <>
            <p className="verse__text" style={{ fontFamily: 'var(--font-serif)', fontSize: '1.1rem' }}>
              {selected.t}
            </p>
            <p className="dim small mt-8">
              {translationLabel(translation)} · public domain
            </p>

            <div className="row row--between mt-16">
              <span className="field__label">Highlight</span>
              <div className="color-dots">
                {COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="color-dot"
                    style={{ background: c.css }}
                    aria-label={`Highlight ${c.label}`}
                    aria-pressed={hl?.color === c.id}
                    onClick={() => {
                      setHighlight(translation, book, chapter, selected.v, c.id)
                      showToast('Highlighted')
                    }}
                  />
                ))}
                {hl ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => {
                      setHighlight(translation, book, chapter, selected.v, null)
                      showToast('Highlight removed')
                    }}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            </div>

            <div className="row row--wrap mt-16">
              <button
                type="button"
                className="btn btn--primary btn--sm"
                onClick={() => {
                  if (isSaved) {
                    showToast('Already saved')
                    return
                  }
                  saveVerse({ ref: refLabel, text: selected.t, translation })
                  showToast('Verse saved')
                }}
              >
                {isSaved ? <BookmarkCheck size={15} aria-hidden="true" /> : <Bookmark size={15} aria-hidden="true" />}
                {isSaved ? 'Saved' : 'Save verse'}
              </button>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => {
                  navigator.clipboard
                    .writeText(`“${selected.t}” — ${refLabel} (${translation})`)
                    .then(() => showToast('Copied'))
                    .catch(() => showToast('Could not copy'))
                }}
              >
                <Copy size={15} aria-hidden="true" />
                Copy
              </button>
              <Link
                to={`/faith-ai?mode=explain&ref=${encodeURIComponent(refLabel)}`}
                className="btn btn--secondary btn--sm"
                onClick={() => setSheetOpen(false)}
              >
                <MessageCircle size={15} aria-hidden="true" />
                Ask Faith AI
              </Link>
            </div>

            <label className="field mt-16">
              <span className="field__label">Note on this verse</span>
              <textarea
                className="textarea"
                style={{ minHeight: 76 }}
                placeholder="Why does this verse matter to you?"
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="btn btn--secondary btn--sm mt-8"
              onClick={() => {
                setVerseNote(translation, book, chapter, selected.v, noteDraft.trim())
                showToast(noteDraft.trim() ? 'Note saved' : 'Note removed')
                setSheetOpen(false)
              }}
            >
              <Check size={15} aria-hidden="true" />
              Save note
            </button>
          </>
        ) : null}
      </Sheet>
    </div>
  )
}
