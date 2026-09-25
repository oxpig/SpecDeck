import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadPackage, summary } from "../plugins/specdeck-dev/src/package.mjs";
import {
  axisFraction,
  axisValue,
  contours,
} from "../plugins/specdeck-dev/web/geometry.mjs";

async function load(t, datasets, views) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck2-axis-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "report.json");
  await fs.writeFile(
    file,
    JSON.stringify({
      format: "specdeck-viewer-v1",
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
  label: id,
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

test("coordinate round trips preserve comment positions under reversed, zoomed and logarithmic axes", () => {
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
