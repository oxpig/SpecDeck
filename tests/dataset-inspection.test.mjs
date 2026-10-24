import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
const axes={x:{label:'Time',unit:'min'},y:{label:'Intensity',unit:null}};
const trace=(x=[5,3,3,4,1],y=[10,null,-2,42,8])=>({id:'d',kind:'trace',source_ids:[],axes,data:{x,y}});
const report=d=>({id:'inspection-test',title:'Synthetic inspection fixture',datasets:[d],views:[{id:'v',title:'Test data',kind:d.kind==='grid'?'heatmap':d.kind==='table'?'table':'line',...(d.kind==='table'?{dataset_id:d.id}:{series:[{dataset_id:d.id}]})}]});
const digest=b=>crypto.createHash('sha256').update(b).digest('hex');
async function setup(t,d=trace(),base_dir) {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-inspect-dataset-'));
 const lib=new ReportLibrary(path.join(root,'library'));lib.saveThumbnail=async()=>{};
 t.after(async()=>{clearTimeout(lib.cleanupTimer);await fs.rm(root,{recursive:true,force:true});});
 const saved=await lib.open({report:report(d),...(base_dir?{base_dir}:{})});
 return {root,lib,saved,query:{dataset_id:'d',expected_revision:saved.revision}};
}
const pins=async lib=>(await fs.readdir(lib.root)).filter(n=>n.startsWith('.export-pin-'));
async function manifest(result){return JSON.parse(await fs.readFile(result.manifest_path,'utf8'));}

test('inline exact reads preserve repeated/reversing coordinates, signed values, gaps and stored revision',async t=>{
 const {lib,saved,query}=await setup(t);
 lib.load=()=>{throw Error('must not load plots, integrals or drawings');};lib.store.clear();
 lib.store.readArray=()=>{throw Error('must not decode a complete stored array');};
 const all=await lib.dataset(saved.report_id,query);
 assert.deepEqual(all.data,trace().data);assert.equal(all.report_id,saved.report_id);assert.equal(all.revision,saved.revision);
 assert.deepEqual(all.axes,axes);assert.equal(all.selection.complete,true);
 const region=await lib.dataset(saved.report_id,{...query,bounds:{x:[3,4]}});
 assert.deepEqual(region.data,{x:[3,3,4],y:[null,-2,42]});assert.deepEqual(region.selection.returned_shape,[3]);
 assert.equal(lib.store.cacheBytes,0);assert.deepEqual(await pins(lib),[]);
});

test('grid reads preserve descending axes, row-major values and single-coordinate selections',async t=>{
 const d={id:'d',kind:'grid',source_ids:[],axes:{...axes,z:{label:'Signal',unit:null}},data:{x:[30,20,10],y:[2,1],z:[0,1,-2,3,-4,5]}};
 const {root,lib,saved,query}=await setup(t,d);
 const bounds={x:[10,20],y:[1,1]},r=await lib.dataset(saved.report_id,{...query,bounds});
 assert.deepEqual(r.data,{x:[20,10],y:[1],z:[-4,5]});assert.deepEqual(r.selection.returned_shape,[1,2]);
 const file=await manifest(await lib.dataset(saved.report_id,{...query,bounds,output_dir:path.join(root,'grid')}));
 for(const axis of ['x','y','z']){const bytes=await fs.readFile(path.join(root,'grid',file.data[axis].file));assert.deepEqual(Array.from({length:file.data[axis].length},(_,i)=>bytes.readDoubleLE(i*8)),r.data[axis]);assert.equal(digest(bytes),file.data[axis].sha256);}
});

