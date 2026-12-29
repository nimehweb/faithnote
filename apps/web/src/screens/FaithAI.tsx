import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Brain,
  Check,
  ChevronRight,
  Copy,
  Heart,
  Link2,
  ListChecks,
  NotebookPen,
  Send,
  Sparkles,
} from 'lucide-react'
import { useApp, useUI } from '../lib/store'
import { useAuth } from '../lib/auth'
import {
  AI_ENABLED,
  AiError,
  askFaithAi,
  getAiUsage,
  type AskMode,
  type AskResult,
} from '../lib/ai'
import {
  ASK_MODE_LIST,
  MODE_META,
  askAnswerToNote,
  extractRef,
  faithAiErrorMessage,
} from '../lib/faith-ai'

interface UserMessage {
  id: string
  role: 'user'
  text: string
  mode: AskMode
}

interface AiMessage {
  id: string
  role: 'ai'
  mode: AskMode
  question: string
  status: 'loading' | 'done' | 'error'
  result?: AskResult
  error?: { code: string; message: string }
}

type Message = UserMessage | AiMessage

interface ActionCard {
  mode: AskMode
  icon: typeof BookOpen
  title: string
  desc: string
  prompt: string
}

const ACTIONS: ActionCard[] = [
  {
    mode: 'explain',
    icon: BookOpen,
    title: 'Explain a passage',
    desc: 'Meaning, context and application',
    prompt: 'Explain Proverbs 4:20-22',
  },
  {
    mode: 'related',
    icon: Link2,
    title: 'Find related scriptures',
    desc: 'Passages that speak to the same theme',
    prompt: 'What scriptures are related to Proverbs 4:20?',
  },
  {
    mode: 'topic',
    icon: Sparkles,
    title: 'Study a topic',
    desc: 'Trace a question through the Bible',
    prompt: 'Why did Moses plead with God for Israel?',
  },
  {
    mode: 'sermon_point',
    icon: NotebookPen,
    title: 'Explain a sermon point',
    desc: 'A line from your notes or a message',
    prompt: 'Explain this point: what you give your attention to shapes your life.',
  },
  {
    mode: 'meditation',
    icon: Brain,
    title: 'Meditation questions',
    desc: 'Questions to sit with from a passage',
    prompt: 'Meditation questions from Proverbs 4:20-22',
  },
  {
    mode: 'prayer',
    icon: Heart,
    title: 'Prayer points',
    desc: 'Turn a passage into prayer',
    prompt: 'Turn Proverbs 4:20-22 into prayer points',
  },
  {
    mode: 'action',
    icon: ListChecks,
    title: 'Action points',
    desc: 'Put a teaching into practice',
    prompt: 'Practical steps from Proverbs 4:20-22',
  },
]

let counter = 0
const nextId = () => `m-${Date.now().toString(36)}-${++counter}`

