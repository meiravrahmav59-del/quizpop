// Pure mesh-warp math shared by the main thread and the warp worker.
// 30 distortion presets inspired by the reference set in
// client/public/assets/face-filter-reference (inspiration only - no overlay images).

export const KEY = {
  eyeL: [33, 133, 159, 145], eyeR: [362, 263, 386, 374],
  nose: 1, mouthL: 61, mouthR: 291, mouthTop: 13, mouthBot: 14,
  cheekL: 234, cheekR: 454, forehead: 10, chin: 152,
}

function px(landmarks, W, H, idx) {
  const p = landmarks[idx] || landmarks[0] || [0.5, 0.5]
  return [p[0] * W, p[1] * H]
}

function makeCtx(landmarks, W, H) {
  const blobs = []
  const L = (i) => px(landmarks, W, H, i)
  const add = (cx, cy, rx, ry, sx, sy) => blobs.push({ cx, cy, rx: Math.max(4, rx), ry: Math.max(4, ry), sx, sy })
  const eyes = () => {
    const o = [L(KEY.eyeL[0]), L(KEY.eyeR[1])]
    const t = [L(KEY.eyeL[2]), L(KEY.eyeR[2])]
    const b = [L(KEY.eyeL[3]), L(KEY.eyeR[3])]
    return [
      { cx: (o[0][0] + t[0][0] + b[0][0]) / 3, cy: (t[0][1] + b[0][1]) / 2, w: Math.abs(o[0][0] - L(KEY.eyeL[1])[0]) || W * 0.07, h: Math.abs(b[0][1] - t[0][1]) || H * 0.03 },
      { cx: (o[1][0] + t[1][0] + b[1][0]) / 3, cy: (t[1][1] + b[1][1]) / 2, w: Math.abs(o[1][0] - L(KEY.eyeR[0])[0]) || W * 0.07, h: Math.abs(b[1][1] - t[1][1]) || H * 0.03 },
    ]
  }
  const mouth = () => {
    const ml = L(KEY.mouthL), mr = L(KEY.mouthR), mt = L(KEY.mouthTop), mb = L(KEY.mouthBot)
    return { cx: (ml[0] + mr[0]) / 2, cy: (mt[1] + mb[1]) / 2, w: Math.abs(mr[0] - ml[0]) || W * 0.2, h: Math.abs(mb[1] - mt[1]) || H * 0.08 }
  }
  return { blobs, add, L, eyes, mouth }
}

