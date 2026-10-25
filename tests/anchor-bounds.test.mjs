import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAnchor, loadDocument } from '../plugins/specdeck/src/package.mjs';

const datasets = (bounds, kind = 'trace') => new Map([['data', {kind, bounds}]]);
const point = x => ({dataset_id: 'data', kind: 'point', coordinates: {x: [x]}});

test('anchor boundaries accept roundoff on either side without changing coordinates', () => {
  for (const scale of [1, 1e-12, 1e12]) {
    for (const sign of [-1, 1]) {
      const bound = sign * 100 * scale;
      const delta = Math.abs(bound) * Number.EPSILON;
      const ds = datasets({x: [bound, bound]});
      for (const x of [bound - delta, bound, bound + delta]) {
        const a = point(x), original = structuredClone(a);
        validateAnchor(a, ds);
        assert.deepEqual(a, original);
      }
      for (const x of [bound - Math.abs(bound) * 1e-12, bound + Math.abs(bound) * 1e-12]) {
        assert.throws(() => validateAnchor(point(x), ds), /outside dataset bounds/);
      }
    }
  }
});

test('boundary tolerance does not borrow the opposite endpoint scale or admit nonfinite values', () => {
  const ds = datasets({x: [0, 1e12]});
  validateAnchor(point(0), ds);
  validateAnchor(point(1e12), ds);
  assert.throws(() => validateAnchor(point(-1e-10), ds), /outside dataset bounds/);
  assert.throws(() => validateAnchor(point(0), datasets({x: [1e-20, 1e12]})), /outside dataset bounds/);
  for (const x of [NaN, Infinity, -Infinity]) {
    assert.throws(() => validateAnchor(point(x), ds), /one coordinate/);
  }
});

test('roundoff applies to both grid axes and reversed region endpoints', () => {
  const ds = datasets({x: [1, 99.99999999999999], y: [-99.99999999999999, -1]}, 'grid');
  const a = {dataset_id: 'data', kind: 'region', coordinates: {x: [100, 1], y: [-1, -100]}};
  validateAnchor(a, ds);
  for (const axis of ['x', 'y']) {
    const bad = structuredClone(a);
    bad.coordinates[axis][1] = axis === 'x' ? 0.99 : -100.01;
    assert.throws(() => validateAnchor(bad, ds), /outside dataset bounds/);
  }
});

test('Ru concentration endpoint survives report loading with original samples and annotation intact', async () => {
  for (const x of [[1, 50, 99.99999999999999], [99.99999999999999, 50, 1]]) {
    const doc = {format: "specdeck-report", "schema_version": "2.0.0", id: 'roundoff', title: 'Roundoff',
      datasets: [{id: 'data', kind: 'trace', source_ids: [],
        axes: {x: {label: 'Concentration', unit: 'µM'}, y: {label: 'A/c', unit: null}},
        data: {x, y: [2, 3, 4]}}],
      views: [{id: 'view', title: 'Concentration', kind: 'line', series: [{dataset_id: 'data'}]}],
      annotations: [{id: 'observation', title: "Test observation", summary: 'Concentration range',
        anchor: {dataset_id: 'data', kind: 'region', coordinates: {x: [1, 100]}}}],
    };
    const original = structuredClone(doc);
    const pkg = await loadDocument(doc);
    assert.deepEqual(doc, original);
    assert.deepEqual(pkg.datasets.get('data').data.x, original.datasets[0].data.x);
    assert.deepEqual(pkg.doc.annotations, original.annotations);
  }
});
