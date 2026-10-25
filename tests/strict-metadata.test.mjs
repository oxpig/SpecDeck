import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {report,view} from '../plugins/specdeck/src/report-schema-bundle.mjs';
import {REPORT_FORMAT,REPORT_SCHEMA_VERSION} from '../plugins/specdeck/src/data-contract.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {migrateLibrary} from '../plugins/specdeck/src/library-migration.mjs';
import {convertReport} from '../plugins/specdeck/src/data-migrations.mjs';
import {readReportSource} from '../plugins/specdeck/src/viewer-client.mjs';
const fixture=()=>({format:REPORT_FORMAT,schema_version:REPORT_SCHEMA_VERSION,id:'strict',title:'Strict report',sources:[{id:'s',details:{path:'/original.csv'}}],datasets:[{id:'d',kind:'trace',label:'Trace',source_ids:['s'],axes:{x:{label:'Time',unit:'s'},y:{label:'Signal',unit:null}},data:{x:[0,1,2,3],y:[0,2,3,0]},details:{processing:{method:'Unchanged samples'}}}],views:[{id:'v',kind:'line',title:'Trace',series:[{dataset_id:'d'}]}],annotations:[{id:'a',title:'Region',summary:'Measured area',anchor:{kind:'region',dataset_id:'d',coordinates:{x:[0,3]}},integral:{baseline:{kind:'none'}}}],entities:[{id:'e',kind:'custom',details:{properties:{nucleus:'1H'}}}]});
const mutations=[
 d=>d.typo=1,d=>d.sources[0].path='/wrong',d=>d.datasets[0].processing={},
 d=>d.datasets[0].axes.x.quanity='time',d=>d.views[0].x={limits:[0,2]},
 d=>d.views[0].visible_annotation_ids=[],d=>d.annotations[0].clasification='analyte',
 d=>d.annotations[0].integral.normalisation={},d=>d.annotations[0].integral.baseline.note='metadata',
 d=>d.entities[0].assingment={},d=>d.entities[0].properties={},
];
test('strict record fields reject optional typos while named details retain arbitrary JSON',()=>{
 for(const edit of mutations){const d=fixture();edit(d);assert.equal(report.safeParse(d).success,false);}
 for(const details of [{x:{limits:[9,1]},nested:[null,true]},['notes'],false,0,'notes']){
  const d=fixture();d.annotations[0].details=details;assert.deepEqual(report.parse(d).annotations[0].details,details);
 }
 for(const v of [{kind:'line',series:[{dataset_id:'d'}]},{kind:'sticks',series:[{dataset_id:'d'}]},{kind:'contour',series:[{dataset_id:'d'}]},{kind:'heatmap',series:[{dataset_id:'d'}]},{kind:'molecules',molecule_ids:['m']},{kind:'scheme',items:[{id:'t',kind:'text',text:'A'}]},{kind:'image',asset_id:'i',alt:'Figure'},{kind:'table',dataset_id:'t'}])
  assert.equal(view.safeParse({id:'v',title:'View',...v,typo:true}).success,false);
});
for(const host of ['codex','claude'])test('strict authoring is atomic for inline/file writes in '+host,async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-strict-mcp-'));const client=new Client({name:'strict-test',version:'1'});
 await client.connect(new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('../plugins/specdeck/src/mcp-server.mjs',import.meta.url))],env:{...process.env,SPECDECK_HOST:host,SPECDECK_LIBRARY_HOME:path.join(root,'library'),SPECDECK_SCIENCE_OFFLINE:'1'},stderr:'pipe'}));
 t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
 const raw=(name,args)=>client.callTool({name,arguments:args});
 const call=async(name,args)=>{const r=await raw(name,args);assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;};
 const ref=await call('open_report',{report:fixture()});const guard={report_id:ref.report_id,expected_revision:ref.revision};
 const original=await fs.readFile(path.join(root,'library',ref.report_id,'current.json'));
 for(const edit of mutations){const d=fixture();edit(d);const f=path.join(root,'input.json');await fs.writeFile(f,JSON.stringify(d));
  for(const input of [{report:d},{package_path:f}])for(const tool of ['validate_report','replace_report'])assert.equal((await raw(tool,{...(tool==='replace_report'?guard:{}),...input})).isError,true,tool);
 }
 const cases=[['write_views',{views:[{...fixture().views[0],x:{limits:[0,2]}}]}],['write_annotations',{annotations:[{...fixture().annotations[0],clasification:'analyte'}]}],['write_entities',{entities:[{id:'e',properties:{nucleus:'1H'}}]}],['write_datasets',{datasets:[{...fixture().datasets[0],processing:{}}]}],['write_molecules',{molecules:{m:{smiles:'O',atom_count:99}}}],['update_records',{updates:[{target:{section:'views',id:'v'},set:{x:{limits:[0,2]}}}]}]];
 for(const [name,payload] of cases){const file=path.join(root,'mutation.json');await fs.writeFile(file,JSON.stringify(payload));for(const args of [payload,{data_path:file}])assert.equal((await raw(name,{...guard,...args})).isError,true,name);}
 assert.deepEqual(await fs.readFile(path.join(root,'library',ref.report_id,'current.json')),original);
 const updated=await call('write_views',{...guard,views:[{...fixture().views[0],x:{range:[0,2]},details:{custom:'retained'}}]});
 const stored=await call('inspect_report',{report_id:ref.report_id,section:'views'});assert.deepEqual(stored.records[0].x.range,[0,2]);assert.equal(stored.revision,updated.revision);
});
test('v1 conversion moves metadata without overwriting existing details or guessing configuration',()=>{
 const d=fixture();d.schema_version='1.0.0';d.datasets[0].processing={method:'Unchanged samples'};delete d.datasets[0].details;
 d.datasets[0].axes.x.description='Acquisition time';d.sources[0]={id:'s',path:'/original.csv',sha256:'a'.repeat(64)};
 d.annotations[0].measurements={width:2};d.annotations[0].integral.baseline.note='Uncorrected';d.annotations[0].integral.provenance={software:'external'};
 d.entities[0]={id:'e',properties:{nucleus:'1H'}};
 const before=structuredClone(d),next=convertReport(d);assert.deepEqual(d,before);assert.equal(next.schema_version,REPORT_SCHEMA_VERSION);
 assert.equal(next.datasets[0].details.axes.x.description,'Acquisition time');assert.equal(next.sources[0].details.path,'/original.csv');
 assert.equal(next.annotations[0].details.integral.baseline.note,'Uncorrected');assert.equal(next.entities[0].details.properties.nucleus,'1H');report.parse(next);
 for(const details of ['previous',{measurements:{width:99}}]){const bad=structuredClone(d);bad.annotations[0].details=details;assert.throws(()=>convertReport(bad),/conflicts/);}
 const bad=structuredClone(d);bad.views[0].x={limits:[0,2]};assert.equal(report.safeParse(convertReport(bad)).success,false);
 const legacy={...d,format:'specdeck-viewer-v1'};delete legacy.schema_version;assert.deepEqual(convertReport(legacy),next);
});
test('temporary library conversion preserves dates, references, float32 gap bytes, export/import and backups',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-strict-upgrade-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const library=path.join(root,'library'),lib=new ReportLibrary(library);lib.scheduleCleanup=()=>{};
 const d=fixture();d.molecules={water:{smiles:'O'}};d.views[0].molecule_ids=['water'];d.annotations[0].entities=[{entity_id:'e'}];d.entities[0].assignment={mode:'exact',targets:[{molecule_id:'water',atom_ids:['a1']}]};const y=Buffer.alloc(16);[0,2,3,0].forEach((v,i)=>y.writeFloatLE(v,i*4));const mask=Buffer.from([2]);await fs.writeFile(path.join(root,'y.f32'),y);await fs.writeFile(path.join(root,'gaps.bin'),mask);
 d.datasets[0].data.y={file:'y.f32',dtype:'float32-le',length:4,nulls:{file:'gaps.bin'}};delete d.annotations[0].integral;
 const ref=await lib.open({report:d,base_dir:root}),file=path.join(library,ref.report_id,'current.json');
 const stored=JSON.parse(await fs.readFile(file));const data=structuredClone(stored.datasets[0].data),dates=[stored.created_at,stored.updated_at];
 stored.schema_version='1.0.0';stored.datasets[0].processing=stored.datasets[0].details.processing;delete stored.datasets[0].details;
 stored.sources[0]={id:'s',path:'/original.csv'};stored.annotations[0].provenance={software:'external'};
 stored.annotations[0].anchor.coordinates.x=[2,3];stored.molecules.water.name='Old name';stored.annotations[0].integral={baseline:{kind:'none'},details:{baseline:'Old method'},normalization:{reference_id:'a',value:1,unit:'H',description:'Reference',kind:'reference'}};
 await fs.writeFile(file,JSON.stringify(stored));const old=await fs.readFile(file);
 const hashes=async()=>Object.fromEntries(await Promise.all((await fs.readdir(path.join(library,'objects'))).filter(n=>/^[a-f0-9]{64}$/.test(n)).map(async n=>[n,crypto.createHash('sha256').update(await fs.readFile(path.join(library,'objects',n))).digest('hex')])));
 const before=await hashes(),backup=path.join(root,'backup');await migrateLibrary({library,backup,offline:true});
 const next=JSON.parse(await fs.readFile(file));assert.deepEqual(next.datasets[0].data,data);assert.deepEqual([next.created_at,next.updated_at],dates);assert.deepEqual(await hashes(),before);assert.equal(next.annotations[0].details.provenance.software,'external');
 assert.equal(next.molecules.water.details.name,'Old name');assert.deepEqual(next.annotations[0].details.integral,{details:{baseline:'Old method'},normalization:{kind:'reference'}});
 const fresh=new ReportLibrary(library);fresh.scheduleCleanup=()=>{};const exported=await fresh.export(ref.report_id,path.join(root,'portable'));
 const imported=new ReportLibrary(path.join(root,'imported'));imported.scheduleCleanup=()=>{};const again=await imported.open({package_path:exported.package_path});
 const round=JSON.parse(await fs.readFile(path.join(root,'imported',again.report_id,'current.json')));assert.deepEqual(round.datasets[0].data,data);assert.deepEqual(round.annotations,next.annotations);assert.deepEqual(round.sources,next.sources);assert.deepEqual(round.entities,next.entities);assert.deepEqual(round.molecules,next.molecules);
 assert.deepEqual(await fs.readFile(path.join(backup,ref.report_id,"current.json")),old);assert.deepEqual(await hashes(),before);
});

