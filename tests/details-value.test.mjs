import test from 'node:test';
import assert from 'node:assert/strict';
import {details} from '../plugins/specdeck/src/details-schema.mjs';
import {isDetails} from '../plugins/specdeck/src/details-value.mjs';
import {loadDocument, loadPackage, materializedDocument} from '../plugins/specdeck/src/package.mjs';
import {inspectPage} from '../plugins/specdeck/src/report-operations.mjs';
import {report} from '../plugins/specdeck/src/report-schema.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const context={method:'Lorentzian fit',unresolved:['A+B overlap',{candidate:null}],confidence:0.7,reviewed:false};
const base=()=>({format:"specdeck-report", "schema_version": "2.0.0",id:'context',title:'Context',details:context,
  sources:[{id:'s',details:context}],
  datasets:[{id:'d',kind:'trace',source_ids:['s'],details:context,axes:{x:{label:'x',unit:null},y:{label:'y',unit:null}},data:{x:[0,1],y:[0,1]}}],
  views:[{id:'v',kind:'line',title:'Trace',details:context,series:[{dataset_id:'d'}]}],
  annotations:[{id:'a',title:'Peak',summary:'Observation',details:context,anchor:{dataset_id:'d',kind:'point',coordinates:{x:[1]}}}],
  entities:[{id:'e',details:context}]});

test('freeform details preserve JSON values and reject lossy non-JSON input compactly',()=>{
  const shared={x:1},cycle={};cycle.self=cycle;
  for(const value of [context,'',[],{},false,0,'Original note',{a:shared,b:shared},JSON.parse('{"__proto__":{"x":1},"constructor":"preserved"}')]){
    assert.ok(isDetails(value));assert.deepEqual(details.parse(value),value);
  }
  for(const value of [null,undefined,Infinity,NaN,1n,()=>{},new Date(),new Map(),{bad:undefined},[undefined],Array(2),{x:NaN},cycle]){
    const result=details.safeParse(value);assert.equal(result.success,false);
    assert.equal(result.error.issues.length,1);assert.ok(result.error.issues[0].message.length<160);
  }
  const nested={sentinel:'private_payload'.repeat(10000),invalid:Infinity};
  assert.ok(!JSON.stringify(details.safeParse(nested).error.issues).includes('private_payload'));
});

test('shared runtime validates details on all primary records before accepting them',async()=>{
  const locations=[d=>d,d=>d.sources[0],d=>d.datasets[0],d=>d.views[0],d=>d.annotations[0],d=>d.entities[0],
    d=>(d.assets=[{id:'asset'}])[0],d=>(d.assignment_alternatives=[{id:'alt'}])[0],d=>(d.molecules={m:{smiles:'C'}}).m];
  for(const locate of locations){
    const doc=base();locate(doc).details=null;
    assert.equal(report.safeParse(doc).success,false);
    await assert.rejects(loadDocument(doc),/details.*non-null JSON/);
  }
  const doc=base();doc.views[0].details={nested:Infinity};
  await assert.rejects(loadDocument(doc),error=>error.issues?.some(i=>i.path.join('.')==='views.0.details'));
});

test('nested keys and scalar values are searchable before pagination and field selection',async()=>{
  const pkg=await loadDocument(base()),read=query=>inspectPage(pkg,{section:'annotations',query,fields:['title']});
  for(const query of ['METHOD lorentzian','candidate null','confidence 0.7','reviewed false','A+B'])
    assert.deepEqual(read(query).records,[{id:'a',title:'Peak'}]);
  for(const query of ['[object Object]','not-present','.*']) assert.deepEqual(read(query).records,[]);
  assert.deepEqual(inspectPage(pkg,{section:'annotations',fields:['details']}).records,[{id:'a',details:context}]);
});

test('saved reports reopen JSON details unchanged, including existing strings and empty values',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-json-details-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const doc=base();doc.sources[0].details='Original note';doc.views[0].details=[];doc.entities[0].details=false;
  const first=await loadDocument(doc),filename=path.join(dir,'current.json');
  const stored=materializedDocument(first);await fs.writeFile(filename,JSON.stringify(stored));
  const reopened=await loadPackage(filename);
  assert.deepEqual(materializedDocument(reopened),stored);
  const invalid={...stored,details:null};await fs.writeFile(filename,JSON.stringify(invalid));
  await assert.rejects(loadPackage(filename),/report.details/);
});
