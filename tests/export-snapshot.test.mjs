import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {pinExport} from '../plugins/specdeck/src/report-storage.mjs';
const doc=(id='a',values=[1,2,3])=>({format:"specdeck-report", "schema_version": "1.0.0",id,title:id,datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'x',unit:null},y:{label:'y',unit:null}},data:{x:[0,1,2],y:values}}],views:[{id:'v',kind:'line',title:'Trace',series:[{dataset_id:'d'}]}]});
async function setup(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-export-snapshot-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const lib=new ReportLibrary(path.join(root,'library'));lib.saveThumbnail=async()=>{};return {root,lib};}
const pins=async lib=>(await fs.readdir(lib.root)).filter(n=>n.startsWith('.export-pin-'));
function pauseCopy(lib){let entered,unblock,first=true;const ready=new Promise(r=>entered=r),gate=new Promise(r=>unblock=r),copy=lib.store.copyTo.bind(lib.store);lib.store.copyTo=async(...args)=>{if(first){first=false;entered();await gate;}return copy(...args);};return {ready,unblock};}
async function bounded(p){let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(new Error('operation blocked by export')),2000))]);}finally{clearTimeout(timer);}}
for(const action of ['replace','delete'])test('export snapshot survives '+action+' and immediate collection without blocking other work',async t=>{
 const {root,lib}=await setup(t),a=await lib.open({report:doc()}),b=await lib.open({report:doc('b',[4,5,6])});
 const before=JSON.parse(await fs.readFile(path.join(lib.root,a.report_id,'current.json'),'utf8')),oldY=before.datasets[0].data.y;
 const pause=pauseCopy(lib),out=path.join(root,'out'),running=lib.export(a.report_id,out,a.revision);await pause.ready;
 try{
  assert.equal((await pins(lib)).length,1);
  const cold=new ReportLibrary(lib.root);cold.saveThumbnail=async()=>{};
  await bounded(cold.access(a.report_id,({pkg})=>assert.equal(pkg.revision,a.revision)));
  await bounded(cold.mutate(b.report_id,{base_revision:b.revision,edit:{title:'Updated while exporting'}}));
  if(action==='replace')await bounded(cold.replace(a.report_id,{report:doc('a',[7,8,9])},a.revision));
  else {await bounded(cold.organize({action:'trash_reports',report_ids:[a.report_id]}));await bounded(cold.organize({action:'delete_reports',report_ids:[a.report_id]}));}
  await bounded(cold.cleanup({graceMs:0}));await fs.access(lib.store.filename(oldY.blob));
 }finally{pause.unblock();}
 const result=await running;assert.equal(result.revision,a.revision);const exported=JSON.parse(await fs.readFile(result.package_path,'utf8'));
 const bytes=await fs.readFile(path.join(out,exported.datasets[0].data.y.file));assert.deepEqual([0,1,2].map(i=>bytes.readDoubleLE(i*8)),[1,2,3]);
 assert.equal((await pins(lib)).length,0);await lib.cleanup({graceMs:0});await assert.rejects(fs.access(lib.store.filename(oldY.blob)),{code:'ENOENT'});
});

test('cold export captures stored manifest without loading scientific state and rejects stale revisions before pinning',async t=>{
 const {root,lib}=await setup(t),ref=await lib.open({report:doc()});const cold=new ReportLibrary(lib.root);
 cold.load=()=>{throw new Error('export must not load plots or integrals');};
 await assert.rejects(()=>cold.export(ref.report_id,path.join(root,'bad'),'stale'),/Revision conflict/);assert.equal((await pins(lib)).length,0);
 await cold.export(ref.report_id,path.join(root,'out'),ref.revision);assert.equal((await pins(lib)).length,0);
});

test('failed export removes its pin; aged active pin retains data and malformed pin stops collection',async t=>{
 const {root,lib}=await setup(t),ref=await lib.open({report:doc()}),current=JSON.parse(await fs.readFile(path.join(lib.root,ref.report_id,'current.json'),'utf8'));
 lib.store.copyTo=async()=>{throw new Error('injected copy failure');};await assert.rejects(()=>lib.export(ref.report_id,path.join(root,'out')),/injected copy failure/);assert.equal((await pins(lib)).length,0);
 const release=await lib.storageTransaction(()=>pinExport(lib.root,current));const pin=path.join(lib.root,(await pins(lib))[0]);await fs.utimes(pin,0,0);
 await lib.organize({action:'trash_reports',report_ids:[ref.report_id]});await lib.organize({action:'delete_reports',report_ids:[ref.report_id]});await lib.cleanup({graceMs:0});await fs.access(lib.store.filename(current.datasets[0].data.y.blob));
 await fs.writeFile(pin,'{}');await assert.rejects(()=>lib.cleanup({graceMs:0}),/Invalid export protection/);await fs.access(lib.store.filename(current.datasets[0].data.y.blob));
 await release();await lib.cleanup({graceMs:0});await assert.rejects(fs.access(lib.store.filename(current.datasets[0].data.y.blob)),{code:'ENOENT'});
});

test('invalid saved array envelopes are rejected before export pinning or output creation',async t=>{
 const {root,lib}=await setup(t),ref=await lib.open({report:doc()}),file=path.join(lib.root,ref.report_id,'current.json');
 const current=JSON.parse(await fs.readFile(file));current.datasets[0].data.y.dtype='int64-le';await fs.writeFile(file,JSON.stringify(current));
 const output=path.join(root,'invalid-output');await assert.rejects(()=>lib.export(ref.report_id,output),{code:'invalid_report'});
 assert.equal((await pins(lib)).length,0);await assert.rejects(fs.stat(output),{code:'ENOENT'});
});
