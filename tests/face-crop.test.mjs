import test from 'node:test';
import assert from 'node:assert/strict';
import { planFaceCrop } from '../client/src/faceFilters.js';

// A synthetic 478-point mesh covering a face rectangle, the same point count
// MediaPipe returns. Coefficients only matter for the crop maths.
function mesh(minX, minY, maxX, maxY, count = 478) {
  const points = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    points.push([minX + (maxX - minX) * t, minY + (maxY - minY) * t]);
  }
  return points;
}

test('crop is centred on the face with a margin and keeps its aspect square', () => {
  const crop = planFaceCrop(mesh(100, 80, 220, 200), 320, 320);
  assert.ok(crop);
  assert.equal(crop.side, 120 * 1.6);
  assert.equal(crop.ox, 160 - crop.side / 2);
  assert.equal(crop.oy, 140 - crop.side / 2);
  const xs = crop.points.map(([x]) => x);
  const ys = crop.points.map(([, y]) => y);
  assert.ok(Math.min(...xs) > 0 && Math.max(...xs) < 1, 'face stays inside the crop horizontally');
  assert.ok(Math.min(...ys) > 0 && Math.max(...ys) < 1, 'face stays inside the crop vertically');
});

test('crop is clamped to the image edges for a corner face', () => {
  const crop = planFaceCrop(mesh(2, 3, 60, 75), 320, 320);
  assert.ok(crop);
  assert.equal(crop.ox, 0);
  assert.equal(crop.oy, 0);
  const xs = crop.points.map(([x]) => x);
  const ys = crop.points.map(([, y]) => y);
  assert.ok(Math.min(...xs) >= 0 && Math.min(...ys) >= 0, 'mapped points are not negative');
});

test('crop handles a portrait photo taller than the canvas', () => {
  const crop = planFaceCrop(mesh(400, 900, 700, 1200), 1080, 1920);
  assert.ok(crop);
  assert.ok(crop.side >= 300 * 1.6 - 1e-9);
  const center = crop.points.reduce((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0]);
  assert.ok(Math.abs(center[0] / crop.points.length - 0.5) < 0.02, 'face centre maps near the middle of the crop');
});

test('rejects missing, short or non-finite meshes instead of inventing a face', () => {
  assert.equal(planFaceCrop(null, 320, 320), null);
  assert.equal(planFaceCrop([], 320, 320), null);
  assert.equal(planFaceCrop(mesh(1, 1, 50, 50, 12), 320, 320), null);
  assert.equal(planFaceCrop(mesh(1, 1, 50, 50), 0, 320), null);
  const broken = mesh(10, 10, 80, 80).map(() => [Number.NaN, Number.NaN]);
  assert.equal(planFaceCrop(broken, 320, 320), null);
});
