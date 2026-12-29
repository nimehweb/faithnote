import {
  AiError,
  type AiUsageSummary,
  type SuggestionKind,
  type SuggestionSource,
  type SuggestResult,
  type TranscribeResult,
} from './ai'

/**
 * Live Smart Notes session controller: microphone chunks → transcription → transcript →
 * buffered suggestions. Kept free of React so the whole pipeline can be unit tested with a
 * fake recorder and fake AI.
 *
 * The user's note is never touched here: suggestions only change status when the user
 * accepts, saves or rejects them; inserting text into the editor is the screen's job.
 */

export interface LiveSuggestion {
  id: string
  kind: SuggestionKind
  title: string
  content: string
  source: SuggestionSource
  scripture: { ref: string; text: string | null; translation: string; verified: boolean } | null
  status: 'new' | 'accepted' | 'saved' | 'rejected'
  createdAt: number
}

export interface TranscriptSegment {
  id: string
  /** Seconds since the session started. */
  at: number
  text: string
}

export interface LiveNotice {
  tone: 'info' | 'warn' | 'error'
  text: string
}

export interface LiveNotesState {
  phase: 'idle' | 'listening' | 'paused'
  pauseReason: 'user' | 'offline' | null
  segments: TranscriptSegment[]
  suggestions: LiveSuggestion[]
  transcribing: boolean
  suggesting: boolean
  /** Seconds of active listening. */
  elapsed: number
  usage: { transcribe?: AiUsageSummary; suggest?: AiUsageSummary }
  notice: LiveNotice | null
  /** True once suggestions stopped for the session (quota, rate limit or sign-in). */
  suggestPaused: boolean
  queueLength: number
  /** Rolling AI summary of the session so far. */
  summary: string
}

export interface RecorderCallbacks {
  onChunk: (chunk: { blob: Blob; durationMs: number; index: number; startedAt: number }) => void
  onError: (err: { message: string }) => void
}

export interface RecorderLike {
  start(): Promise<void>
  pause(): void
  resume(): void
  stop(): void
}

export interface LiveNotesDeps {
  createRecorder: (cb: RecorderCallbacks) => RecorderLike
  transcribe: (blob: Blob, durationMs: number) => Promise<TranscribeResult>
  suggest: (args: { transcript: string; context?: string; existing: string[] }) => Promise<SuggestResult>
  isOnline: () => boolean
  onState: (state: LiveNotesState) => void
  onPersist?: (state: LiveNotesState) => void
  /** Transcript characters to accumulate before asking for suggestions (default 450). */
  suggestEveryChars?: number
  now?: () => number
  newId?: () => string
}

const DEFAULT_SUGGEST_EVERY = 450
const MAX_SUGGEST_TRANSCRIPT = 6000

