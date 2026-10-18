import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prepareSpectra } from "../plugins/specdeck-dev/src/preparation.mjs";
import { loadPackage, loadDocument } from "../plugins/specdeck-dev/src/package.mjs";
import { inspectPage } from "../plugins/specdeck-dev/src/report-operations.mjs";
import { brukerFixture } from "./fixtures/bruker.mjs";

test("native preparation preserves calibrated coordinates, blocked layout, signs and both encodings", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-preparation-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const a = await brukerFixture(path.join(dir, "int"));
  const b = await brukerFixture(path.join(dir, "float"), {
    grid: true,
    big: true,
    floating: true,
  });
  const r = await prepareSpectra({
    sources: [
      { format: "bruker-pdata", path: a, label: "Signed trace" },
      { format: "bruker-pdata", path: b, label: "2D" },
    ],
    output_dir: dir,
  });
  assert.equal(r.status, "ready", JSON.stringify(r));
  const loaded = await loadPackage(r.package_path);
  assert.deepEqual([...loaded.datasets.values()][0].data.x, [10, 9, 8, 7]);
  assert.deepEqual([...loaded.datasets.values()][0].data.y, [2, -4, 6, 8]);
  assert.deepEqual([...loaded.datasets.values()][1].data.y, [20, 18, 16, 14]);
  assert.deepEqual(
    [...loaded.datasets.values()][1].data.z,
    [2, -4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32],
  );
  assert.equal(loaded.doc.views[0].label, "Signed trace");
  assert.deepEqual(loaded.doc.datasets.map(d => d.label), ["Signed trace", "2D"]);
  // A comparison tab must not rename source experiments in evidence context.
  loaded.doc.views.unshift({id: "comparison", kind: "line", label: "Comparison", series: [{dataset_id: loaded.doc.datasets[0].id}]});
  loaded.doc.entities = [{id: "resonance"}];
  loaded.doc.annotations = [{entities: [{entity_id: "resonance", axis: "x"}], id: "peak", title: "Peak", text: "Source observation", anchor: {dataset_id: loaded.doc.datasets[0].id, kind: "point", coordinates: {x: [9]}}}];
  const reordered = await loadDocument({...loaded.doc, datasets: [...loaded.datasets.values()]}, {base: dir});
  assert.equal(inspectPage(reordered, {section: "annotations", entity_ids: ["resonance"]}).records[0].dataset_label, "Signed trace");
  assert.equal(loaded.doc.sources[1].files.length, 3);
  assert.ok(
    loaded.doc.sources[1].files.every((f) => /^[a-f0-9]{64}$/.test(f.sha256)),
  );
});
test("partial batches expose every failure without corrupting successful documents", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-partial-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const good = await brukerFixture(path.join(dir, "good"));
  const bad = await brukerFixture(path.join(dir, "bad"));
  await fs.unlink(path.join(bad, "procs"));
  const truncated = await brukerFixture(path.join(dir, "truncated"));
  await fs.truncate(path.join(truncated, "1r"), 4);
  const r = await prepareSpectra({
    output_dir: dir,
    sources: [
      { format: "bruker-pdata", path: good },
      { format: "bruker-pdata", path: bad },
      { format: "custom-format", path: good },
      { format: "bruker-pdata", path: truncated },
    ],
  });
  assert.equal(r.status, "partial");
  assert.deepEqual(
    r.results.map((x) => x.status),
    ["loaded", "failed", "unsupported", "unsupported"],
  );
  assert.equal(r.results[1].code, "missing_companion");
  assert.equal(r.results[3].code, "unsupported_layout");
  assert.equal((await loadPackage(r.package_path)).doc.datasets.length, 1);
  const only = await prepareSpectra(
    { output_dir: dir, sources: [{ format: "unknown", path: good }] },
    {
      runtime: () => {
        throw Error("must not provision runtime for unknown format");
      },
    },
  );
  assert.equal(only.package_path, null);
  assert.equal(only.results[0].code, "unsupported_format");
});

test("one unavailable runtime is reported for every selected source without repeated provisioning", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-no-runtime-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let attempts = 0;
  const r = await prepareSpectra(
    {
      output_dir: dir,
      sources: [1, 2].map((n) => ({
        format: "bruker-pdata",
        path: "/abs/" + n,
      })),
    },
    {
      runtime: () => {
        attempts++;
        throw Error("Runtime unavailable offline");
      },
    },
  );
  assert.equal(attempts, 1);
  assert.equal(r.status, "failed");
  assert.ok(r.results.every((v) => v.code === "runtime_unavailable"));
});


test("malformed 2D block dimensions are explicit unsupported layouts, never displayed", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-layout-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const sources = [];
  for (const [i, replacement] of ["", "##$XDIM= 0\n", "##$XDIM= 3\n", "##$XDIM= -2\n", "##$XDIM= 1.5\n"].entries()) {
    const folder = await brukerFixture(path.join(dir, String(i)), { grid: true });
    const file = path.join(folder, "proc2s");
    await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace("##$XDIM= 2\n", replacement));
    sources.push({ format: "bruker-pdata", path: folder });
  }
  const result = await prepareSpectra({ sources, output_dir: dir });
  assert.equal(result.package_path, null);
  assert.ok(result.results.every((r) => r.status === "unsupported" && r.code === "unsupported_layout"), JSON.stringify(result));
});