const P = {
  '01_wide_grin': (B) => { const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.9, m.h * 1.8, 1.7, 1.9) },
  '02_round_oversized_eyes': (B) => { for (const e of B.eyes()) { B.add(e.cx, e.cy, e.w * 1.3, e.h * 2.2, 2.0, 2.2); B.add(e.cx, e.cy, e.w * 1.8, e.h * 3.0, 1.3, 1.4) } },
  '03_puffed_lips': (B) => { const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.55, m.h * 1.5, 2.1, 2.4) },
  '04_wide_cheek_smile': (B) => { const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.8, m.h * 1.5, 1.45, 1.7); B.add(m.cx - m.w, m.cy, W4(B) * 0.55, H4(B) * 0.55, 1.4, 1.3); B.add(m.cx + m.w, m.cy, W4(B) * 0.55, H4(B) * 0.55, 1.4, 1.3) },
  '05_oversized_nose': (B) => { const n = B.L(KEY.nose); B.add(n[0], n[1], W4(B) * 0.5, H4(B) * 0.5, 1.85, 1.85) },
  '06_giant_forehead_narrow_chin': (B) => { const f = B.L(KEY.forehead), c = B.L(KEY.chin); B.add(f[0], f[1], W4(B) * 0.95, H4(B) * 0.75, 1.5, 1.6); B.add(c[0], c[1], W4(B) * 0.6, H4(B) * 0.5, 0.65, 0.7) },
  '07_upturned_nose': (B) => { const n = B.L(KEY.nose); B.add(n[0], n[1] + H4(B) * 0.15, W4(B) * 0.4, H4(B) * 0.35, 1.2, 1.9) },
  '08_long_nose_face': (B) => { const n = B.L(KEY.nose); B.add(n[0], n[1], W4(B) * 0.3, H4(B) * 0.55, 0.85, 2.2) },
  '09_narrow_long_face': (B) => { const f = B.L(KEY.forehead), c = B.L(KEY.chin); B.add((f[0] + c[0]) / 2, (f[1] + c[1]) / 2, W4(B) * 1.05, H4(B) * 1.35, 0.78, 1.5) },
  '10_tall_forehead_surprised': (B) => { const f = B.L(KEY.forehead); B.add(f[0], f[1] + H4(B) * 0.2, W4(B) * 0.9, H4(B) * 0.8, 1.1, 1.85); const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.5, m.h * 1.2, 0.9, 1.6) },
  '11_stretched_vertical_face': (B) => { const f = B.L(KEY.forehead), c = B.L(KEY.chin); B.add(256 * 0 + (f[0] + c[0]) / 2, (f[1] + c[1]) / 2, W4(B) * 1.0, H4(B) * 1.6, 0.82, 1.75) },
  '12_wide_lower_face': (B) => { const c = B.L(KEY.chin), m = B.mouth(); B.add(m.cx, (m.cy + c[1]) / 2, W4(B) * 1.0, H4(B) * 0.8, 1.5, 1.15) },
  '13_double_chin': (B) => { const c = B.L(KEY.chin); B.add(c[0], c[1] + H4(B) * 0.12, W4(B) * 0.75, H4(B) * 0.4, 1.35, 1.6) },
  '14_long_open_mouth': (B) => { const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.7, m.h * 1.4, 1.2, 2.6) },
  '15_wide_round_cheeks': (B) => { const m = B.mouth(); B.add(m.cx - W4(B) * 0.6, m.cy - H4(B) * 0.1, W4(B) * 0.5, H4(B) * 0.5, 1.5, 1.5); B.add(m.cx + W4(B) * 0.6, m.cy - H4(B) * 0.1, W4(B) * 0.5, H4(B) * 0.5, 1.5, 1.5) },
  '16_oversized_eyes_pout': (B) => { for (const e of B.eyes()) B.add(e.cx, e.cy, e.w * 1.2, e.h * 2.0, 2.1, 2.1); const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.45, m.h * 1.2, 1.5, 1.4) },
  '17_flattened_smile': (B) => { const m = B.mouth(); B.add(m.cx, m.cy, m.w * 1.1, m.h * 0.9, 1.7, 0.6) },
  '18_narrow_pout': (B) => { const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.7, m.h * 1.3, 0.55, 1.9) },
  '19_inflated_lower_face': (B) => { const c = B.L(KEY.chin), m = B.mouth(); B.add(m.cx, (m.cy + c[1]) / 2, W4(B) * 0.8, H4(B) * 0.7, 1.55, 1.5) },
  '20_asymmetric_smile': (B) => { const m = B.mouth(); B.add(m.cx - m.w * 0.5, m.cy, m.w * 0.6, m.h * 1.6, 1.7, 1.6); B.add(m.cx + m.w * 0.5, m.cy, m.w * 0.5, m.h * 1.2, 0.7, 0.8) },
  '21_narrow_pointed_face': (B) => { const c = B.L(KEY.chin); B.add(c[0], c[1] - H4(B) * 0.2, W4(B) * 0.9, H4(B) * 0.9, 0.62, 1.3) },
  '22_drooping_lower_face': (B) => { const c = B.L(KEY.chin); B.add(c[0], c[1] + H4(B) * 0.1, W4(B) * 0.8, H4(B) * 0.55, 1.1, 1.75) },
  '23_elongated_open_mouth': (B) => { const m = B.mouth(); B.add(m.cx, m.cy + m.h * 0.4, m.w * 0.6, m.h * 1.5, 1.0, 2.4) },
  '24_asymmetric_eye_warp': (B) => { const es = B.eyes(); B.add(es[0].cx, es[0].cy, es[0].w * 1.4, es[0].h * 2.2, 2.2, 2.2); B.add(es[1].cx, es[1].cy, es[1].w * 1.1, es[1].h * 1.6, 0.7, 0.8) },
  '25_oversized_jaw': (B) => { const c = B.L(KEY.chin); B.add(c[0], c[1] - H4(B) * 0.15, W4(B) * 1.0, H4(B) * 0.8, 1.55, 1.25) },
  '26_big_eyes_small_pout': (B) => { for (const e of B.eyes()) B.add(e.cx, e.cy, e.w * 1.5, e.h * 2.4, 1.9, 2.0); const m = B.mouth(); B.add(m.cx, m.cy, m.w * 0.5, m.h * 1.1, 0.65, 0.75) },
  '27_extreme_wide_grin': (B) => { const m = B.mouth(); B.add(m.cx, m.cy, m.w * 1.15, m.h * 2.1, 2.05, 2.2); B.add(m.cx, m.cy - m.h * 0.6, m.w * 0.6, m.h * 1.2, 1.3, 1.5) },
  '28_compressed_brow_face': (B) => { const f = B.L(KEY.forehead); B.add(f[0], f[1] + H4(B) * 0.15, W4(B) * 0.8, H4(B) * 0.45, 1.15, 0.55) },
  '29_puffed_cheeks': (B) => { const m = B.mouth(); B.add(m.cx - W4(B) * 0.55, m.cy - H4(B) * 0.15, W4(B) * 0.45, H4(B) * 0.45, 1.6, 1.55); B.add(m.cx + W4(B) * 0.55, m.cy - H4(B) * 0.15, W4(B) * 0.45, H4(B) * 0.45, 1.6, 1.55) },
  '30_spiral_face_warp': (B) => { const m = B.mouth(); const c = [m.cx, m.cy - H4(B) * 0.3]; for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; B.add(c[0] + Math.cos(a) * W4(B) * 0.35, c[1] + Math.sin(a) * H4(B) * 0.3, W4(B) * 0.28, H4(B) * 0.25, 1 + Math.sin(a) * 0.35, 1 + Math.cos(a) * 0.35) } },
}

