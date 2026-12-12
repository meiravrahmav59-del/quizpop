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
const DETECT_DIM = 512
const PRIMARY_GRID = 10
const FALLBACK_GRID = 7
// The face model is ~4MB and the wasm runtime ~4MB compressed. On a phone over
// a tunnel the first cold load can take 20-30 seconds, so the old 6s/12s caps
// silently failed for exactly the players who needed the effect most.
const MODEL_BUDGET_MS = 30_000
const MAX_PROCESSING_MS = 40_000
const CACHE = new Map()
const JOBS = new Map()
const ACTIVE_WORKERS = new Set()

function createWorker() {
  const wk = new Worker(new URL('./faceWarpWorker.js', import.meta.url), { type: 'module' })
  ACTIVE_WORKERS.add(wk)
  return wk
}

export async function getLandmarker() {
  if (!globalThis.__quizpopLandmarkerPromise) {
    globalThis.__quizpopLandmarkerPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision')
      const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm')
      const options = {
        baseOptions: { modelAssetPath: '/assets/models/face_landmarker.task', delegate: 'GPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
      }
      try {
        return await vision.FaceLandmarker.createFromOptions(fileset, options)
      } catch {
        options.baseOptions = { modelAssetPath: '/assets/models/face_landmarker.task', delegate: 'CPU' }
        return await vision.FaceLandmarker.createFromOptions(fileset, options)
      }
    })().catch((error) => {
      globalThis.__quizpopLandmarkerPromise = null
      throw error
    })
  }
  return globalThis.__quizpopLandmarkerPromise
}

// Separate CPU instance used only when the GPU delegate crashes mid-detect.
function getCpuLandmarker() {
  if (!globalThis.__quizpopCpuLandmarkerPromise) {
    globalThis.__quizpopCpuLandmarkerPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision')
      const fileset = await vision.FilesetResolver.forVisionTasks('/mediapipe/wasm')
      return vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: '/assets/models/face_landmarker.task', delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
      })
    })().catch((error) => {
      globalThis.__quizpopCpuLandmarkerPromise = null
      throw error
    })
  }
  return globalThis.__quizpopCpuLandmarkerPromise
}

// Starts downloading and initialising the model as soon as the join screen or
// the camera opens, so the heavy part is usually already done at submit time.
export function warmupLandmarker() {
  if (!processingSupported()) return Promise.resolve(null)
  return getLandmarker().catch(() => null)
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

// Draws the full photo into a square canvas without cutting anything off, so a
// face near the top or the side of a selfie is still fully visible to the model.
function drawContain(size, img) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { alpha: false })
  const scale = Math.min(size / img.width, size / img.height)
  const w = img.width * scale
  const h = img.height * scale
  const dx = (size - w) / 2
  const dy = (size - h) / 2
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  ctx.drawImage(img, dx, dy, w, h)
  return {
    canvas,
    toImage: (nx, ny) => [((nx * size) - dx) / scale, ((ny * size) - dy) / scale],
  }
}

// Fallback framing: a centred square crop (the old behaviour) for photos where
// the contain pass finds nothing, e.g. a very wide group shot.
function drawCover(size, img) {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d', { alpha: false })
  const scale = Math.max(size / img.width, size / img.height)
  const w = img.width * scale
  const h = img.height * scale
  const dx = (size - w) / 2
  const dy = (size - h) / 2
  ctx.drawImage(img, dx, dy, w, h)
  return {
    canvas,
    toImage: (nx, ny) => [((nx * size) - dx) / scale, ((ny * size) - dy) / scale],
  }
}

// Builds a face-centred square crop and maps the mesh into it. The crop keeps
// the whole face plus a margin, which makes the warp both more reliable and
// much more dramatic than the old centre crop.
export function planFaceCrop(points, imgW, imgH) {
  if (!Array.isArray(points) || points.length < 400 || !(imgW > 0) || !(imgH > 0)) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const point of points) {
    const x = Number(point?.[0])
    const y = Number(point?.[1])
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
  const faceW = Math.max(1, maxX - minX)
  const faceH = Math.max(1, maxY - minY)
  const side = Math.max(faceW, faceH) * 1.6
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  let ox = cx - side / 2
  let oy = cy - side / 2
  ox = side <= imgW ? Math.min(Math.max(ox, 0), imgW - side) : (imgW - side) / 2
  oy = side <= imgH ? Math.min(Math.max(oy, 0), imgH - side) : (imgH - side) / 2
  return {
    ox,
    oy,
    side,
    points: points.map(([x, y]) => [(x - ox) / side, (y - oy) / side]),
  }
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

async function detectFace(landmarker, img, remaining) {
  const frames = [() => drawContain(DETECT_DIM, img), () => drawCover(DETECT_DIM, img)]
  let active = landmarker
  let gpuFailed = false
  for (const makeFrame of frames) {
    if (remaining() <= 0) break
    const frame = makeFrame()
    let detection = null
    try {
      detection = active.detect(frame.canvas)
    } catch {
      // GPU delegate can die after a tab background/foreground cycle. Retry once
      // on a CPU landmarker so a live quiz never loses the effect.
      if (!gpuFailed) {
        gpuFailed = true
        try {
          active = await withTimeout(getCpuLandmarker(), Math.min(12_000, remaining()), 'CPU face model deadline reached')
          detection = active.detect(frame.canvas)
        } catch {
          detection = null
        }
      }
    }
    const raw = detection?.faceLandmarks?.[0]
    if (!raw || raw.length < 400) continue
    const points = raw.map((point) => frame.toImage(point.x, point.y))
    const crop = planFaceCrop(points, img.width, img.height)
    if (crop) return crop
  }
  return null
}

export async function generateVariants(dataUrl) {
  if (!processingSupported() || EFFECT_PRESETS.length < 3) return null
  const deadline = Date.now() + MAX_PROCESSING_MS
  const remaining = () => Math.max(0, deadline - Date.now())
  try {
    const img = await withTimeout(loadImage(dataUrl), Math.min(8000, remaining()), 'Image load deadline reached')
    const modelBudget = Math.min(MODEL_BUDGET_MS, remaining())
    if (modelBudget <= 0) return null
    const landmarker = await withTimeout(getLandmarker(), modelBudget, 'Face model load deadline reached')
    const crop = await detectFace(landmarker, img, remaining)
    if (!crop) return null

    const width = MAX_DIM
    const height = MAX_DIM
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: false })
    if (!ctx) return null
    ctx.fillStyle = '#0b0b10'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, crop.ox, crop.oy, crop.side, crop.side, 0, 0, width, height)

    // One worker round-trip for all three results. A cheaper mesh is attempted
    // automatically on older phones if the normal mesh cannot finish promptly.
    // A hard end-to-end deadline caps optional processing at 40 seconds.
    let outputs = null
    for (const attempt of [
      { grid: PRIMARY_GRID, timeout: 4000 },
      { grid: FALLBACK_GRID, timeout: 2500 },
    ]) {
      const budget = Math.min(attempt.timeout, remaining())
      if (budget < 650) break
      try {
        const bitmap = await createImageBitmap(canvas)
        outputs = await runWorkerBatch(bitmap, crop.points, width, height, attempt.grid, budget)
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
}

export const VARIANT_FOR_PLACE = EFFECT_PRESETS