test('conflicting metadata and unknown legacy settings fail whole-library preflight without writes',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-strict-conflict-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const library=path.join(root,'library'),lib=new ReportLibrary(library);lib.scheduleCleanup=()=>{};
 const a=await lib.open({report:fixture()}),b=await lib.open({report:{...fixture(),id:'other'}});
 const files=[a,b].map(r=>path.join(library,r.report_id,'current.json'));
 const originals=await Promise.all(files.map(async file=>JSON.parse(await fs.readFile(file))));
 for(const [i,damage] of [d=>{d.datasets[0].processing={method:'other'};d.datasets[0].details='Existing note';},d=>{d.datasets[0].processing={method:'conflict'};},d=>{d.views[0].x={limits:[0,2]};}].entries()){
  const docs=structuredClone(originals);for(const d of docs)d.schema_version='1.0.0';damage(docs[1]);
  await Promise.all(files.map((f,j)=>fs.writeFile(f,JSON.stringify(docs[j]))));const before=await Promise.all(files.map(f=>fs.readFile(f)));
  await assert.rejects(migrateLibrary({library,backup:path.join(root,'backup-'+i),offline:true}),/conflicts|Unrecognized key/);
  assert.deepEqual(await Promise.all(files.map(f=>fs.readFile(f))),before);
 }
});