const W4 = (B) => (B.L(KEY.cheekR)[0] - B.L(KEY.cheekL)[0]) || 300
const H4 = (B) => Math.abs(B.L(KEY.chin)[1] - B.L(KEY.forehead)[1]) || 300

export const PRESET_NAMES = Object.keys(P)

// The three winners effects combine several reference styles each.
export const WINNER_PRESETS = {
  giantGrin: ['01_wide_grin', '04_wide_cheek_smile', '29_puffed_cheeks', '27_extreme_wide_grin'],
  alienEyes: ['02_round_oversized_eyes', '16_oversized_eyes_pout', '24_asymmetric_eye_warp'],
  longMode: ['11_stretched_vertical_face', '09_narrow_long_face', '06_giant_forehead_narrow_chin'],
}

export function makeField(landmarks, W, H, mode) {
  const B = makeCtx(landmarks, W, H)
  const list = WINNER_PRESETS[mode] || (P[mode] ? [mode] : [])
  for (const name of list) {
    try { P[name](B) } catch {}
  }
  return B.blobs
}

function displace(blobs, x, y) {
  let dx = 0, dy = 0
  for (const b of blobs) {
    const nx = (x - b.cx) / b.rx
    const ny = (y - b.cy) / b.ry
    const d2 = nx * nx + ny * ny
    if (d2 > 4) continue
    const g = Math.exp(-d2 * 1.6)
    dx += (b.sx - 1) * (x - b.cx) * g
    dy += (b.sy - 1) * (y - b.cy) * g
  }
  return [dx, dy]
}

function drawTri(ctx, img, p0, p1, p2) {
  const { sx: sx0, sy: sy0 } = p0, { sx: sx1, sy: sy1 } = p1, { sx: sx2, sy: sy2 } = p2
  const { dx: dx0, dy: dy0 } = p0, { dx: dx1, dy: dy1 } = p1, { dx: dx2, dy: dy2 } = p2
  const ux = sx1 - sx0, uy = sy1 - sy0
  const vx = sx2 - sx0, vy = sy2 - sy0
  const det = ux * vy - uy * vx
  if (Math.abs(det) < 1e-6) return
  const inv = 1 / det
  const wx1 = dx1 - dx0, wy1 = dy1 - dy0
  const wx2 = dx2 - dx0, wy2 = dy2 - dy0
  const a = (wx1 * vy - wx2 * uy) * inv
  const b = (wy1 * vy - wy2 * uy) * inv
  const c = (wx2 * ux - wx1 * vx) * inv
  const d = (wy2 * ux - wy1 * vx) * inv
  const e = dx0 - (a * sx0 + c * sy0)
  const f = dy0 - (b * sx0 + d * sy0)
  const cx = (dx0 + dx1 + dx2) / 3, cy = (dy0 + dy1 + dy2) / 3
  const ex = (x, y) => [cx + (x - cx) * 1.02, cy + (y - cy) * 1.02]
  const [q0x, q0y] = ex(dx0, dy0)
  const [q1x, q1y] = ex(dx1, dy1)
  const [q2x, q2y] = ex(dx2, dy2)
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(q0x, q0y); ctx.lineTo(q1x, q1y); ctx.lineTo(q2x, q2y); ctx.closePath()
  ctx.clip()
  ctx.setTransform(a, b, c, d, e, f)
  ctx.drawImage(img, 0, 0)
  ctx.restore()
}

export function warpImage(ctx, img, W, H, landmarks, mode, grid = 32) {
  const blobs = makeField(landmarks, W, H, mode)
  const srcFor = (x, y) => {
    const [dx, dy] = displace(blobs, x, y)
    return [Math.min(W - 1, Math.max(0, x - dx)), Math.min(H - 1, Math.max(0, y - dy))]
  }
  const verts = []
  for (let gy = 0; gy <= grid; gy++) {
    for (let gx = 0; gx <= grid; gx++) {
      const dx = (gx / grid) * W, dy = (gy / grid) * H
      const [sx, sy] = srcFor(dx, dy)
      verts.push({ dx, dy, sx, sy })
    }
  }
  const at = (gx, gy) => verts[gy * (grid + 1) + gx]
  ctx.clearRect(0, 0, W, H)
  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      const a = at(gx, gy), b = at(gx + 1, gy), c = at(gx, gy + 1), d = at(gx + 1, gy + 1)
      drawTri(ctx, img, a, b, c)
      drawTri(ctx, img, b, d, c)
    }
  }
}
