import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from './store'

export function useNoteAutosave(noteId: string) {
  const updateNote = useApp((s) => s.updateNote)
  const [status, setStatus] = useState<'saved' | 'saving'>('saved')
  const pending = useRef<{ body: string; plain: string } | null>(null)
  const timer = useRef<number | null>(null)

  const flush = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current)
      timer.current = null
    }
    if (pending.current) {
      updateNote(noteId, pending.current)
      pending.current = null
    }
    setStatus('saved')
  }, [noteId, updateNote])

  const onChange = useCallback(
    (html: string, text: string) => {
      pending.current = { body: html, plain: text }
      setStatus('saving')
      if (timer.current !== null) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => {
        if (pending.current) {
          updateNote(noteId, pending.current)
          pending.current = null
        }
        timer.current = null
        setStatus('saved')
      }, 450)
    },
    [noteId, updateNote],
  )

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
      if (pending.current) {
        updateNote(noteId, pending.current)
        pending.current = null
      }
    },
    [noteId, updateNote],
  )

  return { status, onChange, flush }
}
