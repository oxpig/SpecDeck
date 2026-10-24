import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {ObjectStore} from '../plugins/specdeck/src/blob-store.mjs';
import {loadDocument, loadPackage, storedReportRevision} from '../plugins/specdeck/src/package.mjs';
import {readMetadata} from '../plugins/specdeck/src/derived-metadata.mjs';
import {migrateLibrary} from '../scripts/migrate-data-contract.mjs';
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const fixture = (id='sample') => ({format:'specdeck-report',schema_version:'1.0.0',id,title:id,
 summary:'Preserve this finding.',explanation:'Preserve the scientific reasoning.',context:'Agent context',details:{custom:[1,'two']},
 datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Signal',unit:null}},data:{x:[1,2,3],y:[0,null,2]}}],
 views:[{id:'v',title:'Trace',kind:'line',group_path:['Trial','Original group'],series:[{dataset_id:'d'}],summary:'View summary'}],
 entities:[{id:'signal',title:'Linked signal'}],
 annotations:[{id:'peak',title:'Observed signal',summary:'3 ppm',anchor:{dataset_id:'d',kind:'point',coordinates:{x:[3]}},entities:[{entity_id:'signal'}]}]});
const json=async filename=>JSON.parse(await fs.readFile(filename,'utf8'));
const put=async (filename,value)=>fs.writeFile(filename,JSON.stringify(value));
const libAt=root=>{const lib=new ReportLibrary(root);lib.saveThumbnail=async()=>{};return lib;};
async function setup(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-contract-upgrade-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const library=path.join(root,'library'),lib=libAt(library),ref=await lib.open({report:fixture()});return {root,library,lib,ref,file:path.join(library,ref.report_id,'current.json')};}
async function evidenceHashes(library){const dir=path.join(library,'objects'),result={};for(const name of await fs.readdir(dir))if(/^[a-f0-9]{64}$/.test(name))result[name]=hash(await fs.readFile(path.join(dir,name)));return result;}
async function oldHeader(filename){const doc=await json(filename);delete doc.schema_version;doc.format='specdeck-viewer-v1';await put(filename,doc);const infoFile=path.join(path.dirname(filename),'info.json');const info=await json(infoFile);await put(infoFile,{...info,revision:storedReportRevision(doc)});return doc;}

test('only the explicitly supported report version is readable; normal reads never migrate',async t=>{
 const {library,file,ref}=await setup(t);
 for(const version of [undefined,'1.0.1','1.1.0','2.0.0','01.0.0']){
  const doc=fixture();doc.schema_version=version;await put(file,doc);const before=await fs.readFile(file);
  await assert.rejects(()=>libAt(library).state(ref.report_id),{code:'unsupported_report_schema'});
  assert.deepEqual(await fs.readFile(file),before);
 }
 const doc=fixture();delete doc.schema_version;doc.format='specdeck-viewer-v1';await put(file,doc);
 await assert.rejects(()=>libAt(library).state(ref.report_id),{code:'unsupported_report_format'});
});

test('unsupported or malformed report references prevent the entire object sweep, including orphans',async t=>{
 const {library,lib,file}=await setup(t),saved=await json(file);
 const orphan=await lib.store.putBytes(Buffer.from('otherwise unused'));const before=await evidenceHashes(library);
 const changes=[doc=>doc.format='future-format',doc=>doc.schema_version='2.0.0',doc=>doc.datasets[0].data.y={blob:'invalid'},doc=>doc.datasets[0].data.y={object:'future-pointer'},doc=>doc.datasets[0].data.extra={blob:orphan.blob},doc=>doc.assets=[{id:'a',blob:42}],doc=>doc.datasets[0].data.y.nulls='invalid'];
 for(const change of changes){const doc=structuredClone(saved);change(doc);await put(file,doc);await assert.rejects(()=>lib.cleanup({graceMs:0}));assert.deepEqual(await evidenceHashes(library),before);}
 await put(file,saved);assert.equal((await lib.cleanup({graceMs:0})).removed,1);
});

test('unknown or damaged organisation blocks mutations, cleanup and deletion recovery without data loss',async t=>{
 const {library,lib,ref}=await setup(t);await lib.organize({action:'trash_reports',report_ids:[ref.report_id]});
 const orgFile=path.join(library,'organization.json'),original=await json(orgFile),staged=path.join(library,'.deleting-'+ref.report_id+'-abcd');
 await fs.rename(lib.directory(ref.report_id),staged);const before=await evidenceHashes(library);
 for(const invalid of [{...original,format_version:2},{...original,reports:{[ref.report_id]:{deleted_at:'not a timestamp'}}},'{bad JSON']){
  if(typeof invalid==='string')await fs.writeFile(orgFile,invalid);else await put(orgFile,invalid);
  const raw=await fs.readFile(orgFile);
  await assert.rejects(()=>lib.organize({action:'create_folder',name:'New'}));await assert.rejects(()=>lib.cleanup({graceMs:0}));
  assert.deepEqual(await fs.readFile(orgFile),raw);await fs.access(staged);assert.deepEqual(await evidenceHashes(library),before);
 }
 await fs.unlink(orgFile);await assert.rejects(()=>lib.cleanup({graceMs:0}),{code:'ENOENT'});await fs.access(staged);
 await put(orgFile,original);await lib.cleanup({graceMs:0});await fs.access(lib.directory(ref.report_id));
});

