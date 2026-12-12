import { clips } from './motion-clips.js';

const $ = id => document.getElementById(id);
const preview = document.querySelector('iframe');
const main = document.querySelector('main');
let game, lab, clip = clips[0], frame = 0, playing = false;
let last = 0, debt = 0;
const buttons = clips.map(item => {
  const button = document.createElement('button');
  button.textContent = item.label;
  button.onclick = () => select(item);
  $('clips').append(button);
  return button;
});

function update() {
  $('seek').value = frame;
  $('frame').value = frame + ' / ' + clip.frames;
  for (const side of ['left', 'right']) {
    const planted = game.footWorld(side).mode === 'stance';
    const el = $(side);
    el.classList.toggle('planted', planted);
    el.textContent = (side === 'left' ? 'Left' : 'Right') + (planted ? ' · stance' : ' · swing');
  }
}

// Rebuild earlier poses from the same initial conditions, including foot locks.
function seek(target) {
  target = Math.max(0, Math.min(clip.frames, target));
  if (target < frame) {
    lab.reset();
    frame = 0;
  }
  while (frame < target) {
    const keys = clip.keysAt(frame);
    let end = frame + 1;
    while (end < target) {
      const next = clip.keysAt(end);
      if (Object.keys(keys).some(k => keys[k] !== next[k])) break;
      end++;
    }
    lab.step(keys, end - frame, end === target);
    frame = end;
  }
  update();
}

function play(on) {
  if (on && frame === clip.frames) seek(0);
  playing = on;
  $('play').textContent = on ? 'Pause' : 'Play';
  last = performance.now();
  debt = 0;
}

function select(item) {
  clip = item;
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(clips[i] === item)));
  $('seek').max = clip.frames;
  frame = 0;
  lab.reset();
  update();
  play(!matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function tick(now) {
  if (playing && !document.hidden) {
    debt += Math.min(100, Math.max(0, now - last)) * 0.06 * Number($('speed').value);
    const count = Math.floor(debt);
    if (count) {
      debt -= count;
      if (frame === clip.frames) seek(0);
      seek(frame + count);
      if (frame === clip.frames && !$('loop').checked) play(false);
    }
  }
  last = now;
  requestAnimationFrame(tick);
}

function view() {
  const angle = $('angle').value;
  lab.view(angle === 'fixed' ? 0 : Number(angle) * Math.PI / 180, Number($('zoom').value), angle === 'fixed');
}
function inspect(target) { play(false); seek(target); }
$('angle').onchange = $('zoom').onchange = view;
$('seek').oninput = e => inspect(Number(e.target.value));
$('play').onclick = () => play(!playing);
$('restart').onclick = () => { seek(0); play(true); };
$('prev').onclick = () => inspect(frame - 1);
$('next').onclick = () => inspect(frame + 1);
document.addEventListener('keydown', e => {
  if (!lab || main.inert || e.altKey || e.ctrlKey || e.metaKey || e.target.matches('select,input')) return;
  if (e.code === 'ArrowLeft') inspect(frame - 1);
  else if (e.code === 'ArrowRight') inspect(frame + 1);
  else if (e.code === 'Space' && !e.target.matches('button')) play(!playing);
  else if (e.code === 'KeyR') $('restart').click();
  else return;
  e.preventDefault();
});

const started = performance.now();
function connect() {
  const win = preview.contentWindow;
  game = win.__MOW;
  lab = game?.lab;
  if (lab?.error || performance.now() - started > 45000) {
    $('status').textContent = 'Could not load the scene. Reload to try again.';
    return;
  }
  if (!lab || !win.__READY) return setTimeout(connect, 100);
  main.inert = false;
  $('status').hidden = true;
  select(clip);
  view();
  new ResizeObserver(view).observe(preview);
  requestAnimationFrame(tick);
}
connect();
