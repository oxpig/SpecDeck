import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {loadDocument} from '../plugins/specdeck/src/package.mjs';
import {report} from '../plugins/specdeck/src/report-schema-bundle.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';

const fixture={format:"specdeck-report", "schema_version": "1.0.0",id:'report-content',title:'Synthetic test',
 datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'x',unit:null},y:{label:'y',unit:null}},data:{x:[0,1,2],y:[0,2,0]}}],
 views:[{id:'trace',kind:'line',title:'Trace',series:[{dataset_id:'trace'}]}]};
const content={summary:'A short finding.',explanation:'Reasoning and limitations.',context:'Background for subsequent analysis.',details:{method:'Synthetic fixture'}};

test('report narration validates identically through schema and direct saved-file loading',async()=>{
 for(const extra of [{},content,{summary:'s'.repeat(2000),explanation:'e'.repeat(20000)}]) {
  assert.equal(report.safeParse({...fixture,...extra}).success,true);
  await loadDocument({...fixture,...extra});
 }
 for(const extra of [{summary:1},{summary:'s'.repeat(2001)},{explanation:[]},{explanation:'e'.repeat(20001)},{context:{}},{context:null}]) {
  assert.equal(report.safeParse({...fixture,...extra}).success,false);
  await assert.rejects(loadDocument({...fixture,...extra}),/summary|explanation|context/);
 }
});

test('report narration survives MCP edits, replacement and fresh-runtime reads without touching data',async t=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-report-content-'));
 const client=new Client({name:'report-content-test',version:'1'});
 await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../plugins/specdeck/src/mcp-server.mjs',import.meta.url))],env:{...process.env,SPECDECK_LIBRARY_HOME:home,SPECDECK_SCIENCE_OFFLINE:'1'},stderr:'pipe'}));
 t.after(async()=>{await client.close();await fs.rm(home,{recursive:true,force:true});});
 const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;};
 const ref=await call('open_report',{report:{...fixture,...content}});
 const noteResource=await client.readResource({uri:'specdeck://reports/'+ref.report_id+'/note'});
 assert.deepEqual(JSON.parse(noteResource.contents[0].text),{title:fixture.title,summary:content.summary,explanation:content.explanation});
 const filename=path.join(home,ref.report_id,'current.json');
 const read=async()=>JSON.parse(await fs.readFile(filename,'utf8'));
 const original=await read();
 assert.deepEqual((await call('inspect_report',{report_id:ref.report_id,section:'report'})).records,[{id:fixture.id,title:fixture.title,...content}]);
 const patch=async fields=>{const r=await call('update_records',{report_id:ref.report_id,expected_revision:ref.revision,updates:[{target:{section:'report'},...fields}]});ref.revision=r.revision;return r;};
 const before=await fs.readFile(filename,'utf8');
 await patch({set:content});
 assert.equal(await fs.readFile(filename,'utf8'),before,'no-op preserves dates and revision');
 const invalid=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,updates:[{target:{section:'report'},set:{summary:'Must not leak',explanation:42}}]}});
 assert.equal(invalid.isError,true);
 assert.equal(await fs.readFile(filename,'utf8'),before);
 await patch({set:{summary:'Updated finding'}});
 const data_path=path.join(home,'patch.json');
 await fs.writeFile(data_path,JSON.stringify({updates:[{target:{section:'report'},set:{explanation:'Updated reasoning'}}]}));
 ref.revision=(await call('update_records',{report_id:ref.report_id,expected_revision:ref.revision,data_path})).revision;
 const saved=await read();
 assert.deepEqual(saved.datasets,original.datasets);
 assert.deepEqual(saved.views,original.views);
 assert.equal(saved.created_at,original.created_at);
 assert.ok(saved.updated_at>=original.updated_at);
 const reopened=new ReportLibrary(home);
 const expected={summary:'Updated finding',explanation:'Updated reasoning',context:content.context};
 assert.deepEqual((await reopened.inspect(ref.report_id,{section:'report',fields:Object.keys(expected)})).records,[{id:fixture.id,...expected}]);
 const state=await reopened.state(ref.report_id);
 for(const [key,value] of Object.entries(expected))assert.equal(state[key],value);
 await patch({unset:['summary','context']});
 assert.equal((await read()).summary,undefined);
 assert.equal((await read()).context,undefined);
 ref.revision=(await call('replace_report',{report_id:ref.report_id,expected_revision:ref.revision,report:{...fixture,summary:'Replacement finding'}})).revision;
 const replaced=await read();
 assert.equal(replaced.summary,'Replacement finding');
 assert.equal(replaced.explanation,undefined);
 assert.equal(replaced.created_at,original.created_at);
});

test('library note reads current prose without resolving missing spectral files or changing saved content',async t=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-report-note-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));
 const id='a'.repeat(24),dir=path.join(home,id);await fs.mkdir(dir);
 const doc=structuredClone({...fixture,...content});
 doc.datasets[0].data={x:{file:'missing-x.f64',dtype:'float64-le',length:3},y:{file:'missing-y.f64',dtype:'float64-le',length:3}};
 const filename=path.join(dir,'current.json');await fs.writeFile(filename,JSON.stringify(doc));const before=await fs.readFile(filename,'utf8');
 const library=new ReportLibrary(home);library.load=()=>{throw Error('Must not hydrate report')};
 assert.deepEqual(await library.note(id),{title:doc.title,summary:content.summary,explanation:content.explanation});
 assert.equal(await fs.readFile(filename,'utf8'),before);assert.equal(library.cache.size,0);
 delete doc.summary;delete doc.explanation;await fs.writeFile(filename,JSON.stringify(doc));
 assert.deepEqual(await library.note(id),{title:doc.title});
 await assert.rejects(library.note('../outside'),/Invalid report_id/);
});
