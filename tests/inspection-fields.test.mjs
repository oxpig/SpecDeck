import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument} from '../plugins/specdeck/src/package.mjs';
import {inspectPage, inspectionSections} from '../plugins/specdeck/src/report-operations.mjs';

async function fixture() {
  return loadDocument({format:"specdeck-report", "schema_version": "2.0.0",id:'fields',title:'Fields',
    sources:[{id:'source',details:{description:'Original provenance'}}],
    datasets:[{id:'trace',kind:'trace',source_ids:['source'],axes:{x:{label:'X',unit:null},y:{label:'Y',unit:null}},data:{x:[1,2,3],y:[0,2,0]}}],
    views:[{id:'view',title:'Trace',kind:'line',series:[{dataset_id:'trace'}]}],
    entities:[{id:'signal',kind:'resonance'}],
    annotations:[{id:'area',title:'Area',summary:'Integrated region',details:'Retain methods',anchor:{dataset_id:'trace',kind:'region',coordinates:{x:[1,3]}},integral:{baseline:{kind:'none'}},entities:[{entity_id:'signal'}]},
      {id:'peak',title:'Peak',summary:'Maximum',anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[2]}}}]
  });
}

test('field selection preserves envelopes, pagination, identity and complete default reads across sections', async () => {
  const pkg=await fixture();
  // Representative runtime metadata without invoking molecule rendering or image decoding.
  pkg.molecules.set('molecule',{title:'Molecule',atoms:[{id:'a'}],bonds:[],svg:'private',graph:{},geometry:{},hydrogen_reference:{},width:100,height:100});
  pkg.assets=[{id:'image',mime:'image/png',data:'private',width:100}];
  for(const section of inspectionSections) {
    const before=inspectPage(pkg,{section,limit:1});
    const partial=inspectPage(pkg,{section,limit:1,fields:['id','title','label']});
    const {fields,unavailable_fields,records,...envelope}=partial;
    assert.deepEqual(envelope,(({records,...rest})=>rest)(before));
    assert.deepEqual(fields,['id','title','label']);
    assert.deepEqual(records,before.records.map(r=>Object.fromEntries(['id','title','label'].filter(k=>Object.hasOwn(r,k)).map(k=>[k,r[k]]))));
    assert.deepEqual(inspectPage(pkg,{section,limit:1}),before);
    assert.equal(Object.hasOwn(before,'fields'),false);
  }
  const first=inspectPage(pkg,{section:'annotations',limit:1,fields:['title']});
  const second=inspectPage(pkg,{section:'annotations',offset:first.next_offset,limit:1,fields:['title'],expected_revision:first.revision});
  assert.equal(second.records[0].id,'peak');
  assert.equal(second.next_offset,null);
  assert.deepEqual(inspectPage(pkg,{section:'annotations',offset:100,fields:['title']}).records,[]);
  assert.throws(()=>inspectPage(pkg,{fields:['title'],expected_revision:'stale'}),/Revision conflict/);
});

test('field selection cannot expose excluded payloads and reports unavailable names on the returned page', async () => {
  const pkg=await fixture();
  pkg.molecules.set('molecule',{atoms:[],svg:'private',graph:{},geometry:{},hydrogen_reference:{},bonds:[],width:100,height:100});
  pkg.assets=[{id:'image',data:'private'}];
  for(const [section,fields] of [['datasets',['data']],['assets',['data']],['molecules',['svg','atoms','bonds','graph','geometry','hydrogen_reference','width','height']],['integrals',['x','cumulative','absoluteArea']]]) {
    const read=inspectPage(pkg,{section,fields});
    assert.deepEqual(read.unavailable_fields,fields);
    assert.ok(read.records.every(r=>Object.keys(r).join() === 'id'));
  }
  const result=inspectPage(pkg,{section:'annotations',ids:['area','peak'],entity_ids:['signal'],fields:['details','dataset_label','titel']});
  assert.equal(result.total,1);
  assert.deepEqual(result.records,[{id:'area',details:'Retain methods',dataset_label:'Trace'}]);
  assert.deepEqual(result.unavailable_fields,['titel']);
  const missing=inspectPage(pkg,{section:'annotations',ids:['peak'],fields:['details']});
  assert.deepEqual(missing.records,[{id:'peak'}]);
  assert.deepEqual(missing.unavailable_fields,['details']);
});

test('field selection rejects malformed lists without changing existing filters', async () => {
  const pkg=await fixture();
  for(const fields of [null,'title',[],[''],['title','title'],['anchor.coordinates'],['data[0]'],[1],Array.from({length:33},(_,i)=>'field'+i)]) {
    assert.throws(()=>inspectPage(pkg,{fields}),/fields must/);
  }
  assert.throws(()=>inspectPage(pkg,{fields:['title'],ids:['unknown']}),/Unknown ID/);
  assert.throws(()=>inspectPage(pkg,{fields:['title'],entity_ids:['unknown']}),/entity_ids/);
});

test('invalid inspection IDs name the section and only the missing IDs, rejecting mixed requests',async()=>{
  const pkg=await fixture();
  for(const section of inspectionSections){
    const before=inspectPage(pkg,{section});
    const existing=before.records[0]?.id;
    const ids=[...(existing?[existing]:[]),'missing-one','missing-two','missing-one'];
    assert.throws(()=>inspectPage(pkg,{section,ids,fields:['title']}),{
      message:`Unknown IDs in ${section}: missing-one, missing-two`,
    });
    assert.deepEqual(inspectPage(pkg,{section}),before);
    if(existing)assert.deepEqual(inspectPage(pkg,{section,ids:[existing]}).records,[before.records[0]]);
  }
});

test('invalid inspection IDs keep error messages bounded without changing ID acceptance',async()=>{
  const pkg=await fixture();
  const missing=Array.from({length:8},(_,i)=>`missing-${i}`);
  assert.throws(()=>inspectPage(pkg,{section:'views',ids:missing}),{
    message:'Unknown IDs in views: missing-0, missing-1, missing-2, missing-3, missing-4 (+3 more)',
  });
  const long='x'.repeat(2000);
  assert.throws(()=>inspectPage(pkg,{section:'annotations',ids:[long]}),{
    message:'Unknown IDs in annotations: '+'x'.repeat(125)+'...',
  });
  // Long existing IDs remain accepted; shortening is confined to the error text.
  pkg.doc.annotations.push({...pkg.doc.annotations[0],id:long});
  assert.equal(inspectPage(pkg,{section:'annotations',ids:[long]}).records[0].id,long);
});
