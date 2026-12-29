import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatBytes, getStorageEstimate, storageSummary } from '../storage'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('formatBytes', () => {
  it('formats bytes, KB, MB and GB sensibly', () => {
    expect(formatBytes(0)).toBe('0 KB')
    expect(formatBytes(-5)).toBe('0 KB')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(48000)).toBe('47 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB')
  })
})

describe('storageSummary', () => {
  it('explains when the browser gives no estimate', () => {
    expect(storageSummary(null)).toMatch(/not available/)
  })

  it('shows usage alone when quota is unknown', () => {
    expect(storageSummary({ usage: 2048, quota: 0 })).toBe('2.0 KB used on this device.')
  })

  it('shows usage, quota and percentage', () => {
    expect(storageSummary({ usage: 25 * 1024 * 1024, quota: 100 * 1024 * 1024 })).toBe(
      '25.0 MB used of about 100.0 MB available (25%).',
    )
  })

  it('keeps the percentage within 1–100', () => {
    expect(storageSummary({ usage: 1, quota: 10_000_000 })).toContain('(1%)')
    expect(storageSummary({ usage: 200, quota: 100 })).toContain('(100%)')
  })
})

describe('getStorageEstimate', () => {
  it('returns null when the Storage API is missing', async () => {
    expect(await getStorageEstimate()).toBeNull()
  })

  it('reads usage, quota and persisted state', async () => {
    const estimate = vi.fn(async () => ({ usage: 4096, quota: 8192 }))
    const persisted = vi.fn(async () => true)
    Object.defineProperty(navigator, 'storage', {
      value: { estimate, persisted },
      configurable: true,
    })
    expect(await getStorageEstimate()).toEqual({ usage: 4096, quota: 8192, persisted: true })
    expect(estimate).toHaveBeenCalled()
  })

  it('returns null instead of throwing when the browser refuses', async () => {
    Object.defineProperty(navigator, 'storage', {
      value: {
        estimate: vi.fn(async () => {
          throw new Error('denied')
        }),
      },
      configurable: true,
    })
    expect(await getStorageEstimate()).toBeNull()
  })
})
