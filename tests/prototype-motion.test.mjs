// Headless integration harness for the prototype's real motion code.
// Rendering is stubbed because WebGL is unavailable in node:test. The stubs
// provide DOM/canvas call shapes only; physics, Three.js transforms, plot data,
// and assets/motion/clips.json remain real. This is not a pixel/visual test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const noop = () => {};
function makeElement() {
  return new Proxy({
    parentElement: { querySelector: () => null }, style: {}, dataset: {}, children: [],
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    append(...items) { this.children.push(...items); },
    getContext: () => stub, getImageData: () => ({ data: new Uint8Array(4) }),
    querySelectorAll: () => [], querySelector: makeElement, createElement: makeElement,
    getElementById: id => id === 'start' ? null : makeElement(), body: { prepend: noop },
    createLinearGradient: () => stub, createRadialGradient: () => stub,
  }, { get(target, key) { return key in target ? target[key] : noop; } });
}
const stub = makeElement();
stub.properties = { get: () => ({}) };
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === 'three'
      ? pathToFileURL(fileURLToPath(new URL('../vendor/three/three.module.js', import.meta.url))).href
      : specifier, context);
  },
  load(url, context, next) {
    const result = next(url, context);
    if (url.endsWith('/prototype/main.js')) {
      return { ...result, source: String(result.source)
        .replace(/new THREE\.WebGLRenderer\(.*?\);/, 'stub;') + '\nglobalThis.motionTestMotor=motor;' };
    }
    return result;
  },
});
Object.assign(globalThis, {
  stub, window: globalThis, document: makeElement(), innerWidth: 1280, innerHeight: 720,
  devicePixelRatio: 1, location: { search: '' }, addEventListener: noop,
  requestAnimationFrame: noop, matchMedia: () => Object.assign(makeElement(), { matches: false }),
  localStorage: { getItem: () => null, setItem: noop },
  fetch: async input => {
    const asset = new URL(input, root);
    return { ok: true, json: async () => JSON.parse(fs.readFileSync(fileURLToPath(asset), 'utf8')) };
  },
});
if (fs.existsSync(new URL('prototype/data/yard-catalog.js', root))) {
  await import(new URL('prototype/data/yard-catalog.js', root));
}
await import(new URL('prototype/main.js', root));
await new Promise(resolve => setImmediate(resolve));
globalThis.motionTestMotor.on = true;
globalThis.motionTestMotor.crank = 0;
const M = globalThis.__MOW;

const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const wrappedAngle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
function stanceSlide(log, begin = 0.5) {
  let max = 0;
  const previous = {};
  for (const sample of log) {
    if (sample.t < begin) continue;
    for (const side of ['l', 'r']) {
      const current = { mode: sample[side + 'm'], x: sample[side + 'x'], z: sample[side + 'z'] };
      if (current.mode === 'stance' && previous[side]?.mode === 'stance') {
        max = Math.max(max, d2(current, previous[side]));
      }
      previous[side] = current;
    }
  }
  return max;
}
function maxFootCenterDistance(log) {
  let max = 0;
  for (const s of log) for (const side of ['l', 'r']) {
    max = Math.max(max, Math.hypot(s[side + 'x'] - s.cx, s[side + 'z'] - s.cz));
  }
  return max;
}
function freshStadium() { M.setPlot(3); M.reset(); }

test('feet leave their planted position without snapping to the walk clip', () => {
  freshStadium();
  let prev, lifts = 0;
  for (const keys of [{ up: true }, {}, { down: true }, { up: true }, { left: true }, { up: true, right: true }, {}]) {
    for (const row of M.gaitRun(2, keys, 1)) {
      for (const side of ['l', 'r']) {
        if (prev?.[side + 'm'] !== 'stance' || row[side + 'm'] !== 'swing') continue;
        const distance = Math.hypot(...['x', 'y', 'z'].map(axis => row[side + axis] - prev[side + axis]));
        assert.ok(distance < 0.03, `${side} foot jumped ${distance} m at lift-off`);
        lifts++;
      }
      prev = row;
    }
  }
  assert.ok(lifts > 10);
});

