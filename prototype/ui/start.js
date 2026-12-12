/* загрузка: поле с аватаром, реальный прогресс и выбор участка (F12) */
(() => {
  if (new URLSearchParams(location.search).has('motionLab')) {
    document.body.classList.add('motion-lab');
    return;
  }
  const boot = document.getElementById('boot');
  const bar = document.getElementById('bootBar');
  const startEl = document.getElementById('start');
  const YARDS = window.YARD_CATALOG;
  const RES = ['../vendor/three/three.module.js', 'data/plots-v2.js', 'assets/sounds/game/sounds.json',
               'assets/sounds/game/motor_idle.ogg', 'assets/sounds/game/birds.ogg',
               'assets/sounds/game/suburb.ogg', 'assets/sounds/game/start.ogg'];
  const defaultPick = YARDS[0]?.id;
  window.__BOOT = { pick: defaultPick, chosen: false };
  try {
    const stored = localStorage.getItem('lawn.plot');
    const s = Number(stored);
    if (stored !== null && Number.isInteger(s) && YARDS.some(yard => yard.id === s)) window.__BOOT.pick = s;
  } catch (e) { /* приватный режим */ }
  let done = 0;
  const paint = () => { if (bar) bar.style.width = Math.round(100 * done / RES.length) + '%'; };
  paint();
  for (const url of RES) {
    fetch(url, { cache: 'force-cache' })
      .then(r => r.arrayBuffer())
      .catch(() => null)
      .then(() => { done++; paint(); });
  }
  const cards = [...document.querySelectorAll('#startPlots .pcard')];
  const byId = new Map(cards.map(c => [+c.dataset.plot, c]));
  for (const yard of YARDS) {
    const card = byId.get(yard.id);
    if (!card) continue;
    document.getElementById('startPlots').appendChild(card);
    card.querySelector('img').src = `ui/art/${yard.key}.svg`;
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
  renderProgress({});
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
  const closeStart = () => {
    if (!startEl || !startEl.isConnected) return;
    startEl.inert = true;
    startEl.classList.add('gone');
  };
  const enter = () => {
    if (window.__BOOT.chosen) return;
    window.__BOOT.chosen = true;
    try { localStorage.setItem('lawn.plot', String(window.__BOOT.pick)); } catch (e) { /* приватный режим */ }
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
  const wait = setInterval(() => {
    if (!(window.__READY && window.__MOW)) return;
    clearInterval(wait);
    if (bar) bar.style.width = '100%';
    setTimeout(() => { if (boot) { boot.classList.add('gone'); setTimeout(() => boot.remove(), 500); } }, 250);
  }, 80);
  setTimeout(() => { if (boot && boot.isConnected && !boot.classList.contains('gone')) boot.classList.add('gone'); }, 12000);
})();
