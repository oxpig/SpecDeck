import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
const report=id=>({format:'specdeck-report',schema_version:'2.0.0',id,title:id,datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'X',unit:null},y:{label:'Y',unit:null}},data:{x:[1,2],y:[3,4]}}],views:[{id:'v',kind:'line',title:'Trace',series:[{dataset_id:'d'}]}]});
async function fixture(t){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-storage-safety-')),root=path.join(dir,'library');
  const lib=new ReportLibrary(root);lib.saveThumbnail=async()=>{};
  t.after(async()=>{clearTimeout(lib.cleanupTimer);await fs.rm(dir,{recursive:true,force:true});});
  const ref=await lib.open({report:report('saved')});
  return {dir,root,lib,ref};
}
const link=(target,dest)=>fs.symlink(target,dest,process.platform==='win32'?'junction':'dir');
test('cleanup refuses a linked object-store directory and leaves external files intact',async t=>{
  const {dir,root,lib}=await fixture(t),outside=path.join(dir,'outside');
  await fs.mkdir(outside);const file=path.join(outside,'a'.repeat(64));await fs.writeFile(file,'external bytes');await fs.utimes(file,1,1);
  await fs.rm(path.join(root,'objects'),{recursive:true,force:true});await link(outside,path.join(root,'objects'));
  await assert.rejects(lib.cleanup({graceMs:0}),/regular storage directory/);
  assert.equal(await fs.readFile(file,'utf8'),'external bytes');
});
test('pending deletion validates every directory before restoring or purging any',async t=>{
  const {dir,root,lib,ref}=await fixture(t),other=await lib.open({report:report('other')}),outside=path.join(dir,'external');
  await lib.organize({action:'trash_reports',report_ids:[ref.report_id,other.report_id]});
  const good=path.join(root,'.deleting-'+ref.report_id+'-1234'),bad=path.join(root,'.deleting-'+other.report_id+'-1234');
  await fs.rename(lib.directory(ref.report_id),good);await fs.rename(lib.directory(other.report_id),outside);await link(outside,bad);
  const before=await fs.readFile(path.join(outside,'current.json'));
  await assert.rejects(lib.cleanup({graceMs:0}),/regular storage directory/);
  assert.ok((await fs.lstat(good)).isDirectory());assert.ok((await fs.lstat(bad)).isSymbolicLink());
  assert.deepEqual(await fs.readFile(path.join(outside,'current.json')),before);
  await assert.rejects(fs.lstat(lib.directory(ref.report_id)),{code:'ENOENT'});
});
test('a linked live report cannot be edited or swept and no external locks are created',async t=>{
  const {dir,root,lib,ref}=await fixture(t),outside=path.join(dir,'external');
  await fs.rename(lib.directory(ref.report_id),outside);await link(outside,lib.directory(ref.report_id));
  const before=await fs.readFile(path.join(outside,'current.json'));
  await assert.rejects(lib.mutate(ref.report_id,{edit:{title:'changed'}}),/regular storage directory/);
  await assert.rejects(lib.cleanup({graceMs:0}),/regular storage directory/);
  assert.deepEqual(await fs.readFile(path.join(outside,'current.json')),before);
  assert.equal((await fs.readdir(outside)).some(n=>n.startsWith('server.lock')||n.startsWith('.lock-')),false);
});
test('linked manifests cannot authorize deletion recovery or object cleanup',{skip:process.platform==='win32'},async t=>{
  const {dir,root,lib,ref}=await fixture(t),outside=path.join(dir,'manifest.json'),file=path.join(lib.directory(ref.report_id),'current.json');
  await fs.rename(file,outside);await fs.symlink(outside,file);
  await assert.rejects(lib.cleanup({graceMs:0}),/regular file/);
  assert.equal(JSON.parse(await fs.readFile(outside)).title,'saved');
});
test('maintenance storage migration rejects a backup alias inside the library before writing',async t=>{
  const {dir,root}=await fixture(t),alias=path.join(dir,'alias');await link(root,alias);
  const result=spawnSync(process.execPath,['scripts/migrate-shared-storage.mjs','--library',root,'--backup',path.join(alias,'backup')],{encoding:'utf8'});
  assert.notEqual(result.status,0);assert.match(result.stderr,/Backup must be outside/);
  await assert.rejects(fs.lstat(path.join(root,'backup')),{code:'ENOENT'});
});
