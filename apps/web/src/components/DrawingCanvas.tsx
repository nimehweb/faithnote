import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Eraser, Save } from 'lucide-react'
import { Sheet } from './Sheet'

const COLORS = [
  { value: '#1f2937', label: 'Ink' },
  { value: '#1d4ed8', label: 'Blue' },
  { value: '#b91c1c', label: 'Red' },
  { value: '#15803d', label: 'Green' },
]
const SIZES = [
  { value: 3, label: 'Fine' },
  { value: 6, label: 'Medium' },
  { value: 12, label: 'Bold' },
]

interface DrawingCanvasProps {
  open: boolean
  onClose: () => void
  onSave: (blob: Blob, name: string) => Promise<void> | void
}

/** A small isolated drawing pad. The saved PNG becomes a normal note attachment. */
export function DrawingCanvas({ open, onClose, onSave }: DrawingCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const [color, setColor] = useState(COLORS[0].value)
  const [size, setSize] = useState(SIZES[1].value)
  const [saving, setSaving] = useState(false)
  const colorRef = useRef(color)
  const sizeRef = useRef(size)
  colorRef.current = color
  sizeRef.current = size

  const resetCanvas = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#fffdf8'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
  }, [])

  useEffect(() => {
    if (open) {
      // Wait for the sheet portal to mount the canvas.
      const id = window.setTimeout(resetCanvas, 0)
      return () => window.clearTimeout(id)
    }
    return undefined
  }, [open, resetCanvas])

  const point = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget
    const rect = canvas.getBoundingClientRect()
    const sx = rect.width > 0 ? canvas.width / rect.width : 1
    const sy = rect.height > 0 ? canvas.height / rect.height : 1
    return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy }
  }

  const stroke = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx) return
    ctx.strokeStyle = colorRef.current
    ctx.lineWidth = sizeRef.current
    ctx.beginPath()
    ctx.moveTo(from.x, from.y)
    ctx.lineTo(to.x, to.y)
    ctx.stroke()
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    drawing.current = true
    const p = point(e)
    last.current = p
    stroke(p, { x: p.x + 0.01, y: p.y + 0.01 })
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    e.preventDefault()
    const p = point(e)
    if (last.current) stroke(last.current, p)
    last.current = p
  }

  const endStroke = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    drawing.current = false
    last.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
  }

  const save = () => {
    const canvas = canvasRef.current
    if (!canvas || saving) return
    setSaving(true)
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            setSaving(false)
            return
          }
          const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
          void Promise.resolve(onSave(blob, `drawing-${stamp}.png`))
            .catch(() => undefined)
            .finally(() => setSaving(false))
        },
        'image/png',
      )
    } catch {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Draw on this note">
      <p className="dim small" style={{ marginBottom: 10 }}>
        Sketch a diagram, map a passage or draw a prayer. Saved drawings are added to this note’s
        attachments.
      </p>
      <div className="draw-tools" role="toolbar" aria-label="Drawing tools">
        <div className="draw-swatches" role="group" aria-label="Ink colour">
          {COLORS.map((c) => (
            <button
              key={c.value}
              type="button"
              className="draw-swatch"
              style={{ background: c.value }}
              aria-label={`${c.label} ink`}
              aria-pressed={color === c.value}
              onClick={() => setColor(c.value)}
            />
          ))}
        </div>
        <div className="seg" role="group" aria-label="Stroke size">
          {SIZES.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={size === s.value}
              onClick={() => setSize(s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn--ghost btn--sm" onClick={resetCanvas}>
          <Eraser size={15} aria-hidden="true" />
          Clear
        </button>
      </div>
      <div className="draw-frame">
        <canvas
          ref={canvasRef}
          className="draw-canvas"
          width={900}
          height={1100}
          aria-label="Drawing area"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endStroke}
          onPointerCancel={endStroke}
          onPointerLeave={endStroke}
        />
      </div>
      <div className="row mt-12">
        <button type="button" className="btn btn--secondary" style={{ flex: 1 }} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn--primary" style={{ flex: 1 }} onClick={save} disabled={saving}>
          <Save size={16} aria-hidden="true" />
          {saving ? 'Saving…' : 'Save drawing'}
        </button>
      </div>
    </Sheet>
  )
}
