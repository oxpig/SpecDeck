import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';

const curve={x:Array.from({length:1001},(_,i)=>i/500),cumulative:Array.from({length:1001},(_,i)=>i/500)};
const fixture={format:"specdeck-report", "schema_version": "1.0.0",id:'field-updates',title:'Field updates',details:{summary:'Preserve report'},
 sources:[{id:'source',path:'/original',details:{summary:'Acquisition'}}],
 datasets:[{id:'trace',kind:'trace',source_ids:['source'],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Signal',unit:null}},data:{x:[0,1,2],y:[0,2,0]},details:{summary:'Processing'}}],
 views:[{id:'trace',kind:'line',title:'Trace',series:[{dataset_id:'trace'}]}],
 annotations:[{id:'area',title:'Integral',summary:'Area 2',explanation:'Qualification',details:{summary:'Integral provenance'},anchor:{dataset_id:'trace',kind:'region',coordinates:{x:[0,2]}},integral:{mode:'provided',area:2,area_unit:'a.u. ppm',method:'External integration',curve}},
 {id:'point',title:'Signal',summary:'1 ppm',anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[1]}},entities:[{entity_id:'resonance'}]}],
 entities:[{id:'resonance',properties:{nucleus:'1H'},context:'Assignment background',details:{summary:'Supporting metadata'}}],
};
const update=(section,id,set,unset)=>({target:{section,...(id?{id}:{})},...(set?{set}:{}),...(unset?{unset}:{})});
async function setup(t, report=fixture) {
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-record-updates-'));
 const client=new Client({name:'record-updates-test',version:'1'});
 await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../plugins/specdeck/src/mcp-server.mjs',import.meta.url))],env:{...process.env,SPECDECK_LIBRARY_HOME:home,SPECDECK_SCIENCE_OFFLINE:'1'},stderr:'pipe'}));
 t.after(async()=>{await client.close();await fs.rm(home,{recursive:true,force:true});});
 const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;};
 const ref=await call('open_report',{report});
 const filename=path.join(home,ref.report_id,'current.json');
 const read=async()=>JSON.parse(await fs.readFile(filename,'utf8'));
 const patch=async updates=>{const r=await call('update_records',{report_id:ref.report_id,expected_revision:ref.revision,updates});ref.revision=r.revision;return r;};
 return {home,client,call,ref,filename,read,patch};
}

test('partial-read edits preserve curves, data and authored view defaults; JSON fields replace in full',async t=>{
 const {call,ref,read,patch,home}=await setup(t);
 const before=await read();
 const compact=await call('inspect_report',{report_id:ref.report_id,section:'annotations',ids:['area'],fields:['title','integral']});
 assert.equal(compact.records[0].integral.curve,undefined);
 const result=await patch([update('annotations','area',{title:'Revised integral'},['explanation']),update('views','trace',{title:'¹H NMR'}),update('report',null,{title:'Updated report',details:{summary:'Handover',ready:false,n:0,empty:'',nested:{value:null}}})]);
 const after=await read();
 assert.deepEqual(after.annotations[0].integral,before.annotations[0].integral);
 assert.deepEqual(after.datasets,before.datasets);
 assert.deepEqual(after.views,[{...before.views[0],title:'¹H NMR'}]);
 assert.equal(after.annotations[0].explanation,undefined);
 assert.deepEqual(result.changes.annotations.upserted_ids,['area']);
 assert.deepEqual(result.changes.report.upserted_ids,[fixture.id]);
 assert.equal(after.title,'Updated report');
 await patch([update('entities','resonance',{properties:{confidence:0}}),update('views','trace',{x:{include_zero:false}})]);
 assert.deepEqual((await read()).entities[0].properties,{confidence:0});
 await patch([update('views','trace',{x:{direction:'descending'}})]);
 assert.deepEqual((await read()).views[0].x,{direction:'descending'});
 // A fresh runtime recovers the same content and complete curve.
 const reopened=new ReportLibrary(home);
 const state=await reopened.inspect(ref.report_id,{section:'annotations',ids:['area'],include_curve_points:true});
 assert.deepEqual(state.records[0].integral.curve,curve);
});

