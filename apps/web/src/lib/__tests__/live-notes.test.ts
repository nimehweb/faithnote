import { describe, expect, it, vi } from 'vitest'
import { AiError, type AiSuggestion, type SuggestResult, type SuggestionKind, type TranscribeResult } from '../ai'
import {
  LiveNotesController,
  type LiveNotesState,
  type RecorderCallbacks,
  type RecorderLike,
} from '../live-notes'

const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function usage(feature: string, remaining = 100) {
  return { feature, used: 1, limit: 200, remaining, reset_at: '2026-12-28T00:00:00+00:00' }
}

function transcribeResult(text: string): TranscribeResult {
  return {
    text,
    duration_seconds: 12,
    language: 'en',
    word_count: text.split(/\s+/).filter(Boolean).length,
    usage: usage('transcribe', 100),
  }
}

function suggestion(title: string, kind: SuggestionKind = 'teaching'): AiSuggestion {
  return {
    kind,
    title,
    content: `${title} content`,
    source: 'said',
    scripture_ref: null,
    scripture: null,
  }
}

function suggestResult(suggestions: AiSuggestion[], summary = 'Summary so far'): SuggestResult {
  return { summary, suggestions, usage: usage('suggest', 50) }
}

interface HarnessOptions {
  transcribe?: (blob: Blob, durationMs: number) => Promise<TranscribeResult>
  suggest?: (args: { transcript: string; context?: string; existing: string[] }) => Promise<SuggestResult>
  online?: () => boolean
  suggestEveryChars?: number
}

function makeHarness(opts: HarnessOptions = {}) {
  let cb: RecorderCallbacks | null = null
  const calls = { start: 0, pause: 0, resume: 0, stop: 0 }
  const recorder: RecorderLike = {
    start: async () => {
      calls.start += 1
    },
    pause: () => {
      calls.pause += 1
    },
    resume: () => {
      calls.resume += 1
    },
    stop: () => {
      calls.stop += 1
    },
  }
  let nowMs = 0
  let idCounter = 0
  const states: LiveNotesState[] = []
  const persisted: LiveNotesState[] = []
  const transcribe = vi.fn(opts.transcribe ?? (async () => transcribeResult('hello world')))
  const suggest = vi.fn(opts.suggest ?? (async () => suggestResult([])))
  const controller = new LiveNotesController({
    createRecorder: (c) => {
      cb = c
      return recorder
    },
    transcribe,
    suggest,
    isOnline: opts.online ?? (() => true),
    onState: (s) => states.push(s),
    onPersist: (s) => persisted.push(s),
    suggestEveryChars: opts.suggestEveryChars ?? 20,
    now: () => nowMs,
    newId: () => `id-${++idCounter}`,
  })
  return {
    controller,
    calls,
    states,
    persisted,
    transcribe,
    suggest,
    last: () => controller.getState(),
    advance: (ms: number) => {
      nowMs += ms
    },
    emitChunk: (startedAt = 1000, durationMs = 12000) =>
      cb?.onChunk({ blob: new Blob(['audio']), durationMs, index: 0, startedAt }),
    recorderError: (message: string) => cb?.onError({ message }),
  }
}

describe('LiveNotesController: transcription', () => {
  it('starts listening and turns a chunk into a timestamped transcript segment', async () => {
    const h = makeHarness()
    expect(await h.controller.start()).toBe(true)
    expect(h.calls.start).toBe(1)
    expect(h.last().phase).toBe('listening')

    h.advance(4000)
    h.emitChunk(5000, 12000)
    await flush()

    expect(h.transcribe).toHaveBeenCalledTimes(1)
    expect(h.transcribe.mock.calls[0][1]).toBe(12000)
    expect(h.last().segments).toHaveLength(1)
    expect(h.last().segments[0]).toMatchObject({ at: 5, text: 'hello world' })
    expect(h.last().transcribing).toBe(false)
    expect(h.last().usage.transcribe?.feature).toBe('transcribe')
  })

  it('processes chunks in order even if they arrive back to back', async () => {
    const resolvers: ((r: TranscribeResult) => void)[] = []
    const h = makeHarness({
      transcribe: () => new Promise<TranscribeResult>((resolve) => resolvers.push(resolve)),
    })
    await h.controller.start()
    h.emitChunk(1000)
    h.emitChunk(13000)
    await flush()
    expect(h.transcribe).toHaveBeenCalledTimes(1)
    expect(h.last().queueLength).toBe(1)

    resolvers[0](transcribeResult('first part'))
    await flush()
    expect(h.transcribe).toHaveBeenCalledTimes(2)
    resolvers[1](transcribeResult('second part'))
    await flush()

    expect(h.last().segments.map((s) => s.text)).toEqual(['first part', 'second part'])
    expect(h.last().queueLength).toBe(0)
  })

  it('ignores chunks that arrive after stop', async () => {
    const h = makeHarness()
    await h.controller.start()
    h.controller.stop()
    expect(h.last().phase).toBe('idle')
    expect(h.calls.stop).toBe(1)
    h.emitChunk()
    await flush()
    expect(h.transcribe).not.toHaveBeenCalled()
  })
})

