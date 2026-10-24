import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {ObjectStore} from '../plugins/specdeck/src/blob-store.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {loadPackage} from '../plugins/specdeck/src/package.mjs';
import {exportStoredReport} from '../plugins/specdeck/src/report-storage.mjs';
import {report as schema} from '../plugins/specdeck/src/report-schema.mjs';

const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function temporary(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-portable-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
const library=root=>{const lib=new ReportLibrary(root);lib.saveThumbnail=async()=>{};return lib;};
const report=(y,length)=>({format:"specdeck-report", "schema_version": "1.0.0",id:'portable',title:'Portable test',datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Position',unit:null},y:{label:'Signal',unit:null}},data:{x:Array.from({length},(_,i)=>i),y}}],views:[{id:'line',kind:'line',title:'Trace',series:[{dataset_id:'trace'}]}]});
async function fixture(root,dtype,values,mask){
  const width=dtype==='float32-le'?4:8,bytes=Buffer.alloc(values.length*width);
  values.forEach((v,i)=>width===4?bytes.writeFloatLE(v,i*width):bytes.writeDoubleLE(v,i*width));
  await fs.writeFile(path.join(root,'values'),bytes);
  const ref={file:'values',dtype,length:values.length,sha256:hash(bytes)};
  if(mask){await fs.writeFile(path.join(root,'mask'),mask);ref.nulls={file:'mask',sha256:hash(mask)};}
  return {bytes,ref,doc:report(ref,values.length)};
}
for(const dtype of ['float32-le','float64-le'])for(const variant of ['no-mask','gaps','zero-mask'])test(`portable ${dtype} ${variant}: exact bytes, identity, independent reopen and no-op replacement`,async t=>{
  const root=await temporary(t),values=[-0,2**-149,0.1,99,-3,3.4028234663852886e38,0,42,7];
  const mask=variant==='no-mask'?undefined:Buffer.from(variant==='gaps'?[8,1]:[0,0]);
  const {bytes,doc}=await fixture(root,dtype,values,mask);schema.parse(doc);
  const lib=library(path.join(root,'library')),opened=await lib.open({report:doc,base_dir:root});
  const before=(await lib.load(opened.report_id)).pkg;
  const expected=before.datasets.get('trace').data.y;
  const out=await lib.export(opened.report_id,path.join(root,'export'),opened.revision),portable=JSON.parse(await fs.readFile(out.package_path,'utf8'));
  schema.parse(portable);
  const ref=portable.datasets[0].data.y;
  assert.equal(ref.dtype,dtype);
  assert.deepEqual(await fs.readFile(path.join(root,'export',ref.file)),bytes);
  if(mask)assert.deepEqual(await fs.readFile(path.join(root,'export',ref.nulls.file)),mask);
  else assert.equal(ref.nulls,undefined);
  assert.deepEqual((await loadPackage(out.package_path)).datasets.get('trace').data.y,expected);
  const replaced=await lib.replace(opened.report_id,{package_path:out.package_path},opened.revision);
  assert.equal(replaced.revision,opened.revision,'lossless replacement is a no-op');
  const originalRef=before.doc.datasets[0].data.y;
  await fs.rm(lib.root,{recursive:true,force:true});await fs.rm(path.join(root,'values'));await fs.rm(path.join(root,'mask'),{force:true});
  const independent=library(path.join(root,'independent')),again=await independent.open({package_path:out.package_path});
  const reopened=(await independent.load(again.report_id)).pkg;
  assert.deepEqual(reopened.doc.datasets[0].data.y,originalRef);
  assert.deepEqual(reopened.datasets.get('trace').data.y,expected);
});

test('portable masks preserve boundaries across numerical chunk sizes without JSON expansion',async t=>{
  const root=await temporary(t),length=65545,values=Array.from({length},(_,i)=>i*.125),mask=Buffer.alloc(Math.ceil(length/8));
  for(const i of [0,7,8,65535,65536,length-1])mask[i>>3]|=1<<(i&7);
  const {doc,bytes}=await fixture(root,'float32-le',values,mask),lib=library(path.join(root,'library'));
  const ref=await lib.open({report:doc,base_dir:root}),out=await lib.export(ref.report_id,path.join(root,'export'),ref.revision);
  assert.ok((await fs.stat(out.package_path)).size<2000,'report contains descriptors, not numerical JSON');
  const portable=JSON.parse(await fs.readFile(out.package_path,'utf8')),y=portable.datasets[0].data.y;
  assert.deepEqual(await fs.readFile(path.join(root,'export',y.file)),bytes);
  assert.deepEqual(await fs.readFile(path.join(root,'export',y.nulls.file)),mask);
  const reopened=await loadPackage(out.package_path),actual=reopened.datasets.get('trace').data.y;
  assert.deepEqual(actual,values.map((v,i)=>mask[i>>3]&(1<<(i&7))?null:v));
});

test('both import paths reject malformed masks and non-finite hidden samples',async t=>{
  const root=await temporary(t),base=await fixture(root,'float32-le',[1,2,3],Buffer.from([2]));
  const outside=path.join(await temporary(t),'outside');await fs.writeFile(outside,Buffer.from([2]));
  for(const [name,change,pattern] of [
    ['length',async d=>{await fs.writeFile(path.join(root,'bad-mask'),Buffer.alloc(0));d.nulls={file:'bad-mask'};},/mask length/],
    ['padding',async d=>{await fs.writeFile(path.join(root,'bad-mask'),Buffer.from([128]));d.nulls={file:'bad-mask'};},/padding/],
    ['all-null',async d=>{await fs.writeFile(path.join(root,'bad-mask'),Buffer.from([7]));d.nulls={file:'bad-mask'};},/no finite/],
    ['checksum',async d=>{d.nulls.sha256='0'.repeat(64);},/checksum/],
    ['descriptor',async d=>{d.nulls={file:'mask',unknown:true};},/descriptor|Unrecognized|Invalid input/],
    ['null',async d=>{d.nulls=null;},/descriptor|Invalid input/],
    ['outside',async d=>{d.nulls={file:outside};},/inside package/],
    ['symlink',async d=>{await fs.symlink(outside,path.join(root,'outside-link'));d.nulls={file:'outside-link'};},/inside package/],
    ['masked NaN',async d=>{const bytes=Buffer.from(base.bytes);bytes.writeFloatLE(NaN,4);await fs.writeFile(path.join(root,'bad-values'),bytes);d.file='bad-values';delete d.sha256;},/finite/],
    ['masked Infinity',async d=>{const bytes=Buffer.from(base.bytes);bytes.writeFloatLE(Infinity,4);await fs.writeFile(path.join(root,'bad-values'),bytes);d.file='bad-values';delete d.sha256;},/finite/],
  ]){
    const ref=structuredClone(base.ref);await change(ref);const doc=report(ref,3),file=path.join(root,'report.json');await fs.writeFile(file,JSON.stringify(doc));
    await assert.rejects(()=>loadPackage(file),pattern,name+' standalone');
    await assert.rejects(()=>library(path.join(root,'lib-'+name)).open({report:doc,base_dir:root}),pattern,name+' managed');
  }
  const badAxis=structuredClone(base.doc);badAxis.datasets[0].data.x=badAxis.datasets[0].data.y;badAxis.datasets[0].data.y=[1,2,3];
  await fs.writeFile(path.join(root,'report.json'),JSON.stringify(badAxis));
  await assert.rejects(()=>loadPackage(path.join(root,'report.json')),/finite|gaps/);
  await assert.rejects(()=>library(path.join(root,'axis')).open({report:badAxis,base_dir:root}),/gaps/);
});

// Patch file handles only inside serial tests, to exercise real short I/O and failures.
async function interceptOpen(wrap,run){const original=fs.open;fs.open=async(...args)=>wrap(await original(...args),...args);try{return await run();}finally{fs.open=original;}}
function handleProxy(handle,methods){return new Proxy(handle,{get(target,key){return methods[key]??(typeof target[key]==='function'?target[key].bind(target):target[key]);}});}
async function stored(root,size=35001){const store=new ObjectStore(path.join(root,'objects')),bytes=Buffer.alloc(size,123),ref=await store.putBytes(bytes);return {store,bytes,blob:ref.blob};}

test('verified copying handles short reads and writes, without whole-file reads or cache growth',async t=>{
  const root=await temporary(t),{store,bytes,blob}=await stored(root),dest=path.join(root,'copied');store.clear();
  store.readBytes=store.readBytesSync=()=>{throw Error('export must not read a whole file');};
  let reads=0,writes=0;
  await interceptOpen((handle,file,flags)=>file===store.filename(blob)?handleProxy(handle,{read:async(buffer,offset,length,position)=>{reads++;return handle.read(buffer,offset,Math.min(length,997),position);}}):flags==='wx'?handleProxy(handle,{write:async(buffer,offset,length,position)=>{writes++;return handle.write(buffer,offset,Math.min(length,113),position);}}):handle,()=>store.copyTo(blob,dest));
  assert.ok(reads>30&&writes>300);assert.deepEqual(await fs.readFile(dest),bytes);assert.equal(store.cacheBytes,0);
});

test('export bounds each read independently of object size and deduplicates binary files',async t=>{
  const root=await temporary(t),{store,bytes,blob}=await stored(root,3*1024*1024+7),output=path.join(root,'export');store.clear();
  const ref={blob,dtype:'float32-le',length:1},doc={datasets:[{id:'a',data:{x:ref,y:ref}},{id:'b',data:{x:ref}}]};let reads=0;
  await interceptOpen((handle,file)=>file===store.filename(blob)?handleProxy(handle,{read:async(buffer,offset,length,position)=>{assert.ok(buffer.length<=1024*1024);reads++;return handle.read(buffer,offset,length,position);}}):handle,()=>exportStoredReport({doc},store,output));
  assert.equal(reads,5);assert.equal((await fs.readdir(path.join(output,'data'))).length,1);assert.equal(store.cacheBytes,0);
  assert.deepEqual(await fs.readFile(path.join(output,'data',blob.slice(7))),bytes);
});

test('copy failures clean only newly created files, including cancellation and zero-byte writes',async t=>{
  const root=await temporary(t),{store,blob}=await stored(root),dest=path.join(root,'copy');
  await fs.writeFile(dest,'keep me');await assert.rejects(()=>store.copyTo(blob,dest),{code:'EEXIST'});assert.equal(await fs.readFile(dest,'utf8'),'keep me');await fs.rm(dest);
  for(const mode of ['zero-write','write-error','abort','source-shrink','source-grow']){
    const {store:source,blob:ref}=await stored(path.join(root,mode));const controller=new AbortController();let changed=false;
    await interceptOpen((handle,file,flags)=>{
      if(flags==='wx')return handleProxy(handle,{write:async(...args)=>{
        if(mode==='zero-write')return {bytesWritten:0};
        if(mode==='write-error')throw Object.assign(Error('disk full'),{code:'ENOSPC'});
        const result=await handle.write(...args);if(mode==='abort')controller.abort();
        if(!changed&&mode==='source-shrink'){await fs.truncate(source.filename(ref),1);changed=true;}
        if(!changed&&mode==='source-grow'){await fs.appendFile(source.filename(ref),'changed');changed=true;}
        return result;
      }});return handle;
    },async()=>{await assert.rejects(()=>source.copyTo(ref,dest,{signal:controller.signal}));});
    await assert.rejects(fs.access(dest),{code:'ENOENT'},mode);
  }
});

test('corruption and source symlinks never publish an export manifest or retain partial output',async t=>{
  const root=await temporary(t),{store,blob}=await stored(root),file=store.filename(blob),output=path.join(root,'export'),doc={datasets:[{data:{y:{blob,dtype:'float32-le',length:1}}}]};
  await fs.writeFile(file,Buffer.alloc(35001,124));
  await assert.rejects(()=>exportStoredReport({doc},store,output),/checksum/);await assert.rejects(fs.access(output),{code:'ENOENT'});
  const target=path.join(root,'external');await fs.rename(file,target);await fs.symlink(target,file);
  await assert.rejects(()=>exportStoredReport({doc},store,output),/regular file/);await assert.rejects(fs.access(output),{code:'ENOENT'});
  assert.equal((await fs.stat(target)).size,35001);
});

test('manifest is published only after all copied objects verify; existing export directories survive',async t=>{
  const root=await temporary(t),{store,blob}=await stored(root),output=path.join(root,'export'),doc={datasets:[{data:{y:{blob,dtype:'float32-le',length:1}}}]};
  const copy=store.copyTo.bind(store);store.copyTo=async(...args)=>{await assert.rejects(fs.access(path.join(output,'report.json')),{code:'ENOENT'});await copy(...args);};
  await exportStoredReport({doc},store,output);const before=await fs.readFile(path.join(output,'report.json'));
  await assert.rejects(()=>exportStoredReport({doc},store,output),{code:'EEXIST'});assert.deepEqual(await fs.readFile(path.join(output,'report.json')),before);
});

test('failed copy and export preserve unrelated replacement destinations',async t=>{
  const root=await temporary(t),{store,blob}=await stored(root),dest=path.join(root,'copy');
  await interceptOpen((handle,file)=>file===dest?handleProxy(handle,{write:async()=>{await fs.unlink(dest);await fs.writeFile(dest,'foreign data');throw Error('injected failure');}}):handle,()=>assert.rejects(()=>store.copyTo(blob,dest),/injected failure/));
  assert.equal(await fs.readFile(dest,'utf8'),'foreign data');
  const output=path.join(root,'export'),moved=path.join(root,'moved');
  const replaced={copyTo:async()=>{await fs.rename(output,moved);await fs.mkdir(output);await fs.writeFile(path.join(output,'foreign'),'keep');throw Error('injected failure');}};
  await assert.rejects(()=>exportStoredReport({doc:{datasets:[{data:{y:{blob,dtype:'float32-le',length:1}}}]}},replaced,output),/injected failure/);
  assert.equal(await fs.readFile(path.join(output,'foreign'),'utf8'),'keep');
});

test('import reads the validated file handle when a mask pathname changes',async t=>{
  const root=await temporary(t),{doc}=await fixture(root,'float32-le',[1,2,3],Buffer.from([2]));
  delete doc.datasets[0].data.y.nulls.sha256;
  const maskFile=path.join(await fs.realpath(root),'mask'),outside=path.join(await temporary(t),'outside');await fs.writeFile(outside,Buffer.from([4]));
  const file=path.join(root,'report.json');await fs.writeFile(file,JSON.stringify(doc));let replaced=false;
  await interceptOpen((handle,name)=>name===maskFile?handleProxy(handle,{readFile:async(...args)=>{
    await fs.rename(maskFile,maskFile+'.old');await fs.symlink(outside,maskFile);replaced=true;return handle.readFile(...args);
  }}):handle,async()=>{
    // Either reject the changed source or read the originally validated handle.
    try{assert.deepEqual((await loadPackage(file)).datasets.get('trace').data.y,[1,null,3]);}
    catch(e){assert.match(e.message,/changed during import/);}
  });assert.equal(replaced,true);
});

test('warm library export does not decode arrays or reread complete masks for admission',async t=>{
  const root=await temporary(t),{doc}=await fixture(root,'float32-le',[1,-0,99],Buffer.from([4])),lib=library(path.join(root,'library'));
  const ref=await lib.open({report:doc,base_dir:root});
  lib.store.describeArray=lib.store.readArray=lib.store.readBytesSync=()=>{throw Error('no whole-array admission on export');};
  const out=await lib.export(ref.report_id,path.join(root,'export'),ref.revision);
  assert.deepEqual((await loadPackage(out.package_path)).datasets.get('trace').data.y,[1,-0,null]);
});

test('parallel export drains cancelled workers before removing its directory',async t=>{
  const root=await temporary(t),output=path.join(root,'export'),refs=Array.from({length:12},(_,i)=>({blob:'sha256:'+String(i).padStart(64,'0'),dtype:'float32-le',length:1}));
  let active=0,peak=0,started=0,finished=0,prematureCleanup=false;
  const store={copyTo:async(blob,destination,{signal})=>{
    const index=started++;active++;peak=Math.max(peak,active);
    try{
      if(index===0){await new Promise(resolve=>setImmediate(resolve));throw Error('injected failure');}
      await new Promise(resolve=>setTimeout(resolve,10));
      try{await fs.access(output);}catch{prematureCleanup=true;}
      signal.throwIfAborted();await fs.writeFile(destination,'data');
    }finally{active--;finished++;}
  }};
  await assert.rejects(()=>exportStoredReport({doc:{datasets:refs.map(y=>({data:{y}}))}},store,output),/injected failure/);
  assert.equal(active,0);assert.equal(finished,started);assert.ok(peak>1&&peak<=4);assert.ok(started<refs.length);assert.equal(prematureCleanup,false);
  await assert.rejects(fs.access(output),{code:'ENOENT'});
});

test('copy workers reuse bounded scratch space across many objects',async t=>{
  const root=await temporary(t),store=new ObjectStore(path.join(root,'objects')),datasets=[];
  for(let i=0;i<12;i++)datasets.push({data:{y:{...await store.putBytes(Buffer.alloc(65536,i)),dtype:'float32-le',length:16384}}});
  store.clear();const buffers=new Set(),copy=store.copyTo.bind(store);let count=0;
  store.copyTo=async(blob,destination,options)=>{count++;buffers.add(options.buffer);return copy(blob,destination,options);};
  await exportStoredReport({doc:{datasets}},store,path.join(root,'export'));
  assert.equal(count,12);assert.ok(buffers.size<=4);assert.ok([...buffers].reduce((n,b)=>n+b.length,0)<=4*1024*1024);assert.equal(store.cacheBytes,0);
});

test('import rejects an ancestor changed to an outside symlink before opening',async t=>{
  const root=await temporary(t),outside=await temporary(t),inside=path.join(root,'data');await fs.mkdir(inside);
  const {doc}=await fixture(inside,'float32-le',[1,2,3],Buffer.from([2]));
  const ref=doc.datasets[0].data.y;ref.file='data/values';ref.nulls.file='data/mask';delete ref.sha256;delete ref.nulls.sha256;
  const copied=Buffer.alloc(12);[10,20,30].forEach((v,i)=>copied.writeFloatLE(v,i*4));await fs.writeFile(path.join(outside,'values'),copied);await fs.writeFile(path.join(outside,'mask'),Buffer.from([4]));
  const file=path.join(root,'report.json');await fs.writeFile(file,JSON.stringify(doc));const open=fs.open;let swapped=false;
  fs.open=async(...args)=>{if(!swapped&&path.basename(args[0])==='values'){swapped=true;await fs.rename(inside,inside+'-original');await fs.symlink(outside,inside);}return open(...args);};
  try{await assert.rejects(()=>loadPackage(file),/changed before import/);assert.equal(swapped,true);}finally{fs.open=open;}
});

test('array and mask pipes reject before open and release the library transaction', {skip:process.platform==='win32'}, async t=>{
  const root=await temporary(t),{doc}=await fixture(root,'float32-le',[1,2,3],Buffer.from([2]));
  execFileSync('mkfifo',[path.join(root,'pipe')]);
  const original=fs.open;
  // Guard against a regressed blocking open so this test fails instead of hanging.
  fs.open=async(file,...args)=>{assert.notEqual(path.basename(file),'pipe','special files must reject before open');return original(file,...args);};
  try{
    const lib=library(path.join(root,'library'));
    for(const field of ['values','mask']){
      const bad=structuredClone(doc),y=bad.datasets[0].data.y;
      if(field==='values'){y.file='pipe';delete y.sha256;}else y.nulls={file:'pipe'};
      const packageFile=path.join(root,'report.json');await fs.writeFile(packageFile,JSON.stringify(bad));
      await assert.rejects(()=>loadPackage(packageFile),/expected regular file/);
      await assert.rejects(()=>lib.open({report:bad,base_dir:root}),/expected regular file/);
      await assert.rejects(fs.access(path.join(lib.root,'server.lock')),{code:'ENOENT'});
    }
    const opened=await lib.open({report:doc,base_dir:root});assert.ok(opened.report_id);
  }finally{fs.open=original;}
});

test('a pipe substituted before open cannot block import or export', {skip:process.platform==='win32'}, async t=>{
  const root=await temporary(t),{doc}=await fixture(root,'float32-le',[1,2,3]),original=fs.open;
  const pkg=path.join(root,'report.json');await fs.writeFile(pkg,JSON.stringify(doc));
  for(const mode of ['import','export']){
    const storedValue=mode==='export'?await stored(path.join(root,'objects-case')):null;
    const target=mode==='import'?await fs.realpath(path.join(root,'values')):storedValue.store.filename(storedValue.blob);
    const pipe=path.join(root,'pipe-'+mode);execFileSync('mkfifo',[pipe]);let swapped=false;
    fs.open=async(file,flags,...args)=>{
      if(file===target&&!swapped){
        swapped=true;assert.ok(flags&constants.O_NONBLOCK,'raced-in special file must not block');
        await fs.rename(target,target+'.original');await fs.rename(pipe,target);
      }
      return original(file,flags,...args);
    };
    try{
      if(mode==='import')await assert.rejects(()=>loadPackage(pkg),/expected regular file/);
      else await assert.rejects(()=>storedValue.store.copyTo(storedValue.blob,path.join(root,'copy')),/changed before export/);
      assert.equal(swapped,true);
    }finally{fs.open=original;}
  }
});
