// Скошенное между перезагрузками. Маска режется на плитки 256×256; косилка помечает
// задетые, и раз в несколько секунд только они читаются с canvas (по одной за простой
// кадра) и сжимаются без потерь. Участок лежит в IndexedDB одной записью: две вкладки
// не смешают свои маски — остаётся та, что записана последней.
// Любой сбой (приватный режим, квота, порча) — игра живёт в памяти, как раньше.
export const TILE = 256;
const VERSION = 1;
const DB = 'lawnditation-print', STORE = 'yards', PCT_KEY = 'print.progress';

// ключ раскладки: изменились газоны или правила маски — старая запись не подойдёт
export function layoutKey(lawns, rules) {
  const text = JSON.stringify([VERSION, rules, lawns.map(L => [L.x, L.z, L.w, L.d].map(v => +v.toFixed(4)))]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}

// Серая плитка → XOR с предыдущей строкой → серии [длина varint, байт].
// Полосы почти повторяют соседнюю строку, поэтому от них остаются одни нули.
export function encodeTile(gray, w) {
  const out = [];
  let run = 0, value = -1;
  const put = () => {
    for (; run > 127; run >>>= 7) out.push((run & 127) | 128);
    out.push(run, value);
  };
  for (let i = 0; i < gray.length; i++) {
    const v = i < w ? gray[i] : gray[i] ^ gray[i - w];
    if (v === value) { run++; continue; }
    if (run) put();
    value = v; run = 1;
  }
  if (run) put();
  return Uint8Array.from(out);
}
export function decodeTile(bytes, w, h) {
  const gray = new Uint8Array(w * h);
  let at = 0;
  for (let i = 0; i < bytes.length;) {
    let run = 0, shift = 0, b;
    do {
      if (i >= bytes.length || shift > 21) throw new Error('bad tile');
      b = bytes[i++]; run |= (b & 127) << shift; shift += 7;
    } while (b & 128);
    if (i >= bytes.length || !run || at + run > gray.length) throw new Error('bad tile');
    gray.fill(bytes[i++], at, at + run); at += run;
  }
  if (at !== gray.length) throw new Error('bad tile');
  for (let i = w; i < gray.length; i++) gray[i] ^= gray[i - w];
  return gray;
}

const wrap = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = req.onblocked = () => reject(req.error || new Error('blocked'));
});

