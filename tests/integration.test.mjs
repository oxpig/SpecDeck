import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { integrateTrace, measureIntegrals, displayedIntegral, integralDistance } from '../plugins/specdeck/web/integration.mjs';
import { loadPackage, summary } from '../plugins/specdeck/src/package.mjs';
const none={kind:'none'};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-12, `${a} != ${b}`);
test('trapezoids use irregular physical coordinates and interpolated boundaries, independent of storage direction',()=>{
  const x=[0,0.5,2,4], y=x.map(v=>2*v+1);
  const r=integrateTrace(x,y,[0.25,3],none);
  close(r.area,11.6875); // [x^2+x] from .25 to 3
  assert.deepEqual(r,integrateTrace([...x].reverse(),[...y].reverse(),[3,.25],none));
  assert.equal(r.x[0],.25);assert.equal(r.x.at(-1),3);
  assert.equal(r.cumulative.at(-1),r.area);
});
test('explicit baselines preserve signed areas, cancellation and zero signals',()=>{
  const x=[0,1,2,3], y=[2,5,8,11];
  close(integrateTrace(x,y,[.5,2.5],{kind:'linear',y:[3.5,9.5]}).area,0);
  close(integrateTrace(x,[-2,-2,-2,-2],[0,3],none).area,-6);
  close(integrateTrace(x,y,[0,3],{kind:'constant',value:2}).area,13.5);
  close(integrateTrace([0,1,2],[-1,0,1],[0,2],none).area,0);
});
test('incomplete or ambiguous integration inputs fail instead of silently bridging or sorting',()=>{
  assert.throws(()=>integrateTrace([0,1,2],[1,null,1],[0,2],none),/gap/);
  close(integrateTrace([0,1,2,3],[null,1,1,1],[1,3],none).area,2);
  for(const x of [[0,1,1],[0,2,1]]) assert.throws(()=>integrateTrace(x,[1,2,3],[0,1],none),/monotonic/);
  assert.throws(()=>integrateTrace([0,1],[1,1],[-1,1],none),/bounds/);
  assert.throws(()=>integrateTrace([0,1],[1,1],[.5,.5],none),/nonzero/);
  assert.throws(()=>integrateTrace([0,1],[1,1],[0,1],undefined),/baseline/);
});
const trace={id:'t',kind:'trace',source_ids:[],axes:{x:{label:'Time',unit:'s'},y:{label:'Current',unit:'A'}},data:{x:[0,1,2,3],y:[2,2,2,2]}};
const annotation=(id,x)=>({id,title: "Test observation", summary:'Measured region',anchor:{dataset_id:'t',kind:'region',coordinates:{x}},integral:{baseline:none}});
test('normalization derives ratios from raw reference area, never overwrites it or chains normalization',()=>{
 const a=annotation('ref',[0,1]), b=annotation('other',[1,3]);
 const normalization={reference_id:'ref',value:1,unit:'relative',description:'Reference set to one for comparison'};
 a.integral.normalization=normalization;b.integral.normalization=normalization;
 const results=measureIntegrals([a,b],new Map([['t',trace]]));
 assert.equal(results.get('ref').area,2);assert.equal(results.get('other').area,4);
 assert.equal(results.get('ref').normalized_value,1);assert.equal(results.get('other').normalized_value,2);
 assert.equal(results.get('other').area_unit,'A · s');
 b.integral.normalization={...normalization,reference_id:'missing'};
 assert.throws(()=>measureIntegrals([a,b],new Map([['t',trace]])),/reference/);
 const zero={...trace,data:{x:[0,1,2,3],y:[0,0,0,0]}};
 assert.throws(()=>measureIntegrals([a],new Map([['t',zero]])),/zero/);
});
test('display direction changes curve traversal but retains signed height and curve hit detection',()=>{
 const result=integrateTrace([0,1,2],[0,2,0],[0,2],none);
 for(const descending of [true,false]) {
   const curve=displayedIntegral(result,descending);
   assert.equal(curve.cumulative[0],0);assert.equal(curve.cumulative.at(-1),2);
 }
 assert.equal(integralDistance([{x:0,y:0},{x:10,y:10}],{x:5,y:5}),0);
 close(integralDistance([{x:0,y:0},{x:10,y:0}],{x:5,y:3}),3);
});

test('normalization detects within-segment cancellation after baseline correction in either direction',()=>{
 for(const baseline of [none,{kind:'constant',value:2},{kind:'linear',y:[2,4]}]) {
  const offset=baseline.kind==='none'?[0,0]:baseline.kind==='constant'?[2,2]:[2,4];
  const x=[0,1], y=[-1+offset[0],1+1e-15+offset[1]];
  for(const reverse of [false,true]) {
   const data={x:reverse?[...x].reverse():x,y:reverse?[...y].reverse():y};
   const a=annotation('ref',reverse?[1,0]:[0,1]);a.integral.baseline=baseline;
   const datasets=new Map([['t',{...trace,data}]]);
   const result=measureIntegrals([a],datasets).get('ref');
   assert.ok(Math.abs(result.area)<1e-14);close(result.absoluteArea,0.5);
   assert.equal(result.cumulative.at(-1),result.area);
   a.integral.normalization={reference_id:'ref',value:1,unit:'rel.',description:'Cancellation test'};
   assert.throws(()=>measureIntegrals([a],datasets),/normalization reference has zero or cancelling area/);
  }
 }
 close(integrateTrace([0,1],[-2,1],[0,1],none).absoluteArea,5/6);
 close(integrateTrace([0,1],[-1,1],[.25,.75],none).absoluteArea,.125);
 const large=integrateTrace([0,1],[-1e200,1e200],[0,1],none);
 assert.equal(large.absoluteArea,5e199);
});

