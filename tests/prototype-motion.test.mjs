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
        assert.ok(distance < 0.065, `${side} foot jumped ${distance} m at lift-off`);
        lifts++;
      }
      prev = row;
    }
  }
  assert.ok(lifts > 10);
});

test('stadium forward/reverse stance, pivots, stop, and plot-switch regression', () => {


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
  const stopping = M.gaitRun(1.8, {}, 1);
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
            assert.ok(change < 0.07, `${id} stride delta changed by ${change} m at frame ${frame}`);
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

test('reversing a pivot mid-step keeps feet apart and within reach', () => {
  freshStadium();
  for (const [first, second] of [['left', 'right'], ['right', 'left']]) {
    for (const frame of [4, 8, 9, 24, 30, 40, 52, 59, 67]) {
      M.reset();
      M.gaitRun(frame / 60, { [first]: true }, 1);
      const rows = M.gaitRun(1.5, { [second]: true }, 1);
      assert.ok(maxFootCenterDistance(rows) < 0.75, first + ' at frame ' + frame);
      for (const r of rows) {
        assert.ok(Math.hypot(r.rx - r.lx, r.rz - r.lz) > 0.12, 'feet touched during pivot reversal');
      }
    }
  }
});

// расстояние между отрезками — ноги как два звена: бедро и голень
function segmentGap(p1, q1, p2, q2) {
  const v = (a, b) => [b.x - a.x, b.y - a.y, b.z - a.z], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const d1 = v(p1, q1), d2 = v(p2, q2), r = v(p2, p1), clamp = x => Math.max(0, Math.min(1, x));
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2), den = a * e - b * b;
  let s = den > 1e-9 ? clamp((b * f - c * e) / den) : 0, u = (b * s + f) / e;
  if (u < 0) { u = 0; s = clamp(-c / a); } else if (u > 1) { u = 1; s = clamp((b - c) / a); }
  return Math.hypot(...[0, 1, 2].map(i => r[i] + d1[i] * s - d2[i] * u));
}
function legGap() {
  const L = M.legDebug('left'), R = M.legDebug('right'), links = [['hip', 'knee'], ['knee', 'foot']];
  return Math.min(...links.flatMap(([a, b]) => links.map(([c, d]) => segmentGap(L[a], L[b], R[c], R[d]))));
}
test('legs do not pass through each other when the direction changes', () => {
  freshStadium();
  for (const [first, second] of [
    [{ left: true }, { right: true }], [{ right: true }, { left: true }], [{ up: true }, { left: true }],
    [{ left: true }, { up: true }], [{ left: true }, {}], [{ down: true }, { left: true }],
    [{ up: true, left: true }, { up: true, right: true }]]) {
    let crossed = 0, total = 0;
    for (let frame = 60; frame < 130; frame += 10) {
      M.reset();
      M.gaitRun(frame / 60, first, 10);
      for (let i = 0; i < 100; i++) { M.gaitRun(1 / 60, second, 1); total++; if (legGap() < 0.07) crossed++; }
    }
    assert.ok(crossed / total < 0.03, `${JSON.stringify([first, second])}: ${crossed}/${total} frames`);
  }
});

test('a walk is unhurried and pivots use the same calm steps', () => {
  freshStadium();
  for (const keys of [{ up: true }, { left: true }, { right: true }]) {
    M.reset();
    M.gaitRun(2, keys, 1);
    const before = M.gait.steps;
    M.gaitRun(4, keys, 1);
    const perSecond = (M.gait.steps - before) / 4;
    assert.ok(perSecond > 1.4 && perSecond < 2.2, JSON.stringify(keys) + ': ' + perSecond + ' steps/s');
  }
});

test('squeezing past porches, posts and beds never teleports the pair', () => {
  let seed = 11;
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  for (const plot of [0, 1, 2]) {
    M.setPlot(plot);
    const lawns = M.plot.lawns;
    for (let run = 0; run < 40; run++) {
      const lawn = lawns[Math.floor(rand() * lawns.length)];
      M.teleport(lawn.x + (rand() - 0.5) * lawn.w, lawn.z + (rand() - 0.5) * lawn.d, rand() * Math.PI * 2);
      M.gaitRun(1, {}, 1);
      let last = null;
      for (let leg = 0; leg < 5; leg++) {
        const rows = M.gaitRun(1, { up: rand() < 0.8, left: rand() < 0.3, right: rand() < 0.3 }, 1);
        for (const row of rows) {
          if (last) {
            const move = Math.max(Math.hypot(row.mx - last.mx, row.mz - last.mz), Math.hypot(row.cx - last.cx, row.cz - last.cz));
            assert.ok(move < 0.09, `plot ${plot}: jumped ${move.toFixed(2)} m near ${row.mx.toFixed(1)}, ${row.mz.toFixed(1)}`);
          }
          last = row;
        }
        if (M.menuState.open) {      // вышли на улицу: закрываем меню уже с газона
          M.teleport(lawn.x, lawn.z, 0); M.closeMenu(); last = null;
        }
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
      assert.ok(Math.abs(row[foot] - row.cx - expected) < 0.03);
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

test('turning does not stall between walking and pivoting', () => {
  freshStadium();
  for (const first of [{ up: true }, { up: true, left: true }]) {
    M.reset(); M.gaitRun(1.5, first, 10);
    let still = 0, worst = 0;
    for (let i = 0; i < 90; i++) {
      M.gaitRun(1 / 60, { left: true }, 1);
      still = Math.abs(M.gait.yawRate) < 0.15 && Math.abs(M.state.speed) < 0.08 ? still + 1 : 0;
      worst = Math.max(worst, still);
    }
    assert.ok(worst <= 6, `замер на ${(worst / 60).toFixed(2)} с`);
  }
  M.reset(); M.gaitRun(1.5, { left: true }, 10); M.gaitRun(0.3, {}, 1);
  assert.ok(Math.abs(M.gait.yawRate) < 0.05, 'после отпускания клавиши поворот останавливается сразу');
});

test('every yard has a clean layout', () => {
  for (const i of [0, 1, 2, 3]) { M.setPlot(i); assert.deepEqual(M.checkLayout(), []); }
});
