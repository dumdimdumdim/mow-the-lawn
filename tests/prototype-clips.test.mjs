import test from 'node:test';
import assert from 'node:assert/strict';
import { clips } from '../prototype/ui/motion-clips.js';

const byId = Object.fromEntries(clips.map(item => [item.id, item]));
const keys = (id, frame) => byId[id].keysAt(frame);
const released = { up: false, down: false, left: false, right: false };

test('clips expose the required IDs, English labels, integer frame counts, and four boolean keys', () => {
  assert.deepEqual(clips.map(item => item.id), ['forward', 'reverse', 'left', 'right', 'pivot-switch', 'stop', 'turn', 'switch']);
  for (const item of clips) {
    assert.ok(item.label.length > 0);
    assert.ok(item.frames > 0 && Number.isInteger(item.frames));
    for (const frame of [0, Math.floor(item.frames / 2), item.frames - 1]) {
      const state = item.keysAt(frame);
      assert.deepEqual(Object.keys(state).sort(), ['down', 'left', 'right', 'up']);
      assert.ok(Object.values(state).every(value => typeof value === 'boolean'));
    }
    assert.deepEqual(item.keysAt(item.frames), released);
  }
});

test('forward and reverse drive cleanly, then release for a settle tail', () => {
  assert.deepEqual(keys('forward', 0), { ...released, up: true });
  assert.deepEqual(keys('forward', 179), { ...released, up: true });
  assert.deepEqual(keys('forward', 180), released);
  assert.deepEqual(keys('reverse', 0), { ...released, down: true });
  assert.deepEqual(keys('reverse', 179), { ...released, down: true });
  assert.deepEqual(keys('reverse', 180), released);
});

test('left and right pivot in place from rest', () => {
  assert.deepEqual(keys('left', 0), { ...released, left: true });
  assert.deepEqual(keys('left', 119), { ...released, left: true });
  assert.deepEqual(keys('right', 0), { ...released, right: true });
  assert.deepEqual(keys('right', 119), { ...released, right: true });
  assert.deepEqual(keys('left', 120), released);
  assert.deepEqual(keys('right', 120), released);
});

test('stop, curved forward turn, and forward-to-reverse switch have distinct input phases', () => {
  assert.deepEqual(keys('stop', 0), { ...released, up: true });
  assert.deepEqual(keys('stop', 48), released);
  assert.deepEqual(keys('turn', 0), { ...released, up: true, left: true });
  assert.deepEqual(keys('turn', 119), { ...released, up: true, left: true });
  assert.deepEqual(keys('turn', 120), released);
  assert.deepEqual(keys('switch', 0), { ...released, up: true });
  assert.deepEqual(keys('switch', 48), released);
  assert.deepEqual(keys('switch', 53), released);
  assert.deepEqual(keys('switch', 54), { ...released, down: true });
  assert.deepEqual(keys('switch', 132), { ...released, up: true });
  assert.deepEqual(keys('switch', 240), released);
});

test('out-of-range and non-integer samples safely return released inputs', () => {
  assert.deepEqual(byId.forward.keysAt(-1), released);
  assert.deepEqual(byId.forward.keysAt(0.5), released);
  assert.deepEqual(byId.forward.keysAt(NaN), released);
});
