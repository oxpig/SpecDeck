import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function fixture(t,{dtype='float32-le',length=4*1024*1024/4+9,gaps=true}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-stream-import-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const width=dtype==='float32-le'?4:8,bytes=Buffer.alloc(length*width),mask=Buffer.alloc(Math.ceil(length/8));for(let i=0;i<length;i++)width===4?bytes.writeFloatLE(i,i*width):bytes.writeDoubleLE(i,i*width);
 if(gaps)for(const i of [0,7,8,length-1])mask[i>>3]|=1<<(i&7);
 await fs.writeFile(path.join(root,'values'),bytes);await fs.writeFile(path.join(root,'mask'),mask);
 const value={file:'values',dtype,length,sha256:hash(bytes)},doc={format:"specdeck-report", "schema_version": "1.0.0",id:'stream',title:'Stream',datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'x',unit:null},y:{label:'y',unit:null}},data:{x:value,y:{...value,...(gaps?{nulls:{file:'mask',sha256:hash(mask)}}:{})}}}],views:[{id:'v',kind:'line',title:'Trace',series:[{dataset_id:'d'}]}]};
 const lib=new ReportLibrary(path.join(root,'library'));lib.saveThumbnail=async()=>{};return {root,lib,doc,bytes,mask};
}
for(const dtype of ['float32-le','float64-le'])test('streaming '+dtype+' admission preserves chunk boundary bytes without materializing arrays or masks',async t=>{
 const {root,lib,doc,bytes,mask}=await fixture(t,{dtype,length:4*1024*1024/(dtype==='float32-le'?4:8)+9}),read=fsSync.readFileSync;
 const original=lib.store.readArray;lib.store.readArray=()=>{throw new Error('ingestion must not materialize numerical arrays');};
 fsSync.readFileSync=(file,...args)=>{assert.ok(!/[/\\]objects[/\\][a-f0-9]{64}$/.test(String(file)),'ingestion must not read a whole stored object');return read(file,...args);};
 let opened;try{opened=await lib.open({report:doc,base_dir:root});}finally{fsSync.readFileSync=read;lib.store.readArray=original;}
 const saved=JSON.parse(await fs.readFile(path.join(lib.root,opened.report_id,'current.json'),'utf8')),y=saved.datasets[0].data.y;
 assert.deepEqual(await fs.readFile(lib.store.filename(y.blob)),bytes);assert.deepEqual(await fs.readFile(lib.store.filename(y.nulls)),mask);assert.equal(lib.store.cacheBytes,0);
 const cold=new ReportLibrary(lib.root);cold.saveThumbnail=async()=>{};await cold.load(opened.report_id);assert.equal(cold.store.cacheBytes,0);
 const output=await lib.export(opened.report_id,path.join(root,'out'));assert.ok(output.package_path);
});

test('one import reuses identical files, but the next import revalidates modified sources',async t=>{
 const {root,lib,doc}=await fixture(t,{length:9,gaps:false});let writes=0;const open=fs.open;
 fs.open=async(file,...args)=>{if(/[/\\]\.import-[a-f0-9-]+$/.test(String(file))&&args[0]==='wx')writes++;return open(file,...args);};
 let first;try{first=await lib.open({report:doc,base_dir:root});}finally{fs.open=open;}
 // One numerical staging file, not a second admission of the same descriptor.
 assert.equal(writes,1);
 const bytes=Buffer.alloc(36);for(let i=0;i<9;i++)bytes.writeFloatLE(i+10,i*4);await fs.writeFile(path.join(root,'values'),bytes);
 const next=structuredClone(doc);for(const v of Object.values(next.datasets[0].data))v.sha256=hash(bytes);
 const second=await lib.replace(first.report_id,{report:next,base_dir:root},first.revision);assert.notEqual(second.revision,first.revision);
 const {pkg}=await lib.load(first.report_id);assert.deepEqual(pkg.datasets.get('d').data.y,[10,11,12,13,14,15,16,17,18]);
});

test('short reads across a numerical chunk and mask boundary preserve exact bytes',async t=>{
 const {root,lib,doc,bytes}=await fixture(t),open=fs.open;
 fs.open=async(file,...args)=>{const h=await open(file,...args);if(path.basename(file)==='values'||path.basename(file)==='mask'){const read=h.read.bind(h);h.read=(b,o,l,p)=>read(b,o,Math.min(l,997),p);}return h;};
 try{const ref=await lib.open({report:doc,base_dir:root}),{pkg}=await lib.load(ref.report_id);assert.deepEqual(await fs.readFile(lib.store.filename(pkg.doc.datasets[0].data.y.blob)),bytes);}finally{fs.open=open;}
});

test('late non-finite masked samples and output failures reject without changing saved reports',async t=>{
 const {root,lib,doc,bytes}=await fixture(t),ref=await lib.open({report:doc,base_dir:root}),file=path.join(lib.root,ref.report_id,'current.json'),before=await fs.readFile(file);
 bytes.writeFloatLE(NaN,bytes.length-4);await fs.writeFile(path.join(root,'values'),bytes);const bad=structuredClone(doc);for(const v of Object.values(bad.datasets[0].data))delete v.sha256;
 await assert.rejects(()=>lib.replace(ref.report_id,{report:bad,base_dir:root},ref.revision),/finite numbers/);assert.deepEqual(await fs.readFile(file),before);
 assert.deepEqual((await fs.readdir(lib.store.root)).filter(n=>n.startsWith('.import-')),[]);await assert.rejects(fs.access(path.join(lib.root,'server.lock')),{code:'ENOENT'});
});

for(const dtype of ['float32-le','float64-le'])test('bounded decoded warming preserves computed integrals for '+dtype,async t=>{
 const {root,lib,doc}=await fixture(t,{dtype,length:33});
 doc.annotations=[{id:'area',title:'Area',summary:'Computed area',anchor:{dataset_id:'d',kind:'region',coordinates:{x:[1.25,5.25]}},integral:{mode:'computed',baseline:{kind:'none'}}}];
 const original=lib.store.readBytesSync;lib.store.readBytesSync=()=>{throw new Error('known computed data should already be decoded');};
 let ref;try{ref=await lib.open({report:doc,base_dir:root});}finally{lib.store.readBytesSync=original;}
 const {pkg}=await lib.load(ref.report_id);assert.equal(pkg.integrals.get('area').area,13);assert.ok(lib.store.cacheBytes<=lib.store.maxCacheBytes);
 const cold=new ReportLibrary(lib.root);cold.saveThumbnail=async()=>{};cold.store.maxCacheBytes=0;
 const recovered=await cold.load(ref.report_id);assert.equal(recovered.pkg.integrals.get('area').area,pkg.integrals.get('area').area);
});
