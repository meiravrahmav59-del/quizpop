// Batch mesh-warp worker: one ImageBitmap and one worker lifecycle per photo.
import { warpImage } from './faceWarp.js'

self.onmessage = async (event) => {
  const { id, bitmap, landmarks, width, height, modes, grid = 14 } = event.data || {}
  try {
    if (!bitmap || !Array.isArray(modes) || modes.length < 3) throw new Error('Invalid face batch')
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')

    const outputs = []
    for (const mode of modes) {
      warpImage(context, bitmap, width, height, landmarks, mode, grid)
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.62 })
      if (blob && blob.size) outputs.push({ mode, blob })
    }
    self.postMessage({ id, outputs })
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) })
  } finally {
    try { bitmap?.close?.() } catch {}
  }
}