test('a catalogue created by the previous schema cannot conceal reports needing conversion',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-stale-contract-cache-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const lib=new ReportLibrary(root);lib.scheduleCleanup=()=>{};
 const ref=await lib.open({report:fixture()});await lib.list();
 const dir=path.join(root,ref.report_id),file=path.join(dir,'current.json');
 const d=JSON.parse(await fs.readFile(file));d.schema_version='1.0.0';await fs.writeFile(file,JSON.stringify(d));
 const cached=JSON.parse(await fs.readFile(path.join(dir,'catalogue.json'))),stat=await fs.stat(file);
 // This is the exact stamp format emitted by schema-1 installations. Updating
 // SpecDeck does not change the report file, so it remains a file-stamp hit.
 cached.stamp=`9:${stat.ino}:${stat.mtimeMs}:${stat.size}`;
 await fs.writeFile(path.join(dir,'catalogue.json'),JSON.stringify(cached));
 const fresh=new ReportLibrary(root);fresh.scheduleCleanup=()=>{};
 for(let i=0;i<2;i++){
  const listed=await fresh.list();assert.equal(listed.reports.length,0);
  assert.equal(listed.unavailable_reports[0].report_id,ref.report_id);
  assert.equal(listed.unavailable_reports[0].code,'report_upgrade_required');
 }
 assert.equal(JSON.parse(await fs.readFile(file)).schema_version,'1.0.0');
});

