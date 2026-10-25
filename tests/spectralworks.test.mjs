import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { prepareSpectra } from "../plugins/specdeck/src/preparation.mjs";
import { loadPackage } from "../plugins/specdeck/src/package.mjs";

const execute = promisify(execFile);
const science = "plugins/specdeck/scripts/science.mjs";
async function fixtures(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-swx-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await execute(process.execPath, [science, "python", "tests/fixtures/spectralworks.py", dir]);
  return dir;
}
function input(dir, file) {
  return {
    format: file.endsWith(".swrx") ? "spectralworks-swrx" : "spectralworks-swx",
    path: path.join(dir, file),
  };
}
async function diagnostics(result) {
  return JSON.parse(await fs.readFile(result.diagnostics_path));
}

test("one input yields multiple datasets with preserved scans and editable view suggestions", async (t) => {
  const dir = await fixtures(t);
  const r = await prepareSpectra({
    sources: ["small.swx", "longer.swx", "processed.swrx"].map((n) => input(dir, n)),
    output_dir: dir,
  });
  assert.equal(r.status, "ready", JSON.stringify(r));
  assert.deepEqual(r.results.map((v) => v.summary.scan_count), [3, 4, undefined]);
  assert.deepEqual(r.results.map((v) => v.dataset_count), [7, 8, 3]);
  const loaded = await loadPackage(r.package_path);
  const scan = [...loaded.datasets.values()].find((v) => v.id.endsWith("-scan-2"));
  assert.deepEqual(scan.data.x, [99, 102, 103]);
  assert.deepEqual(scan.data.y, [1, 3, 7]);
  assert.equal(scan.details.retention_time_min, .25);
  assert.equal(scan.details.channel_index, 0);
  assert.equal(r.results[0].summary.tic_consistent, true);
  const audit = await diagnostics(r.results[2]);
  assert.equal(audit.validation.compared_to_acquired_scans, false);
  assert.equal(audit.validation.processing_fields_interpreted, false);

  // Select a scan omitted from default views, with a different presentation.
  const doc = JSON.parse(await fs.readFile(r.package_path));
  const first = doc.datasets.find((v) => v.id.endsWith("-scan-0"));
  doc.views = [{
    id: "chosen", title: "Agent-selected scan", kind: "line",
    series: [{ dataset_id: first.id }], x: { direction: "descending" },
  }];
  const edited = path.join(path.dirname(r.package_path), "edited.json");
  await fs.writeFile(edited, JSON.stringify(doc));
  assert.equal((await loadPackage(edited)).doc.views[0].title, "Agent-selected scan");
});

test("unknown or corrupt inputs fail explicitly without losing independent successes", async (t) => {
  const dir = await fixtures(t);
  const cases = [
    ["small.swx", "loaded", undefined],
    ["unknown.swx", "unsupported", "unsupported_layout"],
    ["profile.swx", "unsupported", "unsupported_representation"],
    ["truncated.swx", "failed", "invalid_data"],
    ["bad-offset.swx", "unsupported", "unsupported_layout"],
    ["unknown.swrx", "unsupported", "unsupported_layout"],
    ["wrong-vendor.swrx", "unsupported", "unsupported_layout"],
    ["trailing-block.swx", "failed", "invalid_data"],
    ["nonfinite.swx", "failed", "invalid_data"],
    ["inexact.swrx", "unsupported", "unsupported_encoding"],
  ];
  const r = await prepareSpectra({
    sources: cases.map(([name]) => input(dir, name)), output_dir: dir,
  });
  assert.equal(r.status, "partial", JSON.stringify(r));
  for (const [index, [name, status, code]] of cases.entries()) {
    assert.equal(r.results[index].status, status, name);
    assert.equal(r.results[index].code, code, name);
  }
  assert.equal((await loadPackage(r.package_path)).doc.sources.length, 1);
});

test("disagreement, empty scans and unknown auxiliary units are explicit without altering numbers", async (t) => {
  const dir = await fixtures(t);
  const r = await prepareSpectra({
    sources: ["mismatch.swx", "empty.swx", "auxiliary.swx"].map((n) => input(dir, n)),
    output_dir: dir,
  });
  assert.equal(r.status, "ready", JSON.stringify(r));
  assert.equal(r.results[0].summary.tic_consistent, false);
  assert.ok(r.results[0].warnings.some((v) => v.includes("tic_consistent")));
  assert.deepEqual((await diagnostics(r.results[1])).validation.empty_scan_indices, [3]);
  const loaded = await loadPackage(r.package_path);
  const storedTIC = [...loaded.datasets.values()].find((v) => v.id.includes("-1-channel-0-tic"));
  assert.deepEqual(storedTIC.data.y, [8, 12]); // Deliberately differs from scan sums 7 and 11.
  const auxiliary = [...loaded.datasets.values()].find((v) => v.id.endsWith("-auxiliary-9"));
  assert.equal(auxiliary.axes.x.unit, null);
  assert.deepEqual(auxiliary.data.x, [0, .5, 1]);
  assert.deepEqual(auxiliary.data.y, [2, -3, 4]);
  assert.ok(r.results[2].warnings.some((v) => v.includes("units are unknown")));
});

test("source provenance describes the bytes decoded even if the source path changes", async (t) => {
  const dir = await fixtures(t);
  await execute(process.execPath, [science, "python", "tests/spectralworks-provenance.py", dir]);
});