// keys: id участка → ключ раскладки; ctx: контекст маски; fraction(): доля скошенного сейчас
export function createMowStore({ keys, ctx, fraction, delay = 5000, timeout = 2000 }) {
  const yards = new Map();            // id → { key, W, H, pct, tiles: Map(номер → байты) }
  const dirty = new Set();
  const stats = { saves: 0, bytes: 0, tiles: 0, maxStepMs: 0, lastFlushMs: 0, error: null };
  let db = null, id = null, W = 0, H = 0, cols = 0, timer = 0, changed = false;

  function fail(e) {
    stats.error = String(e?.message || e);
    try { db?.close(); } catch (_) { /* уже закрыта */ }
    db = null;
    writePct();                        // не обещаем на карточках то, чего не вернём
  }
  function writePct() {
    try {
      const out = {};
      if (db) for (const [i, y] of yards) if (y.pct > 0) out[i] = +y.pct.toFixed(5);
      localStorage.setItem(PCT_KEY, JSON.stringify({ v: VERSION, yards: out }));
    } catch (_) { /* приватный режим */ }
  }
  function transact(work) {
    if (!db) return;
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.onabort = () => fail(tx.error || 'aborted');
      work(tx.objectStore(STORE));
      tx.commit?.();                   // не ждать событий: страницу могут закрывать
    } catch (e) { fail(e); }
  }

  const ready = (async () => {
    if (!globalThis.indexedDB) throw new Error('no indexedDB');
    const open = indexedDB.open(DB, VERSION);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    let late = false;
    const load = (async () => {
      const base = await wrap(open);
      if (late) { base.close(); return; }
      base.onversionchange = () => { base.close(); if (db === base) db = null; };
      const store = base.transaction(STORE).objectStore(STORE);
      const [names, records] = await Promise.all([wrap(store.getAllKeys()), wrap(store.getAll())]);
      if (late) { base.close(); return; }
      db = base;
      const bad = [];
      names.forEach((name, n) => {
        const r = records[n];
        if (r && r.v === VERSION && r.key === keys[name] && r.tiles instanceof Map && r.pct >= 0 && r.pct <= 1) yards.set(name, r);
        else bad.push(name);
      });
      if (bad.length) transact(s => bad.forEach(name => s.delete(name)));
    })();
    await Promise.race([load, new Promise((_, no) => setTimeout(() => { late = true; no(new Error('timeout')); }, timeout))]);
    writePct();
  })().catch(fail);

  function readTile(n) {
    const x = n % cols * TILE, y = Math.floor(n / cols) * TILE;
    const w = Math.min(TILE, W - x), h = Math.min(TILE, H - y);
    const rgba = ctx.getImageData(x, y, w, h).data, gray = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i++) gray[i] = rgba[i << 2];
    const bytes = encodeTile(gray, w), tiles = yards.get(id).tiles, old = tiles.get(n);
    dirty.delete(n);
    stats.tiles++;
    if (old && old.length === bytes.length && old.every((b, i) => b === bytes[i])) return;
    tiles.set(n, bytes);
    changed = true;
  }
  function commit() {
    if (!changed) return;
    changed = false;
    const y = yards.get(id);
    y.pct = fraction();
    transact(s => s.put(y, id));
    stats.saves++;
    stats.bytes = [...y.tiles.values()].reduce((sum, t) => sum + t.length, 0);
    writePct();
  }
  const soon = typeof requestIdleCallback === 'function'
    ? fn => requestIdleCallback(fn, { timeout: 500 }) : fn => setTimeout(fn, 16);
  function trickle() {                 // по плитке за раз, чтобы не задеть кадр
    if (!timer) return;                // уже сохранили целиком
    const t = performance.now(), n = dirty.values().next();
    if (n.done) { timer = 0; commit(); } else { readTile(n.value); soon(trickle); }
    stats.maxStepMs = Math.max(stats.maxStepMs, performance.now() - t);
  }
  // сразу всё: меню, смена участка, уход со страницы
  function flush() {
    if (id === null) return;
    const t = performance.now();
    clearTimeout(timer); timer = 0;
    try { for (const n of [...dirty]) readTile(n); commit(); } catch (e) { fail(e); }
    stats.lastFlushMs = performance.now() - t;
  }
  function touch(x0, y0, x1, y1) {
    if (id === null) return;
    const c1 = Math.min(cols - 1, Math.floor(x1 / TILE)), r1 = Math.min(Math.ceil(H / TILE) - 1, Math.floor(y1 / TILE));
    for (let r = Math.max(0, Math.floor(y0 / TILE)); r <= r1; r++) {
      for (let c = Math.max(0, Math.floor(x0 / TILE)); c <= c1; c++) dirty.add(r * cols + c);
    }
    if (!timer) timer = setTimeout(trickle, delay);
  }
  // маска переключена на участок i (canvas уже нужного размера)
  function select(i, width, height) {
    clearTimeout(timer); timer = 0;
    dirty.clear(); changed = false;
    id = i; W = width; H = height; cols = Math.ceil(W / TILE);
    const y = yards.get(i);
    if (!y || y.W !== W || y.H !== H) yards.set(i, { v: VERSION, key: keys[i], W, H, pct: 0, tiles: new Map() });
  }
  function restore() {                 // → true, если было что вернуть
    const y = yards.get(id);
    if (!y?.tiles.size) return false;
    try {
      const images = [];
      for (const [n, bytes] of y.tiles) {
        const tx = n % cols * TILE, ty = Math.floor(n / cols) * TILE;
        const w = Math.min(TILE, W - tx), h = Math.min(TILE, H - ty);
        const gray = decodeTile(bytes, w, h), image = ctx.createImageData(w, h);
        const px = new Uint32Array(image.data.buffer);
        for (let i = 0; i < px.length; i++) px[i] = 0xff000000 | gray[i] * 0x010101;
        images.push([image, tx, ty]);
      }
      for (const [image, tx, ty] of images) ctx.putImageData(image, tx, ty);
      return true;
    } catch (e) { clear(); return false; }
  }
  function clear() {
    clearTimeout(timer); timer = 0;
    dirty.clear(); changed = false;
    const y = yards.get(id);
    if (!y) return;
    y.tiles = new Map(); y.pct = 0;
    transact(s => s.delete(id));
    writePct();
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    addEventListener('pagehide', flush);
  }
  return { ready, stats, touch, select, restore, clear, flush, pct: i => yards.get(i)?.pct ?? 0 };
}