describe('LiveNotesController: suggestions', () => {
  it('asks for suggestions once enough transcript has accumulated and dedupes by title', async () => {
    let call = 0
    const h = makeHarness({
      suggestEveryChars: 20,
      transcribe: async (_b, _ms) => transcribeResult('Pay attention to the Word of God'),
      suggest: async () => {
        call += 1
        if (call === 1) return suggestResult([suggestion('Attention shapes life'), suggestion('Proverbs 4:20-22', 'scripture')])
        return suggestResult([suggestion('Attention shapes life'), suggestion('Pray for focus', 'prayer')])
      },
    })
    await h.controller.start()

    h.emitChunk(1000)
    await flush()
    // 34 characters -> suggestion call
    expect(h.suggest).toHaveBeenCalledTimes(1)
    const firstArgs = h.suggest.mock.calls[0][0]
    expect(firstArgs.transcript).toBe('Pay attention to the Word of God')
    expect(firstArgs.existing).toEqual([])
    expect(h.last().suggestions.map((s) => s.title)).toEqual(['Attention shapes life', 'Proverbs 4:20-22'])
    expect(h.last().suggestions.every((s) => s.status === 'new')).toBe(true)

    // Second chunk -> second suggest call carries the existing titles and dedupes
    h.emitChunk(13000)
    await flush()
    expect(h.suggest).toHaveBeenCalledTimes(2)
    expect(h.suggest.mock.calls[1][0].existing).toEqual(['Attention shapes life', 'Proverbs 4:20-22'])
    expect(h.last().suggestions.map((s) => s.title)).toEqual([
      'Attention shapes life',
      'Proverbs 4:20-22',
      'Pray for focus',
    ])
  })

  it('pauses suggestions on quota errors but keeps transcribing', async () => {
    const h = makeHarness({
      suggestEveryChars: 10,
      transcribe: async (_b, _ms) => transcribeResult('This is a long enough sentence for suggestions'),
      suggest: async () => {
        throw new AiError('quota_exceeded', "You've reached today's free limit for AI note suggestions.", 429)
      },
    })
    await h.controller.start()
    h.emitChunk(1000)
    await flush()
    expect(h.last().suggestPaused).toBe(true)
    expect(h.last().notice?.tone).toBe('warn')
    expect(h.last().notice?.text).toMatch(/Transcription continues/)
    expect(h.last().phase).toBe('listening')

    // Next chunk still transcribes, suggestions are not requested again
    h.emitChunk(13000)
    await flush()
    expect(h.last().segments).toHaveLength(2)
    expect(h.suggest).toHaveBeenCalledTimes(1)
  })

  it('keeps the buffer when a suggestion call fails with a network error', async () => {
    let fail = true
    const h = makeHarness({
      suggestEveryChars: 10,
      transcribe: async (_b, _ms) => transcribeResult('Pay attention to the Word of God today'),
      suggest: async (args) => {
        if (fail) {
          fail = false
          throw new AiError('network', 'Could not reach Faith Note AI.', 0)
        }
        return suggestResult([suggestion(`Got ${args.transcript.length} chars`)])
      },
    })
    await h.controller.start()
    h.emitChunk(1000)
    await flush()
    expect(h.suggest).toHaveBeenCalledTimes(1)
    expect(h.last().suggestions).toHaveLength(0)
    expect(h.last().suggestPaused).toBe(false)

    // A longer transcript triggers a retry with the accumulated buffer
    h.emitChunk(13000)
    await flush()
    expect(h.suggest).toHaveBeenCalledTimes(2)
    expect(h.suggest.mock.calls[1][0].transcript.length).toBeGreaterThan(34)
    expect(h.last().suggestions).toHaveLength(1)
  })
})

