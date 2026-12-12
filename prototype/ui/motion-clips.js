const allReleased = Object.freeze({ up: false, down: false, left: false, right: false });

function held({ up = false, down = false, left = false, right = false } = {}) {
  return { up, down, left, right };
}

function clip(id, label, frames, keyframes) {
  return {
    id,
    label,
    frames,
    keysAt(frame) {
      if (!Number.isInteger(frame) || frame < 0 || frame >= frames) return { ...allReleased };
      for (let i = keyframes.length - 1; i >= 0; i--) {
        const [from, to, keys] = keyframes[i];
        if (frame >= from && frame < to) return held(keys);
      }
      return { ...allReleased };
    },
  };
}

// Every timeline runs at 60 Hz. The final frames release all controls so
// motion has time to settle before the comparison ends.
export const clips = [
  clip('forward', 'Forward', 240, [[0, 180, { up: true }]]),
  clip('reverse', 'Reverse', 240, [[0, 180, { down: true }]]),
  clip('left', 'Pivot left', 174, [[0, 120, { left: true }]]),
  clip('right', 'Pivot right', 174, [[0, 120, { right: true }]]),
  clip('pivot-switch', 'Switch pivot', 174, [
    [0, 40, { left: true }],
    [40, 90, { right: true }],
    [90, 120, { left: true }],
  ]),
  clip('stop', 'Stop', 120, [[0, 48, { up: true }]]),
  clip('turn', 'Forward arc', 180, [[0, 120, { up: true, left: true }]]),
  clip('switch', 'Change direction', 300, [
    [0, 48, { up: true }],
    [54, 132, { down: true }],
    [132, 240, { up: true }],
  ]),
];