export function FaithAI() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const showToast = useUI((s) => s.showToast)
  const addNote = useApp((s) => s.addNote)
  const translation = useApp((s) => s.bible.translation)
  const userId = useAuth((s) => s.userId)
  const authReady = useAuth((s) => s.ready)

  const [mode, setMode] = useState<AskMode>('explain')
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [askRemaining, setAskRemaining] = useState<number | null>(null)
  const [askLimit, setAskLimit] = useState<number | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)
  const autoSent = useRef(false)
  const busyRef = useRef(false)

  const signedOut = authReady && !userId

  useEffect(() => {
    if (!userId || !AI_ENABLED) return
    let cancelled = false
    getAiUsage()
      .then((u) => {
        if (cancelled) return
        const ask = u.features.find((f) => f.feature === 'ask')
        if (ask) {
          setAskRemaining(ask.remaining)
          setAskLimit(ask.limit)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  const send = async (raw?: string, opts: { mode?: AskMode; ref?: string } = {}) => {
    const text = (raw ?? input).trim()
    const askMode = opts.mode ?? mode
    if (!text || busyRef.current) return
    if (raw === undefined) setInput('')
    const ref = opts.ref ?? extractRef(text) ?? undefined

    const userMsg: UserMessage = { id: nextId(), role: 'user', text, mode: askMode }
    const aiId = nextId()
    const pending: AiMessage = {
      id: aiId,
      role: 'ai',
      mode: askMode,
      question: text,
      status: 'loading',
    }
    setMessages((m) => [...m, userMsg, pending])
    busyRef.current = true
    setBusy(true)

    try {
      const result = await askFaithAi({
        mode: askMode,
        input: text,
        ref,
        translation,
      })
      setMessages((m) => m.map((x) => (x.id === aiId ? { ...x, status: 'done', result } : x)))
      if (result.usage) {
        setAskRemaining(result.usage.remaining)
        setAskLimit(result.usage.limit)
      }
    } catch (err) {
      const code = err instanceof AiError ? err.code : 'unknown'
      setMessages((m) =>
        m.map((x) =>
          x.id === aiId
            ? { ...x, status: 'error', error: { code, message: faithAiErrorMessage(err) } }
            : x,
        ),
      )
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  // Deep links: /faith-ai?mode=explain&ref=Proverbs 4:20-22 (from the Bible screen) or
  // /faith-ai?mode=sermon_point&input=… (from a suggestion).
  useEffect(() => {
    if (autoSent.current) return
    const m = params.get('mode') as AskMode | null
    const ref = params.get('ref')
    const q = params.get('input')
    if (!m || !ASK_MODE_LIST.includes(m)) return
    if (ref) {
      autoSent.current = true
      setMode(m)
      void send(q || `Explain ${ref}`, { mode: m, ref })
    } else if (q) {
      autoSent.current = true
      setMode(m)
      void send(q, { mode: m })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send()
    }
  }

  const saveAsNote = (m: AiMessage) => {
    if (!m.result) return
    const built = askAnswerToNote(m.result, {
      question: m.question,
      modeLabel: MODE_META[m.mode].label,
    })
    const id = addNote({
      category: 'Bible Study',
      title: built.title,
      body: built.html,
      plain: built.plain,
    })
    showToast('Saved to Notes', { label: 'Open', onClick: () => navigate(`/notes/${id}`) })
  }

  const copyAnswer = (m: AiMessage) => {
    if (!m.result) return
    const built = askAnswerToNote(m.result, {
      question: m.question,
      modeLabel: MODE_META[m.mode].label,
    })
    navigator.clipboard
      .writeText(built.plain)
      .then(() => showToast('Answer copied'))
      .catch(() => showToast('Could not copy'))
  }

  return (
    <div className="screen">
      <div className="topbar">
        <button type="button" className="btn btn--icon" aria-label="Back" onClick={() => navigate(-1)}>
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">Faith AI</span>
        <span className="topbar__status">
          {signedOut
            ? 'Sign in needed'
            : askRemaining != null
              ? `${askRemaining}${askLimit != null ? `/${askLimit}` : ''} left today`
              : ''}
        </span>
      </div>

      <div className="ai-intro">
        <p>
          A study companion for understanding Scripture. Faith AI is not a replacement for the
          Bible, for your church’s teaching, or for pastoral counsel — it quotes only Bible text it
          has verified and labels interpretation as interpretation.
        </p>
      </div>

      {signedOut ? (
        <div className="sn-banner" data-tone="info" role="status">
          <Sparkles size={15} aria-hidden="true" />
          <span>
            <Link to="/welcome" className="sn-link">
              Sign in
            </Link>{' '}
            to ask Faith AI. Your notes and Bible reading work without an account.
          </span>
        </div>
      ) : null}

      {!AI_ENABLED ? (
        <div className="sn-banner" data-tone="info" role="status">
          <Sparkles size={15} aria-hidden="true" />
          <span>AI is turned off in this build.</span>
        </div>
      ) : null}

      <div className="ai-modes" role="group" aria-label="Study mode">
        {ASK_MODE_LIST.map((m) => (
          <button
            key={m}
            type="button"
            className="chip"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
          >
            {MODE_META[m].chip}
          </button>
        ))}
      </div>

      {messages.length === 0 ? (
        <div className="ai-actions" role="group" aria-label="Faith AI actions">
          {ACTIONS.map((a) => {
            const Icon = a.icon
            return (
              <button
                key={a.title}
                type="button"
                className="ai-action"
                onClick={() => {
                  setMode(a.mode)
                  setInput(a.prompt)
                  inputRef.current?.focus()
                }}
              >
                <span className="ai-action__icon">
                  <Icon size={17} aria-hidden="true" />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="ai-action__title" style={{ display: 'block' }}>
                    {a.title}
                  </span>
                  <span className="ai-action__desc" style={{ display: 'block' }}>
                    {a.desc}
                  </span>
                </span>
                <ChevronRight size={16} className="menu-row__chev" aria-hidden="true" />
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="chat mt-16" aria-live="polite">
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="msg-user">
              {m.text}
            </div>
          ) : (
            <article key={m.id} className="msg-ai" data-status={m.status}>
              <div className="msg-ai__label">
                <Sparkles size={14} aria-hidden="true" />
                Faith AI · {MODE_META[m.mode].label}
              </div>

              {m.status === 'loading' ? (
                <p className="dim small" aria-busy="true">
                  Thinking through Scripture…
                </p>
              ) : null}

              {m.status === 'error' && m.error ? (
                <div className="msg-ai__error" role="alert">
                  <p className="small">{m.error.message}</p>
                  {m.error.code === 'sign_in_required' ? (
                    <Link to="/welcome" className="btn btn--secondary btn--sm mt-8">
                      Sign in
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm mt-8"
                    onClick={() => {
                      setMessages((list) => list.filter((x) => x.id !== m.id))
                      setInput(m.question)
                      setMode(m.mode)
                      inputRef.current?.focus()
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : null}

              {m.status === 'done' && m.result ? (
                <>
                  {m.result.answer
                    .split(/\n{2,}/)
                    .filter(Boolean)
                    .map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}

                  {m.result.scriptures.map((s) => (
                    <div key={s.ref} className="citation" data-verified={s.verified}>
                      <div className="citation__ref">
                        <span>
                          {s.ref} · {s.translation}
                        </span>
                        {s.verified ? (
                          <span className="badge badge--ok">
                            <Check size={11} aria-hidden="true" /> Verified
                          </span>
                        ) : (
                          <span className="badge">Not verified</span>
                        )}
                      </div>
                      {s.verified && s.quote ? (
                        s.quote
                      ) : (
                        <span className="dim">
                          {s.why || 'Could not confirm this reference in the Bible database — check it before using it.'}
                        </span>
                      )}
                    </div>
                  ))}

                  {m.result.context ? (
                    <div>
                      <h3>Context</h3>
                      <p>{m.result.context}</p>
                    </div>
                  ) : null}

                  {m.result.application ? (
                    <div>
                      <h3>How it applies</h3>
                      <p>{m.result.application}</p>
                    </div>
                  ) : null}

                  {m.result.meditation_questions.length > 0 ? (
                    <div>
                      <h3>For meditation</h3>
                      <ul>
                        {m.result.meditation_questions.map((q) => (
                          <li key={q}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {m.result.prayer_points.length > 0 ? (
                    <div>
                      <h3>Prayer</h3>
                      <ul>
                        {m.result.prayer_points.map((q) => (
                          <li key={q}>{q}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {m.result.follow_up.length > 0 ? (
                    <div>
                      <h3>Continue studying</h3>
                      <div className="ai-followups">
                        {m.result.follow_up.map((q) => (
                          <button
                            key={q}
                            type="button"
                            className="chip"
                            onClick={() => {
                              setMode('topic')
                              setInput(q)
                              inputRef.current?.focus()
                            }}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="msg-ai__actions">
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => saveAsNote(m)}>
                      <NotebookPen size={14} aria-hidden="true" />
                      Save as note
                    </button>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => copyAnswer(m)}>
                      <Copy size={14} aria-hidden="true" />
                      Copy
                    </button>
                  </div>

                  <p className="msg-ai__foot">
                    AI study help · quotes checked against the Bible database ({m.result.scriptures[0]?.translation ?? translation})
                    · weigh interpretation with Scripture and your church.
                  </p>
                </>
              ) : null}
            </article>
          ),
        )}
        <div ref={endRef} />
      </div>

      <form
        className="ai-composer"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <div className="ai-composer__inner">
          <label className="sr-only" htmlFor="ai-input">
            Ask Faith AI
          </label>
          <textarea
            id="ai-input"
            ref={inputRef}
            className="textarea"
            rows={1}
            placeholder={MODE_META[mode].placeholder}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button
            type="submit"
            className="btn btn--primary"
            aria-label="Send"
            disabled={!input.trim() || busy}
          >
            <Send size={18} aria-hidden="true" />
          </button>
        </div>
        <p className="dim small ai-composer__hint">
          {MODE_META[mode].label} · {MODE_META[mode].description}
        </p>
      </form>
    </div>
  )
}
