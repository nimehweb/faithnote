import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Editor as TiptapEditor } from '@tiptap/react'
import {
  ArrowLeft,
  BookOpen,
  BookmarkPlus,
  Check,
  ExternalLink,
  FilePlus2,
  Info,
  Link2,
  Mic,
  Pause,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import { Editor } from '../components/Editor'
import { Sheet } from '../components/Sheet'
import { useApp, useUI } from '../lib/store'
import { useAuth } from '../lib/auth'
import { useNoteAutosave } from '../lib/useNoteAutosave'
import { useMediaQuery } from '../lib/useMediaQuery'
import { formatClock } from '../lib/dates'
import { repo } from '../lib/db/repository'
import {
  AI_ENABLED,
  askFaithAi,
  getAiUsage,
  suggestFromTranscript,
  transcribeChunk,
  type AiUsageFeature,
  type AskResult,
} from '../lib/ai'
import {
  FROM_DB_KIND,
  KIND_LABEL,
  MODE_META,
  SOURCE_LABEL,
  TO_DB_KIND,
  faithAiErrorMessage,
  suggestionAskInput,
  suggestionHtml,
} from '../lib/faith-ai'
import { ChunkRecorder, DEFAULT_CHUNK_MS } from '../lib/recorder'
import {
  LiveNotesController,
  type LiveNotesState,
  type LiveSuggestion,
  type TranscriptSegment,
} from '../lib/live-notes'

const SESSION_NOTE_KEY = 'smart_notes_note_id'

const INITIAL_LIVE: LiveNotesState = {
  phase: 'idle',
  pauseReason: null,
  segments: [],
  suggestions: [],
  transcribing: false,
  suggesting: false,
  elapsed: 0,
  usage: {},
  notice: null,
  suggestPaused: false,
  queueLength: 0,
  summary: '',
}

function formatRemaining(usage: AiUsageFeature | { remaining: number } | null | undefined, unit: 'min' | 'count'): string {
  if (!usage) return ''
  if (unit === 'min') return `${Math.max(0, Math.floor(usage.remaining / 60))} min`
  return `${Math.max(0, usage.remaining)}`
}

export function SmartNotes() {
  const navigate = useNavigate()
  const hydrated = useApp((s) => s.hydrated)
  const addNote = useApp((s) => s.addNote)
  const updateNote = useApp((s) => s.updateNote)
  const showToast = useUI((s) => s.showToast)
  const userId = useAuth((s) => s.userId)
  const authReady = useAuth((s) => s.ready)
  const isDesktop = useMediaQuery('(min-width: 1024px)')

  const [noteId, setNoteId] = useState('')
  const note = useApp((s) => s.notes.find((n) => n.id === noteId))
  const { status, onChange, flush } = useNoteAutosave(noteId)

  const [live, setLive] = useState<LiveNotesState>(INITIAL_LIVE)
  const liveRef = useRef<LiveNotesState>(INITIAL_LIVE)
  const controllerRef = useRef<LiveNotesController | null>(null)
  const [starting, setStarting] = useState(false)
  const [editor, setEditor] = useState<TiptapEditor | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [explain, setExplain] = useState<
    Record<string, { mode: 'sermon_point' | 'related'; loading: boolean; result?: AskResult; error?: string }>
  >({})
  const translation = useApp((s) => s.bible.translation)
  const [accountUsage, setAccountUsage] = useState<AiUsageFeature[] | null>(null)
  const transcriptRef = useRef<HTMLDivElement | null>(null)
  const persistTimer = useRef<number | null>(null)

  // ---- the current Smart Notes note (reused across reloads) ------------------------------
  useEffect(() => {
    if (!hydrated) return
    let cancelled = false
    ;(async () => {
      let id = ''
      try {
        id = await repo.getSetting<string>(SESSION_NOTE_KEY, '')
      } catch {
        id = ''
      }
      const existing = id ? useApp.getState().notes.find((n) => n.id === id) : undefined
      if (!existing) {
        id = addNote({ category: 'Sermon', title: '' })
        void repo.setSetting(SESSION_NOTE_KEY, id).catch(() => {})
      }
      if (!cancelled) setNoteId(id)
    })()
    return () => {
      cancelled = true
    }
  }, [hydrated, addNote])

  // ---- persistence of transcript + suggestions ------------------------------------------
  const persistNow = useCallback(async (id: string, state: LiveNotesState) => {
    if (!id) return
    const segments = state.segments.map((seg, i) => ({
      start_ms: seg.at * 1000,
      end_ms:
        i + 1 < state.segments.length
          ? state.segments[i + 1].at * 1000
          : Math.max(seg.at * 1000 + 1000, state.elapsed * 1000),
      text: seg.text,
    }))
    const suggestions = state.suggestions.map((s) => ({
      kind: TO_DB_KIND[s.kind],
      title: s.title,
      text: s.content,
      refs: s.scripture
        ? [
            {
              ref: s.scripture.ref,
              verified: s.scripture.verified,
              text: s.scripture.text ?? undefined,
              translation: s.scripture.translation,
            },
          ]
        : [],
      source: s.source,
      status: s.status,
    }))
    if (segments.length === 0 && suggestions.length === 0) return
    try {
      await repo.saveSermonSession({
        noteId: id,
        segments,
        suggestions,
        durationS: state.elapsed,
        summary: state.summary,
      })
    } catch {
      // local persistence is best-effort; the note itself is autosaved separately
    }
  }, [])

  const schedulePersist = useCallback(
    (id: string, state: LiveNotesState) => {
      if (persistTimer.current) window.clearTimeout(persistTimer.current)
      persistTimer.current = window.setTimeout(() => {
        persistTimer.current = null
        void persistNow(id, state)
      }, 900)
    },
    [persistNow],
  )

  // ---- controller lifecycle for the current note ----------------------------------------
  useEffect(() => {
    if (!noteId) return
    const controller = new LiveNotesController({
      createRecorder: (cb) =>
        new ChunkRecorder({
          chunkMs: DEFAULT_CHUNK_MS,
          onChunk: cb.onChunk,
          onError: cb.onError,
        }),
      transcribe: (blob, durationMs) => transcribeChunk(blob, { durationMs }),
      suggest: (args) => suggestFromTranscript(args),
      isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
      onState: (state) => {
        liveRef.current = state
        setLive(state)
      },
      onPersist: (state) => schedulePersist(noteId, state),
    })
    controllerRef.current = controller
    setLive(controller.getState())
    setEditingId(null)
    setExplain({})

    let cancelled = false
    repo
      .getSermonSession(noteId)
      .then(({ transcript, suggestions }) => {
        if (cancelled || controllerRef.current !== controller) return
        const segments: TranscriptSegment[] = (transcript?.segments ?? []).map((seg, i) => ({
          id: `saved-${i}`,
          at: Math.max(0, Math.round((seg.start_ms ?? 0) / 1000)),
          text: seg.text,
        }))
        const restored: LiveSuggestion[] = suggestions.map((row) => {
          const kind = FROM_DB_KIND[row.kind] ?? 'point'
          const ref = row.refs?.[0]
          return {
            id: row.id,
            kind,
            title: row.title || KIND_LABEL[kind],
            content: row.text,
            source: row.source,
            scripture: ref
              ? {
                  ref: ref.ref,
                  text: ref.text ?? null,
                  translation: ref.translation ?? 'KJV',
                  verified: !!ref.verified,
                }
              : null,
            status: row.status,
            createdAt: row.created_at,
          }
        })
        if (segments.length > 0 || restored.length > 0) controller.hydrate({ segments, suggestions: restored })
      })
      .catch(() => {})

    return () => {
      cancelled = true
      if (persistTimer.current) {
        window.clearTimeout(persistTimer.current)
        persistTimer.current = null
        void persistNow(noteId, liveRef.current)
      }
      controller.destroy()
      if (controllerRef.current === controller) controllerRef.current = null
    }
  }, [noteId, persistNow, schedulePersist])

  // tick the elapsed clock while listening
  useEffect(() => {
    if (live.phase !== 'listening') return
    const timer = window.setInterval(() => controllerRef.current?.tick(), 1000)
    return () => window.clearInterval(timer)
  }, [live.phase])

  // connection changes
  useEffect(() => {
    const onOnline = () => controllerRef.current?.handleOnline()
    const onOffline = () => controllerRef.current?.handleOffline()
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  // today's usage from the Worker (shown even before listening starts)
  const refreshUsage = useCallback(() => {
    if (!userId || !AI_ENABLED) {
      setAccountUsage(null)
      return
    }
    getAiUsage()
      .then((u) => setAccountUsage(u.features))
      .catch(() => {})
  }, [userId])

  useEffect(() => {
    refreshUsage()
  }, [refreshUsage])

  // keep the live transcript scrolled to the newest segment
  useEffect(() => {
    const el = transcriptRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [live.segments.length])

  // ---- actions --------------------------------------------------------------------------
  const startListening = async () => {
    const controller = controllerRef.current
    if (!controller || starting) return
    if (!userId) {
      showToast('Sign in to use AI listening — your notes keep working without it')
      return
    }
    if (!AI_ENABLED) {
      showToast('AI is turned off in this build')
      return
    }
    if (!ChunkRecorder.isSupported()) {
      showToast('This browser cannot record audio. Try Chrome, Edge or Safari.')
      return
    }
    setStarting(true)
    try {
      await controller.start()
    } finally {
      setStarting(false)
      refreshUsage()
    }
  }

  const toggleMic = () => {
    const controller = controllerRef.current
    if (!controller) return
    if (live.phase === 'listening') controller.pause()
    else if (live.phase === 'paused') controller.resume()
    else void startListening()
  }

  const stopListening = () => {
    controllerRef.current?.stop()
    refreshUsage()
  }

  const addToNote = (s: LiveSuggestion, contentOverride?: string) => {
    if (!editor || editor.isDestroyed) {
      showToast('The editor is still loading')
      return
    }
    const item = contentOverride ? { ...s, content: contentOverride } : s
    editor.chain().focus('end').insertContent(suggestionHtml(item)).run()
    updateNote(noteId, { body: editor.getHTML(), plain: editor.getText() })
    controllerRef.current?.setSuggestionStatus(s.id, 'accepted')
    setEditingId(null)
    showToast('Added to your note')
  }

  const reject = (id: string) => {
    controllerRef.current?.setSuggestionStatus(id, 'rejected')
    if (editingId === id) setEditingId(null)
  }

  const toggleSave = (s: LiveSuggestion) => {
    controllerRef.current?.setSuggestionStatus(s.id, s.status === 'saved' ? 'new' : 'saved')
  }

  const toggleExplain = (s: LiveSuggestion, mode: 'sermon_point' | 'related') => {
    const current = explain[s.id]
    if (current && current.mode === mode) {
      setExplain((map) => {
        const next = { ...map }
        delete next[s.id]
        return next
      })
      return
    }
    setExplain((map) => ({ ...map, [s.id]: { mode, loading: true } }))
    askFaithAi({
      mode,
      input: suggestionAskInput(s),
      ref: s.scripture?.verified ? s.scripture.ref : undefined,
      translation,
    })
      .then((res) => setExplain((map) => ({ ...map, [s.id]: { mode, loading: false, result: res } })))
      .catch((err) =>
        setExplain((map) => ({
          ...map,
          [s.id]: { mode, loading: false, error: faithAiErrorMessage(err) },
        })),
      )
  }

  const newSession = () => {
    controllerRef.current?.stop()
    const id = addNote({ category: 'Sermon', title: '' })
    void repo.setSetting(SESSION_NOTE_KEY, id).catch(() => {})
    setNoteId(id)
    showToast('Started a new sermon note')
  }

  // ---- derived --------------------------------------------------------------------------
  const pendingCount = live.suggestions.filter((s) => s.status === 'new').length
  const visibleSuggestions = live.suggestions.filter((s) => s.status !== 'rejected')
  const transcribeUsage =
    live.usage.transcribe ?? accountUsage?.find((f) => f.feature === 'transcribe') ?? null
  const suggestUsage =
    live.usage.suggest ?? accountUsage?.find((f) => f.feature === 'suggest') ?? null
  const signedOut = authReady && !userId

  const banner = (() => {
    if (!authReady) return null
    if (signedOut) {
      return (
        <div className="sn-banner" data-tone="info" role="status">
          <Info size={15} aria-hidden="true" />
          <span>
            AI listening needs a Faith Note account.{' '}
            <Link to="/welcome" className="sn-link">
              Sign in
            </Link>{' '}
            to turn it on — you can keep writing notes without one.
          </span>
        </div>
      )
    }
    if (!AI_ENABLED) {
      return (
        <div className="sn-banner" data-tone="info" role="status">
          <Info size={15} aria-hidden="true" />
          <span>AI features are turned off in this build. Manual notes work as normal.</span>
        </div>
      )
    }
    if (live.notice) {
      return (
        <div className="sn-banner" data-tone={live.notice.tone} role="status">
          <Info size={15} aria-hidden="true" />
          <span style={{ flex: 1 }}>{live.notice.text}</span>
          <button
            type="button"
            className="btn btn--icon"
            style={{ width: 26, minHeight: 26 }}
            aria-label="Dismiss message"
            onClick={() => controllerRef.current?.clearNotice()}
          >
            <X size={14} />
          </button>
        </div>
      )
    }
    return (
      <div className="sn-banner" data-tone="info" role="status">
        <Info size={15} aria-hidden="true" />
        <span>
          AI listening sends short audio chunks to Cloudflare Workers AI for transcription. Audio is
          not saved, and your writing never stops if listening does.
        </span>
      </div>
    )
  })()

  const panel = (
    <>
      <div className="sn-panel__head">
        <span className="sn-panel__title">Transcript &amp; suggestions</span>
        {pendingCount > 0 ? <span className="badge badge--gold">{pendingCount} new</span> : null}
      </div>

      <div className="transcript" aria-live="polite" ref={transcriptRef}>
        {live.segments.length === 0 ? (
          <p className="dim">
            {live.transcribing
              ? 'Listening… the first words appear after the first chunk is transcribed.'
              : 'Start listening to see the live transcript here.'}
          </p>
        ) : (
          live.segments.map((seg) => (
            <p key={seg.id}>
              <time>{formatClock(seg.at)}</time>
              <span>{seg.text}</span>
            </p>
          ))
        )}
      </div>

      <div className="sn-live-meta">
        {live.transcribing ? <span>Transcribing chunk…</span> : null}
        {live.queueLength > 0 ? <span>{live.queueLength} queued</span> : null}
        {live.suggesting ? <span>Looking for suggestions…</span> : null}
        {live.suggestPaused ? <span>AI suggestions paused — transcript continues.</span> : null}
      </div>

      {visibleSuggestions.length === 0 ? (
        <p className="dim small" style={{ marginTop: 14 }}>
          Suggestions appear here as the sermon is transcribed — separately from your notes, so
          nothing is added unless you choose Add.
        </p>
      ) : (
        <div className="suggestions">
          {visibleSuggestions.map((s) => (
            <article key={s.id} className="suggestion" data-status={s.status}>
              <div className="suggestion__top">
                <span className="suggestion__kind">{KIND_LABEL[s.kind]}</span>
                <button
                  type="button"
                  className="btn btn--icon"
                  style={{ width: 30, minHeight: 30 }}
                  aria-label={`Reject ${s.title}`}
                  onClick={() => reject(s.id)}
                >
                  <X size={15} />
                </button>
              </div>

              {editingId === s.id ? (
                <>
                  <label className="field">
                    <span className="sr-only">Edit suggestion</span>
                    <textarea
                      className="textarea suggestion__edit"
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                    />
                  </label>
                  <div className="suggestion__actions">
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      disabled={!editDraft.trim()}
                      onClick={() => {
                        const text = editDraft.trim()
                        controllerRef.current?.updateSuggestion(s.id, { content: text })
                        addToNote(s, text)
                      }}
                    >
                      <Plus size={14} aria-hidden="true" />
                      Save &amp; add to note
                    </button>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="suggestion__title">{s.title}</p>
                  <p className="suggestion__text">{s.content}</p>
                </>
              )}

              {s.scripture ? (
                <div className="suggestion__ref" data-verified={s.scripture.verified}>
                  <strong>
                    {s.scripture.ref} · {s.scripture.translation}
                  </strong>
                  <span>
                    {s.scripture.verified && s.scripture.text
                      ? s.scripture.text
                      : 'Not found in the Bible database — check this reference before using it.'}
                  </span>
                </div>
              ) : null}

              <p className="suggestion__source">
                AI suggestion · {SOURCE_LABEL[s.source]} · not a quotation of the preacher
              </p>

              {editingId !== s.id ? (
                <div className="suggestion__actions">
                  {s.status === 'accepted' ? (
                    <span className="badge badge--ok">
                      <Check size={12} aria-hidden="true" /> Added to note
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => addToNote(s)}
                      >
                        <Plus size={14} aria-hidden="true" />
                        Add to note
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => {
                          setEditingId(s.id)
                          setEditDraft(s.content)
                        }}
                      >
                        <Pencil size={13} aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        aria-pressed={s.status === 'saved'}
                        onClick={() => toggleSave(s)}
                      >
                        <BookmarkPlus size={14} aria-hidden="true" />
                        {s.status === 'saved' ? 'Saved' : 'Save for later'}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    aria-pressed={explain[s.id]?.mode === 'sermon_point'}
                    onClick={() => toggleExplain(s, 'sermon_point')}
                  >
                    <BookOpen size={14} aria-hidden="true" />
                    Explain
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    aria-pressed={explain[s.id]?.mode === 'related'}
                    onClick={() => toggleExplain(s, 'related')}
                  >
                    <Link2 size={14} aria-hidden="true" />
                    Related
                  </button>
                </div>
              ) : null}

              {explain[s.id] ? (
                <div className="suggestion__explain" aria-live="polite">
                  {explain[s.id].loading ? (
                    <p className="dim small">Faith AI is thinking…</p>
                  ) : explain[s.id].error ? (
                    <p className="small sn-explain-error">{explain[s.id].error}</p>
                  ) : explain[s.id].result ? (
                    <>
                      <p className="suggestion__source">
                        Faith AI · {MODE_META[explain[s.id].mode].label}
                      </p>
                      {explain[s.id].result!.answer
                        .split(/\n{2,}/)
                        .filter(Boolean)
                        .map((p, i) => (
                          <p key={i} className="suggestion__text suggestion__explain-p">
                            {p}
                          </p>
                        ))}
                      {explain[s.id]
                        .result!.scriptures.slice(0, 2)
                        .map((sc) => (
                          <div
                            key={sc.ref}
                            className="suggestion__ref"
                            data-verified={sc.verified}
                          >
                            <strong>
                              {sc.ref} · {sc.translation}
                            </strong>
                            <span>
                              {sc.verified && sc.quote
                                ? sc.quote
                                : 'Not found in the Bible database — check this reference.'}
                            </span>
                          </div>
                        ))}
                      {explain[s.id].result!.application ? (
                        <p className="dim small suggestion__explain-p">
                          {explain[s.id].result!.application}
                        </p>
                      ) : null}
                      <Link
                        to={`/faith-ai?mode=${explain[s.id].mode}&input=${encodeURIComponent(suggestionAskInput(s))}${
                          s.scripture?.verified
                            ? `&ref=${encodeURIComponent(s.scripture.ref)}`
                            : ''
                        }`}
                        className="btn btn--ghost btn--sm"
                        style={{ marginTop: 8 }}
                      >
                        <ExternalLink size={13} aria-hidden="true" />
                        Open in Faith AI
                      </Link>
                    </>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}

      {transcribeUsage || suggestUsage ? (
        <p className="dim small sn-usage">
          Today: {formatRemaining(transcribeUsage, 'min')} of audio left ·{' '}
          {formatRemaining(suggestUsage, 'count')} suggestions left
        </p>
      ) : null}
    </>
  )

  const phaseLabel =
    live.phase === 'listening'
      ? `Listening · ${formatClock(live.elapsed)}`
      : live.phase === 'paused'
        ? `${live.pauseReason === 'offline' ? 'Paused (offline)' : 'Paused'} · ${formatClock(live.elapsed)}`
        : starting
          ? 'Starting microphone…'
          : 'Start listening'

  const dockHint =
    live.phase === 'idle'
      ? signedOut
        ? 'Sign in to use AI listening'
        : 'Audio is sent in 12 s chunks and not saved'
      : live.phase === 'listening'
        ? 'Microphone on · audio not saved'
        : live.pauseReason === 'offline'
          ? 'Waiting for connection'
          : 'Listening paused'

  return (
    <div className="screen">
      <div className="topbar">
        <button
          type="button"
          className="btn btn--icon"
          aria-label="Back to notes"
          onClick={() => {
            controllerRef.current?.stop()
            flush()
            navigate('/notes')
          }}
        >
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">Smart Notes</span>
        <div className="row" style={{ gap: 2 }}>
          <button
            type="button"
            className="btn btn--icon"
            aria-label="Start a new sermon note"
            title="New sermon note"
            onClick={newSession}
          >
            <FilePlus2 size={19} />
          </button>
        </div>
        <span className="topbar__status">{status === 'saving' ? 'Saving…' : 'Saved'}</span>
      </div>

      <div className="sn-head">
        {banner}
        <input
          className="sn-title"
          placeholder="Sermon title"
          aria-label="Sermon title"
          value={note?.title ?? ''}
          onChange={(e) => noteId && updateNote(noteId, { title: e.target.value })}
        />
      </div>

      <div className="sn-layout">
        <div className="sn-editor">
          {noteId ? (
            <Editor
              content={note?.body ?? ''}
              placeholder="Write what you hear, in your own words…"
              onChange={onChange}
              onReady={(instance) => setEditor(instance)}
            />
          ) : null}
        </div>

        {isDesktop ? (
          <aside className="sn-panel" aria-label="AI suggestions">
            {panel}
          </aside>
        ) : null}
      </div>

      <div className="mic-dock">
        <div className="mic-dock__inner">
          <div className="mic-dock__main">
            <button
              type="button"
              className="mic-btn"
              data-state={live.phase}
              onClick={toggleMic}
              disabled={starting}
              aria-label={
                live.phase === 'listening'
                  ? 'Pause listening'
                  : live.phase === 'paused'
                    ? 'Resume listening'
                    : 'Start listening'
              }
            >
              {live.phase === 'listening' ? (
                <Pause size={22} aria-hidden="true" />
              ) : live.phase === 'paused' ? (
                <Play size={22} aria-hidden="true" />
              ) : (
                <Mic size={22} aria-hidden="true" />
              )}
            </button>
            <div className="mic-dock__meta">
              <div className="mic-dock__state">
                {live.phase === 'listening' ? (
                  <>
                    <span className="wave" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    {phaseLabel}
                  </>
                ) : live.phase === 'paused' ? (
                  <>
                    <span className="wave" data-paused="true" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    {phaseLabel}
                  </>
                ) : (
                  phaseLabel
                )}
              </div>
              <div className="mic-dock__hint">{dockHint}</div>
            </div>
            {live.phase !== 'idle' ? (
              <button
                type="button"
                className="btn btn--icon"
                aria-label="Stop listening"
                onClick={stopListening}
              >
                <Square size={18} />
              </button>
            ) : null}
          </div>

          {!isDesktop ? (
            <button
              type="button"
              className="btn btn--secondary btn--sm sn-panel-toggle"
              onClick={() => setPanelOpen(true)}
            >
              <Sparkles size={15} aria-hidden="true" />
              AI
              {pendingCount > 0 ? <span className="badge badge--gold">{pendingCount}</span> : null}
              <span className="sr-only"> suggestions</span>
            </button>
          ) : null}
        </div>
      </div>

      <Sheet open={!isDesktop && panelOpen} onClose={() => setPanelOpen(false)} title="AI suggestions">
        {panel}
      </Sheet>
    </div>
  )
}
