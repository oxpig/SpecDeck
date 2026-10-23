import test from 'node:test';
import assert from 'node:assert/strict';
import {createMoleculeChooser} from '../plugins/specdeck/web/molecules.mjs';

function harness(ids = ['a', 'b']) {
  const previous = {document: globalThis.document, ResizeObserver: globalThis.ResizeObserver};
  const node = () => ({
    children: [], attributes: {}, listeners: {}, style: {}, inert: false,
    append(...children) {this.children.push(...children);},
    setAttribute(key, value) {this.attributes[key] = value;},
    addEventListener(type, callback) {(this.listeners[type] ??= []).push(callback);},
    emit(type, event = {}) {for (const callback of this.listeners[type] || []) callback(event);},
    contains(target) {return this === target || this.children.some(child => child.contains(target));},
    matches() {return !!this.open;},
    focus() {document.activeElement = this; this.onfocus?.();},
    scrollIntoView() {},
    getBoundingClientRect() {return {top: 400, left: 220, width: 300, height: 200};},
    showPopover() {this.open = true; this.emit('toggle');},
    hidePopover() {if (!this.open) return; this.emit('beforetoggle', {newState: 'closed'}); this.open = false; this.emit('toggle');},
  });
  const panel = node();
  let observer;
  globalThis.ResizeObserver = class {
    constructor(callback) {this.callback = callback; observer = this;}
    observe(target) {this.target = target;}
    disconnect() {this.target = null;}
  };
  globalThis.document = {createElement: node, createElementNS: node, getElementById: () => panel};
  const previews = [], choices = [], button = node();
  const menu = createMoleculeChooser({a: {title: 'A'}, b: {title: 'B'}}, ids, 'a', id => choices.push(id), id => previews.push(id), button);
  return {button, menu, panel, observer, previews, choices, restore() {menu.hidePopover(); Object.assign(globalThis, previous);}};
}
const event = key => ({key, preventDefault(){}, stopPropagation(){}});
const mouse = {pointerType: 'mouse'};

test('click opens the picker; hover cannot open it and leaving does not dismiss it', () => {
  const h = harness();
  try {
    h.button.emit('pointerenter', mouse);
    assert.equal(!!h.menu.open, false);
    h.button.onclick(event());
    assert.equal(h.menu.open, true);
    assert.equal(h.button.title, undefined);
    assert.equal(h.button.attributes['aria-expanded'], 'true');
    h.button.emit('pointerleave', mouse); h.menu.emit('pointerleave', mouse);
    assert.equal(h.menu.open, true);
    h.button.onclick(event());
    assert.equal(h.menu.open, false);
    assert.equal(h.button.attributes['aria-expanded'], 'false');
  } finally {h.restore();}
});

test('picker fills the evidence panel and follows resizing without depending on caption size', () => {
  const h = harness();
  try {
    h.button.onclick(event());
    assert.deepEqual(h.menu.style, {left:'220px', top:'400px', width:'300px', height:'200px'});
    assert.equal(h.observer.target, h.panel);
    h.menu.children[1].onpointerenter(mouse);
    assert.equal(h.menu.style.top, '400px');
    h.panel.getBoundingClientRect = () => ({left:300, top:450, width:400, height:250});
    h.observer.callback();
    assert.deepEqual(h.menu.style, {left:'300px', top:'450px', width:'400px', height:'250px'});
    h.menu.hidePopover();
    assert.equal(h.observer.target, null);
  } finally {h.restore();}
});

test('previews do not select; outside dismissal restores molecule and underlying evidence accessibility', () => {
  const h = harness();
  try {
    h.button.onclick(event());
    assert.equal(h.panel.inert, true);
    h.menu.children[1].onpointerenter(mouse);
    assert.equal(h.previews.at(-1), 'b'); assert.deepEqual(h.choices, []);
    h.menu.hidePopover();
    assert.equal(h.previews.at(-1), 'a');
    assert.equal(h.panel.inert, false);
    h.panel.inert = true;
    h.button.onclick(event()); h.menu.hidePopover();
    assert.equal(h.panel.inert, true);
  } finally {h.restore();}
});

