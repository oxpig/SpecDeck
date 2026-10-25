import test from 'node:test';
import assert from 'node:assert/strict';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ObjectStore} from '../plugins/specdeck/src/blob-store.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {loadPackage} from '../plugins/specdeck/src/package.mjs';

const axes={x:{label:'Position',unit:null},y:{label:'Intensity',unit:null}};
const trace=(id='trace',y=[4,5,6])=>({id,kind:'trace',source_ids:[],axes:structuredClone(axes),data:{x:[1,2,3],y}});
const report=(id='sample')=>({format:"specdeck-report", "schema_version": "2.0.0",id,title:id,datasets:[trace()],views:[{id:'line',kind:'line',title:'Trace',series:[{dataset_id:'trace'}]}]});
async function temporary(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-shared-storage-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
function library(root){const lib=new ReportLibrary(root);lib.saveThumbnail=async()=>{};return lib;}
const current=(root,id)=>path.join(root,id,'current.json');
async function objects(root){return (await fs.readdir(path.join(root,'objects'))).filter(name=>/^[a-f0-9]{64}$/.test(name)).sort();}
function doubles(bytes){return Array.from({length:bytes.length/8},(_,i)=>bytes.readDoubleLE(i*8));}

test('portable export exactly preserves float32, grid, image and null gaps independently of the library',async t=>{
  const root=await temporary(t),home=path.join(root,'library'),input=path.join(root,'input');await fs.mkdir(input);
  const floatValues=[1.25,-2.5,3.125],bytes=Buffer.alloc(floatValues.length*4);floatValues.forEach((v,i)=>bytes.writeFloatLE(v,i*4));await fs.writeFile(path.join(input,'y.f32'),bytes);
  const doc=report();doc.datasets=[trace('gaps',[null,5,null]),{...trace('float'),data:{x:[1,2,3],y:{file:'y.f32',dtype:'float32-le',length:3}}},{id:'grid',kind:'grid',source_ids:[],axes:{...structuredClone(axes),z:{label:'Signal',unit:null}},data:{x:[1,2],y:[3,4],z:[1.25,-2.5,3.125,0]}}];
  doc.assets=[{id:'figure',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"><rect width="2" height="3" fill="red"/></svg>').toString('base64')}];
  doc.views=[{id:'gaps',kind:'line',title:'Gaps',series:[{dataset_id:'gaps'}]},{id:'float',kind:'line',title:'Float32',series:[{dataset_id:'float'}]},{id:'grid',kind:'heatmap',title:'Grid',series:[{dataset_id:'grid'}]},{id:'image',kind:'image',title:'Image',asset_id:'figure',alt:'Red rectangle'}];
  const lib=library(home),ref=await lib.open({report:doc,base_dir:input}),{pkg}=await lib.load(ref.report_id);
  const image=Buffer.from(pkg.assets[0].data,'base64');
  assert.equal(pkg.doc.datasets[1].data.y.dtype,'float32-le');
  const gapChunk=doubles(await lib.array(ref.report_id,'gaps','y',ref.revision,0,3));assert.ok(Number.isNaN(gapChunk[0]));assert.equal(gapChunk[1],5);assert.ok(Number.isNaN(gapChunk[2]));
  const exported=await lib.export(ref.report_id,path.join(root,'portable'),ref.revision);
  const portable=JSON.parse(await fs.readFile(exported.package_path,'utf8'));
  assert.equal(portable.datasets[1].data.y.dtype,'float32-le');assert.deepEqual(await fs.readFile(path.join(path.dirname(exported.package_path),portable.datasets[1].data.y.file)),bytes);
  await fs.rm(home,{recursive:true,force:true});await fs.rm(input,{recursive:true,force:true});
  const reopened=await loadPackage(exported.package_path);
  assert.deepEqual(reopened.datasets.get('gaps').data.y,[null,5,null]);assert.deepEqual(reopened.datasets.get('float').data.y,floatValues);assert.deepEqual(reopened.datasets.get('grid').data,{x:[1,2],y:[3,4],z:[1.25,-2.5,3.125,0]});assert.deepEqual(Buffer.from(reopened.assets[0].data,'base64'),image);
  const independent=library(path.join(root,'new-library')),newRef=await independent.open({package_path:exported.package_path});assert.deepEqual(doubles(await independent.array(newRef.report_id,'float','y',newRef.revision,0,3)),floatValues);
});

test('cross-report dedup retains shared objects through Trash and deletion until the last owner disappears',async t=>{
  const root=await temporary(t),lib=library(root),a=await lib.open({report:report('first')}),b=await lib.open({report:report('second')});
  const savedA=JSON.parse(await fs.readFile(current(root,a.report_id),'utf8')),savedB=JSON.parse(await fs.readFile(current(root,b.report_id),'utf8'));
  assert.deepEqual(savedA.datasets[0].data,savedB.datasets[0].data);assert.equal((await objects(root)).length,2);
  await assert.rejects(()=>lib.organize({action:'delete_reports',report_ids:[a.report_id]}),/Trash/);
  await lib.organize({action:'trash_reports',report_ids:[a.report_id,b.report_id]});assert.equal((await lib.cleanup({graceMs:0})).removed,0);
  await lib.organize({action:'delete_reports',report_ids:[a.report_id]});assert.equal((await lib.cleanup({graceMs:0})).removed,0);assert.deepEqual(doubles(await lib.array(b.report_id,'trace','y',b.revision,0,3)),[4,5,6]);
  await lib.organize({action:'delete_reports',report_ids:[b.report_id]});assert.equal((await lib.cleanup({graceMs:0})).removed,2);assert.deepEqual(await objects(root),[]);
});

test('cold admission rejects corrupted same-length evidence even when its valid sidecar remains',async t=>{
  const root=await temporary(t),store=new ObjectStore(root),ref=await store.putArray([1,2,3],root,'test'),bytes=Buffer.alloc(24);bytes.writeDoubleLE(NaN,0);bytes.writeDoubleLE(2,8);bytes.writeDoubleLE(3,16);await fs.writeFile(store.filename(ref.blob),bytes);
  await assert.rejects(()=>new ObjectStore(root).describeArray(ref),/checksum/);
});

test('chunks larger than the byte-cache limit stream one verification and bounded ranged reads',async t=>{
  const root=await temporary(t),writer=new ObjectStore(root,{maxCacheBytes:32}),values=Array.from({length:1024},(_,i)=>i+0.25),ref=await writer.putArray(values,root,'test'),store=new ObjectStore(root,{maxCacheBytes:32});
  const original=fsSync.readSync;let readBytes=0;fsSync.readSync=function(...args){const n=original.apply(this,args);readBytes+=n;return n;};
  try{assert.deepEqual(doubles(await store.arrayChunk(ref,12,4)),values.slice(12,16));const first=readBytes;assert.ok(first<=values.length*8+32);assert.deepEqual(doubles(await store.arrayChunk(ref,50,4)),values.slice(50,54));assert.ok(readBytes-first<=32,'warm chunk must not reread the complete evidence object');}finally{fsSync.readSync=original;}
});

test('null mask validation rejects wrong length, padding, all-null values and gaps on axes',async t=>{
  const root=await temporary(t),store=new ObjectStore(root),ref=await store.putArray([1,2,3],root,'test');
  const short=await store.putBytes(Buffer.alloc(0)),padding=await store.putBytes(Buffer.from([128])),all=await store.putBytes(Buffer.from([7]));
  await assert.rejects(()=>store.describeArray({...ref,nulls:short.blob}),/mask length/);await assert.rejects(()=>store.describeArray({...ref,nulls:padding.blob}),/padding/);await assert.rejects(()=>store.describeArray({...ref,nulls:all.blob}),/no finite/);
  const gapped=await store.putArray([1,null,3],root,'test',{gaps:true});await assert.rejects(()=>store.putArray(gapped,root,'axis'),/null gaps/);
});

test('reading a legacy inline manifest followed by cleanup preserves its current data and revision',async t=>{
  const root=await temporary(t),id='a'.repeat(24);await fs.mkdir(path.join(root,id));await fs.writeFile(current(root,id),JSON.stringify(report()));
  const lib=library(root),before=await lib.state(id);await lib.cleanup({graceMs:0});assert.deepEqual(doubles(await lib.array(id,'trace','y',before.version,0,3)),[4,5,6]);assert.equal((await lib.state(id)).version,before.version);
});

test('stale and invalid replacements leave the committed report intact; orphan imports can be collected',async t=>{
  const root=await temporary(t),lib=library(root),ref=await lib.open({report:report()}),before=await fs.readFile(current(root,ref.report_id),'utf8'),liveObjects=await objects(root);
  await assert.rejects(()=>lib.replace(ref.report_id,{report:report()},'stale'),/Revision conflict/);
  const invalid=report();invalid.datasets[0].data={x:[10,20,30],y:[40,50]};await assert.rejects(()=>lib.replace(ref.report_id,{report:invalid},ref.revision),/lengths differ/);
  assert.equal(await fs.readFile(current(root,ref.report_id),'utf8'),before);assert.equal((await lib.state(ref.report_id)).version,ref.revision);await lib.cleanup({graceMs:0});assert.deepEqual(await objects(root),liveObjects);assert.deepEqual(doubles(await lib.array(ref.report_id,'trace','y',ref.revision,0,3)),[4,5,6]);
});

test('concurrent clients cannot both replace the same revision',async t=>{
  const root=await temporary(t),a=library(root),b=library(root),ref=await a.open({report:report()}),one=report(),two=report();one.title='One';two.title='Two';
  const results=await Promise.allSettled([a.replace(ref.report_id,{report:one},ref.revision),b.replace(ref.report_id,{report:two},ref.revision)]);assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.match(results.find(r=>r.status==='rejected').reason.message,/Revision conflict/);const saved=JSON.parse(await fs.readFile(current(root,ref.report_id),'utf8'));assert.ok(['One','Two'].includes(saved.title));
});

test('portable gapped channels preserve negative zero as well as nulls',async t=>{
  const root=await temporary(t),lib=library(path.join(root,'library')),doc=report();doc.datasets[0].data.y=[-0,1,null];
  const ref=await lib.open({report:doc}),out=await lib.export(ref.report_id,path.join(root,'portable'),ref.revision);
  const pkg=await loadPackage(out.package_path);
  assert.deepEqual(pkg.datasets.get('trace').data.y,[-0,1,null]);
});


test('warm array reads enforce reference length and all readers reject invalid mask padding',async t=>{
  const root=await temporary(t),store=new ObjectStore(root),ref=await store.putArray([1,2,3],root,'test');
  assert.deepEqual(await store.readArray(ref),[1,2,3]);
  await assert.rejects(async()=>store.readArray({...ref,length:1}),/length/i);
  const mask=await store.putBytes(Buffer.from([128])),bad={...ref,nulls:mask.blob};
  await assert.rejects(async()=>store.readArray(bad),/padding/);
  await assert.rejects(async()=>store.arrayChunk(bad,0,3),/padding/);
});

test('pending permanent deletion recovers the whole batch on either side of its organization commit',async t=>{
  for(const committed of [false,true]){
    const root=path.join(await temporary(t),String(committed)),lib=library(root);
    const a=await lib.open({report:report('a')}),b=await lib.open({report:report('b')}),survivor=await lib.open({report:report('survivor')});
    await lib.organize({action:'trash_reports',report_ids:[a.report_id,b.report_id]});
    for(const ref of [a,b])await fs.rename(lib.directory(ref.report_id),path.join(root,'.deleting-'+ref.report_id+'-1234'));
    if(committed){const file=path.join(root,'organization.json'),org=JSON.parse(await fs.readFile(file,'utf8'));for(const ref of [a,b])delete org.reports[ref.report_id];await fs.writeFile(file,JSON.stringify(org));}
    const cold=library(root),rows=await cold.list({folder:'trash'});
    assert.equal(rows.total,committed?0:2);
    assert.equal((await cold.cleanup({graceMs:0})).removed,0);
    assert.deepEqual(doubles(await cold.array(survivor.report_id,'trace','y',survivor.revision,0,3)),[4,5,6]);
    assert.equal((await fs.readdir(root)).some(name=>name.startsWith('.deleting-')),false);
    if(!committed)for(const ref of [a,b])assert.deepEqual(doubles(await cold.array(ref.report_id,'trace','y',ref.revision,0,3)),[4,5,6]);
  }
});

test('an unpublished initial import is excluded from discovery and safely collected',async t=>{
  const root=await temporary(t),stage=path.join(root,'.import-report-1234');await fs.mkdir(stage);await fs.writeFile(path.join(stage,'incomplete'),'partial');await fs.utimes(stage,1,1);
  const lib=library(root),rows=await lib.list();assert.equal(rows.total,0);assert.equal(rows.unavailable?.length??0,0);
  await lib.cleanup({graceMs:0});await assert.rejects(fs.access(stage),{code:'ENOENT'});
});


test('exporting a report without images does not introduce metadata or change replacement revision',async t=>{
 const root=await temporary(t),lib=library(path.join(root,'library')),ref=await lib.open({report:report()});
 const out=await lib.export(ref.report_id,path.join(root,'portable'),ref.revision);
 const doc=JSON.parse(await fs.readFile(out.package_path,'utf8'));assert.equal(Object.hasOwn(doc,'assets'),false);
 const replaced=await lib.replace(ref.report_id,{package_path:out.package_path},ref.revision);assert.equal(replaced.revision,ref.revision);
});


test('fractional SVG dimensions survive cold reopening, edits and portable export',async t=>{
 const root=await temporary(t),home=path.join(root,'library'),lib=library(home),svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10.5 20.25"><rect width="10.5" height="20.25"/></svg>';
 const doc={format:"specdeck-report", "schema_version": "2.0.0",id:'fractional',title:'Figure',datasets:[],assets:[{id:'figure',data:Buffer.from(svg).toString('base64')}],views:[{id:'image',kind:'image',title:'Figure',asset_id:'figure',alt:'Figure'}]};
 const ref=await lib.open({report:doc}),cold=library(home),state=await cold.state(ref.report_id);
 assert.equal(state.assets[0].width,10.5);assert.equal(state.assets[0].height,20.25);
 const edit=await cold.mutate(ref.report_id,{base_revision:ref.revision,edit:{title:'Updated'}});
 const out=await cold.export(ref.report_id,path.join(root,'export'),edit.revision),reopened=await loadPackage(out.package_path);
 assert.equal(reopened.assets[0].width,10.5);assert.equal(reopened.assets[0].height,20.25);assert.equal(reopened.doc.title,'Updated');
 const asset=await cold.asset(ref.report_id,'figure',edit.revision);assert.match(Buffer.from(asset.data,'base64').toString(),/10.5 20.25/);
});


test('library rebuild recovers a committed revision from the manifest without reading evidence',async t=>{
 const root=await temporary(t),lib=library(root),ref=await lib.open({report:report()}),infoFile=path.join(root,ref.report_id,'info.json'),oldInfo=await fs.readFile(infoFile);
 const doc=report();doc.title='Committed after crash';doc.datasets[0].data.y=[null,10,20];
 const changed=await lib.replace(ref.report_id,{report:doc},ref.revision);
 await fs.writeFile(infoFile,oldInfo);await fs.rm(path.join(root,ref.report_id,'catalogue.json'),{force:true});
 const cold=library(root);cold.store.readArray=()=>{throw new Error('Catalogue must not decode evidence');};cold.store.readBytesSync=()=>{throw new Error('Catalogue must not read evidence');};
 const result=await cold.list();assert.equal(result.reports[0].revision,changed.revision);assert.equal(result.reports[0].title,doc.title);
 assert.equal(JSON.parse(await fs.readFile(infoFile,'utf8')).revision,changed.revision);
 assert.equal((await library(root).list()).reports[0].revision,changed.revision);
});

for(const target of ['array','mask','asset'])test('malformed '+target+' blob identifiers stop collection without deleting evidence',async t=>{
 const root=await temporary(t),lib=library(root),doc=report();doc.datasets[0].data.y=[4,null,6];
 doc.assets=[{id:'image',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="3"/>').toString('base64')}];
 const ref=await lib.open({report:doc}),file=current(root,ref.report_id),saved=JSON.parse(await fs.readFile(file));
 const expected=await objects(root),channel=saved.datasets[0].data.y;
 const container=target==='asset'?saved.assets[0]:channel,key=target==='mask'?'nulls':'blob',valid=container[key];
 for(const malformed of [[valid],{toString:valid},null,42]) {
  container[key]=malformed;await fs.writeFile(file,JSON.stringify(saved));
  await assert.rejects(()=>lib.cleanup({graceMs:0}),{code:'invalid_report'});
  assert.deepEqual(await objects(root),expected);
 }
 container[key]=valid;await fs.writeFile(file,JSON.stringify(saved));assert.equal((await lib.cleanup({graceMs:0})).removed,0);
});