test('inline and file failures reject whole batches, preserve cached state and return compact diagnostics',async t=>{
 const {call,client,ref,home,filename,patch}=await setup(t);
 const before=await fs.readFile(filename,'utf8');
 const invalid=[
  [update('annotations','missing',{title:'Missing'})],
  [update('annotations','area',{id:'other'})],
  [update('annotations','area',{},['title'])],
  [update('annotations','area',{details:null})],
  [update('annotations','area',{anchor:{dataset_id:'missing',kind:'point',coordinates:{x:[1]}}})],
  [update('annotations','area',{anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[999]}}})],
  [update('annotations','area',{integral:{mode:'provided',area:2}})],
  [update('datasets','trace',{data:{x:[1],y:[1]}})],
  [update('datasets','trace',{kind:'trace'})],
  [update('datasets','trace',{},['source_ids'])],
  [update('sources','source',{bounds:{}})],
  [update('views','trace',{kind:'line'})],
  [update('views','trace',{series:[{dataset_id:'trace',note:'Invalid structural field'}]})],
  [update('views','trace',{series:[{dataset_id:'missing'}]})],
  [update('report',null,{views:[]})],
  [update('entities','resonance',{assignment:{mode:'exact',targets:[{molecule_id:'missing'}]}})],
  [update('annotations','area',{'integral.curve':{}})],
  [update('annotations','area',{'targets[0]':{}})],
  [update('annotations','area',JSON.parse('{"__proto__":{"polluted":true}}'))],
  [update('annotations','area',{constructor:'bad'})],
  [update('annotations','area',{title:'A'},['title'])],
  [update('annotations','area',{},['details','details'])],
  [update('annotations','area',{})],
  [update('annotations','area',{title:'A'}),update('annotations','area',{summary:'B'})],
  [{target:{section:'integrals',id:'area'},set:{title:'A'}}],
 ];
 for(const batch of invalid) for(const file of [false,true]){
  const updates=[update('report',null,{title:'Must not leak'}),...batch.filter(u=>u.target.section!=='report')];
  if(batch[0].target.section==='report')updates[0]=batch[0];
  const payload={updates}; const data_path=path.join(home,'input.json');await fs.writeFile(data_path,JSON.stringify(payload));
  const response=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,...(file?{data_path}:payload)}});
  assert.equal(response.isError,true,JSON.stringify(batch));
  assert.ok(response.content[0].text.length<5000,response.content[0].text);
  assert.equal(await fs.readFile(filename,'utf8'),before);
  assert.equal((await call('inspect_report',{report_id:ref.report_id,section:'report'})).records[0].title,fixture.title);
 }
 const data_path=path.join(home,'valid.json');await fs.writeFile(data_path,JSON.stringify({updates:[update('report',null,{title:'File update'})]}));
 const mixed=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,data_path,updates:[update('report',null,{title:'Inline'})]}});
 assert.equal(mixed.isError,true);
 const fileResult=await call('update_records',{report_id:ref.report_id,expected_revision:ref.revision,data_path});ref.revision=fileResult.revision;
 const stale=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:'stale',updates:[update('report',null,{title:'Stale'})]}});assert.equal(stale.isError,true);
 await patch([update('annotations','area',{details:JSON.parse('{"summary":"Keep JSON","__proto__":{"safe":true},"constructor":false}')})]);
 const saved=JSON.parse(await fs.readFile(filename,'utf8'));
 assert.equal(Object.hasOwn(saved.annotations[0].details,'__proto__'),true);
 assert.equal({}.polluted,undefined);
});

