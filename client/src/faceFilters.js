// Local face surprise pipeline. Heavy work runs in one Web Worker batch so it
// never blocks joining or playing. Only finished WebP variants are uploaded.
import { PRESET_NAMES } from './faceWarp.js'

// Three very different, high-impact looks are enough for a random reveal.
// Rendering them as one batch avoids eight sequential worker round-trips.
const EFFECT_PRESETS = [
  '27_extreme_wide_grin',
  '02_round_oversized_eyes',
  '11_stretched_vertical_face',
].filter((name) => PRESET_NAMES.includes(name))

const MAX_DIM = 256
const PRIMARY_GRID = 10
const FALLBACK_GRID = 7
const MAX_PROCESSING_MS = 18_000
const CACHE = new Map()
const JOBS = new Map()
const ACTIVE_WORKERS = new Set()

function createWorker() {
  const wk = new Worker(new URL('./faceWarpWorker.js', import.meta.url), { type: 'module' })
  ACTIVE_WORKERS.add(wk)
  return wk
}

let landmarkWorker = null
let landmarkRequestSeq = 0
const landmarkRequests = new Map()

function getLandmarkWorker() {
  if (typeof Worker === 'undefined') throw new Error('Face detection worker unavailable')
  if (landmarkWorker) return landmarkWorker
  const worker = new Worker(new URL('./faceLandmarkerWorker.js', import.meta.url), { type: 'module' })
  worker.addEventListener('message', (event) => {
    const request = landmarkRequests.get(event.data?.id)
    if (!request) return
    landmarkRequests.delete(event.data.id)
    clearTimeout(request.timer)
    if (event.data?.error) request.reject(new Error(event.data.error))
    else request.resolve(Array.isArray(event.data?.landmarks) ? event.data.landmarks : null)
  })
  worker.addEventListener('error', (event) => {
    const error = new Error(event?.message || 'Face detection worker failed')
    for (const request of landmarkRequests.values()) {
      clearTimeout(request.timer)
      request.reject(error)
    }
    landmarkRequests.clear()
    try { worker.terminate() } catch {}
    if (landmarkWorker === worker) landmarkWorker = null
  })
  landmarkWorker = worker
  return worker
}

function detectLandmarksOffThread(bitmap, width, height, timeoutMs) {
  const worker = getLandmarkWorker()
  const id = `landmark-${++landmarkRequestSeq}`
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      landmarkRequests.delete(id)
      reject(new Error('Face detection deadline reached'))
      // A timed-out native/WASM task may still be consuming CPU. Terminate the
      // worker instead of silently leaving a stale detector running in the tab.
      if (landmarkWorker === worker) {
        try { worker.terminate() } catch {}
        landmarkWorker = null
      }
      for (const [pendingId, request] of landmarkRequests) {
        clearTimeout(request.timer)
        request.reject(new Error('Face detection worker restarted after timeout'))
        landmarkRequests.delete(pendingId)
      }
    }, timeoutMs)
    landmarkRequests.set(id, { resolve, reject, timer })
    try { worker.postMessage({ id, bitmap, width, height }, [bitmap]) }
    catch (error) {
      clearTimeout(timer)
      landmarkRequests.delete(id)
      reject(error instanceof Error ? error : new Error('Could not start face detection'))
    }
  })
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load image'))
    img.src = src
  })
}

export function processingSupported() {
  try {
    return typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap === 'function' && typeof document !== 'undefined'
  } catch {
    return false
  }
}

function blobToDataUrl(blob) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}

