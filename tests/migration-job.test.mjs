import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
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
  const ref=await lib.open({report:{format:'specdeck-report',schema_version:'2.0.0',id:'a',title:'Preserved title',summary:'Scientific finding',datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Signal',unit:null}},data:{x:[1,2,3],y:[0,null,2]}}],views:[{id:'v',title:'Trace',kind:'line',series:[{dataset_id:'d'}]}]}});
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
  const next=JSON.parse(await fs.readFile(file));assert.deepEqual(next,{...doc,format:'specdeck-report',schema_version:'2.0.0'});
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
  const guard=path.join(root,ref.report_id,'server.lock.guard');
  const existing=await fs.lstat(guard).catch(error=>{if(error.code!=='ENOENT')throw error;});
  // SIGKILL can already have caught the real worker during guard publication.
  if(existing)assert.equal(await fs.readFile(existing.isDirectory()?path.join(guard,'owner'):guard,'utf8'),String(job.pid));
  else await fs.writeFile(guard,String(job.pid));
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

test('launcher death before a job is recorded does not block conversion or recovery',async t=>{
 const {root,file,doc}=await fixture(t),module=new URL('../plugins/specdeck/src/migration-job.mjs',import.meta.url).href;
 const child=spawnSync(process.execPath,['--input-type=module','-e',
  "import fs from 'node:fs/promises';import {startMigration} from "+JSON.stringify(module)+";const rename=fs.rename;fs.rename=async(a,b)=>{await rename(a,b);if(String(b).endsWith('.migration-control/server.lock.guard'))process.exit(73);};await startMigration("+JSON.stringify(root)+",'start');"],{encoding:'utf8'});
 assert.equal(child.status,73,child.stderr);assert.equal(await readJob(root),null);
 assert.equal((await startMigration(root,'recover')).status,'idle');assert.deepEqual(JSON.parse(await fs.readFile(file)),doc);
 await startMigration(root,'start');assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
});
test('launch waits for worker acceptance even when module startup is slow',async t=>{
 const {root,dir}=await fixture(t),preload=path.join(dir,'slow-start.mjs');
 await fs.writeFile(preload,'await new Promise(resolve=>setTimeout(resolve,250));');
 const previous=process.env.NODE_OPTIONS;
 process.env.NODE_OPTIONS=[previous,'--import='+pathToFileURL(preload).href].filter(Boolean).join(' ');
 const began=performance.now();
 try{assert.equal((await startMigration(root,'start')).status,'running');}
 finally{if(previous===undefined)delete process.env.NODE_OPTIONS;else process.env.NODE_OPTIONS=previous;}
 assert.ok(performance.now()-began>=200,'launch must receive worker acknowledgement, not just flush the IPC pipe');
 assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
});


test('corrupt advisory progress does not block interrupted conversion recovery',async t=>{
  const {root,file,doc,ref}=await fixture(t);
  const release=await acquireSessionLock(path.join(root,ref.report_id));
  await startMigration(root,'start');
  await waitFor(async()=>JSON.parse(await fs.readFile(path.join(root,'.upgrade.json')).catch(()=>Buffer.from('{}'))),m=>m.phase==='checking');
  const job=await readJob(root);process.kill(job.pid,'SIGKILL');
  await waitFor(()=>migrationStatus(root),s=>s.status==='recovery_required');await release();
  // Deterministically reproduce a kill between guard publication and cleanup.
  // Its only trustworthy owner record must survive corrupt advisory progress.
  const guard=path.join(root,ref.report_id,'server.lock.guard');
  const entry=await fs.lstat(guard).catch(error=>{if(error.code!=='ENOENT')throw error;});
  if(entry)assert.equal(await fs.readFile(entry.isDirectory()?path.join(guard,'owner'):guard,'utf8'),String(job.pid));
  else {await fs.mkdir(guard);await fs.writeFile(path.join(guard,'owner'),String(job.pid));}
  assert.equal(JSON.parse(await fs.readFile(path.join(root,'.upgrade.json'))).pid,job.pid);
  await fs.writeFile(path.join(root,'.migration-job.json'),'{broken');
  assert.equal((await migrationStatus(root)).status,'recovery_required');
  await startMigration(root,'recover');
  assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
  assert.deepEqual(JSON.parse(await fs.readFile(file)),doc);
  await startMigration(root,'start');
  assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
});
test('malformed advisory records without a marker can be replaced by a new conversion',async t=>{
  for(const bad of ['{broken','null','{}']){
    const {root}=await fixture(t);await fs.writeFile(path.join(root,'.migration-job.json'),bad);
    assert.equal((await migrationStatus(root)).status,'idle');
    await startMigration(root,'start');
    assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
  }
});

test('lost progress never starts recovery while the library lock owner is alive',async t=>{
  const {root,dir}=await fixture(t),release=await acquireSessionLock(root);
  try {
    await fs.writeFile(path.join(root,'.upgrade.json'),JSON.stringify({version:1,phase:'checking',backup:path.join(dir,'backup')}));
    await fs.writeFile(path.join(root,'.migration-job.json'),'{broken');
    assert.equal((await migrationStatus(root)).status,'running');
    assert.equal((await startMigration(root,'recover')).status,'running');
    assert.equal(await fs.readFile(path.join(root,'.migration-job.json'),'utf8'),'{broken');
  } finally {await release();}
  await fs.mkdir(path.join(dir,'backup'));
  await startMigration(root,'recover');
  assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
});
test('UI recovery restores published metadata with an unreadable advisory record',async t=>{
  const {root,dir,file,doc}=await fixture(t),backup=path.join(dir,'backup');
  const module=new URL('../plugins/specdeck/src/library-migration.mjs',import.meta.url).href;
  const script="import fs from 'node:fs/promises';import {migrateLibrary} from "+JSON.stringify(module)+";const rename=fs.rename;fs.rename=async(a,b)=>{await rename(a,b);if(b.endsWith('/current.json'))process.exit(73);};await migrateLibrary("+JSON.stringify({library:root,backup,offline:true})+");";
  const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8'});
  assert.equal(child.status,73,child.stderr);
  assert.equal(JSON.parse(await fs.readFile(file)).format,'specdeck-report');
  await fs.writeFile(path.join(root,'.migration-job.json'),'{broken');
  assert.equal((await migrationStatus(root)).status,'recovery_required');
  await startMigration(root,'recover');
  assert.equal((await waitFor(()=>migrationStatus(root),s=>s.status!=='running')).status,'complete');
  assert.deepEqual(JSON.parse(await fs.readFile(file)),doc);
});