test('molecular edits validate coordinated references together and protect identity and retained assets',async t=>{
 const report={...fixture,molecules:{water:{smiles:'O',title:'Water',groups:{old:{atom_ids:['a1']}},details:{summary:'Keep'}}},
 assets:[{id:'figure',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M0 0L20 20"/></svg>').toString('base64')}],
 annotations:[...fixture.annotations,{id:'linked',title:'Link',summary:'Linked',anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[1]}},targets:[{molecule_id:'water',group_id:'old'}]}]};
 const {patch,call,client,ref,read,filename}=await setup(t,report);
 const original=await read();
 const fail=async updates=>{const before=await fs.readFile(filename,'utf8');const r=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,updates}});assert.equal(r.isError,true);assert.equal(await fs.readFile(filename,'utf8'),before);};
 await fail([update('molecules','water',{groups:{replacement:{atom_ids:['a1']}}})]);
 await patch([update('molecules','water',{groups:{replacement:{atom_ids:['a1']}}}),update('annotations','linked',{targets:[{molecule_id:'water',group_id:'replacement'}]})]);
 await patch([update('molecules','water',{title:'Water reference'}),update('assets','figure',{details:false,provenance:{path:'/original.svg',note:'Retained source'}})]);
 for(const field of ['smiles','graph','hydrogen_reference','atoms','formula','fingerprint','svg'])await fail([update('molecules','water',{[field]:original.molecules.water[field]??'forbidden'})]);
 for(const field of ['data','file','width','sha256'])await fail([update('assets','figure',{[field]:'forbidden'})]);
 const replacement=await client.callTool({name:'update_molecules',arguments:{report_id:ref.report_id,expected_revision:ref.revision,molecules:{water:{title:'Missing SMILES'}}}});assert.equal(replacement.isError,true);
 const {molecule}=await call('inspect_molecule',{report_id:ref.report_id,molecule_id:'water'});
 const coordinates=Object.fromEntries(molecule.atoms.map((a,i)=>[a.id,[[0,0,0],[0.9572,0,0],[-0.239,0.927,0]][i]]));
 await patch([update('molecules','water',{geometry:{unit:'angstrom',method:'Test',coordinates}})]);
 const withGeometry=await read();
 assert.deepEqual(withGeometry.molecules.water.graph,original.molecules.water.graph);
 assert.deepEqual(withGeometry.molecules.water.details,original.molecules.water.details);
 assert.equal(withGeometry.assets[0].data,original.assets[0].data);
 const receipt=await call('update_views',{report_id:ref.report_id,expected_revision:ref.revision,views:[{id:'structure',kind:'molecules',title:'Water 3D',representation:'3d',molecule_ids:['water']}]});ref.revision=receipt.revision;
 await fail([update('molecules','water',{geometry:null})]);
 await patch([update('molecules','water',{geometry:null}),update('views','structure',{representation:'2d'})]);
 assert.deepEqual((await read()).molecules.water.hydrogen_reference,withGeometry.molecules.water.hydrogen_reference);
});

test('no-op edits preserve revision and timestamps; concurrent writes reject stale revisions',async t=>{
 const {patch,ref,filename,client}=await setup(t);
 const stat=await fs.stat(filename);const initial=ref.revision;
 await patch([update('annotations','area',{title:'Integral'},['marker'])]);
 assert.equal(ref.revision,initial);assert.equal((await fs.stat(filename)).mtimeMs,stat.mtimeMs);
 const args={report_id:ref.report_id,expected_revision:ref.revision};
 const results=await Promise.all(['One','Two'].map(title=>client.callTool({name:'update_records',arguments:{...args,updates:[update('report',null,{title})]}})));
 assert.equal(results.filter(r=>r.isError).length,1);
 assert.match(results.find(r=>r.isError).content[0].text,/Revision conflict/);
});

