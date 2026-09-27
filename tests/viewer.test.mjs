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
      text: "bad",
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
  const comment = r.data;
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

test("point selection wins overlapping regions and chooses the closest diamond", async () => {
  const { hitAnnotation } = await import(
    "../plugins/specdeck-dev/web/geometry.mjs"
  );
  const box = (left, top, width = 0, height = 0) => ({
    left,
    top,
    width,
    height,
  });
  const region = {
    id: "region",
    anchor: { kind: "region", box: box(0, 0, 100, 100) },
  };
  const broad = {
    id: "broad",
    anchor: { kind: "region", box: box(0, 0, 200, 200) },
  };
  const a = { id: "a", anchor: { kind: "point", box: box(50, 50) } };
  const b = { id: "b", anchor: { kind: "point", box: box(55, 50) } };
  const locate = (anchor) => anchor.box;
  assert.equal(
    hitAnnotation([broad, region, a, b], { x: 54, y: 50 }, locate).id,
    "b",
  );
  assert.equal(
    hitAnnotation([broad, region, a, b], { x: 80, y: 80 }, locate).id,
    "region",
  );
  assert.equal(
    hitAnnotation([region, a, b], { x: 200, y: 200 }, locate),
    undefined,
  );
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

test("repeated clicks reach coincident observations and comments while points retain priority", async () => {
  const { hitAnnotation } = await import("../plugins/specdeck-dev/web/geometry.mjs");
  const observation = { id: "observation", anchor: { kind: "point" } };
  const comment = { id: "comment", anchor: { kind: "point" } };
  const region = { id: "region", anchor: { kind: "region" } };
  const locate = anchor => anchor.kind === "point"
    ? { left: 50, top: 50, width: 0, height: 0 }
    : { left: 20, top: 20, width: 60, height: 60 };
  const rows = [region, observation, comment], pointer = { x: 50, y: 50 };
  assert.equal(hitAnnotation(rows, pointer, locate).id, "observation");
  assert.equal(hitAnnotation(rows, pointer, locate, 7, "observation").id, "comment");
  assert.equal(hitAnnotation(rows, pointer, locate, 7, "comment").id, "observation");
  assert.equal(hitAnnotation(rows, pointer, locate, 7, "absent").id, "observation");
  assert.equal(hitAnnotation(rows, { x: 80, y: 80 }, locate, 7, "comment").id, "region");
  assert.equal(hitAnnotation(rows, { x: 200, y: 200 }, locate, 7, "comment"), undefined);
  const other = { id: "other-region", anchor: { kind: "region" } };
  assert.equal(hitAnnotation([region, other], pointer, locate, 7, "region").id, "other-region");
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