test('full and cropped float32 files preserve numerical bytes and repack gaps across block boundaries',async t=>{
 const input=await fs.mkdtemp(path.join(os.tmpdir(),'sd-inspect-f32-'));t.after(()=>fs.rm(input,{recursive:true,force:true}));
 const n=65555,bytes=Buffer.alloc(n*4),mask=Buffer.alloc(Math.ceil(n/8)),x=[];
 for(let i=0;i<n;i++){x.push(i%7);bytes.writeFloatLE(i%13===0?-0:i%39-19.25,i*4);if(i%13===0)mask[i>>3]|=1<<(i&7);}
 await fs.writeFile(path.join(input,'y.bin'),bytes);await fs.writeFile(path.join(input,'mask'),mask);
 const {root,lib,saved,query}=await setup(t,trace(x,{file:'y.bin',dtype:'float32-le',length:n,nulls:{file:'mask'}}),input);
 lib.store.clear();
 const full=await manifest(await lib.dataset(saved.report_id,{...query,output_dir:path.join(root,'full')}));
 assert.equal(full.data.y.dtype,'float32-le');assert.deepEqual(await fs.readFile(path.join(root,'full','y.bin')),bytes);
 assert.deepEqual(await fs.readFile(path.join(root,'full','y.nulls')),mask);
 const selected=[];for(let i=0;i<n;i++)if(x[i]>=2&&x[i]<=4)selected.push(i);
 const expected=Buffer.concat(selected.map(i=>bytes.subarray(i*4,(i+1)*4))),expectedMask=Buffer.alloc(Math.ceil(selected.length/8));
 selected.forEach((i,j)=>{if(mask[i>>3]&(1<<(i&7)))expectedMask[j>>3]|=1<<(j&7);});
 const crop=await manifest(await lib.dataset(saved.report_id,{...query,bounds:{x:[2,4]},output_dir:path.join(root,'crop')}));
 assert.deepEqual(await fs.readFile(path.join(root,'crop','y.bin')),expected);assert.deepEqual(await fs.readFile(path.join(root,'crop','y.nulls')),expectedMask);
 assert.equal(crop.data.y.sha256,digest(expected));assert.equal(crop.data.y.nulls.sha256,digest(expectedMask));assert.equal(crop.data.y.length,selected.length);
 assert.equal(lib.store.cacheBytes,0);assert.deepEqual(await pins(lib),[]);
});

test('limits reject large inline reads without truncation, while file output remains available',async t=>{
 const x=Array.from({length:2001},(_,i)=>i),{root,lib,saved,query}=await setup(t,trace(x,x));
 await assert.rejects(lib.dataset(saved.report_id,query),{code:'dataset_too_large'});
 const small=await lib.dataset(saved.report_id,{...query,bounds:{x:[0,1999]}});assert.equal(small.data.x.length,2000);
 const out=await lib.dataset(saved.report_id,{...query,output_dir:path.join(root,'all')});assert.equal(out.data,undefined);assert.equal((await manifest(out)).data.x.length,2001);
 assert.ok(Buffer.byteLength(JSON.stringify(out))<2048);assert.deepEqual(await pins(lib),[]);
});

test('invalid, empty, stale and unsupported reads release pins and create no output',async t=>{
 const {root,lib,saved,query}=await setup(t);
 for(const bounds of [{x:[9,10]},{x:[4,3]},{y:[0,1]},{x:[NaN,4]}]) {
  await assert.rejects(lib.dataset(saved.report_id,{...query,bounds,output_dir:path.join(root,'absent')}));
  await assert.rejects(fs.stat(path.join(root,'absent')),{code:'ENOENT'});assert.deepEqual(await pins(lib),[]);
 }
 await assert.rejects(lib.dataset(saved.report_id,{...query,expected_revision:'stale'}),{
  code:'revision_conflict',expected_revision:'stale',current_revision:saved.revision,
  recovery:'Inspect the report again and retry with the current revision.',
 });
 await assert.rejects(lib.dataset(saved.report_id,{...query,dataset_id:'unknown'}),/Unknown dataset_id/);
 await assert.rejects(lib.dataset(saved.report_id,{...query,output_dir:'relative'}),/absolute/);
 const table={id:'d',kind:'table',source_ids:[],columns:[{id:'x',label:'x',type:'number'}],data:{rows:[{id:'a',values:{x:1}}]}};
 const b=await setup(t,table);await assert.rejects(b.lib.dataset(b.saved.report_id,b.query),{code:'dataset_kind_unsupported'});
});

