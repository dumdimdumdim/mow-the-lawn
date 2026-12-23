export function createMenuUI({ yards, getState, actions }) {
  const menuEl = document.getElementById('menu');
  const menuPlots = document.getElementById('menuPlots');
  const menuEyebrow = document.getElementById('menuEyebrow');
  const menuTitle = document.getElementById('menuTitle');
  const menuPctEl = document.getElementById('menuPct');
  const menuAwayEl = document.getElementById('menuAway');
  const menuNote = document.getElementById('menuNote');
  const menuSound = document.getElementById('menuSound');
  const menuMeter = document.getElementById('menuMeter');
  const restartBtn = document.querySelector('#menu [data-act="reset"]');
  const primaryBtns = [...document.querySelectorAll('#menu [data-act="back"]')];
  const phoneQuery = matchMedia('(max-width: 720px)');
  let selected = -1;
  let restartTimer = 0;

  for (const yard of yards) {
    const i = yard.id;
    const row = document.createElement('div');
    row.className = 'row'; row.dataset.plot = String(i);
    const pick = document.createElement('button');
    pick.type = 'button'; pick.className = 'pick'; pick.dataset.act = 'pick';
    const img = document.createElement('img');
    img.className = 'thumb'; img.src = `ui/art/${yard.key}.webp`; img.alt = '';
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
    const text = document.createElement('span'); text.className = 'rowtext';
    const name = document.createElement('span'); name.className = 'rname'; name.textContent = yard.name;
    const meta = document.createElement('span'); meta.className = 'rmeta'; meta.textContent = yard.area;
    text.append(name, meta);
    const tag = document.createElement('span'); tag.className = 'tag';
    pick.append(img, text, tag);
    const go = document.createElement('div'); go.className = 'go';
    const goBtn = document.createElement('button');
    goBtn.type = 'button'; goBtn.className = 'gobtn'; goBtn.dataset.act = 'go';
    goBtn.textContent = `Go to ${yard.name} →`;
    go.append(goBtn); row.append(pick, go); menuPlots.appendChild(row);
  }

  function cancelRestartConfirm() {
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = 0; }
    restartBtn.textContent = `Restart ${getState().plot.name}`;
    restartBtn.classList.remove('confirm');
  }
  function refresh() {
    const s = getState(), away = s.menu.reason === 'away';
    menuEyebrow.textContent = away ? 'Off the lawn' : 'Paused';
    menuTitle.textContent = away ? 'You stepped off the lawn' : s.plot.name;
    menuPctEl.classList.toggle('hidden', away);
    const pp = menuPctEl.parentElement.querySelector('.pp');
    if (pp) pp.classList.toggle('hidden', away);
    menuAwayEl.classList.toggle('hidden', !away);
    if (away) menuAwayEl.textContent = `Head back to ${s.plot.name}, or pick another yard.`;
    menuNote.classList.toggle('hidden', !away); menuSound.classList.toggle('hidden', away);
    if (menuMeter) menuMeter.classList.toggle('hidden', away);
    for (const btn of primaryBtns) btn.innerHTML = away
      ? '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M15 10H5M9 5l-5 5 5 5" fill="none" stroke="#101407" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg> Back to the lawn'
      : (btn.classList.contains('primary-desktop') ? 'Keep mowing <span class="key">M</span>' : 'Keep mowing');
    for (const row of menuPlots.children) {
      const i = Number(row.dataset.plot), here = i === s.plotIndex;
      row.classList.toggle('here', here); row.classList.toggle('open', !here && i === selected);
      const tag = row.querySelector('.tag');
      if (here) { tag.textContent = 'You are here'; row.classList.remove('has-pct'); }
      else {
        const fraction = s.progressFor(i);
        const pct = fraction >= 0.995 ? 100 : Math.floor(fraction * 100);
        tag.textContent = fraction > 0 ? `${pct || '<1'}%` : '';
        row.classList.toggle('has-pct', fraction > 0);
      }
    }
    restartBtn.textContent = `Restart ${s.plot.name}`; restartBtn.classList.remove('confirm');
    if (restartTimer) { clearTimeout(restartTimer); restartTimer = 0; }
    actions.updateProgress(true);
  }
  function opened(reason) {
    selected = reason === 'away' ? (yards.map(y => y.id).find(i => i !== getState().plotIndex) ?? -1) : -1;
    refresh(); menuEl.classList.remove('hidden');
    const target = primaryBtns.find(btn => btn.offsetParent !== null);
    if (target) setTimeout(() => target.focus(), 0);
  }
  function closed() {
    cancelRestartConfirm(); selected = -1;
    if (menuEl.contains(document.activeElement)) document.activeElement.blur();
    menuEl.classList.add('hidden');
  }

  menuEl.addEventListener('keydown', e => {
    if (e.code !== 'Tab' || !getState().menu.open) return;
    const items = [...menuEl.querySelectorAll('button:not([disabled]), input:not([disabled])')].filter(el => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !menuEl.contains(document.activeElement))) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && (document.activeElement === last || !menuEl.contains(document.activeElement))) { first.focus(); e.preventDefault(); }
  });
  menuEl.addEventListener('click', e => {
    if (e.target === menuEl || e.target.classList.contains('backdrop')) { actions.close(); return; }
    const btn = e.target.closest('button'); if (!btn) return;
    const act = btn.dataset.act, i = Number(btn.closest('.row')?.dataset.plot);
    if (act === 'close' || act === 'back') { actions.close(); return; }
    if (act === 'pick') { if (i === getState().plotIndex) return; selected = selected === i ? -1 : i; refresh(); return; }
    if (act === 'go') { if (i !== getState().plotIndex) actions.switchPlot(i); return; }
    if (act === 'reset') {
      if (!restartTimer) {
        restartBtn.textContent = phoneQuery.matches ? 'Tap again to clear' : `Tap again to clear ${getState().plot.name}`;
        restartBtn.classList.add('confirm'); restartTimer = setTimeout(cancelRestartConfirm, 3000);
      } else { cancelRestartConfirm(); actions.resetPlot(); refresh(); }
    }
  });
  document.getElementById('menuBtn').addEventListener('click', actions.toggle);

  const doneEl = document.getElementById('done');
  const doneArt = document.getElementById('doneArt');
  const doneName = document.getElementById('doneName');
  let returnFocus = null;
  const doneIsOpen = () => !!doneEl && doneEl.classList.contains('show');
  function doneButtons() {
    return [...doneEl.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter(el => el.offsetParent !== null);
  }
  function restoreDoneFocus() {
    const target = returnFocus && returnFocus.isConnected && !doneEl.contains(returnFocus)
      ? returnFocus : document.getElementById('menuBtn');
    returnFocus = null;
    if (target && !target.inert) target.focus();
  }
  if (doneEl) doneEl.addEventListener('click', e => {
    if (e.target === doneEl) { hideDone(); return; }
    const btn = e.target.closest('button'); if (!btn) return;
    if (btn.dataset.act === 'keep') hideDone();
    else if (btn.dataset.act === 'next') { hideDone(); actions.nextPlot(); }
    else if (btn.dataset.act === 'again') { hideDone(); actions.again(); }
  });
  document.addEventListener('keydown', e => {
    if (!doneIsOpen()) return;
    if (e.code === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation(); hideDone(); return;
    }
    if (e.code === 'Tab') {
      const items = doneButtons();
      if (!items.length) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !doneEl.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !doneEl.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
      e.stopImmediatePropagation(); return;
    }
    if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && !e.repeat) {
      const btn = document.activeElement?.closest?.('#done button:not([disabled])');
      if (btn) { e.preventDefault(); e.stopImmediatePropagation(); btn.click(); return; }
    }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  function hideDone() {
    if (!doneEl || !doneIsOpen()) return;
    doneEl.inert = true; doneEl.classList.remove('show'); restoreDoneFocus();
  }
  function showDone() {
    if (!doneEl) return;
    const s = getState(), yard = yards.find(y => y.id === s.plotIndex);
    if (doneArt && yard) { doneArt.src = `ui/art/${yard.key}.webp`; doneArt.alt = ''; }
    if (doneName) doneName.textContent = yard?.name ?? s.plot.name;
    returnFocus = document.activeElement;
    doneEl.inert = false; doneEl.classList.add('show');
    const first = doneButtons()[0];
    if (first) requestAnimationFrame(() => { if (doneIsOpen()) first.focus(); });
  }
  function setProgress(text, fraction) {
    menuPctEl.textContent = text;
    if (menuMeter && Number.isFinite(fraction)) menuMeter.value = Math.max(0, Math.min(1, fraction));
  }
  return { refresh, opened, closed, hideDone, showDone, setProgress, hasDone: !!doneEl,
    get doneOpen() { return doneIsOpen(); } };
}
