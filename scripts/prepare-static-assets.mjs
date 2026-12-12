// Fetches the large MediaPipe runtime and face model that are intentionally kept
// out of git. Runs on the deployment host before `vite build`, so a deploy
// never depends on uploading ~33 MB from a home connection.
//
// Usage: node scripts/prepare-static-assets.mjs   (after `npm --prefix client ci`)
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const wasmSource = join(root, 'client', 'node_modules', '@mediapipe', 'tasks-vision', 'wasm')
const wasmTarget = join(root, 'client', 'public', 'mediapipe', 'wasm')
const modelTarget = join(root, 'client', 'public', 'assets', 'models', 'face_landmarker.task')
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

function fileSize(path) {
  try {
    return statSync(path).size
  } catch {
    return 0
  }
}

function copyWasm() {
  if (!existsSync(wasmSource)) {
    throw new Error(`MediaPipe wasm not found at ${wasmSource} - run "npm --prefix client ci" first.`)
  }
  mkdirSync(wasmTarget, { recursive: true })
  for (const name of readdirSync(wasmSource)) {
    const from = join(wasmSource, name)
    if (!statSync(from).isFile()) continue
    const to = join(wasmTarget, name)
    if (fileSize(to) === fileSize(from)) continue
    copyFileSync(from, to)
    console.log(`[assets] copied ${name}`)
  }
}

async function downloadModel() {
  if (fileSize(modelTarget) > 0) {
    console.log('[assets] face model already present')
    return
  }
  console.log(`[assets] downloading ${MODEL_URL}`)
  const res = await fetch(MODEL_URL)
  if (!res.ok) throw new Error(`Face model download failed: HTTP ${res.status}`)
  mkdirSync(dirname(modelTarget), { recursive: true })
  writeFileSync(modelTarget, Buffer.from(await res.arrayBuffer()))
  console.log(`[assets] face model ${(fileSize(modelTarget) / 1024 / 1024).toFixed(2)} MB`)
}

copyWasm()
await downloadModel()
console.log('[assets] ready')