function runWorkerBatch(bitmap, landmarks, width, height, grid, timeoutMs) {
  const wk = createWorker()
  const id = `face-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      wk.removeEventListener('message', onMessage)
      wk.removeEventListener('error', onError)
      ACTIVE_WORKERS.delete(wk)
      try { wk.terminate() } catch {}
      if (error) reject(error)
      else resolve(value)
    }
    const onMessage = (event) => {
      if (event.data?.id !== id) return
      if (Array.isArray(event.data.outputs)) finish(null, event.data.outputs)
      else finish(new Error(event.data?.error || 'Face batch failed'))
    }
    const onError = () => finish(new Error('Face worker failed'))
    const timer = setTimeout(() => finish(new Error('Face batch timed out')), timeoutMs)
    wk.addEventListener('message', onMessage)
    wk.addEventListener('error', onError, { once: true })
    try {
      wk.postMessage({ id, bitmap, landmarks, width, height, modes: EFFECT_PRESETS, grid }, [bitmap])
    } catch (error) {
      finish(error instanceof Error ? error : new Error('Could not start face worker'))
    }
  })
}

function withTimeout(promise, timeoutMs, message) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    }),
  ]).finally(() => clearTimeout(timer))
}

export async function generateVariants(dataUrl) {
  if (!processingSupported() || EFFECT_PRESETS.length < 3) return null
  const deadline = Date.now() + MAX_PROCESSING_MS
  const remaining = () => Math.max(0, deadline - Date.now())
  try {
    const img = await withTimeout(loadImage(dataUrl), Math.min(2500, remaining()), 'Image load deadline reached')
    const width = MAX_DIM
    const height = MAX_DIM
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false })
    if (!ctx) return null

    const scale = Math.max(width / img.width, height / img.height)
    const drawWidth = img.width * scale
    const drawHeight = img.height * scale
    ctx.drawImage(img, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight)

    const modelBudget = Math.min(9000, remaining())
    if (modelBudget <= 0) return null
    // Detection itself is also inside a dedicated worker. MediaPipe's synchronous
    // detect() call used to run on the browser UI thread and could visibly stall
    // the room-join flow on slower phones.
    const detectionBitmap = await createImageBitmap(canvas)
    const landmarks = await detectLandmarksOffThread(detectionBitmap, width, height, modelBudget)
    if (!landmarks || landmarks.length < 400) return null

    // One additional worker round-trip creates all three variants. A cheaper mesh
    // is attempted automatically on older phones if the normal mesh is too slow.
    // The optional pipeline has an 18-second hard deadline; joining is non-blocking.
    let outputs = null
    for (const attempt of [
      { grid: PRIMARY_GRID, timeout: 4000 },
      { grid: FALLBACK_GRID, timeout: 2500 },
    ]) {
      const budget = Math.min(attempt.timeout, remaining())
      if (budget < 650) break
      try {
        const bitmap = await createImageBitmap(canvas)
        outputs = await runWorkerBatch(bitmap, landmarks, width, height, attempt.grid, budget)
        if (outputs.filter((item) => item?.blob instanceof Blob).length >= 3) break
      } catch {
        outputs = null
      }
    }

    if (!outputs || remaining() <= 0) return null
    const entries = await Promise.all(outputs.map(async ({ mode, blob }) => {
      if (!(blob instanceof Blob) || blob.size === 0) return null
      const value = await blobToDataUrl(blob)
      return typeof value === 'string' && value.length < 110000 ? [mode, value] : null
    }))
    const result = Object.fromEntries(entries.filter(Boolean))
    return Object.keys(result).length >= 3 ? result : null
  } catch (error) {
    // A failed optional surprise must never block or interrupt the quiz.
    // Keep optional processing failures silent in the player UI. The quiz continues normally.
    return null
  }
}

export function enqueueProcessing(playerKey, dataUrl, onDone) {
  if (!playerKey || !dataUrl) return Promise.resolve(null)
  if (CACHE.has(playerKey)) {
    const cached = CACHE.get(playerKey)
    try { onDone?.(playerKey, cached) } catch {}
    return Promise.resolve(cached)
  }
  if (JOBS.has(playerKey)) return JOBS.get(playerKey)
  const job = generateVariants(dataUrl).then((result) => {
    if (result) CACHE.set(playerKey, result)
    JOBS.delete(playerKey)
    try { onDone?.(playerKey, result) } catch {}
    return result
  }).catch(() => {
    JOBS.delete(playerKey)
    return null
  })
  JOBS.set(playerKey, job)
  return job
}

export function getVariants(playerKey) {
  return CACHE.get(playerKey) || null
}

export function clearAll() {
  CACHE.clear()
  JOBS.clear()
  for (const wk of ACTIVE_WORKERS) {
    try { wk.terminate() } catch {}
  }
  ACTIVE_WORKERS.clear()
  if (landmarkWorker) { try { landmarkWorker.terminate() } catch {}; landmarkWorker = null }
  for (const request of landmarkRequests.values()) { clearTimeout(request.timer); request.reject(new Error('Face processing cancelled')) }
  landmarkRequests.clear()
}

export const VARIANT_FOR_PLACE = EFFECT_PRESETS
