import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Brain,
  ChevronRight,
  Heart,
  Link2,
  ListChecks,
  Send,
  Sparkles,
} from 'lucide-react'
import demo from '../lib/faith-ai-demo.json'
import { useUI } from '../lib/store'

interface Citation {
  ref: string
  text: string
  translation: string
}

interface Section {
  heading: string
  body?: string
  bullets?: string[]
}

interface UserMessage {
  role: 'user'
  text: string
}

interface AiMessage {
  role: 'ai'
  title: string
  sections: Section[]
  citations: Citation[]
}

type Message = UserMessage | AiMessage

const DEMO = demo as Record<string, { v: number; t: string }[]>

function citation(ref: string, key: string, translation = 'KJV'): Citation {
  return {
    ref,
    translation,
    text: (DEMO[key] ?? []).map((v) => v.t).join(' '),
  }
}

const SAMPLE_QUESTIONS = [
  'Explain Proverbs 4:20–22',
  'Why did Moses plead with God for Israel?',
  'What scriptures are related to Proverbs 4:20?',
]

function buildAnswer(question: string): AiMessage {
  const q = question.toLowerCase()

  if (q.includes('moses') || q.includes('plead')) {
    return {
      role: 'ai',
      title: 'Why Moses pleaded with God for Israel',
      sections: [
        {
          heading: 'The biblical account',
          body: 'After Israel made the golden calf at Sinai, God told Moses to leave Him alone that His anger might burn against the people. Moses pleaded on two grounds: God’s own character and reputation among the nations, and His covenant promises to Abraham, Isaac and Israel. The text says the LORD relented from the harm He had spoken of. Later, after the people refused to enter the land, Moses again interceded, appealing to God’s mercy and steadfast love.',
        },
        {
          heading: 'What the passage shows',
          bullets: [
            'Moses stood between God’s judgment and the people.',
            'He appealed to God’s glory among the nations, not to Israel’s merit.',
            'He asked for pardon according to the greatness of God’s mercy.',
          ],
        },
        {
          heading: 'A note on interpretation',
          body: 'Christians read Moses’ intercession in different ways — as a pattern of persistent prayer, and as a foreshadowing of Christ’s mediation. The passages below give the account itself; weigh the interpretation with your church’s teaching.',
        },
      ],
      citations: [
        citation('Exodus 32:11–14 · KJV', 'Exodus 32:11-14'),
        citation('Numbers 14:13–19 · KJV', 'Numbers 14:13-19'),
      ],
    }
  }

  if (q.includes('proverbs') || q.includes('4:20') || q.includes('attention')) {
    return {
      role: 'ai',
      title: 'Proverbs 4:20–22',
      sections: [
        {
          heading: 'The passage',
          body: 'Solomon, writing as a father to a son, urges him to attend to his words — to incline his ear and keep them in the midst of his heart. In the Hebrew idiom, the ear and the heart are where teaching is received and held.',
        },
        {
          heading: 'Context',
          body: 'Proverbs 4 contrasts the path of wisdom with the way of the wicked. Verses 20–22 apply that choice to listening: the words are life and health to those who find them.',
        },
        {
          heading: 'How it applies',
          bullets: [
            'Attention is a decision — incline your ear.',
            'What stays in the heart shapes the path you walk.',
            'The promise is life and health, not only information.',
          ],
        },
        {
          heading: 'For meditation',
          body: 'Which voices have had most of my attention this week, and what did they produce in me?',
        },
      ],
      citations: [citation('Proverbs 4:20–22 · KJV', 'Proverbs 4:20-22')],
    }
  }

  if (q.includes('related') || q.includes('hebrews')) {
    return {
      role: 'ai',
      title: 'Related to Proverbs 4:20–22',
      sections: [
        {
          heading: 'Hebrews 2:1',
          body: 'The writer to the Hebrews makes the same move: because the message was spoken and confirmed, we ought to give it the more earnest heed, lest we let it slip. It is the New Testament echo of “incline thine ear.”',
        },
        {
          heading: 'Why it is related',
          bullets: [
            'Same call: pay attention to what you have heard.',
            'Same risk: truth that is not held on to slips away.',
            'Same logic: what you attend to shapes what you become.',
          ],
        },
      ],
      citations: [
        citation('Proverbs 4:20–22 · KJV', 'Proverbs 4:20-22'),
        citation('Hebrews 2:1 · KJV', 'Hebrews 2:1'),
      ],
    }
  }

  if (q.includes('meditat')) {
    return {
      role: 'ai',
      title: 'Questions for meditation',
      sections: [
        {
          heading: 'From Proverbs 4:20–22',
          bullets: [
            'What currently receives most of my attention?',
            'Which of those voices are shaping what I believe and do?',
            'What would “keeping these words in my heart” look like this week?',
          ],
        },
      ],
      citations: [citation('Proverbs 4:20–22 · KJV', 'Proverbs 4:20-22')],
    }
  }

  if (q.includes('prayer') || q.includes('pray')) {
    return {
      role: 'ai',
      title: 'Prayer points from Proverbs 4:20–22',
      sections: [
        {
          heading: 'Pray',
          bullets: [
            'Lord, help me give Your Word my attention and understand it.',
            'Father, keep Your words in the midst of my heart.',
            'Teach me to turn away from voices that pull me from life.',
          ],
        },
      ],
      citations: [citation('Proverbs 4:20–22 · KJV', 'Proverbs 4:20-22')],
    }
  }

  if (q.includes('action') || q.includes('apply')) {
    return {
      role: 'ai',
      title: 'Action points from Proverbs 4:20–22',
      sections: [
        {
          heading: 'Try this week',
          bullets: [
            'Set aside twenty minutes tomorrow for Scripture before opening your phone.',
            'Write down the three things that pull your attention most.',
            'Share one thing you learned with someone you trust.',
          ],
        },
      ],
      citations: [citation('Proverbs 4:20–22 · KJV', 'Proverbs 4:20-22')],
    }
  }

  return {
    role: 'ai',
    title: 'Faith AI is not connected in this preview',
    sections: [
      {
        heading: 'What happens in the real build',
        body: 'When the Cloudflare Worker is connected, Faith AI will answer your question from Scripture, cite the translation, check every reference against the Bible database and say plainly when something is interpretation rather than text.',
      },
      {
        heading: 'Questions this preview can answer',
        bullets: SAMPLE_QUESTIONS,
      },
    ],
    citations: [],
  }
}