test('post-commit metadata failure returns committed revision with a warning',async t=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-commit-receipt-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));
 const library=new ReportLibrary(home);const ref=await library.open({report:fixture});
 library.saveThumbnail=async()=>{throw new Error('Injected thumbnail failure')};
 const result=await library.mutate(ref.report_id,{base_revision:ref.revision,edit:{updates:[update('report',null,{title:'Committed'})]}});
 assert.match(result.warnings.join(' '),/Report saved/);
 assert.equal((await new ReportLibrary(home).inspect(ref.report_id)).revision,result.revision);
});


test('bounded batches edit 1000 records through inline and file inputs; invalid batches remain atomic',async t=>{
 const datasets=Array.from({length:1001},(_,i)=>({...fixture.datasets[0],id:i===0?'trace':'scan-'+i}));
 const {call,client,ref,filename,home,read}=await setup(t,{...fixture,datasets});
 const {tools}=await client.listTools();
 assert.equal(tools.find(t=>t.name==='update_records').inputSchema.properties.updates.maxItems,1000);
 const data_path=path.join(home,'updates.json');
 const submit=async(updates,file)=>{
  if(file)await fs.writeFile(data_path,JSON.stringify({updates}));
  return client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,...(file?{data_path}:{updates})}});
 };
 for(const file of [false,true]){
  const before=await read();
  const updates=datasets.slice(0,1000).map(({id},i)=>update('datasets',id,{details:{scan_index:i,retention_time_min:i/10,channel:0,summary:file?'File update':'Inline update'}}));
  const started=performance.now();
  const response=await submit(updates,file);
  assert.ok(!response.isError,JSON.stringify(response));
  const result=response.structuredContent.result;ref.revision=result.revision;
  t.diagnostic((file?'File':'Inline')+' 1000-record batch: '+Math.round(performance.now()-started)+' ms');
  assert.equal(result.changes.datasets.upserted_count,1000);
  assert.equal(result.changes.datasets.upserted_ids.length,100);
  assert.equal(result.changes.datasets.ids_truncated,true);
  assert.ok(response.content[0].text.length<10000);
  const actual=await read();
  assert.ok(Date.parse(actual.updated_at)>=Date.parse(before.updated_at));
  assert.deepEqual(actual,{...before,updated_at:actual.updated_at,datasets:before.datasets.map((d,i)=>i<1000?{...d,details:updates[i].set.details}:d)});
  const saved=await fs.readFile(filename,'utf8');
  const reject=async batch=>{
   const failed=await submit(batch,file);
   assert.equal(failed.isError,true);
   assert.ok(failed.content[0].text.length<5000);
   assert.equal(await fs.readFile(filename,'utf8'),saved);
   assert.equal((await call('inspect_report',{report_id:ref.report_id,section:'report'})).revision,ref.revision);
  };
  const pending=updates.map(u=>({...u,set:{details:{summary:'Must not commit'}}}));
  await reject([...pending,update('datasets','scan-1000',{details:{summary:'Too many'}})]);
  await reject([...pending.slice(0,-1),update('datasets','missing',{details:{summary:'Missing'}})]);
  await reject([...pending.slice(0,-1),pending[0]]);
  await reject([...pending.slice(0,-1),update('datasets','scan-999',{data:{x:[0],y:[0]}})]);
  await reject([...pending.slice(0,-1),update('datasets','scan-999',{source_ids:['missing']})]);
 }
});

test('complete integral replacement is explicit, including deliberate removal of a provided curve',async t=>{
 const {patch,read,call,ref}=await setup(t);
 const retrieved=await call('inspect_report',{report_id:ref.report_id,section:'annotations',ids:['area'],include_curve_points:true,fields:['integral']});
 await patch([update('annotations','area',{integral:{...retrieved.records[0].integral,method:'Revised method'}})]);
 assert.deepEqual((await read()).annotations[0].integral.curve,curve);
 const {curve:removed,...scalar}=retrieved.records[0].integral;
 await patch([update('annotations','area',{integral:scalar})]);
 assert.equal((await read()).annotations[0].integral.curve,undefined);
});

