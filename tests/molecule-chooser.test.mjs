import test from 'node:test';
import assert from 'node:assert/strict';
import {createMoleculeChooser} from '../plugins/specdeck-dev/web/molecules.mjs';

function harness() {
  const previous = {document: globalThis.document, window: globalThis.window};
  const node = () => ({
    children: [], attributes: {}, listeners: {}, style: {}, offsetWidth: 240, offsetHeight: 100,
    append(...children) {this.children.push(...children);},
    setAttribute(key, value) {this.attributes[key] = value;},
    addEventListener(type, callback) {(this.listeners[type] ??= []).push(callback);},
    emit(type, event = {}) {for (const callback of this.listeners[type] || []) callback(event);},
    contains(target) {return this === target || this.children.some(child => child.contains(target));},
    matches() {return !!this.open;},
    focus() {document.activeElement = this; this.onfocus?.();},
    scrollIntoView() {},
    getBoundingClientRect() {return {top: 400, bottom: 426, left: 174, right: 200};},
    showPopover() {this.open = true; this.emit('toggle');},
    hidePopover() {if (!this.open) return; this.emit('beforetoggle', {newState: 'closed'}); this.open = false; this.emit('toggle');},
  });
  globalThis.document = {createElement: node, createElementNS: node};
  globalThis.window = {innerWidth: 600, innerHeight: 800};
  const previews = [], choices = [];
  const [button, menu] = createMoleculeChooser({a: {label: 'A'}, b: {label: 'B'}}, ['a', 'b'], 'a', id => choices.push(id), id => previews.push(id));
  return {button, menu, previews, choices, restore() {menu.hidePopover(); Object.assign(globalThis, previous);}};
}
const mouse = relatedTarget => ({pointerType: 'mouse', relatedTarget});

test('hover and keyboard focus preview without selecting; dismissal restores the original molecule', () => {
  const h = harness();
  try {
    h.menu.showPopover();
    h.menu.children[1].onpointerenter(mouse(null));
    assert.equal(h.previews.at(-1), 'b'); assert.deepEqual(h.choices, []);
    h.menu.children[0].focus(); assert.equal(h.previews.at(-1), 'a');
    h.menu.children[1].focus();
    h.menu.hidePopover(); assert.equal(h.previews.at(-1), 'a');
    h.menu.showPopover(); h.menu.children[1].onclick();
    assert.deepEqual(h.choices, ['b']); assert.equal(h.menu.open, false);
  } finally {h.restore();}
});

test('hover opens without stealing focus; moving between button and menu stays open, leaving closes immediately', () => {
  const h = harness();
  try {
    const originalFocus = {};
    document.activeElement = originalFocus;
    h.button.emit('pointerenter', mouse(null));
    assert.equal(h.menu.open, true); assert.equal(document.activeElement, originalFocus);
    assert.deepEqual(h.previews, []);
    h.menu.children[1].onpointerenter(mouse(null));
    h.button.emit('pointerleave', mouse(h.menu.children[1]));
    assert.equal(h.menu.open, true);
    h.menu.emit('pointerleave', mouse(h.button)); assert.equal(h.menu.open, true);
    h.menu.emit('pointerleave', mouse(null));
    assert.equal(h.menu.open, false); assert.equal(h.previews.at(-1), 'a'); assert.deepEqual(h.choices, []);
    assert.equal(document.activeElement, originalFocus);
  } finally {h.restore();}
});

test('clicking a hover-open chooser focuses the choice; a second click closes it', () => {
  const h = harness();
  try {
    h.button.emit('pointerenter', mouse(null));
    h.button.onclick({preventDefault(){}});
    assert.equal(h.menu.open, true); assert.equal(document.activeElement, h.menu.children[0]);
    h.button.onclick({preventDefault(){}}); assert.equal(h.menu.open, false);
    h.button.onkeydown({key:'ArrowDown',preventDefault(){}});
    assert.equal(h.menu.open, true); assert.equal(document.activeElement, h.menu.children[0]);
    h.button.onkeydown({key:'Escape',preventDefault(){}}); assert.equal(h.menu.open, false);
  } finally {h.restore();}
});

test('touch uses click to open and does not preview or dismiss from pointer movement', () => {
  const h = harness();
  try {
    h.button.emit('pointerenter', {pointerType: 'touch'}); assert.equal(!!h.menu.open, false);
    h.button.onclick({preventDefault(){}}); const count = h.previews.length;
    h.menu.children[1].onpointerenter({pointerType: 'touch'});
    h.menu.emit('pointerleave', {pointerType: 'touch'});
    assert.equal(h.previews.length, count); assert.equal(h.menu.open, true);
  } finally {h.restore();}
});