test('v1 conversion retains the extra integral and molecule fields and rejects metadata conflicts',()=>{
 const old=fixture();old.schema_version='1.0.0';old.molecules={m:{smiles:'O',title:'Existing title',name:'Water'}};
 old.annotations[0].integral.details={baseline:'Method note'};
 old.annotations[0].integral.normalization={reference_id:'a',value:1,unit:'H',description:'Reference',kind:'reference'};
 const before=structuredClone(old),next=convertReport(old);report.parse(next);
 assert.deepEqual(old,before);assert.deepEqual(convertReport(next),next);
 assert.equal(next.molecules.m.title,'Existing title');assert.equal(next.molecules.m.details.name,'Water');
 assert.deepEqual(next.annotations[0].details.integral.details,{baseline:'Method note'});
 assert.equal(next.annotations[0].details.integral.normalization.kind,'reference');
 assert.deepEqual(next.annotations[0].integral.normalization,{reference_id:'a',value:1,unit:'H',description:'Reference'});
 for(const change of [d=>d.molecules.m.details={name:'Other'},d=>d.annotations[0].details={integral:{details:{baseline:'Other'}}},d=>d.annotations[0].details={integral:{normalization:{kind:'Other'}}}]){
  const d=structuredClone(old);change(d);const bytes=JSON.stringify(d);assert.throws(()=>convertReport(d),/conflicts/);assert.equal(JSON.stringify(d),bytes);
 }
 const same=structuredClone(old);same.molecules.m.details={name:'Water'};same.annotations[0].details=structuredClone(next.annotations[0].details);assert.deepEqual(convertReport(same),next);
});