test('inline serialized-byte budget includes metadata and selected values',async t=>{
 const values=Array.from({length:2000},(_,i)=>1.2345678901234567e-100*(i+1));
 const d=trace(values,values);d.axes={...axes,x:{label:'x'.repeat(80000),unit:null}};
 const {lib,saved,query}=await setup(t,d);
 await assert.rejects(lib.dataset(saved.report_id,query),{code:'dataset_too_large'});
 assert.deepEqual(await pins(lib),[]);
});

test('existing directories are untouched and failed copies clean up only owned output',async t=>{
 const {root,lib,saved,query}=await setup(t),out=path.join(root,'out');
 await fs.mkdir(out);await fs.writeFile(path.join(out,'keep'),'untouched');
 await assert.rejects(lib.dataset(saved.report_id,{...query,output_dir:out}),{
  code:'output_exists',path:out,recovery:'Choose a new directory; existing files were not changed.',
 });
 assert.equal(await fs.readFile(path.join(out,'keep'),'utf8'),'untouched');
 const copy=lib.store.copyTo.bind(lib.store);let calls=0;
 lib.store.copyTo=async(...a)=>{if(++calls===2)throw Error('injected failure');return copy(...a);};
 const fail=path.join(root,'failed');await assert.rejects(lib.dataset(saved.report_id,{...query,output_dir:fail}),/injected failure/);
 await assert.rejects(fs.stat(fail),{code:'ENOENT'});assert.deepEqual(await pins(lib),[]);
 calls=0;
 lib.store.copyTo=async(...a)=>{if(++calls===2){await fs.writeFile(path.join(path.dirname(a[1]),'keep'),'another writer');throw Error('injected failure');}return copy(...a);};
 await assert.rejects(lib.dataset(saved.report_id,{...query,output_dir:fail}),/injected failure/);
 assert.deepEqual(await fs.readdir(fail),['keep']);assert.equal(await fs.readFile(path.join(fail,'keep'),'utf8'),'another writer');
});

test('same-length corruption is rejected for inline and full-file inspection without publishing a manifest',async t=>{
 const {root,lib,saved,query}=await setup(t),doc=JSON.parse(await fs.readFile(path.join(lib.root,saved.report_id,'current.json')));
 const file=lib.store.filename(doc.datasets[0].data.y.blob),bytes=await fs.readFile(file);bytes[0]^=1;await fs.writeFile(file,bytes);
 await assert.rejects(lib.dataset(saved.report_id,query),/checksum/);
 const out=path.join(root,'bad');await assert.rejects(lib.dataset(saved.report_id,{...query,output_dir:out}),/checksum/);
 await assert.rejects(fs.stat(out),{code:'ENOENT'});assert.deepEqual(await pins(lib),[]);
});

for(const action of ['replace','delete'])test('inspection snapshot survives '+action+' and garbage collection without holding the report lock',async t=>{
 const {root,lib,saved,query}=await setup(t);
 let enter,release,first=true;const entered=new Promise(r=>enter=r),gate=new Promise(r=>release=r),copy=lib.store.copyTo.bind(lib.store);
 lib.store.copyTo=async(...a)=>{if(first){first=false;enter();await gate;}return copy(...a);};
 const running=lib.dataset(saved.report_id,{...query,output_dir:path.join(root,'snapshot')});await entered;
 const other=new ReportLibrary(lib.root);other.saveThumbnail=async()=>{};t.after(()=>clearTimeout(other.cleanupTimer));
 let timer;
 try {
  const mutate=async()=>{
   if(action==='replace')await other.replace(saved.report_id,{report:report(trace([1,2,3],[7,8,9]))},saved.revision);
   else {await other.organize({action:'trash_reports',report_ids:[saved.report_id]});await other.organize({action:'delete_reports',report_ids:[saved.report_id]});}
   await other.cleanup({graceMs:0});
  };
  await Promise.race([mutate(),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('inspection holds the library lock')),2000))]);
 }finally{clearTimeout(timer);release();}
 const result=await running,m=await manifest(result);assert.equal(result.revision,saved.revision);
 assert.deepEqual(await fs.readFile(path.join(root,'snapshot','y.nulls')),Buffer.from([2]));assert.equal(m.data.y.length,5);assert.deepEqual(await pins(lib),[]);
});
