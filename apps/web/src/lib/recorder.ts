/**
 * Chunked microphone capture for Smart Notes.
 *
 * Each chunk is its own MediaRecorder recording (Chrome's `timeslice` chunks are not
 * independently decodable), so every blob can be sent to the transcription endpoint on its
 * own. Audio exists only in memory for the length of one chunk — nothing is written to disk
 * or IndexedDB, and no recording is kept after the chunk has been sent.
 */

export type RecorderState = 'idle' | 'listening' | 'paused'

export type RecorderErrorCode = 'unsupported' | 'insecure_context' | 'permission_denied' | 'no_microphone' | 'unknown'

export class RecorderError extends Error {
  code: RecorderErrorCode

  constructor(code: RecorderErrorCode, message: string) {
    super(message)
    this.name = 'RecorderError'
    this.code = code
  }
}

export interface AudioChunk {
  blob: Blob
  durationMs: number
  index: number
  startedAt: number
}

export interface ChunkRecorderOptions {
  /** Length of one chunk before it is emitted. Default 12 s. */
  chunkMs?: number
  /** Partial chunks shorter than this are dropped on pause/stop (default 1.2 s). */
  minChunkMs?: number
  onChunk: (chunk: AudioChunk) => void
  onError?: (err: RecorderError) => void
  onStateChange?: (state: RecorderState) => void
}

export const DEFAULT_CHUNK_MS = 12_000
export const DEFAULT_MIN_CHUNK_MS = 1_200

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']

export class ChunkRecorder {
  private stream: MediaStream | null = null
  private recorder: MediaRecorder | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private state: RecorderState = 'idle'
  private chunkStartedAt = 0
  private index = 0
  private discardCurrent = false
  private readonly chunkMs: number
  private readonly minChunkMs: number
  private readonly opts: ChunkRecorderOptions

  constructor(opts: ChunkRecorderOptions) {
    this.opts = opts
    this.chunkMs = opts.chunkMs ?? DEFAULT_CHUNK_MS
    this.minChunkMs = opts.minChunkMs ?? DEFAULT_MIN_CHUNK_MS
  }

  static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof window.MediaRecorder !== 'undefined'
    )
  }

  static pickMimeType(): string | undefined {
    if (
      typeof window === 'undefined' ||
      typeof window.MediaRecorder === 'undefined' ||
      typeof window.MediaRecorder.isTypeSupported !== 'function'
    ) {
      return undefined
    }
    return MIME_CANDIDATES.find((type) => window.MediaRecorder.isTypeSupported(type))
  }

  getState(): RecorderState {
    return this.state
  }

  private setState(next: RecorderState) {
    if (this.state === next) return
    this.state = next
    this.opts.onStateChange?.(next)
  }

  async start(): Promise<void> {
    if (this.state === 'listening' || this.state === 'paused') return
    if (!ChunkRecorder.isSupported()) {
      throw new RecorderError('unsupported', 'This browser cannot record audio. Try Chrome, Edge or Safari.')
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      throw new RecorderError('insecure_context', 'Microphone access needs a secure (https) page.')
    }

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      })
    } catch (err) {
      const name = err instanceof Error ? err.name : ''
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        throw new RecorderError(
          'permission_denied',
          'Microphone permission was blocked. Allow it in your browser settings to use AI listening.',
        )
      }
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        throw new RecorderError('no_microphone', 'No microphone was found on this device.')
      }
      throw new RecorderError('unknown', 'The microphone could not be started. Please try again.')
    }

    this.stream = stream
    for (const track of stream.getAudioTracks()) {
      track.addEventListener('ended', () => {
        if (this.state === 'listening' || this.state === 'paused') {
          this.opts.onError?.(new RecorderError('unknown', 'The microphone was disconnected. Listening stopped.'))
          this.stop()
        }
      })
    }

    this.discardCurrent = false
    this.setState('listening')
    this.startChunk()
  }

  private startChunk() {
    if (!this.stream || this.state !== 'listening') return
    const mime = ChunkRecorder.pickMimeType()
    let recorder: MediaRecorder
    try {
      recorder = mime ? new MediaRecorder(this.stream, { mimeType: mime }) : new MediaRecorder(this.stream)
    } catch {
      try {
        recorder = new MediaRecorder(this.stream)
      } catch {
        this.opts.onError?.(new RecorderError('unknown', 'Recording could not start.'))
        this.stop()
        return
      }
    }

    const parts: Blob[] = []
    const chunkIndex = this.index
    this.recorder = recorder
    this.chunkStartedAt = Date.now()

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) parts.push(event.data)
    }
    recorder.onerror = () => {
      this.opts.onError?.(new RecorderError('unknown', 'Recording stopped unexpectedly.'))
      this.stop()
    }
    recorder.onstop = () => {
      if (this.recorder === recorder) this.recorder = null
      if (this.timer) {
        clearTimeout(this.timer)
        this.timer = null
      }
      const durationMs = Date.now() - this.chunkStartedAt
      const blob = parts.length > 0 ? new Blob(parts, { type: recorder.mimeType || mime || 'audio/webm' }) : null
      const minMs = Math.min(this.minChunkMs, this.chunkMs)
      const shouldEmit = !!blob && blob.size > 0 && !this.discardCurrent && durationMs >= minMs
      this.discardCurrent = false
      if (shouldEmit && blob) {
        this.index += 1
        this.opts.onChunk({ blob, durationMs, index: chunkIndex, startedAt: this.chunkStartedAt })
      }
      if (this.state === 'listening') this.startChunk()
    }

    recorder.start()
    this.timer = setTimeout(() => this.stopChunk(false), this.chunkMs)
  }

  private stopChunk(discard: boolean) {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.discardCurrent = discard
    const rec = this.recorder
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop()
      } catch {
        // already stopped
      }
    } else if (this.state === 'listening') {
      this.startChunk()
    }
  }

  /** Pause listening. The current partial chunk is emitted if it is long enough to hold speech. */
  pause(): void {
    if (this.state !== 'listening') return
    this.setState('paused')
    this.stopChunk(false)
  }

  resume(): void {
    if (this.state !== 'paused' || !this.stream) return
    this.setState('listening')
    if (!this.recorder) this.startChunk()
  }

  /** Stop listening and release the microphone. Any in-flight chunk is emitted if long enough. */
  stop(): void {
    if (this.state === 'idle') return
    const wasListening = this.state === 'listening'
    this.setState('idle')
    if (wasListening) this.stopChunk(false)
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    const stream = this.stream
    this.stream = null
    stream?.getTracks().forEach((track) => track.stop())
  }

  destroy(): void {
    this.stop()
  }
}
