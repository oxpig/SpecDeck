import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument, summary} from '../plugins/specdeck-dev/src/package.mjs';
import {displayValue, sourceValue, seriesProjection} from '../plugins/specdeck-dev/web/series-display.mjs';
import {createPlotProjection, createTracePointIndex, createAnnotationSampleCache, createAnnotationMarkerLayout, hitAnnotation, annotationSelectionShape} from '../plugins/specdeck-dev/web/geometry.mjs';
const trace = id => ({id,kind:'trace',source_ids:[],axes:{x:{label:'Position',unit:'s'},y:{label:'Signal',unit:'A'}},data:{x:[0,1,2],y:[0,2,0]}});
const anchor = (id, coordinates) => ({dataset_id:id,kind:coordinates.x.length === 1 ? 'point' : 'region',coordinates});
const fixture = () => ({format:'specdeck-viewer-v1',id:'stack',title:'Stack',datasets:[trace('a'),trace('b')],views:[{id:'stack',label:'Stack',kind:'line',series:[{dataset_id:'a',display:{y_scale:.5,y_offset:3}},{dataset_id:'b'}]}],entities:[{id:'shared',kind:'signal'}],annotations:[{id:'peak',title: "Test observation", text:'Peak',anchor:anchor('a',{x:[1],y:[2]}),entities:[{entity_id:'shared',axis:'x'}]},{id:'other',title: "Test observation", text:'Same entity',anchor:anchor('b',{x:[1]}),entities:[{entity_id:'shared',axis:'x'}]},{id:'area',title: "Test observation", text:'Area',anchor:anchor('a',{x:[0,2]}),integral:{baseline:{kind:'none'}}}]});
test('stacking preserves dataset fingerprints, measurements and shared evidence',async()=>{
 const doc=fixture(), before=structuredClone(doc); delete before.views[0].series[0].display;
 const plain=await loadDocument(before), stacked=await loadDocument(doc);
 assert.deepEqual(summary(stacked).annotations,summary(plain).annotations);
 assert.deepEqual(summary(stacked).integrals,summary(plain).integrals);
 assert.equal(summary(stacked).integrals[0].area,2);
 for(const id of ['a','b']) assert.equal(stacked.datasets.get(id).fingerprint,plain.datasets.get(id).fingerprint);
 assert.deepEqual(stacked.datasets.get('a').data,trace('a').data);
});
test('markers, regions, hit testing and comment coordinates share the trace projection',async()=>{
 const pkg=await loadDocument(fixture()), datasets=[...pkg.datasets.values()], display={y_scale:.5,y_offset:3};
 const rect={left:0,top:0,width:200,height:500};
 for(const direction of ['ascending','descending']) {
  const projection=createPlotProjection(rect,{x:[0,2],y:[0,5]},{x:{},y:{direction}});
  const mapped=seriesProjection(projection,display),projectFor=id=>id==='a'?mapped.project:projection.project;
  const sample=createAnnotationSampleCache(datasets,projection.project,projectFor);
  const markers=createAnnotationMarkerLayout(datasets,projection.project,rect,sample,projectFor);
  const point=fixture().annotations[0], pixel={x:mapped.project(1,'x'),y:mapped.project(2,'y')};
  assert.deepEqual(createTracePointIndex(datasets[0].data,mapped.project)(pixel,['x','y']),{x:[1],y:[2]});
  assert.equal(mapped.unproject(pixel.y,'y'),2);
  assert.equal(mapped.unproject(pixel.x,'x'),1);
  const marker=markers(point.anchor);
  assert.deepEqual(marker,pixel);
  const sampled=markers(anchor("a",{x:[1]}),{placement:"above"});
  assert.equal(sampled.y,pixel.y-19);
  assert.equal(hitAnnotation([point],marker,markers).id,'peak');
  const region=anchor('a',{x:[.5,1.5],y:[0,2]});
  const shape=annotationSelectionShape(region,true,mapped.project,rect);
  assert.ok(Math.abs(shape.height-100)<1e-10);
  for(const y of [0,1,2]) assert.equal(sourceValue(displayValue(y,'y',display),'y',display),y);
  const identity=seriesProjection(projection);
  assert.equal(identity.project(2,'y'),projection.project(2,'y'));
 }
});
test('display rejects invalid transforms and ambiguous series without constraining ordinary views',async()=>{
 for(const display of [{y_scale:0},{y_scale:-1},{y_scale:Infinity},{y_offset:NaN},{x_offset:1},null,{y_scale:1e308},{y_offset:1e30}]) {
  const doc=fixture();doc.views[0].series[0].display=display;
  await assert.rejects(loadDocument(doc),/display|y_scale|y_offset/);
 }
 let doc=fixture();doc.views[0].y={scale:'log'};await assert.rejects(loadDocument(doc),/linear/);
 doc=fixture();doc.views[0].series.push({dataset_id:'a'});await assert.rejects(loadDocument(doc),/distinct/);
 doc=fixture();doc.views[0].kind='sticks';await loadDocument(doc);
 doc=fixture();doc.datasets=[{id:'a',kind:'grid',source_ids:[],axes:{...trace('a').axes,z:{label:'Intensity',unit:null}},data:{x:[0,1],y:[0,1],z:[1,2,3,4]}}];doc.views[0].series.pop();
 for(const kind of ['contour','heatmap']) {doc.views[0].kind=kind;await assert.rejects(loadDocument(doc),/line.*stick/);}
});