export class LiveNotesController {
  private state: LiveNotesState = {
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
  private recorder: RecorderLike | null = null
  private queue: { blob: Blob; durationMs: number; startedAt: number }[] = []
  private draining = false
  private buffer = ''
  private summary = ''
  private sessionStart = 0
  private elapsedBaseMs = 0
  private runningSince: number | null = null
  private destroyed = false
  private readonly suggestEvery: number
  private readonly now: () => number
  private readonly newId: () => string

  constructor(private readonly deps: LiveNotesDeps) {
    this.suggestEvery = deps.suggestEveryChars ?? DEFAULT_SUGGEST_EVERY
    this.now = deps.now ?? (() => Date.now())
    this.newId = deps.newId ?? (() => crypto.randomUUID())
  }

  getState(): LiveNotesState {
    return this.state
  }

  /** Restore a previous session (transcript + suggestions) for this note. */
  hydrate(input: { segments: TranscriptSegment[]; suggestions: LiveSuggestion[] }) {
    this.state = { ...this.state, segments: [...input.segments], suggestions: [...input.suggestions] }
    this.emit(false)
  }

  private emit(persist = true) {
    if (this.destroyed) return
    this.deps.onState({ ...this.state, segments: [...this.state.segments], suggestions: [...this.state.suggestions] })
    if (persist) this.deps.onPersist?.(this.state)
  }

  private setNotice(tone: LiveNotice['tone'], text: string) {
    this.state = { ...this.state, notice: { tone, text } }
  }

  clearNotice() {
    if (!this.state.notice) return
    this.state = { ...this.state, notice: null }
    this.emit(false)
  }

  private accumulateElapsed() {
    if (this.runningSince != null) {
      this.elapsedBaseMs += Math.max(0, this.now() - this.runningSince)
      this.runningSince = null
    }
  }

  private currentElapsedSeconds(): number {
    const running = this.runningSince != null ? Math.max(0, this.now() - this.runningSince) : 0
    return Math.round((this.elapsedBaseMs + running) / 1000)
  }

  /** Called once a second by the screen while listening. */
  tick() {
    if (this.state.phase !== 'listening') return
    const elapsed = this.currentElapsedSeconds()
    if (elapsed === this.state.elapsed) return
    this.state = { ...this.state, elapsed }
    this.emit(false)
  }

  async start(): Promise<boolean> {
    if (this.state.phase !== 'idle') return true
    if (!this.deps.isOnline()) {
      this.setNotice('warn', 'You are offline. AI listening needs a connection — your notes keep working.')
      this.emit(false)
      return false
    }

    const recorder = this.deps.createRecorder({
      onChunk: (chunk) => this.enqueue(chunk),
      onError: (err) => this.handleRecorderError(err),
    })
    try {
      await recorder.start()
    } catch (err) {
      this.setNotice('error', err instanceof Error ? err.message : 'The microphone could not be started.')
      this.emit(false)
      return false
    }

    this.recorder = recorder
    this.sessionStart = this.now()
    this.runningSince = this.now()
    this.state = { ...this.state, phase: 'listening', pauseReason: null, notice: null }
    this.emit(false)
    return true
  }

  /** Pause at the user's request (keeps the microphone open so resume is instant). */
  pause() {
    if (this.state.phase !== 'listening' || !this.recorder) return
    this.accumulateElapsed()
    this.recorder.pause()
    this.state = { ...this.state, phase: 'paused', pauseReason: 'user' }
    this.emit(false)
  }

  resume() {
    if (this.state.phase !== 'paused' || !this.recorder) return
    if (!this.deps.isOnline()) {
      this.setNotice('warn', 'Still offline — listening will resume when you reconnect.')
      this.emit(false)
      return
    }
    this.recorder.resume()
    this.runningSince = this.now()
    this.state = { ...this.state, phase: 'listening', pauseReason: null, notice: null }
    this.emit(false)
  }

  stop() {
    if (this.state.phase === 'idle') return
    this.accumulateElapsed()
    const recorder = this.recorder
    this.recorder = null
    recorder?.stop()
    this.queue = []
    this.state = {
      ...this.state,
      phase: 'idle',
      pauseReason: null,
      queueLength: 0,
      transcribing: false,
      elapsed: Math.round(this.elapsedBaseMs / 1000),
    }
    this.emit()
  }

  destroy() {
    this.destroyed = true
    const recorder = this.recorder
    this.recorder = null
    recorder?.stop()
    this.queue = []
  }

  /** Browser went offline while listening: pause and keep the note safe. */
  handleOffline() {
    if (this.state.phase !== 'listening') return
    this.accumulateElapsed()
    this.recorder?.pause()
    this.state = {
      ...this.state,
      phase: 'paused',
      pauseReason: 'offline',
      notice: {
        tone: 'warn',
        text: 'Connection lost — listening paused. Keep writing; it resumes when you are back online.',
      },
    }
    this.emit(false)
  }

  /** Browser came back online: resume if we paused because of the connection. */
  handleOnline() {
    if (this.state.phase === 'paused' && this.state.pauseReason === 'offline') this.resume()
  }

  private handleRecorderError(err: { message: string }) {
    this.stop()
    this.setNotice('error', err.message)
    this.emit(false)
  }

  private enqueue(chunk: { blob: Blob; durationMs: number; startedAt: number }) {
    if (this.state.phase === 'idle') return
    this.queue.push({ blob: chunk.blob, durationMs: chunk.durationMs, startedAt: chunk.startedAt })
    this.state = { ...this.state, queueLength: this.queue.length }
    this.emit(false)
    void this.drain()
  }

  private async drain() {
    if (this.draining) return
    this.draining = true
    try {
      while (this.queue.length > 0) {
        const chunk = this.queue.shift()!
        this.state = { ...this.state, queueLength: this.queue.length, transcribing: true }
        this.emit(false)
        try {
          const res = await this.deps.transcribe(chunk.blob, chunk.durationMs)
          const text = (res.text ?? '').trim()
          if (text) {
            const at = Math.max(0, Math.round((chunk.startedAt - this.sessionStart) / 1000))
            const segment: TranscriptSegment = { id: this.newId(), at, text }
            const notice =
              this.state.notice?.tone === 'warn' && this.state.pauseReason === 'offline'
                ? null
                : this.state.notice
            this.state = {
              ...this.state,
              segments: [...this.state.segments, segment],
              usage: res.usage ? { ...this.state.usage, transcribe: res.usage } : this.state.usage,
              notice,
            }
            this.buffer = this.buffer ? `${this.buffer} ${text}` : text
            this.emit()
            void this.maybeSuggest()
          } else if (res.usage) {
            this.state = { ...this.state, usage: { ...this.state.usage, transcribe: res.usage } }
            this.emit(false)
          }
        } catch (err) {
          const stopDraining = this.handleTranscribeError(err)
          if (stopDraining) {
            this.queue = []
            break
          }
        } finally {
          this.state = { ...this.state, transcribing: false, queueLength: this.queue.length }
          this.emit(false)
        }
      }
    } finally {
      this.draining = false
    }
  }

  /** Returns true when the session was paused/stopped and the queue should be dropped. */
  private handleTranscribeError(err: unknown): boolean {
    if (!(err instanceof AiError)) {
      this.setNotice('warn', 'Transcription hiccup — still listening.')
      this.emit(false)
      return false
    }
    switch (err.code) {
      case 'offline':
      case 'network':
      case 'timeout':
        if (this.state.phase === 'listening') {
          this.accumulateElapsed()
          this.recorder?.pause()
        }
        this.state = {
          ...this.state,
          phase: 'paused',
          pauseReason: 'offline',
          notice: {
            tone: 'warn',
            text: 'Connection lost — listening paused. Keep writing; it resumes when you are back online.',
          },
        }
        this.emit(false)
        return true
      case 'quota_exceeded':
      case 'rate_limited':
        this.stop()
        this.setNotice('error', err.message)
        this.emit(false)
        return true
      case 'sign_in_required':
        this.stop()
        this.setNotice('error', err.message)
        this.emit(false)
        return true
      default:
        this.setNotice('warn', 'Transcription hiccup — still listening.')
        this.emit(false)
        return false
    }
  }

  private async maybeSuggest() {
    if (this.state.suggestPaused || this.state.suggesting) return
    const text = this.buffer.trim()
    if (!text) return
    if (text.length < this.suggestEvery) return

    this.state = { ...this.state, suggesting: true }
    this.emit(false)
    try {
      const res = await this.deps.suggest({
        transcript: text.slice(-MAX_SUGGEST_TRANSCRIPT),
        context: this.summary || undefined,
        existing: this.state.suggestions.map((s) => s.title),
      })
      if (res.summary) this.summary = res.summary
      const known = new Set(this.state.suggestions.map((s) => s.title.trim().toLowerCase()))
      const fresh: LiveSuggestion[] = []
      for (const s of res.suggestions) {
        const key = s.title.trim().toLowerCase()
        if (!key || known.has(key)) continue
        known.add(key)
        fresh.push({
          id: this.newId(),
          kind: s.kind,
          title: s.title,
          content: s.content,
          source: s.source,
          scripture: s.scripture,
          status: 'new',
          createdAt: this.now(),
        })
      }
      this.buffer = ''
      this.state = {
        ...this.state,
        suggestions: [...this.state.suggestions, ...fresh],
        usage: res.usage ? { ...this.state.usage, suggest: res.usage } : this.state.usage,
        suggesting: false,
        summary: res.summary || this.state.summary,
      }
      this.emit()
    } catch (err) {
      const aiErr = err instanceof AiError ? err : null
      if (aiErr && (aiErr.code === 'quota_exceeded' || aiErr.code === 'rate_limited')) {
        this.state = {
          ...this.state,
          suggesting: false,
          suggestPaused: true,
          notice: { tone: 'warn', text: `${aiErr.message} Transcription continues.` },
        }
      } else if (aiErr && aiErr.code === 'sign_in_required') {
        this.state = {
          ...this.state,
          suggesting: false,
          suggestPaused: true,
          notice: { tone: 'error', text: aiErr.message },
        }
      } else if (aiErr && (aiErr.code === 'offline' || aiErr.code === 'network' || aiErr.code === 'timeout')) {
        // Keep the buffer; the next segment will trigger another attempt.
        this.state = { ...this.state, suggesting: false }
      } else {
        this.state = {
          ...this.state,
          suggesting: false,
          notice: { tone: 'warn', text: 'AI suggestions hiccup — still listening.' },
        }
      }
      this.emit(false)
    }
  }

  setSuggestionStatus(id: string, status: LiveSuggestion['status']) {
    const next = this.state.suggestions.map((s) => (s.id === id ? { ...s, status } : s))
    this.state = { ...this.state, suggestions: next }
    this.emit()
  }

  updateSuggestion(id: string, patch: { title?: string; content?: string }) {
    const next = this.state.suggestions.map((s) => (s.id === id ? { ...s, ...patch } : s))
    this.state = { ...this.state, suggestions: next }
    this.emit()
  }
}
