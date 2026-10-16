import test from "node:test";
import assert from "node:assert/strict";
import { errorDetails } from "../plugins/specdeck-dev/src/errors.mjs";
import { loadDocument } from "../plugins/specdeck-dev/src/package.mjs";
import { inspectReport } from "../plugins/specdeck-dev/src/report-operations.mjs";

test("errors distinguish host socket permission from filesystem access and preserve unknown causes", () => {
  const denied = errorDetails(Object.assign(new Error("listen denied"), {code: "EPERM", syscall: "listen"}));
  assert.match(denied.recovery, /localhost.*permission/);
  assert.doesNotMatch(denied.recovery, /writable/);
  const readonly = errorDetails(Object.assign(new Error("read-only"), {code:"EROFS", path:"/inputs/state"}));
  assert.equal(readonly.path, "/inputs/state");
  assert.match(readonly.recovery, /writable/);
  const unknown = errorDetails(new Error("Unexpected reader failure"));
  assert.deepEqual(unknown, {error:"Unexpected reader failure", code:"operation_failed"});
});

test("inspection describes external grids without arrays or duplicate shape fields", async () => {
  const report = await loadDocument({
    format:"specdeck-viewer-v1", id:"grid", title:"External grid",
    datasets:[{id:"data",kind:"grid",source_ids:[],axes:{x:{label:"F2",unit:"ppm",quantity:"nmr_chemical_shift"},y:{label:"F1",unit:"ppm",quantity:"nmr_chemical_shift"},z:{label:"Signal",unit:null}},data:{x:[8,4,0],y:[10,0],z:[0,-5,1,2,3,9]}}],
    views:[{id:"view",label:"Selected axes",kind:"contour",series:[{dataset_id:"data"}],y:{direction:"ascending"}}]
  });
  const result=inspectReport(report),d=result.datasets[0];
  assert.deepEqual(d.lengths,{x:3,y:2,z:6});
  assert.deepEqual(d.bounds,{x:[0,8],y:[0,10],z:[-5,9]});
  assert.equal(d.axes.x.unit,"ppm");
  assert.equal(result.views[0].x.direction,"descending");
  assert.equal(result.views[0].y.direction,"ascending");
  assert.equal(d.data,undefined);
  assert.equal(d.shape,undefined);
});

test("selective inspection pages tab catalogues and filters integral metadata by annotation ID", async () => {
  const { inspectPage } = await import("../plugins/specdeck-dev/src/report-operations.mjs");
  const report = await loadDocument({
    format: "specdeck-viewer-v1", id: "integral-inspection", title: "Metadata",
    sources: [{ id: "source", description: "Fixture provenance" }],
    datasets: [{ id: "trace", kind: "trace", source_ids: ["source"], axes: { x: { label: "X", unit: null }, y: { label: "Y", unit: null } }, data: { x: [1, 2, 3], y: [0, 2, 0] } }],
    views: Array.from({ length: 25 }, (_, i) => ({ id: "view-" + i, label: "View " + i, kind: "line", series: [{ dataset_id: "trace" }] })),
    annotations: [{ id: "area", title: "Test observation", text: "Integrated region", anchor: { kind: "region", dataset_id: "trace", coordinates: { x: [1, 3] } }, integral: { baseline: { kind: "none" } } }],
  });
  const overview = inspectPage(report, {}, 2);
  assert.equal(overview.records.length, 20);
  assert.equal(overview.total, 25);
  assert.equal(overview.counts.comments, undefined);
  assert.equal(overview.counts.integrals, 1);
  const rest = inspectPage(report, { offset: overview.next_offset, expected_revision: overview.revision });
  assert.equal(rest.records.length, 5);
  assert.equal(rest.next_offset, null);
  assert.deepEqual(inspectPage(report, { section: "sources", ids: ["source"] }).records, report.doc.sources);
  const integral = inspectPage(report, { section: "integrals", ids: ["area"] }).records[0];
  assert.equal(integral.id, "area");
  assert.equal(integral.area, 2);
  assert.equal(integral.x, undefined);
  assert.equal(integral.cumulative, undefined);
  assert.equal(inspectPage(report, { offset: 100 }).next_offset, null);
});