test('stale, malformed and checksum-invalid derived metadata rebuild once from exact retained bytes',async t=>{
 const {library,lib,ref}=await setup(t),{pkg}=await lib.load(ref.report_id),y=pkg.doc.datasets[0].data.y;
 const base=lib.store.filename(y.blob),files=[base+'.'+y.dtype+'.json',lib.store.filename(y.nulls)+'.mask.json',base+'.'+y.dtype+'.'+y.nulls.slice(7)+'.json'];
 const before=await evidenceHashes(library);
 for(const damage of ['version','json','checksum']){
  for(const file of files){if(damage==='json'){await fs.writeFile(file,'{invalid');continue;}const cache=await json(file);if(damage==='version'){cache.body.version=999;cache.checksum=hash(JSON.stringify(cache.body));}else cache.checksum='bad';await put(file,cache);}
  const store=new ObjectStore(path.join(library,'objects')),stats=await store.describeArray(y);assert.deepEqual(stats.bounds,[0,2]);assert.equal(stats.hasNulls,true);
  for(const file of files)assert.equal((await json(file)).body.version,1);
  const mtimes=await Promise.all(files.map(async file=>(await fs.stat(file)).mtimeMs));await new ObjectStore(path.join(library,'objects')).describeArray(y);
  assert.deepEqual(await Promise.all(files.map(async file=>(await fs.stat(file)).mtimeMs)),mtimes);
  assert.deepEqual(await evidenceHashes(library),before);
 }
});

test('cache rebuilding does not conceal damaged evidence or filesystem errors',async t=>{
 const {root,library,lib,ref}=await setup(t),{pkg}=await lib.load(ref.report_id),y=pkg.doc.datasets[0].data.y,filename=lib.store.filename(y.blob);
 await fs.writeFile(filename+'.'+y.dtype+'.json','broken');const bytes=await fs.readFile(filename);bytes[0]^=1;await fs.writeFile(filename,bytes);
 await assert.rejects(()=>new ObjectStore(path.join(library,'objects')).describeArray(y),/checksum/);
 await assert.rejects(()=>readMetadata(root,()=>true));
});

test('explicit migration preserves reports, dates, folders, Trash, binary bytes and exact backups',async t=>{
 const {root,library,lib,ref,file}=await setup(t);const second=await lib.open({report:fixture('second')});
 const folder=await lib.organize({action:'create_folder',name:'Keep'});await lib.organize({action:'move_reports',report_ids:[ref.report_id],folder_id:folder.folder_id});await lib.organize({action:'trash_reports',report_ids:[second.report_id]});
 const beforeDoc=await oldHeader(file);await oldHeader(path.join(library,second.report_id,'current.json'));
 const orgFile=path.join(library,'organization.json'),oldOrg=await json(orgFile);delete oldOrg.format_version;await put(orgFile,oldOrg);
 const original=await fs.readFile(file),objects=await evidenceHashes(library),backup=path.join(root,'backup');
 await assert.rejects(()=>migrateLibrary({library,backup}),/--offline/);
 const result=await migrateLibrary({library,backup,offline:true});assert.equal(result.changed,2);
 assert.deepEqual(await json(file),{...beforeDoc,format:'specdeck-report',schema_version:'1.0.0'});
 assert.deepEqual(await fs.readFile(path.join(backup,ref.report_id,'current.json')),original);
 assert.deepEqual(await json(orgFile),{...oldOrg,format_version:1});assert.deepEqual(await evidenceHashes(library),objects);
 const current=libAt(library);assert.equal((await current.list()).total,1);assert.equal((await current.list({folder:'trash'})).total,1);
 const state=await current.state(ref.report_id);assert.notEqual(state.version,storedReportRevision(beforeDoc));assert.equal(state.created_at,beforeDoc.created_at);assert.equal(state.updated_at,beforeDoc.updated_at);
 const out=await current.export(ref.report_id,path.join(root,'export'),state.version),portable=await loadPackage(out.package_path);assert.deepEqual(portable.datasets.get('d').data.y,[0,null,2]);
 const secondMigration=await migrateLibrary({library,backup:path.join(root,'second-backup'),offline:true});assert.equal(secondMigration.changed,0);
 assert.equal((await json(path.join(backup,'migration.json'))).status,'complete');
});

test('migration preflights the whole library before publishing any converted report',async t=>{
 const {root,library,lib,file}=await setup(t);await oldHeader(file);
 const bad=await lib.open({report:fixture('future')}),badFile=path.join(library,bad.report_id,'current.json'),doc=await json(badFile);doc.schema_version='2.0.0';await put(badFile,doc);
 const before=await fs.readFile(file),future=await fs.readFile(badFile);
 await assert.rejects(()=>migrateLibrary({library,backup:path.join(root,'backup'),offline:true}),/Unsupported report schema/);
 assert.deepEqual(await fs.readFile(file),before);assert.deepEqual(await fs.readFile(badFile),future);
 await assert.rejects(()=>migrateLibrary({library,backup:path.join(library,'backup'),offline:true}),/separate/);
});