test('small and negative reference areas remain valid without an absolute size cutoff',()=>{
 for(const signal of [1e-30,-1e-30,-2]) {
  const data={x:[0,1,2,3],y:[signal,signal,signal,signal]};
  const a=annotation('ref',[0,1]),b=annotation('other',[1,3]);
  for(const row of [a,b])row.integral.normalization={reference_id:'ref',value:1,unit:'rel.',description:'Signed reference'};
  const results=measureIntegrals([a,b],new Map([['t',{...trace,data}]]));
  assert.equal(results.get('ref').area,signal);
  assert.equal(results.get('ref').absoluteArea,Math.abs(signal));
  assert.equal(results.get('ref').normalized_value,1);
  assert.equal(results.get('other').normalized_value,2);
 }
});
test('package inspection exposes computed integrals without curves and does not change dataset fingerprints',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'integral-test-'));
 try {
   const file=path.join(dir,'p.json'),doc={format:"specdeck-report", "schema_version": "2.0.0",id:'test',title:'Test',sources:[],datasets:[trace],views:[{id:'v',title:'Generic integral',kind:'line',series:[{dataset_id:'t'}],x:{direction:'descending',scale:'linear'}}],annotations:[]};
   await fs.writeFile(file,JSON.stringify(doc));const original=await loadPackage(file);
   doc.annotations=[annotation('area',[.25,2.75])];await fs.writeFile(file,JSON.stringify(doc));const pkg=await loadPackage(file);
   assert.equal(pkg.datasets.get('t').fingerprint,original.datasets.get('t').fingerprint);
   assert.equal(summary(pkg).integrals[0].area,5);assert.equal(summary(pkg).integrals[0].x,undefined);
   doc.annotations[0].anchor.kind='point';doc.annotations[0].anchor.coordinates.x=[1];await fs.writeFile(file,JSON.stringify(doc));
   await assert.rejects(loadPackage(file),/x-only region/);
 } finally {await fs.rm(dir,{recursive:true,force:true});}
});

test('provided analytic integration is retained even when it differs from trapezoids',()=>{
 const d={...trace,data:{x:[0,1,2],y:[0,1,4]}};
 const a=annotation('analytic',[0,2]);
 a.integral={mode:'provided',area:8/3,area_unit:'A · s',method:'Analytic integral of fitted y=x²',curve:{x:[0,1,2],cumulative:[10,10+1/3,10+8/3]}};
 a.details={integral:{provenance:{model:'y=x²'}}};
 const result=measureIntegrals([a],new Map([['t',d]])).get(a.id);
 close(result.area,8/3);assert.notEqual(result.area,integrateTrace(d.data.x,d.data.y,[0,2],none).area);
 assert.equal(result.method,a.integral.method);assert.equal(result.origin,'provided');
 close(result.cumulative[0],0);close(result.cumulative.at(-1),8/3);
 close(displayedIntegral(result,true).cumulative.at(-1),8/3);
 assert.equal(a.integral.curve.cumulative[0],10); // Supplied input not rewritten.
});
test('provided values work on returning or incomplete traces without inventing a cumulative curve',()=>{
 const d={...trace,data:{x:[0,2,1,3],y:[0,null,4,2]}};
 const a=annotation('vendor',[0,3]);
 a.integral={mode:'provided',area:7.25,area_unit:'vendor units',method:'Vendor fitted-component area; fit output recorded in provenance',normalization:{mode:'provided',value:1.15,unit:'rel.',description:'Normalized externally using a separate reference run'}};
 const r=measureIntegrals([a],new Map([['t',d]])).get(a.id);
 assert.equal(r.area,7.25);assert.deepEqual(r.x,[]);assert.deepEqual(r.cumulative,[]);
 assert.equal(r.normalized_value,1.15);assert.deepEqual(displayedIntegral(r,true).x,[]);
});
test('provided curves permit discrete jumps, reversed coordinates and acquisition paths',()=>{
 const a=annotation('jump',[0,3]);
 for(const x of [[0,1,1,3],[3,2,2,0],[0,3,1,2]]) {
  a.integral={mode:'provided',area:3,area_unit:null,method:'Externally calculated cumulative integral',curve:{x,cumulative:[0,0,2,3]}};
  const r=measureIntegrals([a],new Map([['t',trace]])).get(a.id);
  assert.deepEqual(r.x,x);
  for(const desc of [true,false])close(displayedIntegral(r,desc).cumulative.at(-1),3);
 }
});
test('provided mode checks representational integrity without judging the scientific method',()=>{
 const base={mode:'provided',area:3,area_unit:null,method:'Custom quadrature'};
 const a=annotation('custom',[0,3]), measure=()=>measureIntegrals([a],new Map([['t',trace]]));
 for(const patch of [{area:NaN},{method:''},{area_unit:undefined},{curve:{x:[0,3],cumulative:[0,9]}},{curve:{x:[0,4],cumulative:[0,3]}},{curve:{x:[0,3],cumulative:[0]}}]) {
  a.integral={...base,...patch};assert.throws(measure);
 }
 a.integral={...base,baseline:{kind:'polynomial',coefficients:[1,2,3]}};assert.equal(measure().get(a.id).area,3);
 a.integral={mode:'computed',method:'Simpson',baseline:none};assert.throws(measure,/provided mode/);
});
