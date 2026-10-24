import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument, summary} from '../plugins/specdeck/src/package.mjs';
import {inspectPage, inspectionSections} from '../plugins/specdeck/src/report-operations.mjs';

async function fixture() {
  const anchor = {dataset_id:'trace',kind:'region',coordinates:{x:[0,2]}};
  return loadDocument({format:"specdeck-report", "schema_version": "1.0.0",id:'curve-reads',title:'Curve reads',
    datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Time',unit:'s'},y:{label:'Signal',unit:'A'}},data:{x:[0,1,2],y:[0,2,0]}}],
    views:[{id:'view',kind:'line',title:'Trace',series:[{dataset_id:'trace'}]}],
    entities:[{id:'signal',kind:'resonance'}],
    annotations:[
      {id:'provided',title:'Supplied area',summary:'External integral',context:'Integral background',details:{summary:'Supporting metadata'},anchor,entities:[{entity_id:'signal'}],integral:{mode:'provided',area:2,area_unit:'A s',method:'External',curve:{x:[0,1,2],cumulative:[5,6,7]}}},
      {id:'computed',title:'Computed area',summary:'Internal integral',anchor,integral:{baseline:{kind:'none'}}},
      {id:'scalar',title:'Scalar area',summary:'No curve supplied',anchor,integral:{mode:'provided',area:2,area_unit:'A s',method:'External fit'}},
      {id:'peak',title:'Peak',summary:'Maximum',anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[1]}}}
    ]});
}
const read=(pkg,opts={})=>inspectPage(pkg,{section:'annotations',...opts});

test('computed and provided integrals are each counted as one observation and one measurement',async()=>{
  const pkg=await fixture();
  for(const section of ['datasets','overview']){
    const [record]=inspectPage(pkg,{section}).records;
    assert.equal(record.observation_count,4);
    assert.equal(record.integral_count,3);
  }
});

test('compact annotation reads omit only stored curves and never mutate saved or rendering data',async()=>{
  const pkg=await fixture(),stored=structuredClone(pkg.doc),rendered=summary(pkg);
  const full=read(pkg,{include_curve_points:true});
  assert.equal(full.records[0].context,'Integral background');assert.deepEqual(full.records[0].details,{summary:'Supporting metadata'});
  const compact=read(pkg);
  const expected=structuredClone(full.records);delete expected[0].integral.curve;
  assert.deepEqual(compact.records,expected);
  assert.deepEqual(compact.omitted_fields,[{id:'provided',fields:['integral.curve']}]);
  assert.deepEqual(full.omitted_fields,[]);
  assert.deepEqual(read(pkg,{include_curve_points:false}),compact);
  assert.deepEqual(read(pkg,{include_curve_points:true}),full);
  assert.deepEqual(pkg.doc,stored);
  assert.deepEqual(summary(pkg),rendered);
  assert.deepEqual(rendered.annotations[0].integral.curve,stored.annotations[0].integral.curve);
  assert.equal(Object.hasOwn(full.records[1].integral,'curve'),false);
  assert.equal(Object.hasOwn(full.records[2].integral,'curve'),false);
});

test('curve omission metadata follows filters, pagination and selected fields',async()=>{
  const pkg=await fixture();
  const options={dataset_id:'trace',view_id:'view',entity_ids:['signal'],query:'supplied',limit:1};
  const first=read(pkg,options);
  assert.equal(first.total,1);
  assert.deepEqual(first.omitted_fields,[{id:'provided',fields:['integral.curve']}]);
  assert.equal(first.records[0].dataset_label,'Trace');
  assert.deepEqual(read(pkg,{...options,fields:['title']}).omitted_fields,[]);
  assert.deepEqual(read(pkg,{...options,fields:['integral']}).omitted_fields,first.omitted_fields);
  assert.deepEqual(read(pkg,{...options,fields:['integral'],include_curve_points:true}).records,[{id:'provided',integral:pkg.doc.annotations[0].integral}]);
  assert.deepEqual(read(pkg,{offset:1,limit:1}).omitted_fields,[]);
  const empty=read(pkg,{...options,offset:10});
  assert.deepEqual(empty.records,[]);assert.deepEqual(empty.omitted_fields,[]);
  assert.deepEqual(read(pkg,{ids:['peak','scalar','computed']}).omitted_fields,[]);
  assert.throws(()=>read(pkg,{include_curve_points:true,expected_revision:'stale'}),/Revision conflict/);
});

test('curve flag rejects invalid types and other sections without exposing computed or dataset arrays',async()=>{
  const pkg=await fixture();
  for(const value of [null,0,1,'true',[],{}])assert.throws(()=>read(pkg,{include_curve_points:value}),/include_curve_points must/);
  for(const section of inspectionSections.filter(s=>s!=='annotations')){
    for(const include_curve_points of [true,false])assert.throws(()=>inspectPage(pkg,{section,include_curve_points}),/only supported for annotations/);
  }
  assert.ok(inspectPage(pkg,{section:'integrals'}).records.every(r=>!('x' in r)&&!('cumulative' in r)));
  assert.ok(inspectPage(pkg,{section:'datasets'}).records.every(r=>!('data' in r)));
});