describe('LiveNotesController: failures and connection', () => {
  it('pauses listening when the connection drops and resumes when back online', async () => {
    let online = true
    const h = makeHarness({
      online: () => online,
      transcribe: async () => {
        if (!online) throw new AiError('offline', 'You are offline.')
        return transcribeResult('still here')
      },
    })
    await h.controller.start()
    online = false
    h.emitChunk(1000)
    await flush()
    expect(h.last().phase).toBe('paused')
    expect(h.last().pauseReason).toBe('offline')
    expect(h.last().notice?.text).toMatch(/Connection lost/)
    expect(h.calls.pause).toBe(1)

    // While offline, resume() does nothing and keeps the notice
    h.controller.resume()
    expect(h.last().phase).toBe('paused')

    online = true
    h.controller.handleOnline()
    expect(h.last().phase).toBe('listening')
    expect(h.last().pauseReason).toBeNull()
    expect(h.calls.resume).toBe(1)

    h.emitChunk(13000)
    await flush()
    expect(h.last().segments.map((s) => s.text)).toEqual(['still here'])
  })

  it('stops listening when the daily audio quota is spent', async () => {
    const h = makeHarness({
      transcribe: async () => {
        throw new AiError('quota_exceeded', "You've reached today's free limit for live listening.", 429)
      },
    })
    await h.controller.start()
    h.emitChunk(1000)
    await flush()
    expect(h.last().phase).toBe('idle')
    expect(h.calls.stop).toBe(1)
    expect(h.last().notice?.tone).toBe('error')
    expect(h.last().notice?.text).toMatch(/limit/)
  })

  it('stops listening when the session has expired', async () => {
    const h = makeHarness({
      transcribe: async () => {
        throw new AiError('sign_in_required', 'Your session has expired. Sign in again.', 401)
      },
    })
    await h.controller.start()
    h.emitChunk(1000)
    await flush()
    expect(h.last().phase).toBe('idle')
    expect(h.last().notice?.tone).toBe('error')
  })

  it('keeps listening through a transient AI error', async () => {
    let first = true
    const h = makeHarness({
      transcribe: async () => {
        if (first) {
          first = false
          throw new AiError('ai_error', 'Transcription is unavailable right now.', 502)
        }
        return transcribeResult('recovered text')
      },
    })
    await h.controller.start()
    h.emitChunk(1000)
    await flush()
    expect(h.last().phase).toBe('listening')
    expect(h.last().notice?.tone).toBe('warn')
    h.emitChunk(13000)
    await flush()
    expect(h.last().segments.map((s) => s.text)).toEqual(['recovered text'])
  })

  it('refuses to start while offline', async () => {
    const h = makeHarness({ online: () => false })
    expect(await h.controller.start()).toBe(false)
    expect(h.calls.start).toBe(0)
    expect(h.last().notice?.text).toMatch(/offline/i)
  })

  it('stops and reports when the recorder errors', async () => {
    const h = makeHarness()
    await h.controller.start()
    h.recorderError('The microphone was disconnected.')
    expect(h.last().phase).toBe('idle')
    expect(h.last().notice).toEqual({ tone: 'error', text: 'The microphone was disconnected.' })
  })
})

describe('LiveNotesController: pause, elapsed and suggestion status', () => {
  it('tracks active listening time across pause and resume', async () => {
    const h = makeHarness()
    await h.controller.start()
    h.advance(5000)
    h.controller.tick()
    expect(h.last().elapsed).toBe(5)

    h.controller.pause()
    expect(h.last().phase).toBe('paused')
    expect(h.last().pauseReason).toBe('user')
    h.advance(20000)
    h.controller.tick()
    expect(h.last().elapsed).toBe(5)

    h.controller.resume()
    h.advance(3000)
    h.controller.tick()
    expect(h.last().elapsed).toBe(8)
    expect(h.calls.pause).toBe(1)
    expect(h.calls.resume).toBe(1)
  })

  it('lets the user accept, save, edit and reject suggestions without touching notes', async () => {
    const h = makeHarness({
      suggestEveryChars: 5,
      suggest: async () => suggestResult([suggestion('Attention shapes life')]),
    })
    await h.controller.start()
    h.emitChunk(1000)
    await flush()
    const id = h.last().suggestions[0].id

    h.controller.setSuggestionStatus(id, 'accepted')
    expect(h.last().suggestions[0].status).toBe('accepted')
    h.controller.updateSuggestion(id, { content: 'Edited by the user' })
    expect(h.last().suggestions[0].content).toBe('Edited by the user')
    h.controller.setSuggestionStatus(id, 'saved')
    expect(h.last().suggestions[0].status).toBe('saved')
    h.controller.setSuggestionStatus(id, 'rejected')
    expect(h.last().suggestions[0].status).toBe('rejected')
    expect(h.persisted.length).toBeGreaterThan(0)
  })

  it('hydrates a saved session and clears notice', async () => {
    const h = makeHarness()
    h.controller.hydrate({
      segments: [{ id: 's1', at: 0, text: 'Saved transcript' }],
      suggestions: [
        {
          id: 'g1',
          kind: 'prayer',
          title: 'Pray',
          content: 'Pray for focus',
          source: 'recommended',
          scripture: null,
          status: 'saved',
          createdAt: 1,
        },
      ],
    })
    expect(h.last().segments).toHaveLength(1)
    expect(h.last().suggestions[0].status).toBe('saved')
  })
})
