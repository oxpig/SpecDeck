import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument} from '../plugins/specdeck/src/package.mjs';
import {inspectPage} from '../plugins/specdeck/src/report-operations.mjs';

async function fixture() {
  const pkg=await loadDocument({format:"specdeck-report", "schema_version": "2.0.0",id:'molecule-filter',title:'Molecule filter',
    datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'X',unit:null},y:{label:'Y',unit:null}},data:{x:[1,2],y:[0,1]}}],
    views:[{id:'view',title:'Trace',kind:'line',series:[{dataset_id:'trace'}]}]});
  // Rendered molecule metadata, avoiding a scientific runtime dependency.
  for(const id of ['product','other','empty'])pkg.molecules.set(id,{groups:{pair:{atom_ids:['a1','a2']}},atoms:[{id:'a1'},{id:'a2'}]});
  const target=(extra={})=>({molecule_id:'product',...extra});
  pkg.doc.entities=[
    {id:'atom',assignment:{mode:'exact',targets:[target({atom_ids:['a1']})]}},
    {id:'whole',assignment:{mode:'exact',targets:[target()]}},
    {id:'collective',assignment:{mode:'collective',targets:[target({group_id:'pair'})]}},
    {id:'ambiguous',assignment:{mode:'ambiguous',targets:[target({atom_ids:['a1']}),{molecule_id:'other',atom_ids:['a1']}]}},
    {id:'paired'},{id:'unassigned'}];
  pkg.doc.assignment_alternatives=[{id:'alternatives',alternatives:[
    [{entity_id:'paired',target:target({atom_ids:['a1']})}],
    [{entity_id:'paired',target:{molecule_id:'other',atom_ids:['a1']}}]]}];
  const annotation=(id,extra={})=>({id,title:id,summary:'Signal',anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[1]}},...extra});
  pkg.doc.annotations=[
    annotation('direct-whole',{targets:[target()]}),
    annotation('direct-atom',{targets:[target({atom_ids:['a1']})]}),
    annotation('direct-group',{targets:[target({group_id:'pair'})]}),
    ...['atom','whole','collective','ambiguous','paired','unassigned'].map(entity_id=>annotation(entity_id,{entities:[{entity_id}]})),
    annotation('duplicate',{targets:[target()],entities:[{entity_id:'whole'},{entity_id:'collective'}]}),
    annotation('text-only',{text:'product'}),
    annotation('other-only',{targets:[{molecule_id:'other'}]}),
    annotation('image',{targets:[target()],anchor:{asset_id:'image',kind:'point',coordinates:{x:[0.5],y:[0.5]}}})];
  return pkg;
}
const read=(pkg,options={})=>inspectPage(pkg,{section:'annotations',...options});
const ids=r=>r.records.map(a=>a.id);

test('molecule filter includes direct, entity and ambiguous targets without rewriting records',async()=>{
  const pkg=await fixture(),before=read(pkg);
  const result=read(pkg,{molecule_id:'product'});
  assert.deepEqual(ids(result),['direct-whole','direct-atom','direct-group','atom','whole','collective','ambiguous','paired','duplicate','image']);
  assert.deepEqual(result.records,before.records.filter(a=>ids(result).includes(a.id)));
  assert.deepEqual(ids(read(pkg,{molecule_id:'other'})),['ambiguous','paired','other-only']);
  assert.equal(read(pkg,{molecule_id:'empty'}).total,0);
  assert.deepEqual(read(pkg),before);
});

test('molecule filter intersects existing filters before pagination and projection',async()=>{
  const pkg=await fixture();
  const options={molecule_id:'product',dataset_id:'trace',view_id:'view',entity_ids:['whole'],query:'Signal',ids:['whole','duplicate'],fields:['title'],limit:1};
  const first=read(pkg,options);
  assert.equal(first.total,2);
  assert.deepEqual(first.records,[{id:'whole',title:'whole'}]);
  const next=read(pkg,{...options,offset:first.next_offset,expected_revision:first.revision});
  assert.deepEqual(next.records,[{id:'duplicate',title:'duplicate'}]);
  assert.equal(next.next_offset,null);
  assert.deepEqual(ids(read(pkg,{molecule_id:'other',entity_ids:['whole']})),[]);
  assert.throws(()=>read(pkg,{...options,expected_revision:'stale'}),/Revision conflict/);
});

test('molecule filter rejects invalid IDs and sections even when other filters match nothing',async()=>{
  const pkg=await fixture();
  for(const molecule_id of ['missing','',null,42,[]])assert.throws(()=>read(pkg,{molecule_id,query:'no-match'}),/Unknown molecule_id/);
  for(const section of ['overview','views','entities','molecules','integrals'])assert.throws(()=>inspectPage(pkg,{section,molecule_id:'product'}),/only supported for annotations/);
});