const ACTIONS = [
  {
    icon: BookOpen,
    title: 'Explain a passage',
    desc: 'Meaning, context and application',
    prompt: 'Explain Proverbs 4:20–22',
  },
  {
    icon: Link2,
    title: 'Find related scriptures',
    desc: 'Passages that speak to the same theme',
    prompt: 'What scriptures are related to Proverbs 4:20?',
  },
  {
    icon: Sparkles,
    title: 'Study a topic',
    desc: 'Trace a question through the Bible',
    prompt: 'Why did Moses plead with God for Israel?',
  },
  {
    icon: Brain,
    title: 'Meditation questions',
    desc: 'Questions to sit with from a passage',
    prompt: 'Give me meditation questions from Proverbs 4:20–22',
  },
  {
    icon: Heart,
    title: 'Prayer points',
    desc: 'Turn a passage into prayer',
    prompt: 'Prayer points from Proverbs 4:20–22',
  },
  {
    icon: ListChecks,
    title: 'Action points',
    desc: 'Put a teaching into practice',
    prompt: 'Action points from Proverbs 4:20–22',
  },
]

export function FaithAI() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const showToast = useUI((s) => s.showToast)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)
  const autoSent = useRef(false)

  const send = (raw: string) => {
    const text = raw.trim()
    if (!text) return
    setMessages((m) => [...m, { role: 'user', text }, buildAnswer(text)])
    setInput('')
    showToast('Preview answer — AI Worker not connected yet')
  }

  useEffect(() => {
    if (autoSent.current) return
    const mode = params.get('mode')
    const ref = params.get('ref')
    if (mode === 'explain' && ref) {
      autoSent.current = true
      send(`Explain ${ref}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      send(input)
    }
  }

  return (
    <div className="screen">
      <div className="topbar">
        <button type="button" className="btn btn--icon" aria-label="Back" onClick={() => navigate(-1)}>
          <ArrowLeft size={20} />
        </button>
        <span className="topbar__title">Faith AI</span>
        <span className="topbar__status">Preview</span>
      </div>

      <div className="ai-intro">
        <p>
          A study companion for understanding Scripture. Faith AI is not a replacement for the
          Bible, for your church’s teaching, or for pastoral counsel.
        </p>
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
        {messages.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="msg-user">
              {m.text}
            </div>
          ) : (
            <article key={i} className="msg-ai">
              <div className="msg-ai__label">
                <Sparkles size={14} aria-hidden="true" />
                Preview answer
              </div>
              <h3 style={{ fontSize: '1.25rem' }}>{m.title}</h3>
              {m.sections.map((s) => (
                <div key={s.heading}>
                  <h3>{s.heading}</h3>
                  {s.body ? <p>{s.body}</p> : null}
                  {s.bullets ? (
                    <ul>
                      {s.bullets.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
              {m.citations.map((c) => (
                <div key={c.ref} className="citation">
                  <div className="citation__ref">
                    <span>{c.ref}</span>
                    <span className="badge badge--ok">Verified · {c.translation}</span>
                  </div>
                  {c.text}
                </div>
              ))}
              <p className="msg-ai__foot">
                Preview answer · AI Worker not connected in this build. In the full app, answers
                cite verified Scripture and mark interpretation as interpretation.
              </p>
            </article>
          ),
        )}
        <div ref={endRef} />
      </div>

      <form
        className="ai-composer"
        onSubmit={(e) => {
          e.preventDefault()
          send(input)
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
            placeholder="Ask about a passage or topic…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <button type="submit" className="btn btn--primary" aria-label="Send" disabled={!input.trim()}>
            <Send size={18} aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  )
}
