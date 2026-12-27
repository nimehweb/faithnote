import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChunkRecorder, RecorderError, type AudioChunk } from '../recorder'

class FakeMediaRecorder {
  static instances: FakeMediaRecorder[] = []
  static isTypeSupported = vi.fn((type: string) => type === 'audio/webm;codecs=opus')

  state: 'inactive' | 'recording' = 'inactive'
  mimeType: string
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null

  constructor(public stream: MediaStream, opts?: { mimeType?: string }) {
    this.mimeType = opts?.mimeType ?? 'audio/webm'
    FakeMediaRecorder.instances.push(this)
  }

  start() {
    this.state = 'recording'
  }

  stop() {
    if (this.state === 'inactive') return
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['audio'], { type: this.mimeType }) })
    this.onstop?.()
  }
}

function fakeStream() {
  const track = { stop: vi.fn(), addEventListener: vi.fn() }
  const stream = {
    getAudioTracks: () => [track],
    getTracks: () => [track],
  }
  return { stream: stream as unknown as MediaStream, track }
}

let getUserMedia: ReturnType<typeof vi.fn>
let tracks: { stop: ReturnType<typeof vi.fn>; addEventListener: ReturnType<typeof vi.fn> }[]

beforeEach(() => {
  vi.useFakeTimers()
  FakeMediaRecorder.instances = []
  const fake = fakeStream()
  tracks = [fake.track]
  getUserMedia = vi.fn(async () => fake.stream)
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  })
  ;(window as unknown as { MediaRecorder: typeof FakeMediaRecorder }).MediaRecorder = FakeMediaRecorder
  ;(globalThis as unknown as { MediaRecorder: typeof FakeMediaRecorder }).MediaRecorder = FakeMediaRecorder
  ;(window as unknown as { isSecureContext: boolean }).isSecureContext = true
})

afterEach(() => {
  vi.useRealTimers()
  delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder
  delete (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder
})

describe('ChunkRecorder', () => {
  it('reports support and picks a supported mime type', () => {
    expect(ChunkRecorder.isSupported()).toBe(true)
    expect(ChunkRecorder.pickMimeType()).toBe('audio/webm;codecs=opus')
  })

  it('records a chunk every chunkMs and keeps going with a fresh recorder', async () => {
    const chunks: AudioChunk[] = []
    const rec = new ChunkRecorder({ chunkMs: 12000, onChunk: (c) => chunks.push(c) })
    await rec.start()
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(rec.getState()).toBe('listening')
    expect(FakeMediaRecorder.instances).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(12000)
    expect(chunks).toHaveLength(1)
    expect(chunks[0].durationMs).toBe(12000)
    expect(chunks[0].index).toBe(0)
    expect(chunks[0].blob.type).toBe('audio/webm;codecs=opus')
    expect(FakeMediaRecorder.instances).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(12000)
    expect(chunks).toHaveLength(2)
    expect(chunks[1].index).toBe(1)
    rec.stop()
  })

  it('emits the partial chunk on pause and starts a new one on resume', async () => {
    const chunks: AudioChunk[] = []
    const rec = new ChunkRecorder({ chunkMs: 12000, onChunk: (c) => chunks.push(c) })
    await rec.start()
    await vi.advanceTimersByTimeAsync(5000)
    rec.pause()
    expect(rec.getState()).toBe('paused')
    expect(chunks).toHaveLength(1)
    expect(chunks[0].durationMs).toBe(5000)

    // No new recording while paused, even after the chunk interval passes.
    await vi.advanceTimersByTimeAsync(20000)
    expect(chunks).toHaveLength(1)

    rec.resume()
    expect(rec.getState()).toBe('listening')
    await vi.advanceTimersByTimeAsync(12000)
    expect(chunks).toHaveLength(2)
    rec.stop()
  })

  it('drops a very short partial chunk on pause', async () => {
    const chunks: AudioChunk[] = []
    const rec = new ChunkRecorder({ chunkMs: 12000, minChunkMs: 1200, onChunk: (c) => chunks.push(c) })
    await rec.start()
    await vi.advanceTimersByTimeAsync(300)
    rec.pause()
    expect(chunks).toHaveLength(0)
    rec.stop()
  })

  it('stops the microphone tracks on stop and emits no more chunks', async () => {
    const chunks: AudioChunk[] = []
    const rec = new ChunkRecorder({ chunkMs: 12000, onChunk: (c) => chunks.push(c) })
    await rec.start()
    await vi.advanceTimersByTimeAsync(4000)
    rec.stop()
    expect(rec.getState()).toBe('idle')
    expect(tracks[0].stop).toHaveBeenCalled()
    const count = chunks.length
    await vi.advanceTimersByTimeAsync(30000)
    expect(chunks).toHaveLength(count)
  })

  it('maps a denied permission to a helpful RecorderError', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    const rec = new ChunkRecorder({ onChunk: () => {} })
    const err = await rec.start().catch((e) => e)
    expect(err).toBeInstanceOf(RecorderError)
    expect(err.code).toBe('permission_denied')
    expect(err.message).toMatch(/permission/i)
  })

  it('reports a missing microphone', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('none'), { name: 'NotFoundError' }))
    const rec = new ChunkRecorder({ onChunk: () => {} })
    const err = await rec.start().catch((e) => e)
    expect(err.code).toBe('no_microphone')
  })

  it('reports unsupported browsers before asking for the microphone', async () => {
    delete (window as unknown as { MediaRecorder?: unknown }).MediaRecorder
    const rec = new ChunkRecorder({ onChunk: () => {} })
    const err = await rec.start().catch((e) => e)
    expect(err.code).toBe('unsupported')
    expect(getUserMedia).not.toHaveBeenCalled()
  })
})
