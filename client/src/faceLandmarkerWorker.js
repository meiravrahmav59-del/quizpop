// Off-main-thread MediaPipe face detection. The main UI thread never calls
// FaceLandmarker.detect(), so a first-time model load cannot freeze join/UI.
let landmarkerPromise = null

async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision')
      const wasmRoot = new URL('/mediapipe/wasm/', self.location.origin).href
      const modelUrl = new URL('/assets/models/face_landmarker.task', self.location.origin).href
      const fileset = await vision.FilesetResolver.forVisionTasks(wasmRoot)
      return vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
      })
    })().catch((error) => {
      landmarkerPromise = null
      throw error
    })
  }
  return landmarkerPromise
}

self.onmessage = async (event) => {
  const { id, bitmap, width, height } = event.data || {}
  try {
    if (!bitmap || !width || !height) throw new Error('Invalid image for face detection')
    const landmarker = await getLandmarker()
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    if (!context) throw new Error('Offscreen canvas unavailable')
    context.drawImage(bitmap, 0, 0, width, height)
    const result = landmarker.detect(canvas)
    const landmarks = result?.faceLandmarks?.[0]?.map((point) => [point.x, point.y]) || null
    self.postMessage({ id, landmarks })
  } catch (error) {
    self.postMessage({ id, error: String(error?.message || error) })
  } finally {
    try { bitmap?.close?.() } catch {}
  }
}