test('a publication failure restores original metadata byte-for-byte and leaves evidence intact',async t=>{
 const {root,library,lib,ref,file}=await setup(t);await oldHeader(file);
 const before=await fs.readFile(file),infoFile=path.join(library,ref.report_id,'info.json'),beforeInfo=await fs.readFile(infoFile),objects=await evidenceHashes(library);
 const rename=fs.rename;let injected=false;
 fs.rename=async function(from,to){if(path.basename(to)==='info.json'&&path.basename(path.dirname(to))===ref.report_id&&!injected){injected=true;throw Object.assign(new Error('Injected publication failure'),{code:'EIO'});}return rename.call(this,from,to);};
 const backup=path.join(root,'backup');
 try{await assert.rejects(()=>migrateLibrary({library,backup,offline:true}),/Injected publication failure/);}finally{fs.rename=rename;}
 assert.ok(injected);assert.deepEqual(await fs.readFile(file),before);assert.deepEqual(await fs.readFile(infoFile),beforeInfo);assert.deepEqual(await evidenceHashes(library),objects);
 assert.equal((await json(path.join(backup,'migration.json'))).status,'rolled-back');
 assert.equal((await migrateLibrary({library,backup:path.join(root,'retry-backup'),offline:true})).changed,1);
});


test('a process interruption leaves exact backups sufficient for offline recovery and retry',async t=>{
 const {root,library,ref,file}=await setup(t);await oldHeader(file);
 const before=await fs.readFile(file),infoFile=path.join(library,ref.report_id,'info.json'),beforeInfo=await fs.readFile(infoFile),objects=await evidenceHashes(library),backup=path.join(root,'interrupted-backup');
 const script=`import fs from 'node:fs/promises';
 import {migrateLibrary} from ${JSON.stringify(new URL('../scripts/migrate-data-contract.mjs',import.meta.url).href)};
 const rename=fs.rename;
 fs.rename=async(from,to)=>{await rename(from,to);if(to.endsWith('/current.json'))process.exit(73);};
 await migrateLibrary(${JSON.stringify({library,backup,offline:true})});`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:30000});
 assert.equal(child.status,73,child.stderr);assert.equal((await json(file)).format,'specdeck-report');assert.deepEqual(await fs.readFile(infoFile),beforeInfo);
 const journal=await json(path.join(backup,'migration.json'));assert.equal(journal.status,'prepared');
 for(const entry of journal.files){const saved=await fs.readFile(path.join(backup,entry.relative));assert.equal(hash(saved),entry.before);await fs.writeFile(path.join(library,entry.relative),saved);}
 assert.deepEqual(await fs.readFile(file),before);assert.deepEqual(await fs.readFile(infoFile),beforeInfo);assert.deepEqual(await evidenceHashes(library),objects);
 assert.equal((await migrateLibrary({library,backup:path.join(root,'retry-backup'),offline:true})).changed,1);
});


test('deletion rejects an unsupported report before staging any member of the batch',async t=>{
 const {library,lib,ref,file}=await setup(t),second=await lib.open({report:fixture('second')});
 await lib.organize({action:'trash_reports',report_ids:[ref.report_id,second.report_id]});
 const doc=await json(file);doc.schema_version='2.0.0';await put(file,doc);
 const orgFile=path.join(library,'organization.json'),organization=await fs.readFile(orgFile),objects=await evidenceHashes(library);
 await assert.rejects(()=>lib.organize({action:'delete_reports',report_ids:[second.report_id,ref.report_id]}),{code:'unsupported_report_schema'});
 assert.deepEqual(await fs.readFile(orgFile),organization);assert.deepEqual(await evidenceHashes(library),objects);
 await fs.access(file);await fs.access(path.join(library,second.report_id,'current.json'));
 assert.ok(!(await fs.readdir(library)).some(name=>name.startsWith('.deleting-')));
 // Rejecting that batch must not strand all unrelated library operations.
 await lib.organize({action:'create_folder',name:'Still available'});
});

test('a failure after atomic replacement still restores the original report',async t=>{
 const {root,library,file}=await setup(t);await oldHeader(file);
 const original=await fs.readFile(file),objects=await evidenceHashes(library),backup=path.join(root,'backup');
 const rm=fs.rm;let injected=false;
 fs.rm=async function(filename,...args){if(!injected&&String(filename).includes('current.json.')&&String(filename).endsWith('.tmp')){injected=true;throw new Error('Injected post-rename cleanup failure');}return rm.call(this,filename,...args);};
 try{await assert.rejects(()=>migrateLibrary({library,backup,offline:true}),/Injected post-rename cleanup failure/);}finally{fs.rm=rm;}
 assert.ok(injected);assert.deepEqual(await fs.readFile(file),original);assert.deepEqual(await evidenceHashes(library),objects);
 assert.equal((await json(path.join(backup,'migration.json'))).status,'rolled-back');
});
