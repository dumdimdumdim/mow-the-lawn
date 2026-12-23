/* загрузка: поле с аватаром, реальный прогресс и выбор участка (F12) */
(() => {
  if (new URLSearchParams(location.search).has('motionLab')) {
    document.body.classList.add('motion-lab');
    return;
  }
  const boot = document.getElementById('boot');
  const startEl = document.getElementById('start');
  const YARDS = window.YARD_CATALOG;
  const defaultPick = YARDS[0]?.id;
  window.__BOOT = { pick: defaultPick, chosen: false };
  try {
    const stored = localStorage.getItem('print.plot');
    const s = Number(stored);
    if (stored !== null && Number.isInteger(s) && YARDS.some(yard => yard.id === s)) window.__BOOT.pick = s;
  } catch (e) { /* приватный режим */ }

  // ---- загрузка: доля считается по байтам того, без чего игра не начнётся.
  // Размеры распакованные и примерные (gzip прячет точные): это веса, а не проверка.
  const CODE = [['../vendor/three/three.module.js', 1315000], ['main.js', 290000], ['data/plots-v2.js', 18000]];
  const TOTAL = CODE.reduce((sum, [, size]) => sum + size, 0);
  const LOADED = 0.94;                  // остаток — запуск модуля и первый кадр
  const got = CODE.map(() => 0);
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pctEl = document.getElementById('bootPct');
  let target = 0, shown = 0, failed = false;
  function paint() {
    const pct = Math.floor(shown * 100 + 1e-6);
    boot?.style.setProperty?.('--p', shown.toFixed(4));
    boot?.setAttribute('aria-valuenow', String(pct));
    if (pctEl) pctEl.textContent = failed ? '' : pct + '%';
  }
  async function pull(url, onBytes, options) {
    const r = await fetch(url, { cache: 'force-cache', ...options });
    if (!r.ok) throw new Error(url);
    if (!onBytes || !r.body?.getReader) return r.arrayBuffer();
    for (const reader = r.body.getReader();;) {
      const { done, value } = await reader.read();
      if (done) return null;
      onBytes(value.length);
    }
  }
  const count = () => { target = LOADED * got.reduce((a, b) => a + b, 0) / TOTAL; };
  const code = CODE.map(([url, size], i) =>
    pull(url, n => { got[i] = Math.min(size, got[i] + n); count(); })
      .then(() => { got[i] = size; count(); }).catch(() => null));

  // ---- звук: формат тот же, что возьмёт игра. Мотор — сразу за кодом; птиц и
  // пригород грузит сама игра после мотора. Буферы передаём, чтобы не качать дважды.
  let format = 'm4a';
  try { if (new Audio().canPlayType('audio/ogg; codecs="vorbis"')) format = 'ogg'; } catch (e) { /* m4a */ }
  const DIR = 'assets/sounds/game/';
  const file = (name, options) => pull(DIR + name, null, options).catch(() => null);
  window.__BOOT.format = format;
  window.__BOOT.files = {
    ['start.' + format]: file('start.' + format, { priority: 'low' }),
    ['motor_idle.' + format]: Promise.all(code).then(() => file('motor_idle.' + format)),
  };
  const cards = [...document.querySelectorAll('#startPlots .pcard')];
  const byId = new Map(cards.map(c => [+c.dataset.plot, c]));
  for (const yard of YARDS) {
    const card = byId.get(yard.id);
    if (!card) continue;
    document.getElementById('startPlots').appendChild(card);
    card.querySelector('img').src = `ui/art/${yard.key}.webp`;
    card.querySelector('.n').textContent = yard.name;
    card.querySelector('.m').textContent = yard.area;
  }
  const sync = () => cards.forEach(c => {
    const on = +c.dataset.plot === window.__BOOT.pick;
    c.classList.toggle('sel', on);
    c.setAttribute('aria-selected', String(on));
  });
  function renderProgress(fractions) {
    for (const [id, card] of byId) {
      const fraction = Math.max(0, Math.min(1, fractions[id] || 0));
      const pct = fraction >= 0.995 ? 100 : Math.floor(fraction * 100);
      card.querySelector('.pct').textContent = fraction > 0 && !pct ? '<1%' : pct + '%';
      card.querySelector('.fill').style.width = pct + '%';
    }
  }
  // доли прошлых визитов — сразу; игра сверит их с сохранёнными масками и поправит
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem('print.progress'))?.yards || {}; } catch (e) { /* нет данных */ }
  renderProgress(stored);
  window.__BOOT.showProgress = renderProgress;
  sync();
  window.showYardPicker = (id, fractions) => {
    window.__BOOT.pick = id;
    window.__BOOT.chosen = false;
    renderProgress(fractions);
    sync();
    startEl.inert = false;
    startEl.classList.remove('gone');
    byId.get(id).focus();
  };
  const nameEl = document.getElementById('bootName');
  const closeStart = () => {
    if (nameEl && !failed) nameEl.textContent = YARDS.find(yard => yard.id === window.__BOOT.pick)?.name ?? '';
    if (!startEl || !startEl.isConnected) return;
    startEl.inert = true;
    startEl.classList.add('gone');
  };
  const enter = () => {
    if (window.__BOOT.chosen) return;
    window.__BOOT.chosen = true;
    try { localStorage.setItem('print.plot', String(window.__BOOT.pick)); } catch (e) { /* приватный режим */ }
    closeStart();
    if (window.__MOW && window.__MOW.enterGame) window.__MOW.enterGame(window.__BOOT.pick);
  };
  for (const c of cards) c.addEventListener('focus', () => { window.__BOOT.pick = +c.dataset.plot; sync(); });
  for (const c of cards) c.addEventListener('click', () => { window.__BOOT.pick = +c.dataset.plot; sync(); enter(); });
  addEventListener('keydown', e => {
    if (window.__BOOT.chosen) return;
    const k = e.code;
    if (!document.getElementById('start')) return;
    if (k === 'Tab') {
      e.preventDefault();
      const order = YARDS.map(y => y.id);
      const at = order.indexOf(window.__BOOT.pick);
      const next = document.activeElement === byId.get(window.__BOOT.pick)
        ? (at + (e.shiftKey ? -1 : 1) + order.length) % order.length : at;
      byId.get(order[next]).focus();
      return;
    }
    if (k === 'Enter' || k === 'Space' || k === 'NumpadEnter') { e.preventDefault(); enter(); return; }
    if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'ArrowRight' || k === 'ArrowDown') {
      e.preventDefault();
      const order = YARDS.map(y => y.id);
      const at = order.indexOf(window.__BOOT.pick);
      const dir = (k === 'ArrowRight' || k === 'ArrowDown') ? 1 : -1;
      window.__BOOT.pick = order[(at + dir + order.length) % order.length];
      sync();
      byId.get(window.__BOOT.pick).focus();
      return;
    }
  }, true);
  // ---- кадры загрузки: косилка догоняет загруженное; встала сеть — встал и человек
  let last = 0, frames = 0, leaving = false, readyAt = 0, readyFrom = 0;
  function leave() {
    leaving = true;
    boot.classList.remove('walking');
    boot.classList.add('gone');         // под слоем уже идёт игра: просто проявляем её
    setTimeout(() => boot.remove(), 700);
  }
  function step(now) {
    if (!boot || !boot.isConnected || leaving) return;
    requestAnimationFrame(step);
    const dt = Math.min(0.25, (now - (last || now)) / 1000);
    last = now;
    if (window.__READY && window.__MOW) {
      if (!readyAt) { readyAt = now; readyFrom = shown; }
      target = 1; frames++;
    }
    const gap = target - shown;
    if (calm) shown = target;
    else if (readyAt) {                 // остаток доезжаем за 0.6 с по часам, даже при редких кадрах
      const t = Math.min(1, (now - readyAt) / 600);
      shown = readyFrom + (1 - readyFrom) * t * (2 - t);
    } else shown = Math.min(target, shown + dt * Math.min(0.6, 0.04 + gap * 3));
    boot.classList.toggle('walking', !calm && gap > 0.002);
    paint();
    // первые кадры собирают шейдеры — ждём, пока игра пойдёт ровно
    if (readyAt && (frames > 3 || now - readyAt > 1200) && (shown >= 1 || !window.__BOOT.chosen)) leave();
  }
  paint();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(step);
  // сеть подвела — говорим об этом и даём перезагрузить, а не показываем пустой экран
  addEventListener('error', e => {
    if (e.target?.tagName !== 'SCRIPT' || window.__READY || !boot) return;
    failed = true;
    if (nameEl) nameEl.textContent = 'Could not load. Tap to try again';
    paint();
    boot.addEventListener('click', () => location.reload());
  }, true);
})();
