import { WifiOff } from 'lucide-react'
import { useOnline } from '../lib/useOnline'

/** Slim banner shown on every layout while the browser reports no connection. */
export function OfflineBanner() {
  const online = useOnline()
  if (online) return null
  return (
    <div className="offline-banner" role="status">
      <WifiOff size={14} aria-hidden="true" />
      <span>You’re offline — notes, Bible and prayers still work. AI resumes when you’re back.</span>
    </div>
  )
}
