import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'prototype');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const bootSource = readFileSync(join(root, 'ui/start.js'), 'utf8');
assert.match(html, /<script src="ui\/start\.js"><\/script>/, 'startup script is loaded as a classic script');
const catalogSource = readFileSync(join(root, 'data/yard-catalog.js'), 'utf8');

class Element {
  constructor(id = '') {
    this.id = id;
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this.handlers = {};
    this.children = [];
    this.isConnected = true;
    this.classList = {
      values: new Set(),
      add: (...xs) => xs.forEach(x => this.classList.values.add(x)),
      remove: (...xs) => xs.forEach(x => this.classList.values.delete(x)),
      toggle: (x, on) => on ? this.classList.values.add(x) : this.classList.values.delete(x),
      contains: x => this.classList.values.has(x),
    };
    this.labels = {};
  }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  fire(type, event = {}) { for (const fn of this.handlers[type] || []) fn(event); }
  setAttribute(k, v) { this.attributes[k] = v; }
  appendChild(el) { this.children.push(el); }
  querySelector(sel) { return this.labels[sel] || (this.labels[sel] = new Element(sel)); }
  focus() { this.focused = true; this.fire('focus'); }
  remove() { this.isConnected = false; }
}

function makePage(remembered) {
  const ids = [...html.matchAll(/class="pcard" data-plot="(\d+)"/g)].map(m => Number(m[1]));
  assert.deepEqual(ids, [2, 1, 0, 3]);
  const cards = ids.map(id => {
    const c = new Element(); c.dataset.plot = String(id); return c;
  });
  const start = new Element('start'), boot = new Element('boot'), bar = new Element('bootBar');
  const plots = new Element('startPlots');
  const byId = new Map(cards.map(c => [c.dataset.plot, c]));
  plots.appendChild = el => { plots.children.push(el); };
  for (const c of cards) {
    c.querySelector = sel => c.labels[sel] ||= new Element(sel);
  }
  const elements = { start, boot, bootBar: bar, startPlots: plots };
  const storage = new Map(remembered == null ? [] : [['lawn.plot', String(remembered)]]);
  const listeners = {};
  const timeouts = [];
  const context = {
    window: {}, location: { search: "" }, URLSearchParams,
    document: {
      getElementById: id => elements[id] || null,
      querySelectorAll: sel => sel === '#startPlots .pcard' ? cards : [],
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
    fetch: () => new Promise(() => {}),
    addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    setTimeout: fn => { timeouts.push(fn); return timeouts.length; },
    setInterval: () => 1,
    clearInterval() {},
    Map, Number, String, Math, isFinite, parseInt,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(catalogSource, context);
  vm.runInContext(bootSource, context);
  const key = code => {
    let prevented = false;
    for (const fn of listeners.keydown || []) fn({ code, preventDefault() { prevented = true; } });
    return prevented;
  };
  return { context, cards, byId, storage, key, start };
}

test('picker cycles in catalog order and restores remembered yard', () => {
  const page = makePage(1);
  assert.equal(page.context.__BOOT.pick, 1);
  assert.equal(page.byId.get('1').attributes['aria-selected'], 'true');
  assert.equal(page.key('ArrowRight'), true);
  assert.equal(page.context.__BOOT.pick, 0);
  assert.equal(page.key('ArrowRight'), true);
  assert.equal(page.context.__BOOT.pick, 3);
  assert.equal(page.key('ArrowLeft'), true);
  assert.equal(page.context.__BOOT.pick, 0);
  assert.equal(page.byId.get('0').focused, true);
});

test('startup cards use catalog labels and invalid remembered picks use catalog default', () => {
  const page = makePage('1.5');
  assert.equal(page.context.__BOOT.pick, 2);
  assert.equal(page.byId.get('2').querySelector('.n').textContent, 'Small house');
  assert.equal(page.byId.get('2').querySelector('.m').textContent, '67 m²');
  assert.equal(page.byId.get('3').querySelector('.m').textContent, '8510 m²');
  assert.equal(makePage('99').context.__BOOT.pick, 2);
});

test('yard click starts and persists before Three loads; Enter cannot start twice', () => {
  const page = makePage(null);
  assert.equal(page.context.__MOW, undefined);
  page.byId.get('3').fire('click');
  assert.equal(page.context.__BOOT.chosen, true);
  assert.equal(page.context.__BOOT.pick, 3);
  assert.equal(page.storage.get('lawn.plot'), '3');
  assert.equal(page.start.classList.contains('gone'), true);
  let entered = 0;
  page.context.__MOW = { enterGame: () => entered++ };
  page.key('Enter');
  assert.equal(entered, 0);
  assert.equal(page.context.__BOOT.pick, 3);
  assert.equal(page.storage.get('lawn.plot'), '3');
});

test('Enter enters once when game hooks are ready', () => {
  const page = makePage(null);
  let entered = 0;
  page.context.__MOW = { enterGame: id => { entered++; assert.equal(id, 2); } };
  page.key('Enter');
  page.key('Enter');
  assert.equal(entered, 1);
  assert.equal(page.context.__BOOT.chosen, true);
});

test('Tab stays in the picker and Space enters the focused yard', () => {
  const page = makePage(1);
  assert.equal(page.key('Tab'), true);
  assert.ok(page.byId.get('1').focused);
  page.context.document.activeElement = page.byId.get('1');
  page.key('Tab');
  assert.equal(page.context.__BOOT.pick, 0);
  assert.equal(page.key('Space'), true);
  assert.equal(page.start.inert, true);
  assert.equal(page.storage.get('lawn.plot'), '0');
});

test('returning from pause shows session progress and accepts one new selection', () => {
  const page = makePage(2);
  const entered = [];
  page.context.__MOW = { enterGame: id => entered.push(id) };
  page.key('Enter');
  page.context.showYardPicker(2, { 2: 0.427, 1: 0.995, 0: 0.006 });
  assert.equal(page.start.inert, false);
  assert.equal(page.start.classList.contains('gone'), false);
  const pct = id => page.byId.get(id).querySelector('.pct').textContent;
  assert.deepEqual(['2', '1', '0', '3'].map(pct), ['42%', '100%', '<1%', '0%']);
  page.key('ArrowRight');
  page.key('Enter');
  page.key('Enter');
  assert.deepEqual(entered, [2, 1]);
  assert.equal(page.start.inert, true);
});