test('failure to refresh info.json after committing is not reported as a rejected update',async t=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-info-failure-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));
 const lib=new ReportLibrary(home);const ref=await lib.open({report:fixture});
 await lib.inspect(ref.report_id);
 const info=path.join(home,ref.report_id,'info.json');await fs.rm(info);await fs.mkdir(info);
 const result=await lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{updates:[update('report',null,{title:'Persisted despite metadata failure'})]}});
 assert.match(result.warnings.join(' '),/Report saved/);
 const saved=JSON.parse(await fs.readFile(path.join(home,ref.report_id,'current.json'),'utf8'));
 assert.equal(saved.title,'Persisted despite metadata failure');
 assert.equal((await new ReportLibrary(home).inspect(ref.report_id)).revision,result.revision);
});

test('view observation_ids preserves evidence and curves across inline/file edits, replacement and reopen',async t=>{
 const {call,client,ref,read,patch,home,filename}=await setup(t);
 const before=await read();
 await patch([update('views','trace',{observation_ids:['point']})]);
 const selected=await read();
 assert.ok(Date.parse(selected.updated_at)>=Date.parse(before.updated_at));
 assert.deepEqual(selected,{...before,updated_at:selected.updated_at,views:[{...before.views[0],observation_ids:['point']}]});
 const evidence=await call('inspect_report',{report_id:ref.report_id,section:'annotations',view_id:'trace',fields:['id']});
 assert.deepEqual(evidence.records.map(r=>r.id),['area','point']);
 const file=path.join(home,'selection.json');
 await fs.writeFile(file,JSON.stringify({updates:[update('views','trace',{observation_ids:[]})]}));
 ref.revision=(await call('update_records',{report_id:ref.report_id,expected_revision:ref.revision,data_path:file})).revision;
 assert.deepEqual((await read()).views[0].observation_ids,[]);
 await patch([update('views','trace',{observation_ids:['area']})]);
 for(const value of [['missing'],['area','area'],null,'area']) for(const useFile of [false,true]){
  const saved=await fs.readFile(filename,'utf8');
  const updates=[update('report',null,{title:'Must not save'}),update('views','trace',{observation_ids:value})];
  await fs.writeFile(file,JSON.stringify({updates}));
  const r=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,...(useFile?{data_path:file}:{updates})}});
  assert.equal(r.isError,true,JSON.stringify(value));
  assert.equal(await fs.readFile(filename,'utf8'),saved);
 }
 const saved=await fs.readFile(filename,'utf8');
 const removal=await client.callTool({name:'remove_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,remove:{annotations:['area']}}});
 assert.equal(removal.isError,true);
 assert.match(removal.content[0].text,/observation_ids.*area/);
 assert.equal(await fs.readFile(filename,'utf8'),saved);
 const reopened=new ReportLibrary(home);
 assert.deepEqual((await reopened.inspect(ref.report_id,{section:'views'})).records[0].observation_ids,['area']);
 assert.deepEqual((await read()).annotations,before.annotations);
 await patch([update('views','trace',null,['observation_ids'])]);
 {const restored=await read();
 assert.ok(Date.parse(restored.updated_at)>=Date.parse(before.updated_at));
 assert.deepEqual(restored,{...before,updated_at:restored.updated_at});}
 // Complete view replacement obeys the same contract, including restoring default by omission.
 ref.revision=(await call('update_views',{report_id:ref.report_id,expected_revision:ref.revision,views:[{...before.views[0],observation_ids:[]}]})).revision;
 assert.deepEqual((await read()).views[0].observation_ids,[]);
 ref.revision=(await call('update_views',{report_id:ref.report_id,expected_revision:ref.revision,views:before.views})).revision;
 {const restored=await read();
 assert.ok(Date.parse(restored.updated_at)>=Date.parse(before.updated_at));
 assert.deepEqual(restored,{...before,updated_at:restored.updated_at});}
});