test('stadium forward/reverse stance, pivots, stop, and plot-switch regression', () => {
  assert.ok(M.gait.clipOn, 'real motion clips should load from prototype/assets/motion/clips.json');

  freshStadium();
  const forward = M.gaitRun(2.0, { up: true }, 1);
  assert.ok(M.gait.steps >= 3, `forward should produce steps; got ${M.gait.steps}`);
  assert.ok(stanceSlide(forward) < 0.015, `forward stance slide ${stanceSlide(forward).toFixed(4)} m`);

  M.reset();
  const reverse = M.gaitRun(2.0, { down: true }, 1);
  assert.ok(M.gait.steps >= 2, `reverse should produce steps; got ${M.gait.steps}`);
  assert.ok(stanceSlide(reverse) < 0.015, `reverse stance slide ${stanceSlide(reverse).toFixed(4)} m`);

  M.reset();
  const initialHeading = M.state.heading;
  M.gaitRun(1.0, { left: true }, 1);
  const leftDelta = wrappedAngle(initialHeading, M.state.heading);
  assert.ok(Math.abs(leftDelta) > 0.5, `left pivot should turn; heading delta ${leftDelta.toFixed(3)}`);
  M.reset();
  const rightStart = M.state.heading;
  M.gaitRun(1.0, { right: true }, 1);
  const rightDelta = wrappedAngle(rightStart, M.state.heading);
  assert.ok(Math.abs(rightDelta) > 0.5, `right pivot should turn; heading delta ${rightDelta.toFixed(3)}`);
  assert.ok(leftDelta * rightDelta < 0, `pivot directions should oppose (${leftDelta.toFixed(3)}, ${rightDelta.toFixed(3)})`);

  M.reset();
  M.gaitRun(1.5, { up: true }, 1);
  const stopping = M.gaitRun(0.9, {}, 1);
  assert.ok(M.gait.settled, 'stop should settle both feet');
  assert.ok(stopping.at(-1).lm === 'stance' && stopping.at(-1).rm === 'stance', 'stopped feet should both be stance');

  // Regression: changing plots during motion must not leave feet behind on the
  // stadium's world coordinates. This is the reported ~4 m jump on plot switch.
  M.setPlot(3);
  M.gaitRun(0.1, { up: true }, 1);
  M.setPlot(2);
  const afterSwitch = M.gaitRun(0.2, { up: true }, 1);
  assert.ok(maxFootCenterDistance(afterSwitch) < 1,
    `plot switch left a foot too far from the character: ${maxFootCenterDistance(afterSwitch).toFixed(3)} m`);
});

test('rendered knees and feet ease through changes of direction at 60 Hz', () => {
  freshStadium();
  const previous = new Map();
  for (const keys of [{ up: true }, {}, { down: true }, { up: true }, { left: true }, { up: true, right: true }, {}]) {
    for (let frame = 0; frame < 120; frame++) {
      M.gaitRun(1 / 60, keys, 1);
      for (const side of ['left', 'right']) {
        const leg = M.legDebug(side);
        for (const joint of ['knee', 'foot']) {
          const id = side + joint;
          const pos = leg[joint];
          const last = previous.get(id);
          const delta = last && ['x', 'y', 'z'].map(axis => pos[axis] - last.pos[axis]);
          if (last?.delta) {
            const change = Math.hypot(...delta.map((d, i) => d - last.delta[i]));
            assert.ok(change < 0.035, `${id} stride delta changed by ${change} m at frame ${frame}`);
          }
          previous.set(id, { pos, delta });
        }
      }
    }
  }
});

