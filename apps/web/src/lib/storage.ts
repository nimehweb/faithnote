/**
 * Device storage helpers for the Settings screen and offline-pack guidance.
 * Uses the Storage API where available and degrades quietly where it is not.
 */

export interface StorageEstimate {
  usage: number
  quota: number
  persisted?: boolean
}

export async function getStorageEstimate(): Promise<StorageEstimate | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage || typeof navigator.storage.estimate !== 'function') {
      return null
    }
    const estimate = await navigator.storage.estimate()
    const usage = Number(estimate.usage ?? 0)
    const quota = Number(estimate.quota ?? 0)
    if (!Number.isFinite(usage)) return null
    let persisted: boolean | undefined
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted()
      }
    } catch {
      persisted = undefined
    }
    return { usage, quota: Number.isFinite(quota) ? quota : 0, persisted }
  } catch {
    return null
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function storageSummary(estimate: StorageEstimate | null): string {
  if (!estimate) return 'Storage information is not available in this browser.'
  const used = formatBytes(estimate.usage)
  if (!estimate.quota) return `${used} used on this device.`
  const pct = Math.min(100, Math.max(1, Math.round((estimate.usage / estimate.quota) * 100)))
  return `${used} used of about ${formatBytes(estimate.quota)} available (${pct}%).`
}
