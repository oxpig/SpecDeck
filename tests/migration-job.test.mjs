import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {startMigration,migrationStatus,readJob} from '../plugins/specdeck/src/migration-job.mjs';
import {acquireSessionLock} from '../plugins/specdeck/src/session-lock.mjs';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,predicate) {
  const deadline=Date.now()+30000;let last;
  do {const value=await fn();last=value;if(predicate(value))return value;await delay(20);}while(Date.now()<deadline);
  assert.fail('Timed out waiting for conversion: '+JSON.stringify(last));
}
async function fixture(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-migration-job-')),root=path.join(dir,'library');
  const lib=new ReportLibrary(root);lib.saveThumbnail=async()=>{};
  const ref=await lib.open({report:{format:'specdeck-report',schema_version:'1.0.0',id:'a',title:'Preserved title',summary:'Scientific finding',datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Signal',unit:null}},data:{x:[1,2,3],y:[0,null,2]}}],views:[{id:'v',title:'Trace',kind:'line',series:[{dataset_id:'d'}]}]}});
  const file=path.join(root,ref.report_id,'current.json'),doc=JSON.parse(await fs.readFile(file));
  doc.format='specdeck-viewer-v1';delete doc.schema_version;await fs.writeFile(file,JSON.stringify(doc));
  t.after(async()=>{const job=await readJob(root).catch(()=>null);if(job?.status==='running')try{process.kill(job.pid,'SIGKILL');await delay(100);}catch{}await fs.rm(dir,{recursive:true,force:true});});
  return {dir,root,lib,ref,file,doc};
}
test('two clients start one background conversion, reads stay responsive, dates and original backup survive',async t=>{
  const {root,lib,ref,file,doc}=await fixture(t);
  const release=await acquireSessionLock(root);
  const [a,b]=await Promise.all([startMigration(root,'start'),startMigration(root,'start')]);
  assert.equal(a.status,'running');assert.equal(a.backup,b.backup);
  assert.equal((await migrationStatus(root)).status,'running');
  assert.deepEqual(JSON.parse(await fs.readFile(file)),doc);
  await release();
  const result=await waitFor(()=>migrationStatus(root),s=>s.status!=='running');
  assert.equal(result.status,'complete',JSON.stringify(result));
  const next=JSON.parse(await fs.readFile(file));assert.deepEqual(next,{...doc,format:'specdeck-report',schema_version:'1.0.0'});
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(result.backup,ref.report_id,'current.json'))),doc);
  assert.equal((await lib.list()).reports[0].title,'Preserved title');
  assert.equal((await lib.note(ref.report_id)).summary,'Scientific finding');
});
test('an interrupted preflight is recovered by the same service, then conversion can be retried',async t=>{
  const {root,file,doc,ref}=await fixture(t);
  const release=await acquireSessionLock(path.join(root,ref.report_id));
  await startMigration(root,'start');
  await waitFor(async()=>JSON.parse(await fs.readFile(path.join(root,'.upgrade.json')).catch(()=>Buffer.from('{}'))),m=>m.phase==='checking');
  const job=await readJob(root);process.kill(job.pid,'SIGKILL');
  const state=await waitFor(()=>migrationStatus(root),s=>s.status==='recovery_required');
  assert.ok(state.backup);assert.deepEqual(JSON.parse(await fs.readFile(file)),doc);await release();
  // Reproduce an exit immediately after publishing a guard: the verified dead
  // migration owner can be recovered without touching any live client's guard.
  await fs.writeFile(path.join(root,ref.report_id,'server.lock.guard'),String(job.pid));
  assert.equal((await startMigration(root,'start')).status,'recovery_required');
  await startMigration(root,'recover');
  assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
  await startMigration(root,'start');
  assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
});
test('failed validation and backup creation leave all saved report bytes unchanged',async t=>{
  const {root,file,doc,dir}=await fixture(t);
  doc.schema_version='9.0.0';doc.format='specdeck-report';const bytes=JSON.stringify(doc);await fs.writeFile(file,bytes);
  await startMigration(root,'start');
  const failed=await waitFor(()=>migrationStatus(root),s=>s.status!=='running');assert.equal(failed.status,'failed');
  assert.equal(await fs.readFile(file,'utf8'),bytes);
  await fs.rm(path.join(dir,'library-migration-backups'),{recursive:true,force:true});await fs.writeFile(path.join(dir,'library-migration-backups'),'not a directory');
  await assert.rejects(startMigration(root,'start'));assert.equal(await fs.readFile(file,'utf8'),bytes);
});
