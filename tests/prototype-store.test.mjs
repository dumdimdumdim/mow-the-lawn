import test from 'node:test';
import assert from 'node:assert/strict';
import { createMowStore, decodeTile, encodeTile, layoutKey, TILE } from '../prototype/mow-store.js';

const lawns = [{ x: 1, z: 2, w: 10, d: 5 }, { x: -4, z: 0, w: 3, d: 3 }];

test('tile codec is lossless and small for mown stripes', () => {
  const w = 256, h = 200, gray = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = (x + y * 0.4) % 60;
    gray[y * w + x] = d < 30 ? 255 : d < 31 ? 97 : 0;
  }
  const bytes = encodeTile(gray, w);
  assert.deepEqual(decodeTile(bytes, w, h), gray);
  assert.ok(bytes.length < gray.length / 5, `${bytes.length} bytes`);
  const noise = Uint8Array.from({ length: 77 * 31 }, (_, i) => Math.imul(i + 7, 2654435761) >>> 24);
  assert.deepEqual(decodeTile(encodeTile(noise, 77), 77, 31), noise);
  assert.ok(encodeTile(new Uint8Array(w * w).fill(255), w).length < 10);
});

test('corrupt tiles are rejected, never drawn', () => {
  const good = encodeTile(new Uint8Array(100).fill(9), 10);
  for (const bad of [good.slice(0, -1), new Uint8Array(0), Uint8Array.of(0, 5), Uint8Array.of(255, 255, 255, 255, 255, 1), Uint8Array.of(200, 1, 7)]) {
    assert.throws(() => decodeTile(bad, 10, 10));
  }
});

test('layout key follows lawn geometry and mask rules', () => {
  const key = layoutKey(lawns, [64, 4.5e6, 1.6]);
  assert.equal(layoutKey(structuredClone(lawns), [64, 4.5e6, 1.6]), key);
  assert.notEqual(layoutKey([{ ...lawns[0], w: 10.1 }, lawns[1]], [64, 4.5e6, 1.6]), key);
  assert.notEqual(layoutKey(lawns, [48, 4.5e6, 1.6]), key);
});

// без IndexedDB (приватный режим, node) — работает в памяти и молчит
test('without IndexedDB the store keeps yards in memory and clears them', async () => {
  const W = 300, H = 280, canvas = new Uint8Array(W * H);
  const ctx = {
    getImageData(x, y, w, h) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) data.fill(canvas[(y + Math.floor(i / w)) * W + x + i % w], i * 4, i * 4 + 3);
      return { data };
    },
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData(img, x, y) {
      for (let i = 0; i < img.width * img.height; i++) canvas[(y + Math.floor(i / img.width)) * W + x + i % img.width] = img.data[i * 4];
    },
  };
  const store = createMowStore({ keys: ['a', 'b'], ctx, fraction: () => 0.25 });
  await store.ready;
  assert.match(store.stats.error, /indexedDB/);
  store.select(1, W, H);
  assert.equal(store.restore(), false);
  for (let y = 250; y < 270; y++) canvas.fill(200, y * W + 240, y * W + 290);
  const before = canvas.slice();
  store.touch(238, 248, 292, 272);
  store.flush();
  assert.equal(store.stats.tiles, 4, `${TILE}px tiles around the corner`);
  assert.equal(store.pct(1), 0.25);
  canvas.fill(0);
  store.select(0, W, H);
  assert.equal(store.restore(), false);
  store.select(1, W, H);
  assert.equal(store.restore(), true);
  assert.deepEqual(canvas, before);
  store.clear();
  assert.equal(store.pct(1), 0);
  assert.equal(store.restore(), false);
});