test('MCP imports old exported packages without rewriting them; conversion preserves binary gaps, dates and evidence',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-old-package-'));let client;t.after(async()=>{await client?.close();await fs.rm(root,{recursive:true,force:true});});
 const source=new ReportLibrary(path.join(root,'source'));source.saveThumbnail=async()=>{};source.scheduleCleanup=()=>{};
 const d=fixture();d.annotations[0].anchor.coordinates.x=[2,3];d.created_at='2025-01-02T03:04:05.000Z';d.updated_at='2025-02-03T04:05:06.000Z';
 const bytes=Buffer.alloc(16);[0,2,3,0].forEach((v,i)=>bytes.writeFloatLE(v,i*4));
 await fs.writeFile(path.join(root,'y.f32'),bytes);await fs.writeFile(path.join(root,'mask'),Buffer.from([2]));
 d.datasets[0].data.y={file:'y.f32',dtype:'float32-le',length:4,nulls:{file:'mask'}};
 const opened=await source.open({report:d,base_dir:root});const exported=await source.export(opened.report_id,path.join(root,'portable'));
 const old=JSON.parse(await fs.readFile(exported.package_path,'utf8'));old.schema_version='1.0.0';old.created_at=d.created_at;old.updated_at=d.updated_at;
 old.datasets[0].processing=old.datasets[0].details.processing;delete old.datasets[0].details;
 old.annotations[0].integral.details={baseline:'External note'};
 old.annotations[0].integral.normalization={reference_id:'a',value:1,unit:'H',description:'Reference',kind:'reference'};
 await fs.writeFile(exported.package_path,JSON.stringify(old));
 const snapshot=async()=>Object.fromEntries(await Promise.all((await fs.readdir(path.join(root,'portable'),{recursive:true})).map(async name=>{
  const file=path.join(root,'portable',name);return (await fs.stat(file)).isFile()?[name,crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex')]:[name,'directory'];
 })));
 const original=await snapshot();const converted=await readReportSource({package_path:exported.package_path});
 assert.equal(converted.doc.created_at,d.created_at);assert.equal(converted.doc.updated_at,d.updated_at);
 client=new Client({name:'old-package-regression',version:'1.0.0'});
 const plugin=fileURLToPath(new URL('../plugins/specdeck/',import.meta.url));
 await client.connect(new StdioClientTransport({command:process.execPath,args:[path.join(plugin,'src/mcp-server.mjs')],env:{...process.env,SPECDECK_LIBRARY_HOME:path.join(root,'destination'),SPECDECK_SCIENCE_OFFLINE:'1'},stderr:'pipe'}));
 const raw=(name,args)=>client.callTool({name,arguments:args});
 const call=async(name,args)=>{const r=await raw(name,args);assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;};
 assert.equal((await call('list_reports',{})).total,0);
 await call('validate_report',{package_path:exported.package_path});
 assert.equal((await call('list_reports',{})).total,0);
 const ref=await call('open_report',{package_path:exported.package_path});
 const currentFile=path.join(root,'destination',ref.report_id,'current.json');const saved=JSON.parse(await fs.readFile(currentFile,'utf8'));
 assert.equal(saved.schema_version,'2.0.0');assert.ok(saved.created_at);assert.equal(saved.updated_at,saved.created_at); // New library copies keep the existing runtime-owned timestamp policy.
 assert.deepEqual(saved.annotations,convertReport(old).annotations);assert.deepEqual(saved.entities,old.entities);assert.deepEqual(saved.views,old.views);
 const values=await call('inspect_dataset',{report_id:ref.report_id,dataset_id:'d'});assert.deepEqual(values.data.y,[0,null,3,0]);
 const again=await call('export_report',{report_id:ref.report_id,output_dir:path.join(root,'again')});
 const portable=JSON.parse(await fs.readFile(again.package_path,'utf8'));const y=portable.datasets[0].data.y;
 assert.equal(y.dtype,'float32-le');assert.deepEqual(await fs.readFile(path.join(root,'again',y.file)),bytes);assert.deepEqual(await fs.readFile(path.join(root,'again',y.nulls.file)),Buffer.from([2]));
 assert.deepEqual(await snapshot(),original);
 // Current-format typos, unsupported versions, and bad external paths remain errors.
 const badPath=path.join(root,'bad.json');
 for(const change of [doc=>doc.schema_version='3.0.0',doc=>doc.schema_version='1.0.1',doc=>doc.format='unknown',doc=>{doc.schema_version='2.0.0';},doc=>doc.views[0].x={limits:[0,3]},doc=>doc.annotations[0].details={integral:{details:'conflict'}},doc=>doc.datasets[0].data.y.file='../outside.f32']){
  const bad=structuredClone(old);change(bad);await fs.writeFile(badPath,JSON.stringify(bad));
  for(const tool of ['validate_report','open_report'])assert.equal((await raw(tool,{package_path:badPath})).isError,true,tool);
 }
 assert.equal((await call('list_reports',{})).total,1);assert.deepEqual(await snapshot(),original);
 // A typo alongside a real deletion must not partially delete anything.
 const before=await fs.readFile(currentFile);const scope={report_id:ref.report_id,expected_revision:ref.revision};
 const schema=(await client.listTools()).tools.find(x=>x.name==='remove_records').inputSchema;
 assert.equal(schema.properties.remove.additionalProperties,false);
 for(const remove of [{annotatons:['a']},{annotations:['a'],vews:['v']},{annotations:['a'],typo:[]}]){
  const result=await raw('remove_records',{...scope,remove});assert.equal(result.isError,true);assert.match(JSON.stringify(result),/annotatons|vews|typo/);assert.deepEqual(await fs.readFile(currentFile),before);
 }
 await call('remove_records',{...scope,remove:{annotations:['a']}});
 assert.equal(JSON.parse(await fs.readFile(currentFile,'utf8')).annotations.length,0);
});