test('forward steps alternate evenly without dragging one foot', () => {
  freshStadium();
  const frames = M.gaitRun(4, { up: true }, 1);
  const lifts = [];
  for (const [i, row] of frames.entries()) {
    if (row.t < 1) continue;
    assert.ok(row.lm !== 'swing' || row.rm !== 'swing', 'walking needs a supporting foot');
    for (const side of ['lm', 'rm']) {
      if (row[side] === 'swing' && frames[i - 1][side] === 'stance') lifts.push(i);
    }
  }
  assert.ok(lifts.length >= 6);
  const intervals = lifts.slice(1).map((frame, i) => frame - lifts[i]);
  assert.ok(Math.max(...intervals) - Math.min(...intervals) <= 1);
});

test('saved yard IDs resolve to the original layouts regardless of display order', () => {
  const keys = ['big', 'medium', 'small', 'stadium'];
  assert.deepEqual(M.plots.map(plot => plot.key), keys);
  for (const yard of window.YARD_CATALOG) {
    M.setPlot(yard.id);
    assert.equal(M.plot.name, yard.name);
    assert.equal(M.plots[M.plot.index].key, yard.key);
    assert.deepEqual(M.checkLayout(), []);
  }
});

test('pausing mid-stride freezes the mower until play resumes', () => {
  freshStadium();
  M.gaitRun(1, { up: true }, 1);
  const before = M.state;
  assert.ok(before.speed > 0);
  M.openMenu();
  M.gaitRun(1, { up: true, left: true }, 1);
  assert.deepEqual(M.state, before);
  M.closeMenu();
  M.gaitRun(0.2, { up: true }, 1);
  assert.ok(M.state.distance > before.distance);
});

test('reversing a pivot mid-step keeps feet on their own sides and within reach', () => {
  freshStadium();
  for (const [first, second] of [['left', 'right'], ['right', 'left']]) {
    for (const frame of [4, 8, 9, 24, 30, 40, 52, 59, 67]) {
      M.reset();
      M.gaitRun(frame / 60, { [first]: true }, 1);
      const rows = M.gaitRun(1.5, { [second]: true }, 1);
      assert.ok(maxFootCenterDistance(rows) < 0.63, first + ' at frame ' + frame);
      for (const r of rows) {
        const gap = (r.rx - r.lx) * Math.cos(r.h) - (r.rz - r.lz) * Math.sin(r.h);
        assert.ok(gap > 0.09, 'feet crossed or touched during pivot reversal');
      }
    }
  }
});

test('forward stride after reversing matches a fresh forward start', () => {
  freshStadium();
  const walk = () => M.gaitRun(2, { up: true }, 1).slice(60);
  M.gaitRun(1.5, {}, 1);
  const baseline = walk();
  M.reset();
  M.gaitRun(1.5, { down: true }, 1);
  M.gaitRun(1.5, {}, 1);
  const restarted = walk();
  for (const [i, row] of restarted.entries()) {
    for (const foot of ['lx', 'rx']) {
      const expected = baseline[i][foot] - baseline[i].cx;
      assert.ok(Math.abs(row[foot] - row.cx - expected) < 0.01);
    }
  }
});

test('fresh turf, recut, paving and engine-off movement produce distinct cutting feedback', () => {
  freshStadium();
  const original = stub.getImageData;
  const move = keys => M.gaitRun(1.4, keys, 1);
  try {
    // Use uniform canvas samples here. Overlapping painted lanes require a browser.
    const surface = value => {
      stub.getImageData = (x, y, w, h) => ({ data: new Uint8Array(4 * w * h).fill(value) });
    };
    surface(0);
    move({ up: true });
    assert.equal(M.cutting.fresh, 1);
    assert.ok(M.cutting.count > 0);
    surface(255);
    move({ up: true });
    assert.deepEqual(M.cutting, { fresh: 0, count: 0 });
    surface(0);
    M.reset();
    move({ down: true });
    assert.ok(M.cutting.count > 0);
    M.teleport(58.6, 0, 0);
    move({ up: true });
    assert.deepEqual(M.cutting, { fresh: 0, count: 0 });
    M.reset();
    globalThis.motionTestMotor.on = false;
    move({ up: true });
    assert.deepEqual(M.cutting, { fresh: 0, count: 0 });
  } finally {
    stub.getImageData = original;
    globalThis.motionTestMotor.on = true;
  }
});
