import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {loadDocument} from '../plugins/specdeck/src/package.mjs';
import {startServer} from '../plugins/specdeck/src/server.mjs';
const doc={format:"specdeck-report", "schema_version": "1.0.0",id:'dates',title:'Dates',datasets:[{id:'s',kind:'trace',source_ids:[],axes:{x:{label:'Time',unit:'s'},y:{label:'Intensity',unit:null}},data:{x:[0,1],y:[0,1]}}],views:[{id:'v',title:'Trace',kind:'line',series:[{dataset_id:'s'}]}]};
async function setup(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-dates-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return {root,lib:new ReportLibrary(root)};}
test('dates are persisted, runtime-owned and independent of file modification time',async t=>{
 const {root,lib}=await setup(t);t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-01-01T00:00:00Z')});
 const ref=await lib.open({report:{...doc,created_at:'2000-01-01T00:00:00Z',updated_at:'2000-01-01T00:00:00Z'}}),file=path.join(root,ref.report_id,'current.json');
 const saved=JSON.parse(await fs.readFile(file));assert.equal(saved.created_at,'2026-01-01T00:00:00.000Z');assert.equal(saved.updated_at,saved.created_at);
 // Count persisted report metadata, excluding ephemeral lock bookkeeping.
 const writes=[],write=fs.writeFile;fs.writeFile=async(...args)=>{if(!/\.lock-owner-|server\.lock\.guard/.test(String(args[0])))writes.push(String(args[0]));return write(...args);};t.after(()=>{fs.writeFile=write;});
 t.mock.timers.tick(10000);
 const noChange=await lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{title:doc.title}});
 assert.equal(noChange.revision,ref.revision);assert.equal(writes.length,0);
 const replaced=await lib.mutate(ref.report_id,{base_revision:ref.revision,package:{...saved,created_at:'1990-01-01T00:00:00Z',updated_at:'1990-01-01T00:00:00Z'}},false);
 assert.equal(replaced.revision,ref.revision);assert.equal(writes.length,0);
 await lib.inspect(ref.report_id,{section:'report'});await lib.list();assert.equal(writes.length,0);
 const changed=await lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{title:'Changed'}});
 const after=JSON.parse(await fs.readFile(file));assert.equal(after.created_at,saved.created_at);assert.equal(after.updated_at,'2026-01-01T00:00:10.000Z');assert.notEqual(changed.revision,ref.revision);
 assert.equal(writes.filter(f=>/current\.json\..*\.tmp$/.test(f)).length,1);
 assert.equal(writes.length,3); // Existing report, info and catalogue writes; no timestamp sidecar.
 const bytes=await fs.readFile(file);await lib.open({report:doc});assert.deepEqual(await fs.readFile(file),bytes);
 await fs.utimes(file,new Date('2001-01-01'),new Date('2001-01-01'));
 const listing=await new ReportLibrary(root).list();assert.equal(listing.reports[0].created_at,after.created_at);assert.equal(listing.reports[0].updated_at,after.updated_at);
 const inspection=await lib.inspect(ref.report_id,{section:'report'});assert.equal(inspection.created_at,after.created_at);assert.equal(inspection.updated_at,after.updated_at);
 await assert.rejects(lib.mutate(ref.report_id,{base_revision:changed.revision,edit:{updates:[{target:{section:'report'},set:{created_at:'2000-01-01T00:00:00Z'}}]}}));
});
test('timestamp validation rejects malformed dates and unknown dates are not invented on read',async t=>{
 for(const values of [{created_at:'yesterday'},{updated_at:'2026-02-30T00:00:00Z'},{created_at:'2026-01-02T00:00:00Z',updated_at:'2026-01-01T00:00:00Z'}])await assert.rejects(loadDocument({...doc,...values}));
 const {root,lib}=await setup(t);const ref=await lib.open({report:doc}),file=path.join(root,ref.report_id,'current.json');
 const saved=JSON.parse(await fs.readFile(file));delete saved.created_at;delete saved.updated_at;await fs.writeFile(file,JSON.stringify(saved));
 const bytes=await fs.readFile(file),row=(await lib.list()).reports[0];assert.equal(row.created_at,null);assert.equal(row.updated_at,null);assert.deepEqual(await fs.readFile(file),bytes);
 assert.equal((await lib.search({updated_since:'2000-01-01T00:00:00Z'})).total,0);
});
test('standalone viewer creates dates and unchanged publish performs no writes',async t=>{
 const {root}=await setup(t),input=path.join(root,'input.json');await fs.writeFile(input,JSON.stringify(doc));
 const running=await startServer({packagePath:input,stateDir:path.join(root,'session')});t.after(async()=>{await fetch(running.info.url+'api/stop',{method:'POST'});await running.closed;});
 const file=path.join(root,'session','current.json'),saved=JSON.parse(await fs.readFile(file));assert.ok(saved.created_at);assert.equal(saved.updated_at,saved.created_at);
 const writes=[],write=fs.writeFile;fs.writeFile=async(...args)=>{writes.push(String(args[0]));return write(...args);};t.after(()=>{fs.writeFile=write;});
 const response=await fetch(running.info.url+'api/publish',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({base_revision:running.info.revision,package:doc})});assert.equal(response.status,200);
 assert.equal((await response.json()).revision,running.info.revision);assert.equal(writes.length,0);
 const update=await fetch(running.info.url+'api/edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({base_revision:running.info.revision,edit:{title:'Edited'}})});assert.equal(update.status,200);assert.equal(writes.length,1);
 const after=JSON.parse(await fs.readFile(file));assert.equal(after.created_at,saved.created_at);assert.ok(Date.parse(after.updated_at)>=Date.parse(saved.updated_at));
});
