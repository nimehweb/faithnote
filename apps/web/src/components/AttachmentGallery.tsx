import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Download, FileText, ImagePlus, Paperclip, PencilRuler, X } from 'lucide-react'
import { repo } from '../lib/db/repository'
import type { AttachmentRow } from '../lib/db/types'
import { MAX_ATTACHMENT_BYTES, formatBytes, optimizeAttachment } from '../lib/attachments'
import { useApp, useUI } from '../lib/store'
import { supabase } from '../lib/supabase/client'
import { downloadRemoteAttachment } from '../lib/sync/supabase-backend'
import { DrawingCanvas } from './DrawingCanvas'

const MAX_PER_NOTE = 12

interface AttachmentGalleryProps {
  noteId: string
}

/**
 * Note attachments: images (auto-shrunk on add), files and drawings. Bytes are stored in
 * IndexedDB for offline use and uploaded to Supabase Storage when signed in.
 */
export function AttachmentGallery({ noteId }: AttachmentGalleryProps) {
  const showToast = useUI((s) => s.showToast)
  const [attachments, setAttachments] = useState<AttachmentRow[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [drawOpen, setDrawOpen] = useState(false)
  const [downloading, setDownloading] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const imageRef = useRef<HTMLInputElement | null>(null)

  const load = useCallback(async () => {
    try {
      const rows = await repo.listAttachments(noteId)
      setAttachments(rows)
    } catch (error) {
      console.error('[faithnote] attachment load failed', error)
    }
  }, [noteId])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const map: Record<string, string> = {}
    for (const item of attachments) {
      if (item.blob && item.type.startsWith('image/')) map[item.id] = URL.createObjectURL(item.blob)
    }
    setUrls(map)
    return () => {
      for (const url of Object.values(map)) URL.revokeObjectURL(url)
    }
  }, [attachments])

  const notifyStore = useCallback(async () => {
    await useApp.getState().refresh()
  }, [])

  const addPrepared = useCallback(
    async (name: string, type: string, blob: Blob): Promise<boolean> => {
      if (blob.size > MAX_ATTACHMENT_BYTES) {
        showToast(`${name} is larger than 8 MB`)
        return false
      }
      try {
        await repo.addAttachment(noteId, { name, type, size: blob.size, blob })
        return true
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'Could not attach this file')
        return false
      }
    },
    [noteId, showToast],
  )

  const onPickFiles = async (e: ChangeEvent<HTMLInputElement>, imagesOnly = false) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return
    setBusy(true)
    let added = 0
    let firstError: string | null = null
    try {
      for (const file of files) {
        const current = await repo.listAttachments(noteId)
        if (current.length >= MAX_PER_NOTE) {
          firstError = `Up to ${MAX_PER_NOTE} attachments per note`
          break
        }
        if (!imagesOnly && !file.type.startsWith('image/') && file.size > MAX_ATTACHMENT_BYTES) {
          firstError = `${file.name} is larger than 8 MB`
          continue
        }
        if (imagesOnly && !file.type.startsWith('image/')) continue
        const prepared = await optimizeAttachment(file)
        const ok = await addPrepared(prepared.name, prepared.type, prepared.blob)
        if (ok) added += 1
      }
      await load()
      if (added > 0) await notifyStore()
      if (firstError) showToast(firstError)
      else if (added > 0) showToast(added === 1 ? 'Attachment added' : `${added} attachments added`)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    try {
      await repo.removeAttachment(noteId, id)
      await load()
      await notifyStore()
      showToast('Attachment removed')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not remove attachment')
    }
  }

  const downloadFromCloud = async (item: AttachmentRow) => {
    if (!item.path) return
    setDownloading(item.id)
    try {
      const blob = await downloadRemoteAttachment(supabase, item.path)
      await repo.saveAttachmentBlob(item.id, blob)
      await load()
      showToast('Attachment downloaded for offline use')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not download attachment')
    } finally {
      setDownloading(null)
    }
  }

  const openBlob = (item: AttachmentRow, url: string) => {
    if (item.type.startsWith('image/') || item.type === 'application/pdf') {
      window.open(url, '_blank', 'noopener,noreferrer')
    } else {
      const a = document.createElement('a')
      a.href = url
      a.download = item.name
      document.body.appendChild(a)
      a.click()
      a.remove()
    }
  }

  return (
    <section className="attachments" aria-label="Attachments">
      <div className="attachments__head">
        <h2 className="section-title">
          <Paperclip size={15} aria-hidden="true" /> Attachments
          {attachments.length > 0 ? <span className="dim"> · {attachments.length}</span> : null}
        </h2>
        <div className="row" style={{ gap: 6 }}>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={() => imageRef.current?.click()}
          >
            <ImagePlus size={15} aria-hidden="true" />
            Image
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            <Paperclip size={15} aria-hidden="true" />
            File
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={() => setDrawOpen(true)}
          >
            <PencilRuler size={15} aria-hidden="true" />
            Draw
          </button>
        </div>
        <input
          ref={imageRef}
          type="file"
          accept="image/*"
          multiple
          className="sr-only"
          aria-label="Add images"
          onChange={(e) => void onPickFiles(e, true)}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.pdf,.txt,.md,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp3,.m4a,.wav"
          multiple
          className="sr-only"
          aria-label="Add files"
          onChange={(e) => void onPickFiles(e, false)}
        />
      </div>

      {attachments.length > 0 ? (
        <div className="attachments__grid">
          {attachments.map((item) => {
            const url = urls[item.id]
            const isImage = item.type.startsWith('image/')
            return (
              <div key={item.id} className="attachment">
                {isImage && url ? (
                  <button
                    type="button"
                    className="attachment__thumb"
                    onClick={() => openBlob(item, url)}
                    aria-label={`Open ${item.name}`}
                  >
                    <img src={url} alt={item.name} loading="lazy" />
                  </button>
                ) : (
                  <div className="attachment__file">
                    {item.blob && url ? (
                      <button
                        type="button"
                        className="attachment__file-btn"
                        onClick={() => openBlob(item, url)}
                        aria-label={`Open ${item.name}`}
                      >
                        <FileText size={20} aria-hidden="true" />
                        <span>{item.name}</span>
                      </button>
                    ) : item.path ? (
                      <button
                        type="button"
                        className="attachment__file-btn"
                        disabled={downloading === item.id}
                        onClick={() => void downloadFromCloud(item)}
                      >
                        <Download size={18} aria-hidden="true" />
                        <span>{downloading === item.id ? 'Downloading…' : item.name}</span>
                      </button>
                    ) : (
                      <div className="attachment__file-btn">
                        <FileText size={20} aria-hidden="true" />
                        <span>{item.name}</span>
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  className="attachment__remove"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => void remove(item.id)}
                >
                  <X size={14} />
                </button>
                <span className="attachment__meta">{formatBytes(item.size)}</span>
              </div>
            )
          })}
        </div>
      ) : (
        <p className="dim small attachments__hint">
          Add a photo of the sermon outline, a handout, or draw a diagram. Attachments work offline
          and upload when you are signed in. Up to {MAX_PER_NOTE} per note, 8 MB each.
        </p>
      )}

      <DrawingCanvas
        open={drawOpen}
        onClose={() => setDrawOpen(false)}
        onSave={async (blob, name) => {
          const ok = await addPrepared(name, 'image/png', blob)
          if (ok) {
            await load()
            await notifyStore()
            setDrawOpen(false)
            showToast('Drawing added to attachments')
          }
        }}
      />
    </section>
  )
}
