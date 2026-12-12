/*
 * Browser-console gait smoke diagnostic for lawn/prototype/main.js.
 * Start a fresh Stadium session, wait for the engine, release movement keys, then paste this whole file in DevTools.
 * It advances the live simulation and changes position, heading, distance,
 * gait phase/feet, and potentially the cut mask. It does not restore them;
 * use the in-game reset afterwards if you want to return to the start.
 */
(() => {
  const M = window.__MOW;
  if (!M?.gaitRun || !M?.state || !M?.charWorld) {
    throw new Error('Open lawn/prototype/main.js and enter the game first (__MOW API missing).');
  }
  const start = M.state;
  const cases = [
    ['forward', 2.4, { up: true }],
    ['stop', 0.9, {}],
    ['pivot-left', 1.5, { left: true }],
    ['pivot-right', 1.5, { right: true }],
    ['reverse', 2.4, { down: true }],
  ];
  const results = [];
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  for (const [name, seconds, keys] of cases) {
    const before = M.gait.steps;
    const headingBefore = M.state.heading;
    const log = M.gaitRun(seconds, { up: false, down: false, left: false, right: false, ...keys }, 1);
    let steadySlide = 0, stanceSlide = 0, stancePairs = 0, last = {};
    let minFoot = Infinity, maxFoot = 0;
    for (const row of log) {
      for (const side of ['l', 'r']) {
        const mode = row[side + 'm'];
        const foot = { x: row[side + 'x'], z: row[side + 'z'] };
        const body = { x: row.cx, z: row.cz };
        const d = dist(foot, body);
        minFoot = Math.min(minFoot, d); maxFoot = Math.max(maxFoot, d);
        if (mode === 'stance' && last[side]?.mode === 'stance') {
          stanceSlide = Math.max(stanceSlide, dist(foot, last[side].foot));
          if (row.t > 0.5) steadySlide = Math.max(steadySlide, dist(foot, last[side].foot));
          stancePairs++;
        }
        last[side] = { mode, foot };
      }
    }
    const steps = M.gait.steps - before;
    results.push({
      case: name,
      steps,
      stanceSamples: stancePairs,
      maxStanceSlideM: +stanceSlide.toFixed(3),
      slideAfterHalfSecondM: +steadySlide.toFixed(3),
      footToBodyRangeM: `${(+minFoot).toFixed(2)}–${(+maxFoot).toFixed(2)}`,
      finalSpeed: +M.gait.charSpeed.toFixed(2),
      finalYawRate: +M.gait.yawRate.toFixed(2),
      headingDeltaRad: +angleDelta(headingBefore, M.state.heading).toFixed(2),
    });
  }
  console.table(results);
  console.info('Distances are horizontal, in metres. Stance includes settling after a stop. Compare transitions with steady movement and inspect the animation visually.');
  console.info('Start state:', { x: start.x, z: start.z, heading: start.heading }, 'End state:', M.state);
  return results;
})();
