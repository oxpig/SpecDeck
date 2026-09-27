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