test('mutation receipts confirm saved observation selection through MCP without echoing IDs',async t=>{
 const {call,client,ref,read,patch,home}=await setup(t);
 const selection=r=>r.changes.views.observation_selection;
 assert.deepEqual(selection(await patch([update('views','trace',{title:'Renamed'})])),{trace:{mode:'all'}});
 assert.deepEqual(selection(await patch([update('views','trace',{observation_ids:['point','area']})])),{trace:{mode:'selected',count:2}});
 // A permissive unknown field is saved but must not be mistaken for the actual selection.
 assert.deepEqual(selection(await patch([update('views','trace',{visible_annotation_ids:['point']})])),{trace:{mode:'selected',count:2}});
 assert.deepEqual((await read()).views[0].observation_ids,['point','area']);
 const file=path.join(home,'receipt-selection.json');
 await fs.writeFile(file,JSON.stringify({updates:[update('views','trace',{observation_ids:[]})]}));
 const response=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,data_path:file}});
 assert.ok(!response.isError,JSON.stringify(response));
 const result=response.structuredContent.result;ref.revision=result.revision;
 assert.deepEqual(selection(result),{trace:{mode:'selected',count:0}});
 assert.deepEqual(JSON.parse(response.content[0].text),result);
 assert.deepEqual(selection(await patch([update('views','trace',null,['observation_ids'])])),{trace:{mode:'all'}});
 const replace=async views=>{const r=await call('update_views',{report_id:ref.report_id,expected_revision:ref.revision,views});ref.revision=r.revision;return r;};
 assert.deepEqual(selection(await replace([{...fixture.views[0],observation_ids:['area']} ])),{trace:{mode:'selected',count:1}});
 assert.deepEqual(selection(await replace(fixture.views)),{trace:{mode:'all'}});
 const report=await read();report.views[0].observation_ids=[];
 const published=await call('replace_report',{report_id:ref.report_id,expected_revision:ref.revision,report});ref.revision=published.revision;
 assert.deepEqual(selection(published),{trace:{mode:'selected',count:0}});
 assert.equal((await patch([update('annotations','point',{title:'Edited signal'})])).changes.views,undefined);
 // Bound selection receipts by the same IDs as the existing mutation receipt.
 const many=Array.from({length:105},(_,i)=>({...fixture.views[0],id:'view-'+i,observation_ids:['area','point']}));
 const bounded=await replace(many);
 assert.equal(bounded.changes.views.upserted_count,105);
 assert.equal(bounded.changes.views.ids_truncated,true);
 assert.deepEqual(Object.keys(selection(bounded)),bounded.changes.views.upserted_ids);
 assert.equal(Object.keys(selection(bounded)).length,100);
 assert.ok(Object.values(selection(bounded)).every(s=>s.mode==='selected'&&s.count===2));
 const removed=await call('remove_records',{report_id:ref.report_id,expected_revision:ref.revision,remove:{views:['view-0']}});
 assert.equal(removed.changes.views.observation_selection,undefined);
});

test('molecule notes round-trip through MCP creation, inspection, export, edits and reopening',async t=>{
 const {call,client,ref,patch,read,home,filename}=await setup(t);
 const export_path=path.join(home,'molecules.json');
 const created=await call('update_molecules',{report_id:ref.report_id,expected_revision:ref.revision,molecules:{ethanol:{smiles:'CCO',title:'Ethanol',summary:'Ethyl group',explanation:'Illustrative interpretation',context:'Molecule background',details:{summary:'Supporting metadata'}}},export_path});ref.revision=created.revision;
 const original=(await call('inspect_molecule',{report_id:ref.report_id,molecule_id:'ethanol'})).molecule;
 assert.equal(original.summary,'Ethyl group');assert.equal(original.explanation,'Illustrative interpretation');assert.equal(original.context,'Molecule background');assert.deepEqual(original.details,{summary:'Supporting metadata'});
 assert.match(await fs.readFile(export_path,'utf8'),/Ethyl group/);
 await patch([update('molecules','ethanol',{summary:'x'.repeat(2000)})]);
 const before=await fs.readFile(filename,'utf8');
 const bad=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,updates:[update('molecules','ethanol',{summary:'x'.repeat(2001)})]}});
 assert.equal(bad.isError,true);assert.equal(await fs.readFile(filename,'utf8'),before);
 const reopened=await new ReportLibrary(home).molecule(ref.report_id,'ethanol');
 assert.equal(reopened.molecule.summary.length,2000);assert.deepEqual(reopened.molecule.atoms,original.atoms);assert.deepEqual(reopened.molecule.details,original.details);assert.equal(reopened.molecule.context,original.context);
 await patch([update('molecules','ethanol',{},['summary'])]);
 const after=(await read()).molecules.ethanol;assert.equal(after.summary,undefined);assert.equal(after.explanation,original.explanation);assert.equal(after.context,original.context);
});

