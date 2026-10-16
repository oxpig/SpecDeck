import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadPackage, hash } from "../plugins/specdeck-dev/src/package.mjs";
import { startServer } from "../plugins/specdeck-dev/src/server.mjs";
import {
  contours,
  nearestTracePoint,
  axisFraction,
  reduceTrace,
  normalize,
  visibleTrace,
} from "../plugins/specdeck-dev/web/geometry.mjs";
const template = () => ({
  format: "specdeck-viewer-v1",
  id: "test",
  title: "Test",
  sources: [],
  datasets: [
    {
      id: "trace",
      kind: "trace",
      source_ids: [],
      axes: {
        x: { label: "potential", unit: "V" },
        y: { label: "current", unit: "A" },
      },
      data: { x: [0, 1, 2, 1, 0], y: [0, -4, 6, 2, 0] },
    },
  ],
  views: [
    {
      id: "v",
      label: "Anything <literal> — µ",
      kind: "line",
      series: [{ dataset_id: "trace" }],
    },
  ],
  annotations: [],
});
async function fixture(t, doc = template()) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck2-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const filename = path.join(dir, "report.json");
  await fs.writeFile(filename, JSON.stringify(doc));
  return { dir, filename, doc };
}
test("generic coordinates preserve negative signals, reversed sweeps and free labels", async (t) => {
  const f = await fixture(t),
    p = await loadPackage(f.filename);
  assert.deepEqual(p.datasets.get("trace").data.x, [0, 1, 2, 1, 0]);
  assert.equal(p.datasets.get("trace").bounds.y[0], -4);
  assert.equal(p.doc.views[0].label, "Anything <literal> — µ");
});
test("binary array byte counts, hash and path boundaries are enforced", async (t) => {
  const f = await fixture(t);
  const bytes = Buffer.alloc(40);
  [0, 1, 2, 1, 0].forEach((v, i) => bytes.writeDoubleLE(v, i * 8));
  await fs.writeFile(path.join(f.dir, "x.f64"), bytes);
  f.doc.datasets[0].data.x = {
    file: "x.f64",
    dtype: "float64-le",
    length: 5,
    sha256: hash(bytes),
  };
  await fs.writeFile(f.filename, JSON.stringify(f.doc));
  assert.deepEqual(
    (await loadPackage(f.filename)).datasets.get("trace").data.x,
    [0, 1, 2, 1, 0],
  );
  f.doc.datasets[0].data.x.length = 4;
  await fs.writeFile(f.filename, JSON.stringify(f.doc));
  await assert.rejects(loadPackage(f.filename), /byte length/);
  f.doc.datasets[0].data.x.length = 5;
  f.doc.datasets[0].data.x.sha256 = "0".repeat(64);
  await fs.writeFile(f.filename, JSON.stringify(f.doc));
  await assert.rejects(loadPackage(f.filename), /checksum/);
  f.doc.datasets[0].data.x = {
    file: "../outside.f64",
    dtype: "float64-le",
    length: 5,
  };
  await fs.writeFile(path.join(f.dir, "..", "outside.f64"), bytes);
  t.after(() => fs.rm(path.join(f.dir, "..", "outside.f64"), { force: true }));
  await fs.writeFile(f.filename, JSON.stringify(f.doc));
  await assert.rejects(loadPackage(f.filename), /inside package/);
});
test("invalid shapes, anchors, log axes and mixed overlay units produce useful errors", async (t) => {
  const f = await fixture(t);
  async function rejects(doc, re) {
    await fs.writeFile(f.filename, JSON.stringify(doc));
    await assert.rejects(loadPackage(f.filename), re);
  }
  const bad = template();
  bad.datasets[0].data.y.pop();
  await rejects(bad, /lengths differ/);
  const log = template();
  log.views[0].x = { scale: "log" };
  await rejects(log, /positive coordinates/);
  const anchor = template();
  anchor.annotations = [
    {
      id: "a",
      title: "Test observation", text: "bad",
      anchor: { dataset_id: "trace", kind: "point", coordinates: { x: [100] } },
    },
  ];
  await rejects(anchor, /outside dataset/);
  const mixed = template();
  mixed.datasets.push({
    ...structuredClone(mixed.datasets[0]),
    id: "other",
    axes: {
      x: { label: "time", unit: "s" },
      y: { label: "current", unit: "A" },
    },
  });
  mixed.views[0].series.push({ dataset_id: "other" });
  await rejects(mixed, /units differ/);
});
test("grid row-major geometry handles descending, unequal axes and both signs", async (t) => {
  const doc = template();
  doc.datasets = [
    {
      id: "grid",
      kind: "grid",
      source_ids: [],
      axes: {
        x: { label: "F2", unit: "ppm" },
        y: { label: "F1", unit: "Hz" },
        z: { label: "intensity", unit: null },
      },
      data: { x: [9, 6, 3], y: [0, 10], z: [-1, 0, 1, -1, 0, 1] },
    },
  ];
  doc.views = [
    {
      id: "v",
      label: "Grid",
      kind: "contour",
      series: [{ dataset_id: "grid" }],
    },
  ];
  const f = await fixture(t, doc);
  await loadPackage(f.filename);
  const c = contours([9, 6, 3], [0, 10], [-1, 0, 1, -1, 0, 1], [-0.5, 0.5]);
  assert.equal(c.length, 2);
  assert.equal(c[0].segments[0][0], 7.5);
  assert.equal(c[1].segments[0][0], 4.5);
  assert.deepEqual(
    c[0].segments[0].filter((_, i) => i % 2 === 1).sort((a, b) => a - b),
    [0, 10],
  );
});
test("trace display reduction retains narrow positive/negative extrema and gaps in acquisition order", () => {
  const x = Array.from({ length: 100000 }, (_, i) =>
      i < 50000 ? i : 100000 - i,
    ),
    y = x.map(() => 0);
  y[25234] = 100;
  y[25235] = -40;
  y[77777] = null;
  const reduced = reduceTrace(x, y, 500);
  assert.ok(reduced.some((p) => p[1] === 100));
  assert.ok(reduced.some((p) => p[1] === -40));
  assert.ok(reduced.some((p) => p[1] === null));
  assert.ok(
    reduced.findIndex((p) => p[1] === 100) <
      reduced.findIndex((p) => p[1] === -40),
  );
  assert.deepEqual(normalize([-4, 6], [0, 10]), [0, 10]);
});
test("zoom uses original local samples and never joins separated curve visits", () => {
  const x = Array.from({ length: 10000 }, (_, i) => i),
    y = x.map(Math.sin);
  const [xx, yy] = visibleTrace(x, y, 9000, 9010);
  assert.deepEqual(
    xx,
    Array.from({ length: 13 }, (_, i) => 8999 + i),
  );
  assert.deepEqual(yy, xx.map(Math.sin));
  const r = visibleTrace(
    [0, 1, 2, 9, 10, 9, 2, 1, 0],
    [0, 1, 2, 9, 10, 9, 2, 1, 0],
    0,
    1,
  );
  assert.ok(r[1].includes(null));
});
test("comments survive rename, reorder, publish and restart; unsafe publication is atomic", async (t) => {
  const f = await fixture(t),
    stateDir = path.join(f.dir, "state");
  let running = await startServer({ packagePath: f.filename, stateDir });
  t.after(() => {
    running.server.closeAllConnections();
    running.server.close();
  });
  async function request(route, method = "GET", body) {
    const r = await fetch(running.info.url + "api/" + route, {
      method,
      ...(body
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    return { status: r.status, data: await r.json() };
  }
  const selectionModule = await fetch(running.info.url + "chat-selection.mjs");
  assert.equal(selectionModule.status, 200);
  assert.match(await selectionModule.text(), /export function createChatSelection/);
  const initial = (await request("session")).data;
  const binary = await fetch(running.info.url + "api/arrays/trace/y");
  assert.equal(binary.status, 200);
  const staleArray = await fetch(
    running.info.url + "api/arrays/trace/y?revision=stale",
  );
  assert.equal(staleArray.status, 400);
  const buffer = Buffer.from(await binary.arrayBuffer());
  assert.equal(buffer.readDoubleLE(8), -4);
  assert.equal(buffer.length, 40);
  let r = await request("comments", "POST", {
    revision: initial.revision,
    text: "Check this negative signal",
    anchor: {
      dataset_id: "trace",
      kind: "point",
      coordinates: { x: [1], y: [-4] },
    },
  });
  assert.equal(r.status, 201);
  const comment = r.data.comment;
  const renamed = template();
  renamed.views[0].label = "Renamed";
  renamed.views.unshift({
    ...renamed.views[0],
    id: "second",
    label: "First now",
  });
  r = await request("publish", "POST", {
    base_revision: initial.revision,
    package: renamed,
  });
  assert.equal(r.status, 200);
  let revision = r.data.revision;
  assert.equal((await request("comments")).data[0].id, comment.id);
  const changed = structuredClone(renamed);
  changed.datasets[0].data.y[1] = -100;
  r = await request("publish", "POST", {
    base_revision: revision,
    package: changed,
  });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /changed beneath comment/);
  assert.equal((await request("session")).data.revision, revision);
  r = await request("publish", "POST", {
    base_revision: initial.revision,
    package: renamed,
  });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Revision conflict/);
  r = await request("comments/" + comment.id, "PATCH", {
    text: "Edited comment",
  });
  assert.equal(r.status, 200);
  running.server.closeAllConnections();
  await new Promise((resolve) => running.server.close(resolve));
  // Wait for lock cleanup, not network/UI timing.
  for (let i = 0; i < 100; i++) {
    try {
      await fs.stat(path.join(stateDir, "server.lock"));
      await new Promise((r) => setTimeout(r, 5));
    } catch {
      break;
    }
  }
  running = await startServer({ packagePath: f.filename, stateDir });
  assert.equal((await request("session")).data.views[0].label, "First now");
  assert.equal((await request("comments")).data[0].text, "Edited comment");
  r = await request("comments/" + comment.id, "DELETE", {});
  assert.equal(r.status, 200);
  assert.equal((await request("comments")).data.length, 0);
  const evil = await fetch(running.info.url + "api/comments", {
    method: "POST",
    headers: { Origin: "https://example.com" },
    body: "{}",
  });
  assert.equal(evil.status, 400);
});

test("annotation selection uses diamonds, never invisible region interiors", async () => {
  const { hitAnnotation } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const region = { id: "region", anchor: { kind: "region", marker: { x: 50, y: 50 } } };
  const point = { id: "point", anchor: { kind: "point", marker: { x: 55, y: 50 } } };
  const locate = anchor => anchor.marker;
  assert.equal(hitAnnotation([region, point], { x: 54, y: 50 }, locate).id, "point");
  assert.equal(hitAnnotation([region, point], { x: 80, y: 80 }, locate), undefined);
});

test("integral records have no diamond hit target alongside signal observations", async () => {
  const { hitAnnotation } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const signal = { id: "signal", anchor: { marker: { x: 50, y: 50 } } };
  const integral = { ...signal, id: "integral", integral: { mode: "computed" } };
  const locate = anchor => anchor.marker;
  assert.equal(hitAnnotation([integral], { x: 50, y: 50 }, locate), undefined);
  assert.equal(hitAnnotation([integral, signal], { x: 50, y: 50 }, locate), signal);
  assert.equal(hitAnnotation([integral, signal], { x: 50, y: 50 }, locate, 7, signal.id), signal);
});

test("region markers preserve coordinates on reversed axes, signed traces and gaps", async () => {
  const { annotationMarker } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const rect = { top: 0, height: 200 };
  const project = (v, axis) => axis === "x" ? 100 - 10 * v : 100 - v;
  const dataset = { data: { x: [1, 2, 3, 4], y: [1, -30, 20, null] } };
  const anchor = { kind: "region", coordinates: { x: [3, 1] } };
  assert.deepEqual(annotationMarker(anchor, dataset, project, rect), { x: 80, y: 149 });
  anchor.coordinates.x = [3, 3.5];
  assert.deepEqual(annotationMarker(anchor, dataset, project, rect), { x: 67.5, y: 61 });
  anchor.coordinates = { x: [1, 3], y: [20, 40] };
  assert.deepEqual(annotationMarker(anchor, dataset, project, rect), { x: 80, y: 70 });
  anchor.coordinates = { x: [4, 5] };
  assert.deepEqual(annotationMarker(anchor, dataset, project, rect), { x: 55, y: 9 });
  anchor.kind = "point"; anchor.coordinates.x = [4];
  assert.deepEqual(annotationMarker(anchor, dataset, project, rect), { x: 60, y: 9 });
});
test("signal scaling retains the log lower bound and scales signed traces about zero", async () => {
  const { scaleSignalWindow } = await import(
    "../plugins/specdeck-dev/web/geometry.mjs"
  );
  assert.deepEqual(scaleSignalWindow([2, 6], 2, "log"), [2, 4]);
  assert.deepEqual(scaleSignalWindow([-2, 2], 2, "log"), [-2, 0]);
  assert.deepEqual(scaleSignalWindow([-4, 8], 2), [-2, 4]);
  assert.deepEqual(
    scaleSignalWindow(scaleSignalWindow([2, 6], 2, "log"), 0.5, "log"),
    [2, 6],
  );
});


test("pencil and click target the same finite sample under reversed, log and returning axes", () => {
  const data = { x: [1, 10, 100, 10, 1], y: [1, 2, null, 8, 4] };
  for (const direction of ["ascending", "descending"]) {
    const project = (value, axis) => 500 * axisFraction(value,
      axis === "x" ? [0, 2] : [0, 10], axis,
      { scale: axis === "x" ? "log" : "linear", direction });
    const p = { x: project(10, "x"), y: project(8, "y") };
    assert.deepEqual(nearestTracePoint(data, p, project), { x: [10], y: [8] });
    // A returning sweep has the same x on two branches; y determines the branch.
    p.y = project(2, "y");
    assert.deepEqual(nearestTracePoint(data, p, project), { x: [10], y: [2] });
    assert.equal(nearestTracePoint({ x: [1], y: [null] }, p, project), null);
  }
});


test("x-only pencil selection follows position rather than jumping to a taller signal", () => {
  const data = { x: [1, 2, 3], y: [100, 0, 100] };
  const project = v => v;
  assert.deepEqual(nearestTracePoint(data, { x: 2, y: 100 }, project, ["x"]), { x: [2], y: [0] });
  assert.deepEqual(nearestTracePoint(data, { x: 2, y: 100 }, project, ["x", "y"]), { x: [1], y: [100] });
});


test("hidden array filenames remain usable while symlink escapes are rejected", async t => {
  const f = await fixture(t), bytes = Buffer.alloc(40);
  [0, 1, 2, 1, 0].forEach((v, i) => bytes.writeDoubleLE(v, i * 8));
  await fs.writeFile(path.join(f.dir, "..signal.f64"), bytes);
  f.doc.datasets[0].data.x = { file: "..signal.f64", dtype: "float64-le", length: 5 };
  await fs.writeFile(f.filename, JSON.stringify(f.doc));
  assert.deepEqual((await loadPackage(f.filename)).datasets.get("trace").data.x, [0, 1, 2, 1, 0]);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-outside-"));
  t.after(() => fs.rm(outside, { recursive: true, force: true }));
  await fs.writeFile(path.join(outside, "signal.f64"), bytes);
  await fs.symlink(path.join(outside, "signal.f64"), path.join(f.dir, "escape.f64"));
  f.doc.datasets[0].data.x.file = "escape.f64";
  await fs.writeFile(f.filename, JSON.stringify(f.doc));
  await assert.rejects(loadPackage(f.filename), /inside package/);
});

test("malformed package and view objects produce actionable validation errors", async t => {
  const f = await fixture(t);
  for (const doc of [null, [], "report"]) {
    await fs.writeFile(f.filename, JSON.stringify(doc));
    await assert.rejects(loadPackage(f.filename), /Package must be a JSON object/);
  }
  for (const settings of [null, [], "descending"]) {
    const doc = template(); doc.views[0].x = settings;
    await fs.writeFile(f.filename, JSON.stringify(doc));
    await assert.rejects(loadPackage(f.filename), /x settings must be an object/);
  }
  const doc = template(); doc.views[0].series = [null];
  await fs.writeFile(f.filename, JSON.stringify(doc));
  await assert.rejects(loadPackage(f.filename), /series entries must be objects/);
});

test("repeated clicks reach coincident point, region and comment diamonds", async () => {
  const { hitAnnotation } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const rows = ["observation", "region", "comment"].map(id => ({
    id, anchor: { kind: id === "region" ? "region" : "point" },
  }));
  const locate = () => ({ x: 50, y: 50 }), pointer = { x: 50, y: 50 };
  assert.equal(hitAnnotation(rows, pointer, locate).id, "observation");
  assert.equal(hitAnnotation(rows, pointer, locate, 7, "observation").id, "region");
  assert.equal(hitAnnotation(rows, pointer, locate, 7, "region").id, "comment");
  assert.equal(hitAnnotation(rows, pointer, locate, 7, "comment").id, "observation");
  assert.equal(hitAnnotation(rows, { x: 80, y: 80 }, locate), undefined);
});

test("URL dot-segment IDs are rejected while ordinary dotted IDs remain valid", async (t) => {
  for (const id of [".", "..", "sample.v1"]) {
    const doc = template();
    doc.datasets[0].id = id;
    doc.views[0].series[0].dataset_id = id;
    const f = await fixture(t, doc);
    if (id === "sample.v1") assert.ok((await loadPackage(f.filename)).datasets.has(id));
    else await assert.rejects(loadPackage(f.filename), /id/i);
  }
  const { loadMolecules } = await import("../plugins/specdeck-dev/src/molecules.mjs");
  for (const id of [".", ".."]) {
    await assert.rejects(loadMolecules({ [id]: { smiles: "CCO" } }), /Invalid molecule ID/);
  }
});

 test("marker placement is presentation-only and hit testing follows it", async (t) => {
  const { annotationMarker, hitAnnotation } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const project = (v, axis) => axis === "x" ? v * 10 : 100 - v;
  const rect = { top: 0, height: 200 }, data = { data: { x: [1, 2, 3], y: [-30, 20, 0] } };
  const anchor = { kind: "region", coordinates: { x: [1, 3] } };
  assert.deepEqual(annotationMarker(anchor, data, project, rect, "above"), { x: 20, y: 61 });
  assert.deepEqual(annotationMarker(anchor, data, project, rect, "below"), { x: 20, y: 149 });
  assert.deepEqual(annotationMarker(anchor, data, project, rect, "at"), { x: 20, y: 130 });
  const point = { kind: "point", coordinates: { x: [2], y: [20] } };
  assert.deepEqual(annotationMarker(point, data, project, rect), { x: 20, y: 80 });
  assert.deepEqual(annotationMarker(point, data, project, rect, "below"), { x: 20, y: 99 });
  const row = { id: "a", anchor, marker: { placement: "above" } };
  const locate = (a, m) => annotationMarker(a, data, project, rect, m?.placement);
  assert.equal(hitAnnotation([row], { x: 20, y: 61 }, locate)?.id, "a");
  assert.equal(hitAnnotation([row], { x: 20, y: 149 }, locate), undefined);
  const doc = template();
  doc.annotations = [{ id: "a", title: "Test observation", text: "Region", anchor: { ...anchor, dataset_id: "trace", coordinates: { x: [0, 2] } }, marker: row.marker }];
  const f = await fixture(t, doc);
  const loaded = await loadPackage(f.filename);
  assert.deepEqual(loaded.doc.annotations[0].marker, row.marker);
  assert.deepEqual(loaded.doc.annotations[0].anchor, doc.annotations[0].anchor);
  for (const invalid of [null, [], { placement: "sideways" }, { x: 10 }]) {
    doc.annotations[0].marker = invalid;
    await fs.writeFile(f.filename, JSON.stringify(doc));
    await assert.rejects(loadPackage(f.filename), /marker placement/);
  }
});

test("explicit diamond sides handle positive-baseline troughs independently of axis direction", async () => {
  const { annotationMarker } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const data = { data: { x: [1, 2, 3], y: [95, 40, 90] } };
  const rect = { top: 0, height: 300 };
  const point = { kind: "point", coordinates: { x: [2] } };
  const region = { kind: "region", coordinates: { x: [1, 3] } };
  for (const reverseX of [false, true]) for (const reverseY of [false, true]) {
    const project = (v, axis) => axis === "x" ? (reverseX ? 40 - v * 10 : v * 10) : (reverseY ? v * 2 : 240 - v * 2);
    const projected = data.data.y.map(v => project(v, "y"));
    assert.equal(annotationMarker(point, data, project, rect, "below").y, project(40, "y") + 19);
    assert.equal(annotationMarker(point, data, project, rect, "above").y, project(40, "y") - 19);
    assert.equal(annotationMarker(region, data, project, rect, "below").y, Math.max(...projected) + 19);
    assert.equal(annotationMarker(region, data, project, rect, "above").y, Math.min(...projected) - 19);
  }
});

 test("tooltips stay inside the plot without covering the hovered diamond", async () => {
  const { tooltipLayout } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  for (const bounds of [{ left: 18, top: 40, width: 460, height: 500 }, { left: 18, top: 40, width: 900, height: 600 }]) {
    for (const rx of [.02, .25, .5, .75, .98]) for (const ry of [.02, .5, .98]) {
      const point = { x: bounds.left + bounds.width * rx, y: bounds.top + bounds.height * ry };
      const size = { width: 270, height: 800 };
      const layout = tooltipLayout(point, size, bounds);
      const width = Math.min(size.width, layout.maxWidth), height = Math.min(size.height, layout.maxHeight);
      assert.ok(layout.left >= bounds.left && layout.left + width <= bounds.left + bounds.width);
      assert.ok(layout.top >= bounds.top && layout.top + height <= bounds.top + bounds.height);
      const coversMarker = layout.left < point.x + 7 && layout.left + width > point.x - 7 &&
        layout.top < point.y + 7 && layout.top + height > point.y - 7;
      assert.equal(coversMarker, false, JSON.stringify({ point, layout }));
    }
  }
});

test("hover reuses rendered marker geometry; a new frame refreshes zoom and data", async () => {
  const { createAnnotationMarkerLayout } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const dataset = { id: "d", data: { x: [0, 1, 2], y: [0, 10, -20] } };
  const anchor = { dataset_id: "d", kind: "region", coordinates: { x: [0, 2] } };
  const rect = { top: 0, height: 200 }; let calls = 0;
  const project = (value, axis) => { calls++; return axis === "x" ? value * 10 : 100 - value; };
  const layout = createAnnotationMarkerLayout([dataset], project, rect);
  const original = layout(anchor), initialCalls = calls;
  for (let i = 0; i < 1000; i++) assert.equal(layout(anchor), original);
  assert.equal(calls, initialCalls, "hover must not project or scan arrays again");
  assert.notDeepEqual(layout(anchor, { placement: "above" }), original);
  dataset.data.y = [0, 50, 0];
  const nextFrame = createAnnotationMarkerLayout([dataset], project, rect);
  assert.notDeepEqual(nextFrame(anchor), original);
  const zoomed = createAnnotationMarkerLayout([dataset], (v, a) => 2 * project(v, a), rect);
  assert.notDeepEqual(zoomed(anchor), nextFrame(anchor));
});


test("indexed pencil selection preserves exact samples for signed, descending, returning and log traces", async () => {
  const { createTracePointIndex, createPlotProjection } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  for (const direction of ["ascending", "descending"]) for (const scale of ["linear", "log"]) {
    const projection = createPlotProjection({ left: 18, top: 0, width: 800, height: 500 },
      { x: [0, scale === "log" ? 2 : 100], y: [-100, 100] }, { x: { direction, scale }, y: {} });
    for (const x of [Array.from({length: 200}, (_,i) => 1 + i/2),
      Array.from({length: 200}, (_,i) => 100 - i/2),
      Array.from({length: 200}, (_,i) => 1 + (i*37)%99)]) {
      const data = { x, y: x.map((_, i) => i % 17 === 0 ? null : Math.sin(i)*90) };
      const before = structuredClone(data), index = createTracePointIndex(data, projection.project);
      for (const axes of [["x"], ["x", "y"]]) for (let i=0; i<80; i++) {
        const pointer = { x: (i*79)%1000-50, y: (i*31)%600-50 };
        assert.deepEqual(index(pointer, axes), nearestTracePoint(data, pointer, projection.project, axes));
      }
      assert.deepEqual(data, before);
    }
  }
  const identity = v => v;
  const ties = { x: [1,1,3,3], y: [2,-2,2,-2] };
  const index = createTracePointIndex(ties, identity);
  assert.deepEqual(index({x:2,y:0}), {x:[1],y:[2]});
  assert.equal(createTracePointIndex({x:[1],y:[null]},identity)({x:0,y:0}), null);
});

test("large trace pencil queries do not reproject the source arrays", async () => {
  const { createTracePointIndex } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const data = {x:Array.from({length:131072},(_,i)=>i), y:Array.from({length:131072},(_,i)=>Math.sin(i))};
  let calls=0;
  const index=createTracePointIndex(data,v=>{calls++;return v;});
  const prepared=calls;
  for(let i=0;i<1000;i++) assert.equal(index({x:i+.1,y:0},["x"]).x[0],i);
  assert.equal(calls,prepared);
});

test("plot projection snapshots geometry and roundtrips both directions and log scales", async () => {
  const { createPlotProjection } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  for(const direction of ["ascending","descending"]) for(const scale of ["linear","log"]) {
    const r={left:18,top:5,width:800,height:400}, w={x:[0,3],y:[0,3]}, settings={x:{direction,scale},y:{direction,scale}};
    const p=createPlotProjection(r,w,settings);
    for(const axis of ["x","y"]) for(const value of [.1,1,2]) assert.ok(Math.abs(p.unproject(p.project(value,axis),axis)-value)<1e-12);
    const initial=p.project(1,"x");
    r.width=1;w.x[1]=100;settings.x.direction=direction==="ascending"?"descending":"ascending";
    assert.equal(p.project(1,"x"),initial);
  }
});

test("integral hit index agrees with all-segment distance without changing the curve", async () => {
  const { createIntegralHitTest, integralDistance } = await import("../plugins/specdeck-dev/web/integration.mjs");
  for(const points of [[],[{x:0,y:0}],Array.from({length:300},(_,i)=>({x:i,y:20*Math.sin(i/20)})),
    Array.from({length:300},(_,i)=>({x:(i*71)%300,y:(i*43)%100})),Array.from({length:40},()=>({x:0,y:0}))]) {
    const before=structuredClone(points), hit=createIntegralHitTest(points);
    for(let i=0;i<100;i++) for(const tolerance of [0,8,1000]) {
      const p={x:(i*31)%350-20,y:(i*23)%150-30}, exact=integralDistance(points,p);
      assert.equal(hit(p,tolerance),exact<=tolerance?exact:Infinity);
    }
    assert.deepEqual(points,before);
  }
});


test("warning markers retain SpecDeck1 colour and dimensions without changing evidence", async t => {
  const { annotationAppearance } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  assert.deepEqual(annotationAppearance(), {color:"#72777b",radius:5.5,opacity:1});
  assert.deepEqual(annotationAppearance("non-analyte"), {color:"#dc2626",radius:5.5,opacity:1});
  assert.deepEqual(annotationAppearance("non-analyte",true), {color:"#dc2626",radius:7,opacity:1});
  const doc=template();
  const anchor={dataset_id:"trace",kind:"point",coordinates:{x:[1]}};
  doc.annotations=[{id:"warning",title: "Test observation", text:"Solvent contribution",anchor,classification:"non-analyte",marker:{placement:"below"}}];
  const f=await fixture(t,doc), pkg=await loadPackage(f.filename);
  assert.deepEqual(pkg.doc.annotations[0].anchor,anchor);
  assert.deepEqual(pkg.doc.annotations[0].marker,doc.annotations[0].marker);
  doc.annotations[0].classification="invented";
  await fs.writeFile(f.filename,JSON.stringify(doc));
  await assert.rejects(loadPackage(f.filename),/classification/);
});

test("red warning diamonds reproduce the opaque SpecDeck1 core and inset white slash", async () => {
  const { drawDiamondMarker } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  for (const warning of [false,true]) for (const selected of [false,true]) {
    const calls=[],ctx={};
    for(const name of ["save","restore","translate","beginPath","moveTo","lineTo","closePath","fill","rotate","fillRect"])
      ctx[name]=(...args)=>calls.push({name,args,color:ctx.fillStyle,alpha:ctx.globalAlpha});
    drawDiamondMarker(ctx,{x:100,y:200},warning?"non-analyte":"analyte",selected);
    const fill=calls.find(c=>c.name==="fill");
    assert.equal(fill.alpha,1); assert.equal(fill.color,warning?"#dc2626":"#0f766e");
    const slash=calls.find(c=>c.name==="fillRect"),r=selected?7:5.5;
    if(warning) {
      assert.equal(slash.color,"#ffffff"); assert.equal(slash.alpha,1);
      assert.deepEqual(slash.args,[-.44*r,-.11*r,.88*r,.22*r]);
      assert.deepEqual(calls.find(c=>c.name==="rotate").args,[-Math.PI/4]);
    } else assert.equal(slash,undefined);
    assert.equal(calls.at(-1).name,"restore");
  }
});


test("selected annotations use source regions, reversed axes and localized 2D targets", async () => {
  const {annotationSelectionShape, drawAnnotationSelection} = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const project=(v,a)=>a==="x"?100-v*10:v*20, rect={left:0,top:3,width:100,height:200};
  const anchor={kind:"region",coordinates:{x:[2,5],y:[3,1]}};
  assert.deepEqual(annotationSelectionShape(anchor,false,project,rect),{kind:"rect",left:50,top:3,width:30,height:200});
  assert.deepEqual(annotationSelectionShape(anchor,true,project,rect),{kind:"rect",left:50,top:20,width:30,height:40});
  const point={kind:"point",coordinates:{x:[2],y:[3]}};
  const band=annotationSelectionShape(point,false,project,rect);
  assert.equal(band.height,200); assert.equal(band.width,10.8);
  assert.deepEqual(annotationSelectionShape(point,true,project,rect),{kind:"halo",x:80,y:60});
  assert.equal(annotationSelectionShape(point,false,()=>NaN,rect),null);
  const calls=[],ctx={};
  for(const name of ["save","restore","translate","beginPath","moveTo","lineTo","closePath","fill","fillRect"])
    ctx[name]=(...args)=>calls.push({name,args,alpha:ctx.globalAlpha,color:ctx.fillStyle});
  drawAnnotationSelection(ctx,band,"#dc2626");
  assert.equal(calls.find(c=>c.name==="fillRect").color,"#dc2626");
  assert.equal(calls.find(c=>c.name==="fillRect").alpha,.2256);
  drawAnnotationSelection(ctx,annotationSelectionShape(point,true,project,rect),"#0f766e");
  assert.deepEqual(calls.find(c=>c.name==="fill").args,["evenodd"]);
  assert.deepEqual(anchor.coordinates,{x:[2,5],y:[3,1]});
});

test('trace resize cache reuses source samples but invalidates on zoom and dataset replacement', async () => {
  const {createTraceRenderCache} = await import('../plugins/specdeck-dev/web/geometry.mjs');
  let reads = 0;
  const values = [0, -4, 6, 2, null];
  const data = {x:[0, 1, 2, 1, 0], get y() {reads++; return values;}};
  const render = createTraceRenderCache();
  const first = render(data, 0, 2, 6000), initialReads = reads;
  assert.strictEqual(render(data, 0, 2, 6000), first);
  assert.equal(reads, initialReads);
  assert.deepEqual(render(data, 0, 2, 8000), first);
  assert.equal(reads, initialReads); // A different pixel budget reuses the selected source window.
  render(data, 1.5, 2, 6000);
  assert.ok(reads > initialReads);
  const replacement = {x:data.x, y:[0, -8, 12, 4, null]};
  assert.notDeepEqual(render(replacement, 0, 2, 6000), first);
});

test('resized marker layouts reuse source selection and match direct geometry for signed and log axes', async () => {
  const {createAnnotationSampleCache,createAnnotationMarkerLayout,annotationMarker,createPlotProjection} =
    await import('../plugins/specdeck-dev/web/geometry.mjs');
  for (const scale of ['linear','log']) for (const direction of ['ascending','descending']) {
    let reads=0;
    const values=[-7,null,3,12,2];
    const dataset={id:'a',kind:'trace',data:{x:[5,4,3,2,1],get y(){reads++;return values;}}};
    const anchor={dataset_id:'a',kind:'region',coordinates:{x:[1,5]}};
    const window={x:[1,5],y:scale==='log'?[0,2]:[-10,15]}, settings={x:{direction:'descending'},y:{direction,scale}};
    const small={left:18,top:0,width:420,height:400},wide={...small,width:960,height:720};
    const p1=createPlotProjection(small,window,settings).project,p2=createPlotProjection(wide,window,settings).project;
    const samples=createAnnotationSampleCache([dataset],p1);
    for (const placement of ['auto','above','below','at']) {
      createAnnotationMarkerLayout([dataset],p1,small,samples)(anchor,{placement});
      const before=reads;
      const actual=createAnnotationMarkerLayout([dataset],p2,wide,samples)(anchor,{placement});
      assert.equal(reads,before);
      assert.deepEqual(actual,annotationMarker(anchor,dataset,p2,wide,placement));
    }
  }
});

test('vertical wheel scales 1D line and stick views, preserving all other navigation', async () => {
 const {wheelSignalFactor,scaleSignalWindow}=await import('../plugins/specdeck-dev/web/geometry.mjs');
 const increase={deltaY:40,deltaX:0,deltaMode:0};
 for(const kind of ['line','sticks']) {
  const view={kind};
  const gain=wheelSignalFactor(view,increase,500);
  assert.ok(gain>1);
  const decrease=wheelSignalFactor(view,{...increase,deltaY:-40},500);
  assert.ok(Math.abs(gain*decrease-1)<1e-12);
  // NMR/DEPT/EPR signed traces, positive MS/absorbance, and transmittance windows.
  for(const bounds of [[-4,8],[0,100],[70,105]]) {
   const enlarged=scaleSignalWindow(bounds,gain);
   assert.ok(enlarged[1]-enlarged[0]<bounds[1]-bounds[0]);
   const restored=scaleSignalWindow(enlarged,decrease);
   bounds.forEach((v,i)=>assert.ok(Math.abs(restored[i]-v)<1e-10));
  }
  // Dominant direction chooses either horizontal pan or vertical scaling.
  for(const deltaX of [-80,-40,40,80]) {
   assert.equal(wheelSignalFactor(view,{...increase,deltaX},500),null);
  }
  assert.equal(wheelSignalFactor(view,{...increase,deltaX:10},500),gain);
  assert.equal(wheelSignalFactor(view,{...increase,deltaY:0},500),null);
  assert.equal(wheelSignalFactor(view,{...increase,ctrlKey:true},500),null);
  assert.equal(wheelSignalFactor(view,{...increase,metaKey:true},500),null);
  assert.equal(wheelSignalFactor({...view,navigation:'xy'},increase,500),null);
  assert.equal(wheelSignalFactor({...view,x:{direction:'descending'}},increase,500),gain);
 }
 for(const kind of ['contour','heatmap','molecule'])
  assert.equal(wheelSignalFactor({kind,navigation:'x'},increase,500),null);
 assert.equal(wheelSignalFactor({kind:'line'},{...increase,deltaY:-1,deltaMode:1},500),
              wheelSignalFactor({kind:'line'},{...increase,deltaY:-16},500));
 assert.equal(wheelSignalFactor({kind:'line'},{...increase,deltaY:-1,deltaMode:2},500),Math.exp(-0.2));
 assert.equal(wheelSignalFactor({kind:'line'},{...increase,deltaY:NaN},500),null);
 const gain=wheelSignalFactor({kind:'sticks'},increase,500);
 assert.equal(scaleSignalWindow([2,6],gain,'log')[0],2);
});


test("unclassified diamonds have a white dot; explicit analytes and human comments do not", async () => {
  const {drawDiamondMarker, annotationAppearance} = await import("../plugins/specdeck-dev/web/geometry.mjs");
  for (const classification of [undefined, "unclassified", "analyte", "non-analyte"]) for (const selected of [false,true]) {
    const calls=[],ctx={};
    for(const name of ["save","restore","translate","beginPath","moveTo","lineTo","closePath","fill","rotate","fillRect","arc"])
      ctx[name]=(...args)=>calls.push({name,args,color:ctx.fillStyle});
    drawDiamondMarker(ctx,{x:1,y:2},classification,selected);
    const dot=calls.find(c=>c.name==="arc"), slash=calls.find(c=>c.name==="fillRect");
    assert.equal(!!dot,classification===undefined||classification==="unclassified");
    assert.equal(!!slash,classification==="non-analyte");
    if(dot) {assert.equal(dot.args[2],(selected?7:5.5)*.31);assert.equal(calls.filter(c=>c.name==="fill").at(-1).color,"#ffffff");}
    assert.equal(calls.find(c=>c.name==="fill").color,annotationAppearance(classification).color);
    calls.length=0;
    drawDiamondMarker(ctx,{x:1,y:2},undefined,selected,"#a16207");
    assert.equal(calls.some(c=>c.name==="arc"||c.name==="fillRect"),false);
    assert.equal(calls.find(c=>c.name==="fill").color,"#a16207");
  }
});

test('2D selection ticks preserve diamond classifications and leave a clear fixed-size gap', async () => {
  const {drawDiamondMarker, drawMarkerSelectionTicks, annotationAppearance} = await import('../plugins/specdeck-dev/web/geometry.mjs');
  for (const classification of ['analyte', 'non-analyte', 'unclassified']) {
    const calls=[],ctx={};
    for (const name of ['save','restore','translate','beginPath','moveTo','lineTo','closePath','fill','rotate','fillRect','arc','setLineDash','stroke'])
      ctx[name]=(...args)=>calls.push({name,args,color:name==='stroke'?ctx.strokeStyle:ctx.fillStyle,width:ctx.lineWidth});
    drawDiamondMarker(ctx,{x:100,y:200},classification,true);
    assert.equal(calls.find(c=>c.name==='fill').color,annotationAppearance(classification).color);
    calls.length=0;
    drawMarkerSelectionTicks(ctx,{x:100,y:200});
    assert.deepEqual(calls.filter(c=>c.name==='moveTo').map(c=>c.args),[[-12,0],[8,0],[0,-12],[0,8]]);
    assert.deepEqual(calls.filter(c=>c.name==='lineTo').map(c=>c.args),[[-8,0],[12,0],[0,-8],[0,12]]);
    assert.deepEqual(calls.filter(c=>c.name==='stroke').map(c=>[c.color,c.width]),[['#45413c',1.5]]);
    assert.equal(calls.at(-1).name,'restore');
    calls.length=0;
    drawMarkerSelectionTicks(ctx,{x:NaN,y:200});
    assert.equal(calls.length,0);
  }
});
