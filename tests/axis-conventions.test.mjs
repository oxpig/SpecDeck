import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadPackage, summary } from "../plugins/specdeck/src/package.mjs";
import {
  axisFraction,
  axisValue,
  contours,
  gridBins,
  contourLevels,
  navigationAxes,
} from "../plugins/specdeck/web/geometry.mjs";

async function load(t, datasets, views) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-axis-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "report.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      format: "specdeck-report", "schema_version": "1.0.0",
      id: "axes",
      title: "Axis conventions",
      sources: [],
      datasets,
      views,
    }),
  );
  return loadPackage(file);
}
const trace = (id, quantity, unit) => ({
  id,
  kind: "trace",
  source_ids: [],
  axes: {
    x: { label: id, unit, ...(quantity ? { quantity } : {}) },
    y: { label: "Signed intensity", unit: null },
  },
  data: { x: [9, 3, 1], y: [0, -4, 6] },
});
const view = (id, kind = "line") => ({
  id,
  title: id,
  kind,
  series: [{ dataset_id: id }],
});
const grid = (x = [9, 5, 1], y = [9, 5, 1]) => ({
  id: "grid",
  kind: "grid",
  source_ids: [],
  axes: {
    x: { label: "F2, 1H", unit: "ppm", quantity: "nmr_chemical_shift" },
    y: { label: "F1, 1H", unit: "ppm", quantity: "nmr_chemical_shift" },
    z: { label: "Signal", unit: null },
  },
  data: { x, y, z: y.flatMap((v) => x.map((u) => (u === v ? 10 : 0))) },
});

test("chemical shift defaults apply to both axes without altering grid samples or provenance", async (t) => {
  for (const x of [
    [9, 5, 1],
    [1, 5, 9],
  ])
    for (const y of [
      [9, 5, 1],
      [1, 5, 9],
    ]) {
      const d = grid(x, y),
        v = view("grid", "contour"),
        p = await load(t, [d], [v]);
      const resolved = summary(p).views[0];
      assert.equal(resolved.x.direction, "descending");
      assert.equal(resolved.y.direction, "descending");
      assert.deepEqual(p.datasets.get("grid").data, d.data);
      // High ppm must land in the bottom-left; low ppm in the top-right.
      assert.equal(axisFraction(9, [1, 9], "x", resolved.x), 0);
      assert.equal(axisFraction(9, [1, 9], "y", resolved.y), 1);
      assert.equal(axisFraction(1, [1, 9], "x", resolved.x), 1);
      assert.equal(axisFraction(1, [1, 9], "y", resolved.y), 0);
      const segments = contours(x, y, d.data.z, [9])[0].segments;
      for (const seg of segments)
        for (let i = 0; i < 4; i += 2) {
          const px = axisFraction(seg[i], [1, 9], "x", resolved.x);
          const py = axisFraction(seg[i + 1], [1, 9], "y", resolved.y);
          assert.ok(
            Math.abs(px + py - 1) < 0.06,
            "diagonal contours align independent of storage direction",
          );
        }
      const override = structuredClone(v);
      override.y = { direction: "ascending" };
      const alternate = await load(t, [d], [override]);
      assert.equal(summary(alternate).views[0].y.direction, "ascending");
      assert.equal(
        alternate.datasets.get("grid").fingerprint,
        p.datasets.get("grid").fingerprint,
      );
      assert.deepEqual(
        p.doc.views,
        [v],
        "default resolution does not rewrite authored package",
      );
    }
});

test("DEPT, IR, wavelength, mass, time, unknown and ppm concentration use their own semantics", async (t) => {
  const cases = [
    ["dept", "nmr_chemical_shift", "ppm", "descending"],
    ["ir", "ir_wavenumber", "cm⁻¹", "descending"],
    ["cd", "wavelength", "nm", "ascending"],
    ["uv", "wavelength", "nm", "ascending"],
    ["ms", "mass_to_charge", "Th", "ascending"],
    ["fid", "time", "s", "ascending"],
    ["concentration", "concentration", "ppm", "ascending"],
    ["unknown", undefined, "ppm", "ascending"],
    ["novel", "some_future_quantity", null, "ascending"],
  ];
  for (const [id, q, unit, direction] of cases) {
    const d = trace(id, q, unit),
      p = await load(t, [d], [view(id)]),
      r = summary(p).views[0];
    assert.equal(r.x.direction, direction);
    assert.equal(r.y.direction, "ascending");
    assert.deepEqual(p.datasets.get(id).data, d.data);
    assert.ok(
      axisFraction(-4, [-4, 6], "y", r.y) > axisFraction(0, [-4, 6], "y", r.y),
      "negative signal below zero",
    );
  }
});

