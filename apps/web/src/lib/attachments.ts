/** Client-side attachment helpers: image shrinking keeps uploads small and fast. */

export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024
export const IMAGE_MAX_DIMENSION = 1600
/** Images below this size and dimension are stored untouched. */
export const IMAGE_KEEP_BYTES = 300 * 1024

export interface PreparedAttachment {
  name: string
  type: string
  blob: Blob
  /** True when the file was re-encoded or resized. */
  changed: boolean
}

function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Image could not be read'))
    }
    img.src = url
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Could not prepare image'))),
        type,
        quality,
      )
    } catch (error) {
      reject(error instanceof Error ? error : new Error('Could not prepare image'))
    }
  })
}

function replaceExtension(name: string, extension: string): string {
  const base = name.replace(/\.[^.]+$/, '')
  return `${base || 'image'}.${extension}`
}

/**
 * Shrink large photos (max 1600px, JPEG quality 0.82) before storing them.
 * Small images, GIF/SVG files, and anything the browser cannot decode are kept as-is.
 */
export async function optimizeAttachment(file: File): Promise<PreparedAttachment> {
  const original: PreparedAttachment = { name: file.name || 'file', type: file.type || 'application/octet-stream', blob: file, changed: false }
  const isRasterImage =
    file.type.startsWith('image/') &&
    !/image\/(gif|svg\+xml|heic|heif|avif)/i.test(file.type) &&
    file.type !== ''
  if (!isRasterImage) return original
  try {
    const img = await loadImageElement(file)
    const { naturalWidth: width, naturalHeight: height } = img
    if (!width || !height) return original
    const maxDim = Math.max(width, height)
    const needsResize = maxDim > IMAGE_MAX_DIMENSION
    if (!needsResize && file.size <= IMAGE_KEEP_BYTES) return original
    const scale = needsResize ? IMAGE_MAX_DIMENSION / maxDim : 1
    const targetW = Math.max(1, Math.round(width * scale))
    const targetH = Math.max(1, Math.round(height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) return original
    // White background so transparent PNGs do not turn black when encoded as JPEG.
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, targetW, targetH)
    ctx.drawImage(img, 0, 0, targetW, targetH)
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.82)
    if (blob.size >= file.size && !needsResize) return original
    return {
      name: replaceExtension(file.name || 'image', 'jpg'),
      type: 'image/jpeg',
      blob,
      changed: true,
    }
  } catch {
    return original
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function fileToBlob(file: Blob): Blob {
  return file
}
