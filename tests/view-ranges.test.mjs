import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument} from '../plugins/specdeck/src/package.mjs';
import {initialWindow, validateViewRange, revealWindow} from '../plugins/specdeck/web/view-ranges.mjs';
import {validateDestination} from '../plugins/specdeck/web/view-links.mjs';
import {normalize} from '../plugins/specdeck/web/geometry.mjs';
import {measureIntegrals} from '../plugins/specdeck/web/integration.mjs';
const dataset={id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Intensity',unit:null}},data:{x:[0,1,2,3,4],y:[0,2,4,2,0]}};
const full={id:'full',title:'Full',kind:'line',series:[{dataset_id:'trace'}]};
const focused={...full,id:'focus',title:'Focus',x:{range:[1,2],direction:'descending'}};
const annotations=[{id:'peak',title: "Test observation", summary:'Shared peak',anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[2]}}},{id:'area',title: "Test observation", summary:'Shared integral',anchor:{dataset_id:'trace',kind:'region',coordinates:{x:[1,3]}},integral:{mode:'computed',baseline:{kind:'none'}}}];
const doc=()=>({format:"specdeck-report", "schema_version": "1.0.0",id:'ranges',title:'Ranges',datasets:[structuredClone(dataset)],views:[structuredClone(full),structuredClone(focused)],annotations:structuredClone(annotations)});

test('view ranges reuse unchanged data, annotations, fingerprints and integral measurements',async()=>{
 const original=doc();original.views=[full];
 const a=await loadDocument(original),b=await loadDocument(doc());
 assert.equal(a.datasets.get('trace').fingerprint,b.datasets.get('trace').fingerprint);
 assert.deepEqual(a.doc.annotations,b.doc.annotations);
 assert.deepEqual(measureIntegrals(a.doc.annotations,a.datasets),measureIntegrals(b.doc.annotations,b.datasets));
 const report={views:b.views,datasets:[...b.datasets.values()],annotations:b.doc.annotations};
 for(const view_id of ['full','focus'])assert.doesNotThrow(()=>validateDestination({report_id:'a'.repeat(24),view_id,annotation_id:'peak'},report));
 // Evidence outside the initial framing remains a valid link.
 assert.doesNotThrow(()=>validateDestination({report_id:'a'.repeat(24),view_id:'focus',bounds:{x:[3,4]}},report));
});

test('initial/reset framing is independent of full navigation and other tabs',()=>{
 const extent={x:[0,4],y:[-1,5]},first=initialWindow(focused,extent),second=initialWindow(full,extent);
 assert.deepEqual(first,{x:[1,2],y:[-1,5]});
 first.x[0]=1.5;assert.deepEqual(initialWindow(focused,extent).x,[1,2]);
 assert.deepEqual(second,extent);assert.deepEqual(extent.x,[0,4]);
 assert.deepEqual(normalize([2.5,3.5],extent.x),[2.5,3.5]);
 assert.deepEqual(initialWindow({...focused,y:{range:[2,3],include_zero:true}},extent).y,[2,3]);
 assert.deepEqual(initialWindow({...focused,x:{range:[10,100],scale:'log'}},extent).x,[1,2]);
});

test('invalid ranges fail in report validation, including file-based callers',async()=>{
 for(const range of [null,[],[1],[1,2,3],['1',2],[1,1],[2,1],[1,Infinity],[-Number.MAX_VALUE,Number.MAX_VALUE],[5,6]]){
  const d=doc();d.views[1].x.range=range;await assert.rejects(loadDocument(d),/range/i);
 }
 const d=doc();d.datasets[0].data.x=[1,2,3,4,5];d.views[1].x={scale:'log',range:[0,2]};await assert.rejects(loadDocument(d),/positive/);
 d.views[1].x.range=[1,4];await assert.doesNotReject(loadDocument(d));
});

test('stacked display coordinates and 2D axes validate independently',async()=>{
 const v={...focused,series:[{dataset_id:'trace',display:{y_scale:2,y_offset:10}}]};
 const data=[{...dataset,bounds:{x:[0,4],y:[0,4]}}];
 assert.doesNotThrow(()=>validateViewRange([12,16],'y',v,data));
 assert.throws(()=>validateViewRange([0,4],'y',v,data),/intersect/);
 const d=doc();d.annotations=[];d.datasets=[{id:'grid',kind:'grid',source_ids:[],axes:{x:{label:'F2',unit:'ppm'},y:{label:'F1',unit:'ppm'},z:{label:'Intensity',unit:null}},data:{x:[3,2,1],y:[20,10],z:[0,1,-1,0,2,-2]}}];
 d.views=[{id:'grid',title:'HSQC',kind:'contour',series:[{dataset_id:'grid'}],x:{range:[1.2,2.5],direction:'descending'},y:{range:[12,18],direction:'descending'}}];
 await assert.doesNotReject(loadDocument(d));
 d.views[0].y.range=[30,40];await assert.rejects(loadDocument(d),/intersect/);
});

test('visible evidence, including at the edges, leaves the exact window unchanged',()=>{
 const current={x:[10,30],y:[-2,5]};
 for(const x of [[20],[10],[13],[27],[30],[10,30]])assert.equal(revealWindow(current,{x},['x']),current);
});
test('off-screen points are centred without changing zoom or signal scaling',()=>{
 const current={x:[10,30],y:[-2,5]};
 for(const x of [5,40]) {
  const next=revealWindow(current,{x:[x],y:[100]},['x']);
  assert.equal(next.x[1]-next.x[0],20);
  assert.equal((next.x[0]+next.x[1])/2,x);
  assert.equal(revealWindow(next,{x:[x]},['x']),next);
  assert.equal(next.y,current.y);
 }
 assert.deepEqual(current,{x:[10,30],y:[-2,5]});
});
test('region navigation uses its centre and never changes zoom to fit its extent',()=>{
 const current={x:[10,30],y:[0,10]};
 for(const x of [[25,32],[5,40]])assert.equal(revealWindow(current,{x},['x']),current);
 const next=revealWindow(current,{x:[25,65]},['x']);
 assert.deepEqual(next,{x:[35,55],y:[0,10]});
 assert.equal(revealWindow(next,{x:[25,65]},['x']),next);
});

test('2D evidence is centred on both axes only when its position is outside the view',()=>{
 const current={x:[0,10],y:[0,20]};
 assert.equal(revealWindow(current,{x:[9],y:[8]},['x','y']),current);
 const next=revealWindow(current,{x:[11],y:[8]},['x','y']);
 assert.deepEqual(next,{x:[6,16],y:[-2,18]});
 assert.equal(revealWindow(next,{x:[11],y:[8]},['x','y']),next);
});
