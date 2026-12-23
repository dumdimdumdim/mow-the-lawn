import test from 'node:test';
import assert from 'node:assert/strict';
import { createMenuUI } from '../prototype/ui/menu.js';

class Element {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.handlers = {};
    this.parentElement = null;
    this.textContent = '';
    this.innerHTML = '';
    this.inert = false;
    this.classList = {
      values: new Set(),
      add: (...names) => names.forEach(name => this.classList.values.add(name)),
      remove: (...names) => names.forEach(name => this.classList.values.delete(name)),
      contains: name => this.classList.values.has(name),
      toggle: (name, force) => {
        const on = force ?? !this.classList.values.has(name);
        if (on) this.classList.values.add(name); else this.classList.values.delete(name);
        return on;
      },
    };
  }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  fire(type, event = {}) { for (const fn of this.handlers[type] || []) fn(event); }
  append(...els) { for (const el of els) this.appendChild(el); }
  appendChild(el) { el.parentElement = this; this.children.push(el); return el; }
  querySelector(selector) {
    if (selector === '.pp') return this.pp || null;
    if (selector === '.tag') return this.tag || null;
    return null;
  }
  closest(selector) {
    if (selector === 'button') return this.tagName === 'button' ? this : this.parentElement?.closest(selector) || null;
    if (selector === '.row') return this.className === 'row' ? this : this.parentElement?.closest(selector) || null;
    return null;
  }
  contains(el) { return this === el || this.children.some(child => child.contains(el)); }
  focus() { globalThis.document.activeElement = this; }
  blur() { if (globalThis.document.activeElement === this) globalThis.document.activeElement = null; }
}

function makeMenu() {
  const menu = new Element();
  const menuPlots = new Element();
  const menuEyebrow = new Element();
  const menuTitle = new Element();
  const menuPct = new Element();
  menuPct.parentElement = new Element();
  menuPct.parentElement.pp = new Element();
  const menuAway = new Element();
  const menuNote = new Element();
  const menuSound = new Element();
  const restart = new Element('button'); restart.dataset.act = 'reset';
  const primaryDesktop = new Element('button'); primaryDesktop.classList.add('primary-desktop');
  const primaryPhone = new Element('button');
  const menuBtn = new Element('button');
  const done = new Element();
  const doneName = new Element(), doneArt = new Element();
  done.querySelectorAll = () => done.children;
  globalThis.requestAnimationFrame = fn => fn();
  const doneButtons = Object.fromEntries(['keep', 'again', 'next'].map(act => {
    const btn = new Element('button'); btn.dataset.act = act; done.appendChild(btn); return [act, btn];
  }));
  const elements = { menu, menuPlots, menuEyebrow, menuTitle, menuPct, menuAway, menuNote, menuSound, menuBtn, done, doneName, doneArt };
  globalThis.document = Object.assign(new Element(), {
    activeElement: null,
    getElementById: id => elements[id] || null,
    querySelector: selector => selector === '#menu [data-act="reset"]' ? restart : null,
    querySelectorAll: selector => selector === '#menu [data-act="back"]' ? [primaryDesktop, primaryPhone] : [],
    createElement: tag => new Element(tag),
  });
  globalThis.matchMedia = () => ({ matches: false });

  const yards = [{ id: 2, key: 'small', name: 'Small house', area: '60 m²' }, { id: 1, key: 'medium', name: 'Medium house', area: '110 m²' }];
  const state = { menu: { open: true, reason: 'button' }, plot: yards[0], plotIndex: 2, progressFor: () => 0 };
  const calls = [];
  const actions = Object.fromEntries(['close', 'toggle', 'switchPlot', 'resetPlot', 'nextPlot', 'again', 'updateProgress']
    .map(name => [name, (...args) => calls.push([name, ...args])]));
  const ui = createMenuUI({ yards, getState: () => state, actions });
  const click = (container, target) => container.fire('click', { target });
  const row = id => menuPlots.children.find(item => item.dataset.plot === String(id));
  return { ui, calls, state, menu, menuPlots, restart, done, doneName, doneArt, doneButtons, click, row };
}

test('restart requires confirmation and closing the menu cancels it', () => {
  const page = makeMenu();
  page.click(page.menu, page.restart);
  assert.equal(page.restart.textContent, 'Tap again to clear Small house');
  assert.equal(page.restart.classList.contains('confirm'), true);
  assert.equal(page.calls.some(([name]) => name === 'resetPlot'), false);

  page.ui.closed();
  assert.equal(page.restart.textContent, 'Restart Small house');
  assert.equal(page.restart.classList.contains('confirm'), false);
  assert.equal(page.calls.some(([name]) => name === 'resetPlot'), false);
});

test('Go to another yard switches to that yard', () => {
  const page = makeMenu();
  const goButton = page.row(1).children[1].children[0];
  page.click(page.menu, goButton);
  assert.deepEqual(page.calls.filter(([name]) => name === 'switchPlot'), [['switchPlot', 1]]);
});

test('done keep hides the card; again and next invoke their actions', () => {
  const page = makeMenu();
  page.ui.showDone();
  assert.equal(page.doneName.textContent, 'Small house');
  assert.equal(page.doneArt.src, 'ui/art/small.webp');
  assert.equal(document.activeElement, page.doneButtons.keep);
  assert.equal(page.done.inert, false);
  assert.equal(page.done.classList.contains('show'), true);

  page.click(page.done, page.doneButtons.keep);
  assert.equal(page.done.inert, true);
  assert.equal(page.done.classList.contains('show'), false);
  assert.equal(page.calls.length, 0);

  page.ui.showDone();
  page.click(page.done, page.doneButtons.again);
  assert.ok(page.calls.some(([name]) => name === 'again'));
  assert.equal(page.done.classList.contains('show'), false);

  page.ui.showDone();
  page.click(page.done, page.doneButtons.next);
  assert.ok(page.calls.some(([name]) => name === 'nextPlot'));
  assert.equal(page.done.classList.contains('show'), false);
});
