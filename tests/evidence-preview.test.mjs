import test from 'node:test';
import assert from 'node:assert/strict';
import {createEvidencePreview} from '../plugins/specdeck-dev/web/molecules.mjs';

test('card preview waits for intent, bridges gaps, and restores the original drawing', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const changes = [];
  const preview = createEvidencePreview(() => changes.push(preview.targets));
  const cosy = {targets: [{molecule_id: 'm', atom_ids: ['a1', 'a2']}]};
  const whole = {targets: [{molecule_id: 'm'}]};
  preview.enter(cosy);
  t.mock.timers.tick(59);
  assert.equal(preview.targets, null);
  t.mock.timers.tick(1);
  assert.deepEqual(preview.targets, cosy.targets);
  preview.leave();
  t.mock.timers.tick(50);
  preview.enter(whole);
  t.mock.timers.tick(59);
  assert.deepEqual(preview.targets, cosy.targets);
  t.mock.timers.tick(1);
  assert.deepEqual(preview.targets, whole.targets);
  assert.equal(changes.includes(null), false);
  preview.leave();
  t.mock.timers.tick(160);
  assert.equal(preview.targets, null);
  assert.deepEqual(cosy.targets, [{molecule_id: 'm', atom_ids: ['a1', 'a2']}]);
});

test('leaving before activation and resetting navigation cancel pending previews', t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const preview = createEvidencePreview(() => {});
  const annotation = {targets: [{molecule_id: 'm', atom_ids: ['a1']}]};
  preview.enter(annotation);
  t.mock.timers.tick(50);
  preview.leave();
  t.mock.timers.tick(200);
  assert.equal(preview.targets, null);
  preview.enter(annotation);
  preview.reset();
  t.mock.timers.tick(200);
  assert.equal(preview.targets, null);
  preview.enter(annotation);
  t.mock.timers.tick(60);
  preview.reset();
  assert.equal(preview.targets, null);
  t.mock.timers.tick(200);
  assert.equal(preview.targets, null);
});