test('standard content fields survive MCP create, inspect, update, export and reopen with stable evidence',async t=>{
 const details={summary:'Arbitrary metadata, not projected context',nested:{value:null}};
 const doc=structuredClone(fixture);
 doc.molecules={water:{smiles:'O',title:'Water',summary:'Reference component',explanation:'Illustrative interpretation',context:'Molecule background',details}};
 doc.assets=[{id:'figure',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><path d="M0 0L10 10"/></svg>').toString('base64')}];
 doc.views.push({id:'structures',kind:'molecules',title:'Components',molecule_ids:['water'],summary:'Visible takeaway',explanation:'Visible reasoning'});
 doc.annotations[1].targets=[{molecule_id:'water',atom_ids:['a1']}];
 for(const section of ['sources','datasets','views','annotations','entities','assets'])for(const record of doc[section])Object.assign(record,{context:section+' background',details});
 const {call,client,ref,read,patch,home}=await setup(t,doc);
 const before=await read();
 for(const section of ['sources','datasets','views','annotations','entities','assets','molecules']){
  const record=section==='molecules'?before.molecules.water:before[section][0];
  const id=section==='molecules'?'water':record.id;
  const result=await call('inspect_report',{report_id:ref.report_id,section,ids:[id],fields:['context','details']});
  assert.equal(result.records[0].context,record.context);assert.deepEqual(result.records[0].details,details);
  await patch([update(section,id,{context:'Revised '+section})]);
  assert.equal((await call('inspect_report',{report_id:ref.report_id,section,ids:[id],fields:['context']})).records[0].context,'Revised '+section);
  const invalid=await client.callTool({name:'update_records',arguments:{report_id:ref.report_id,expected_revision:ref.revision,updates:[update(section,id,{context:{invalid:true}})]}});
  assert.equal(invalid.isError,true);
 }
 const query=await call('inspect_report',{report_id:ref.report_id,section:'annotations',query:'Revised annotations',fields:['title','summary','context']});
 assert.equal(query.records[0].id,'area');assert.equal(query.records[0].summary,'Area 2');
 const export_path=path.join(home,'molecule.json');await call('inspect_molecule',{report_id:ref.report_id,molecule_id:'water',export_path});
 const exported=JSON.parse(await fs.readFile(export_path,'utf8'));
 assert.equal(exported.molecule.title,'Water');assert.equal(exported.molecule.summary,'Reference component');assert.equal(exported.molecule.context,'Revised molecules');
 const after=await read();assert.deepEqual(after.annotations[1].targets,before.annotations[1].targets);assert.deepEqual(after.datasets[0].data,before.datasets[0].data);assert.deepEqual(after.details,before.details);
 await call('open_report',{report_id:ref.report_id});assert.deepEqual(await read(),after);
 await patch([update('molecules','water',undefined,['context','summary'])]);
 assert.equal((await read()).molecules.water.context,undefined);assert.equal((await read()).molecules.water.summary,undefined);assert.equal((await read()).molecules.water.explanation,'Illustrative interpretation');
});