test("J-resolved mixed dimensions and heatmap share defaults; explicit overrides remain available", async (t) => {
  const d = grid();
  d.axes.y = { label: "J", unit: "Hz", quantity: "frequency" };
  const a = view("grid", "contour"),
    b = { ...view("grid", "heatmap"), id: "heatmap" };
  const p = await load(t, [d], [a, b]);
  for (const v of summary(p).views) {
    assert.equal(v.x.direction, "descending");
    assert.equal(v.y.direction, "ascending");
  }
  a.x = { direction: "ascending" };
  const override = await load(t, [d], [a]);
  assert.equal(summary(override).views[0].x.direction, "ascending");
});

test("coordinate round trips preserve selections under reversed, zoomed and logarithmic axes", () => {
  for (const direction of ["ascending", "descending"])
    for (const a of ["x", "y"]) {
      for (const [scale, bounds, values] of [
        ["linear", [2, 8], [2, 3.4, 5, 8]],
        ["log", [-1, 3], [0.1, 1, 35, 1000]],
      ]) {
        const cfg = { direction, scale };
        for (const value of values) {
          const f = axisFraction(value, bounds, a, cfg);
          assert.ok(f >= 0 && f <= 1);
          assert.ok(Math.abs(axisValue(f, bounds, a, cfg) - value) < 1e-10);
        }
      }
    }
});

test("ambiguous overlays require an explicit display choice instead of silently using series order", async (t) => {
  const a = trace("a", "nmr_chemical_shift", "ppm"),
    b = trace("b", "concentration", "ppm");
  const v = view("a");
  v.series.push({ dataset_id: "b" });
  await assert.rejects(load(t, [a, b], [v]), /display conventions differ/);
  v.x = { direction: "descending" };
  assert.equal(
    summary(await load(t, [a, b], [v])).views[0].x.direction,
    "descending",
  );
});


test("parametric navigation and zero inclusion are view choices, not data transformations", async t => {
  const d = trace("loop", "potential", "V");
  d.data = { x: [1, 2, 3, 2, 1], y: [10, 11, 12, 13, 14] };
  const original = view("loop");
  const authored = { ...original, id: "xy", navigation: "xy", y: { include_zero: false } };
  const p = await load(t, [d], [original, authored]);
  const [a, b] = summary(p).views;
  assert.deepEqual(navigationAxes(a), ["x"]);
  assert.deepEqual(navigationAxes(b), ["x", "y"]);
  assert.equal(a.y.include_zero, true);
  assert.equal(b.y.include_zero, false);
  assert.deepEqual(p.datasets.get("loop").data, d.data);
  assert.equal(p.datasets.get("loop").fingerprint,
    (await load(t, [d], [original])).datasets.get("loop").fingerprint);
  for (const bad of [
    { navigation: "z" }, { y: { include_zero: "false" } },
    { y: { include_zero: true, scale: "log" } },
  ]) await assert.rejects(load(t, [d], [{ ...original, ...bad }]));
  const log = summary(await load(t, [d], [{ ...original, y: { scale: "log" } }])).views[0];
  assert.equal(log.y.include_zero, false);
});

test("author-supplied contours retain absolute levels, signs and coordinates", async t => {
  const d = grid([0, 1, 2], [0, 1, 2]);
  d.data.z = [-2, 0, 2, -2, 0, 2, -2, 0, 2];
  const v = { ...view("grid", "contour"), contour_levels: [-1, 0, 1] };
  const p = await load(t, [d], [v]);
  const resolved = summary(p).views[0];
  const levels = contourLevels(p.datasets.get("grid").bounds.z, resolved.contour_levels);
  assert.deepEqual(levels, [-1, 0, 1]);
  const paths = contours(d.data.x, d.data.y, d.data.z, levels);
  for (const line of paths) {
    assert.ok(line.segments.length > 0);
    for (const segment of line.segments) {
      assert.equal(segment[0], 1 + line.level / 2);
      assert.equal(segment[2], 1 + line.level / 2);
    }
  }
  assert.deepEqual(contourLevels([-2, 2], levels, 2), [-2, 0, 2]);
  assert.deepEqual(navigationAxes(resolved), ["x", "y"]);
  for (const invalid of [[], ["1"], null])
    await assert.rejects(load(t, [d], [{ ...v, contour_levels: invalid }]), /contour_levels/);
  await assert.rejects(load(t, [d], [{ ...v, kind: "heatmap" }]), /contour_levels/);
  assert.deepEqual(contourLevels([0, 0]), []);
});


test("heatmaps leave an expanded axis empty outside the acquired grid", () => {
  for (const axis of [[2, 3, 4], [4, 3, 2]]) {
    const bins = gridBins(axis, 6, 0, pixel => pixel);
    assert.equal(bins[0], null);
    assert.equal(bins[5], null);
    assert.ok(bins[2] && bins[3]);
    assert.deepEqual(gridBins(axis, 6, 0, pixel => 6 - pixel), [...bins].reverse());
    for (const indices of bins.filter(Boolean))
      assert.ok(indices.every(index => index >= 0 && index < axis.length));
  }
});
