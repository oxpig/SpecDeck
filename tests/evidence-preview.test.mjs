import test from 'node:test';
import assert from 'node:assert/strict';
import {createEvidencePreview} from '../plugins/specdeck-dev/web/molecules.mjs';

test('card preview waits for intent, bridges gaps, and restores the original drawing', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const changes = [];
  const preview = createEvidencePreview(() => changes.push(preview.targets));
  const cosy = {targets: [{molecule_id: 'm', atom_ids: ['a1', 'a2']}]};
  const whole = {targets: [{molecule_id: 'm'}]};
  preview.enter(cosy, {clientX: 10, clientY: 20});
  t.mock.timers.tick(29);
  assert.equal(preview.targets, null);
  t.mock.timers.tick(1);
  assert.deepEqual(preview.targets, cosy.targets);
  preview.leave();
  t.mock.timers.tick(50);
  preview.enter(whole, {clientX: 30, clientY: 20});
  t.mock.timers.tick(29);
  assert.deepEqual(preview.targets, cosy.targets);
  t.mock.timers.tick(1);
  assert.deepEqual(preview.targets, whole.targets);
  assert.equal(changes.includes(null), false);
  preview.leave();
  t.mock.timers.tick(80);
  assert.equal(preview.targets, null);
  assert.deepEqual(cosy.targets, [{molecule_id: 'm', atom_ids: ['a1', 'a2']}]);
});

test('leaving before activation and resetting navigation cancel pending previews', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const preview = createEvidencePreview(() => {});
  const annotation = {targets: [{molecule_id: 'm', atom_ids: ['a1']}]};
  preview.enter(annotation, {clientX: 10, clientY: 20});
  t.mock.timers.tick(20);
  preview.leave();
  t.mock.timers.tick(200);
  assert.equal(preview.targets, null);
  preview.enter(annotation, {clientX: 10, clientY: 20});
  preview.reset();
  t.mock.timers.tick(200);
  assert.equal(preview.targets, null);
  preview.enter(annotation, {clientX: 10, clientY: 20});
  t.mock.timers.tick(30);
  preview.reset();
  assert.equal(preview.targets, null);
  t.mock.timers.tick(200);
  assert.equal(preview.targets, null);
});

function frameClock(t) {
  t.mock.timers.enable({apis: ['setTimeout']});
  const original = [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame];
  globalThis.requestAnimationFrame = fn => setTimeout(fn, 16);
  globalThis.cancelAnimationFrame = id => clearTimeout(id);
  t.after(() => {
    [globalThis.requestAnimationFrame, globalThis.cancelAnimationFrame] = original;
  });
}

test('rebuilt cards resolve the pointer after restored layout and before the next paint', t => {
  frameClock(t);
  const changes = [], preview = createEvidencePreview(() => changes.push(preview.targets));
  const first = {targets: [{molecule_id: 'm', atom_ids: ['a1']}]};
  const restored = {targets: [{molecule_id: 'm', atom_ids: ['a2']}]};
  const point = {clientX: 80, clientY: 100};
  preview.trackPointer(point);
  let hit = first;
  preview.refresh(position => {assert.deepEqual(position, {x: 80, y: 100}); return hit;});
  hit = restored; // The caller restores the source tab / scroll before paint.
  t.mock.timers.tick(16);
  assert.deepEqual(preview.targets, restored.targets);
  // The browser's ensuing stationary pointerenter must not reset or delay it.
  preview.enter(restored, point);
  assert.deepEqual(changes, [restored.targets]);
});

test('stationary layout entry previews immediately; deliberate entry keeps its intent delay', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const preview = createEvidencePreview(() => {});
  const annotation = {targets: [{molecule_id: 'm', atom_ids: ['a1']}]};
  const point = {clientX: 80, clientY: 100};
  preview.trackPointer(point);
  preview.enter(annotation, point);
  assert.deepEqual(preview.targets, annotation.targets);
  preview.leave();
  t.mock.timers.tick(80);
  assert.equal(preview.targets, null);
  preview.trackPointer({clientX: 20, clientY: 100});
  preview.enter(annotation, point);
  preview.trackPointer(point);
  t.mock.timers.tick(29);
  assert.equal(preview.targets, null);
  t.mock.timers.tick(1);
  assert.deepEqual(preview.targets, annotation.targets);
});

test('refresh ignores absent cards and pointer exit; reset cancels obsolete frames', t => {
  frameClock(t);
  const preview = createEvidencePreview(() => {});
  const annotation = {targets: [{molecule_id: 'm', atom_ids: ['a1']}]};
  preview.trackPointer({clientX: 80, clientY: 100});
  preview.refresh(() => annotation);
  preview.reset();
  t.mock.timers.tick(16);
  assert.equal(preview.targets, null);
  preview.refresh(() => annotation);
  t.mock.timers.tick(16);
  assert.deepEqual(preview.targets, annotation.targets);
  preview.refresh(() => undefined); // Hidden, covered, or no evidence card.
  t.mock.timers.tick(16);
  assert.equal(preview.targets, null);
  preview.refresh(() => annotation);
  preview.trackPointer(null);
  t.mock.timers.tick(16);
  assert.equal(preview.targets, null);
  preview.trackPointer({clientX: 80, clientY: 100, pointerType: 'touch'});
  preview.refresh(() => {throw new Error('Touch must not activate hover');});
  t.mock.timers.tick(16);
});
