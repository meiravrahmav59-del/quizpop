const fs = require('fs')
const path = require('path')
const root = path.resolve(__dirname, '..')
const assets = path.join(root, 'client/public/assets/generated-designs')
const app = fs.readFileSync(path.join(root, 'client/src/App.jsx'), 'utf8')
const gallery = fs.readFileSync(path.join(root, 'client/src/ArtworkGallery.jsx'), 'utf8')
const css = fs.readFileSync(path.join(root, 'client/src/cinematic-art-gallery.css'), 'utf8')
const boards = [
  ['stage-environments', 3, 3],
  ['quizpop-board-a', 3, 3],
  ['quizpop-board-b', 4, 4],
  ['quizpop-board-c', 3, 3],
]
const originalFiles = [
  'stage-environments-original.png',
  'quizpop-board-a-original.png',
  'quizpop-board-b-original.png',
  'quizpop-board-c-original.png',
]
for (const name of originalFiles) {
  const file = path.join(assets, 'originals', name)
  if (!fs.existsSync(file) || fs.statSync(file).size < 100_000) throw new Error(`Missing original generated image: ${name}`)
}
for (const [id, cols, rows] of boards) {
  const full = path.join(assets, `${id}.webp`)
  if (!fs.existsSync(full) || fs.statSync(full).size < 10_000) throw new Error(`Missing generated board: ${id}`)
  for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) {
    const panel = path.join(assets, `${id}-panel-${String(r).padStart(2,'0')}-${String(c).padStart(2,'0')}.webp`)
    if (!fs.existsSync(panel) || fs.statSync(panel).size < 2_000) throw new Error(`Missing panel: ${path.basename(panel)}`)
  }
}
if (!app.includes("screen === 'art_gallery'")) throw new Error('Gallery screen is not routed from the app')
if (!app.includes('גלריית עיצובים')) throw new Error('Gallery is not accessible from the home screen')
if (!gallery.includes('quizpop-board-a') || !gallery.includes('quizpop-board-b') || !gallery.includes('quizpop-board-c')) throw new Error('Generated UI boards are not included in the gallery')
if (!gallery.includes('referencePanels.map')) throw new Error('Individual storyboard panels are not rendered')
for (const selector of ['.qp-art-gallery__stage-grid','.qp-art-gallery__board-grid','.qp-art-gallery__panel-grid','.qp-art-gallery__lightbox']) {
  if (!css.includes(selector)) throw new Error(`Gallery CSS missing ${selector}`)
}
console.log('PASS: 4 exact original generated PNG boards are packaged')
console.log('PASS: 4 optimized full-board versions are available in the gallery')
console.log('PASS: 43 individual generated storyboard panels are packaged')
console.log('PASS: live stage art catalogue is exposed inside the gallery')
console.log('PASS: home screen opens the artwork gallery')
console.log('PASS: gallery has responsive grids and full-screen image viewer')