test('keyboard navigation previews and Escape cancels with focus returned to the caption', () => {
  const h = harness();
  try {
    h.button.onkeydown(event('ArrowDown'));
    assert.equal(document.activeElement, h.menu.children[0]);
    h.menu.emit('keydown', event('ArrowDown'));
    assert.equal(h.previews.at(-1), 'b');
    h.menu.emit('keydown', event('Home'));
    assert.equal(h.previews.at(-1), 'a');
    h.menu.emit('keydown', event('End'));
    assert.equal(h.previews.at(-1), 'b');
    h.menu.emit('keydown', event('Escape'));
    assert.equal(h.menu.open, false);
    assert.equal(h.previews.at(-1), 'a');
    assert.equal(document.activeElement, h.button);
    assert.deepEqual(h.choices, []);
  } finally {h.restore();}
});

test('touch does not hover-preview; choosing commits once after restoring the evidence panel', () => {
  const h = harness();
  try {
    h.button.onclick(event());
    const count = h.previews.length;
    h.menu.children[1].onpointerenter({pointerType:'touch'});
    assert.equal(h.previews.length, count);
    h.menu.children[1].onclick();
    assert.deepEqual(h.choices, ['b']);
    assert.equal(h.menu.open, false);
    assert.equal(h.panel.inert, false);
  } finally {h.restore();}
});

test('preview persists across card gaps and restores only when leaving the picker', () => {
  const h = harness();
  try {
    h.button.onclick(event());
    h.menu.children[1].onpointerenter(mouse);
    assert.equal(h.previews.at(-1), 'b');
    const count = h.previews.length;
    h.menu.children[1].onpointerleave?.({...mouse, relatedTarget: h.menu});
    assert.equal(h.previews.at(-1), 'b');
    assert.equal(h.previews.length, count);
    h.menu.children[0].onpointerenter(mouse);
    h.menu.children[1].onpointerenter(mouse);
    assert.deepEqual(h.previews.slice(count), ['a', 'b']);
    h.menu.onpointerleave({pointerType: 'touch'});
    assert.equal(h.previews.at(-1), 'b');
    h.menu.onpointerleave(mouse);
    assert.equal(h.previews.at(-1), 'a');
    assert.equal(h.menu.open, true);
    assert.deepEqual(h.choices, []);
    h.menu.children[1].onpointerenter(mouse);
    assert.equal(h.previews.at(-1), 'b');
    h.menu.children[1].onclick();
    assert.deepEqual(h.choices, ['b']);
  } finally {h.restore();}
});

test('caption handles only unmodified picker keys and isolates them from spectrum shortcuts', () => {
  const h = harness();
  const keyEvent = (key, modifiers = {}) => ({
    key, ...modifiers, prevented: false, stopped: false,
    preventDefault() {this.prevented = true;},
    stopPropagation() {this.stopped = true;},
  });
  try {
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'shiftKey']) {
      const e = keyEvent('ArrowDown', {[modifier]: true});
      h.button.onkeydown(e);
      assert.equal(!!h.menu.open, false);
      assert.equal(e.prevented, false);
      assert.equal(e.stopped, false);
    }
    const closedEscape = keyEvent('Escape');
    h.button.onkeydown(closedEscape);
    assert.equal(closedEscape.stopped, false);
    const down = keyEvent('ArrowDown');
    h.button.onkeydown(down);
    assert.equal(h.menu.open, true);
    assert.equal(down.prevented, true);
    assert.equal(down.stopped, true);
    const escape = keyEvent('Escape');
    h.button.onkeydown(escape);
    assert.equal(h.menu.open, false);
    assert.equal(escape.prevented, true);
    assert.equal(escape.stopped, true);
    assert.equal(h.panel.inert, false);
  } finally {h.restore();}
});

test('single-molecule picker opens, selects and restores panel accessibility', () => {
  const h = harness(['a']);
  try {
    h.button.onclick(event());
    assert.equal(h.menu.children.length, 1);
    assert.equal(h.menu.open, true);
    h.menu.children[0].onclick();
    assert.deepEqual(h.choices, ['a']);
    assert.equal(h.menu.open, false);
    assert.equal(h.panel.inert, false);
  } finally {h.restore();}
});
