import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument} from '../plugins/specdeck/src/package.mjs';
import {inspectPage} from '../plugins/specdeck/src/report-operations.mjs';

async function fixture() {
  const dataset=id=>({id,kind:'trace',source_ids:[],axes:{x:{label:'X',unit:null},y:{label:'Y',unit:null}},data:{x:[1,2,3],y:[0,2,0]}});
  const anchor=(dataset_id,region=false)=>({dataset_id,kind:region?'region':'point',coordinates:{x:region?[1,3]:[2]}});
  return loadDocument({format:"specdeck-report", "schema_version": "2.0.0",id:'filters',title:'Filters',
    datasets:[dataset('trace'),dataset('other'),dataset('unused')],
    assets:[{id:'trace',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/></svg>').toString('base64')}],
    views:[{id:'single',title:'Spectrum',kind:'line',series:[{dataset_id:'trace'}]},
      {id:'overlay',title:'Overlay',kind:'line',series:[{dataset_id:'trace'},{dataset_id:'other'}]},
      {id:'image',title:'Image',kind:'image',asset_id:'trace',alt:'Source image'}],
    entities:[{id:'signal',kind:'resonance'}],
    annotations:[
      {id:'unrelated',title:'Blank',summary:'Background',anchor:anchor('trace'),details:{custom:'Unrelated metadata'}},
      {id:'peak',title:'Aromatic signal',summary:'At 2 units',explanation:'Unresolved assignment',details:'Method (A+B)',anchor:anchor('trace'),entities:[{entity_id:'signal'}]},
      {id:'area',title:'Integrated area',summary:'Aromatic region',details:'Unresolved contribution',anchor:anchor('trace',true),integral:{baseline:{kind:'none'}},entities:[{entity_id:'signal'}]},
      {id:'other',title:'Unresolved aromatic signal',summary:'Other spectrum',anchor:anchor('other')},
      {id:'image-band',title:'Unresolved aromatic band',summary:'Read from image',anchor:{asset_id:'trace',kind:'point',coordinates:{x:[0.5],y:[0.5]}}}
    ]});
}
const read=(pkg,filters={})=>inspectPage(pkg,{section:'annotations',...filters});
const ids=result=>result.records.map(r=>r.id);

test('dataset and overview counts include integral-bearing observations as a subset',async()=>{
  const pkg=await fixture();
  const counts=records=>records.map(({id,observation_count,integral_count})=>({id,observation_count,integral_count}));
  assert.deepEqual(counts(inspectPage(pkg,{section:'datasets'}).records),[
    {id:'trace',observation_count:3,integral_count:1},
    {id:'other',observation_count:1,integral_count:0},
    {id:'unused',observation_count:0,integral_count:0},
  ]);
  // Display selection and duplicate series never inflate or hide dataset-wide counts.
  pkg.views[1].series.push({...pkg.views[1].series[0]});
  pkg.views[1].observation_ids=['peak'];
  assert.deepEqual(counts(inspectPage(pkg,{section:'overview'}).records),[
    {id:'single',observation_count:3,integral_count:1},
    {id:'overlay',observation_count:4,integral_count:1},
    {id:'image',observation_count:1,integral_count:undefined},
  ]);
});

test('annotation filters scope spectra, overlays and images by anchor identity',async()=>{
  const pkg=await fixture(),before=read(pkg);
  assert.deepEqual(ids(read(pkg,{dataset_id:'trace'})),['unrelated','peak','area']);
  assert.deepEqual(ids(read(pkg,{view_id:'single'})),['unrelated','peak','area']);
  assert.deepEqual(ids(read(pkg,{view_id:'overlay'})),['unrelated','peak','area','other']);
  assert.deepEqual(ids(read(pkg,{view_id:'image'})),['image-band']);
  assert.deepEqual(ids(read(pkg,{view_id:'image',dataset_id:'trace'})),[]);
  assert.deepEqual(ids(read(pkg,{view_id:'overlay',dataset_id:'other'})),['other']);
  assert.deepEqual(read(pkg),before);
});

test('annotation text search matches every literal case-insensitive term across authored text fields',async()=>{
  const pkg=await fixture();
  assert.deepEqual(ids(read(pkg,{query:'  UNRESOLVED\tAromat\n'})),['peak','area','other','image-band']);
  assert.deepEqual(ids(read(pkg,{query:'2 assignment method'})),['peak']);
  assert.deepEqual(ids(read(pkg,{query:'(A+B)'})),['peak']);
  assert.deepEqual(ids(read(pkg,{query:'.*'})),[]);
  assert.deepEqual(ids(read(pkg,{query:'aromattic'})),[]);
  assert.deepEqual(ids(read(pkg,{query:'unresolved absent'})),[]);
  const partial=read(pkg,{query:'contribution',fields:['title']});
  assert.deepEqual(partial.records,[{id:'area',title:'Integrated area'}]);
});

test('combined annotation filters precede pagination and field selection, preserving counts and revision guards',async()=>{
  const pkg=await fixture();
  const filters={dataset_id:'trace',view_id:'overlay',query:'unresolved aromatic',entity_ids:['signal'],ids:['area','peak'],fields:['title'],limit:1};
  const first=read(pkg,filters);
  assert.deepEqual(ids(first),['peak']);
  assert.equal(first.total,2);
  assert.equal(first.next_offset,1);
  assert.deepEqual(first.counts,read(pkg).counts);
  const next=read(pkg,{...filters,offset:first.next_offset,expected_revision:first.revision});
  assert.deepEqual(ids(next),['area']);
  assert.equal(next.next_offset,null);
  const empty=read(pkg,{...filters,offset:20});
  assert.equal(empty.total,2);
  assert.deepEqual(empty.records,[]);
  assert.equal(empty.next_offset,null);
  assert.throws(()=>read(pkg,{...filters,expected_revision:'stale'}),/Revision conflict/);
});

test('annotation filters reject unknown identities, unsupported sections/views and malformed queries even with no matches',async()=>{
  const pkg=await fixture();
  pkg.views.push({id:'molecule-view',kind:'molecules'},{id:'scheme-view',kind:'scheme'});
  for(const filter of [{view_id:'single'},{query:'unresolved'}]){
    for(const section of ['overview','integrals','views'])assert.throws(()=>inspectPage(pkg,{section,...filter}),/only supported for annotations/);
  }
  for(const dataset_id of ['missing','',null,42])assert.throws(()=>read(pkg,{dataset_id}),/Unknown dataset_id/);
  for(const view_id of ['missing','',null,42])assert.throws(()=>read(pkg,{view_id}),/Unknown view_id/);
  for(const view_id of ['molecule-view','scheme-view'])assert.throws(()=>read(pkg,{view_id}),/spectrum, image or table/);
  for(const query of ['', ' \n\t ',null,42,[]])assert.throws(()=>read(pkg,{query}),/query must be a nonblank string/);
  assert.throws(()=>read(pkg,{ids:['other'],dataset_id:'trace',view_id:'missing'}),/Unknown view_id/);
  assert.throws(()=>read(pkg,{ids:['other'],dataset_id:'trace',query:''}),/query must/);
});


test('view dataset filter finds every referencing tab without duplicate results or image collisions',async()=>{
  const pkg=await fixture();
  pkg.views.push({...pkg.views[0],id:'repeat',series:[{dataset_id:'trace'},{dataset_id:'trace'}]},
    {id:'molecules',kind:'molecules'},{id:'scheme',kind:'scheme'});
  const before=inspectPage(pkg,{section:'views'});
  assert.deepEqual(ids(inspectPage(pkg,{section:'views',dataset_id:'trace'})),['single','overlay','repeat']);
  assert.deepEqual(ids(inspectPage(pkg,{section:'views',dataset_id:'other'})),['overlay']);
  const empty=inspectPage(pkg,{section:'views',dataset_id:'unused'});
  assert.equal(empty.total,0);
  assert.deepEqual(empty.records,[]);
  assert.equal(empty.next_offset,null);
  assert.deepEqual(inspectPage(pkg,{section:'views'}),before);
});

test('view dataset filter composes with IDs, pagination, fields and revision guards',async()=>{
  const pkg=await fixture();
  const options={section:'views',dataset_id:'trace',ids:['overlay','single'],fields:['title'],limit:1};
  const first=inspectPage(pkg,options);
  assert.deepEqual(first.records,[{id:'single',title:'Spectrum'}]);
  assert.equal(first.total,2);
  assert.equal(first.next_offset,1);
  assert.deepEqual(first.counts,inspectPage(pkg,{section:'views'}).counts);
  const next=inspectPage(pkg,{...options,offset:first.next_offset,expected_revision:first.revision});
  assert.deepEqual(next.records,[{id:'overlay',title:'Overlay'}]);
  assert.equal(next.next_offset,null);
  assert.deepEqual(inspectPage(pkg,{...options,ids:['image']}).records,[]);
  assert.deepEqual(inspectPage(pkg,{...options,offset:20}).records,[]);
  assert.throws(()=>inspectPage(pkg,{...options,expected_revision:'stale'}),/Revision conflict/);
  assert.throws(()=>inspectPage(pkg,{...options,ids:['single','missing']}),/Unknown IDs in views: missing/);
});

test('dataset filters reject unknown datasets and unsupported sections, including empty intersections',async()=>{
  const pkg=await fixture();
  for(const dataset_id of ['missing','',null,42,[]]){
    assert.throws(()=>inspectPage(pkg,{section:'views',dataset_id,ids:['image']}),/Unknown dataset_id/);
  }
  for(const section of ['overview','datasets','integrals','assets','sources','molecules','entities','assignment_alternatives']){
    assert.throws(()=>inspectPage(pkg,{section,dataset_id:'trace'}),/dataset_id is only supported for annotations and views/);
  }
  for(const filters of [{view_id:'single'},{query:'trace'},{entity_ids:['signal']},{molecule_id:'missing'}]){
    assert.throws(()=>inspectPage(pkg,{section:'views',dataset_id:'unused',...filters}),/only supported for annotations/);
  }
});
