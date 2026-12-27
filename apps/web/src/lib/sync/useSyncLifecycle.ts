import { useEffect } from 'react'
import { useAuth } from '../auth'
import { refreshSyncCounters, syncNow, useSync } from './service'

/**
 * Wires the automatic sync triggers:
 *  - 2s debounce after local writes (handled in the sync service)
 *  - immediately when the browser comes back online
 *  - when the app returns to the foreground
 *  - every 60 seconds while the app is visible
 *  - once when a session starts
 */
export function useSyncLifecycle(): void {
  const userId = useAuth((s) => s.userId)
  const autoSync = useSync((s) => s.autoSync)

  useEffect(() => {
    if (!userId) return
    void refreshSyncCounters()

    const onOnline = () => {
      if (useSync.getState().autoSync) void syncNow({ reason: 'online' })
    }
    const onOffline = () => {
      useSync.setState({ status: 'offline' })
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && useSync.getState().autoSync) {
        void syncNow({ reason: 'foreground' })
      }
    }

    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisibility)
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && useSync.getState().autoSync) {
        void syncNow({ reason: 'interval' })
      }
    }, 60_000)

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      useSync.setState({ status: 'offline' })
    } else if (autoSync) {
      void syncNow({ reason: 'startup' })
    }

    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(interval)
    }
  }, [userId, autoSync])
}
