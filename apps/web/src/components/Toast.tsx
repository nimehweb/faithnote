import { useEffect } from 'react'
import { useUI } from '../lib/store'

export function Toast() {
  const toast = useUI((s) => s.toast)
  const toastId = useUI((s) => s.toastId)
  const action = useUI((s) => s.toastAction)
  const clearToast = useUI((s) => s.clearToast)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(clearToast, action ? 6000 : 2800)
    return () => clearTimeout(timer)
  }, [toast, toastId, action, clearToast])

  if (!toast) return null
  return (
    <div className="toast" role="status" aria-live="polite">
      <span className="toast__text">{toast}</span>
      {action ? (
        <button
          type="button"
          className="toast__action"
          onClick={() => {
            action.onClick()
            clearToast()
          }}
        >
          {action.label}
        </button>
      ) : null}
    </div>
  )
}
