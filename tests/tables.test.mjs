import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {loadDocument,summary} from '../plugins/specdeck/src/package.mjs';
import {applyRecordUpdates} from '../plugins/specdeck/src/record-updates.mjs';
import {inspectTable} from '../plugins/specdeck/src/table-data.mjs';
import {tableCellSelected,tableLocationsOverlap,tableSelectionPreview,tableMarkerLocation} from '../plugins/specdeck/web/table-model.mjs';
import {selectionKey} from '../plugins/specdeck/web/chat-selection.mjs';
import {selectionEvidence} from '../plugins/specdeck/web/selection-evidence.mjs';
import {evidenceView,displayedAnnotationsForView} from '../plugins/specdeck/web/view-group-model.mjs';
import {createNativeTransport} from '../plugins/specdeck/web/native-transport.mjs';
const area=(r,c)=>({row_ids:r,column_ids:c});
const anchor=areas=>({kind:'table',dataset_id:'t',areas});
const table={id:'t',kind:'table',source_ids:[],columns:[{id:'element',label:'Element',type:'text'},{id:'found',label:'Found',type:'number',unit:'%'},{id:'accepted',label:'Accepted',type:'boolean'}],data:{rows:[{id:'C',values:{element:'C',found:36.49,accepted:true}},{id:'H',values:{element:'H',found:null,accepted:false}}]}};
const doc={format:"specdeck-report", "schema_version": "2.0.0",id:'table-test',title:'Table evidence',datasets:[table],views:[{id:'v',title:'CHN',kind:'table',dataset_id:'t'}],annotations:[{id:'a',title:'Carbon',summary:'36.49%',explanation:'Measured value',anchor:anchor([area(['C'],['found'])]),entities:[{entity_id:'component'}]}],entities:[{id:'component',kind:'component'}]};
const fresh=()=>structuredClone(doc);
test('table markers reflect table, row, column, cell and disjoint scopes',()=>{
 const locate=areas=>tableMarkerLocation(table,anchor(areas));
 assert.equal(locate([area('all','all')]).kind,'table');
 assert.equal(locate([area(['C'],'all')]).kind,'row');
 assert.equal(locate([area('all',['found'])]).kind,'column');
 assert.deepEqual(locate([area(['H'],['found'])]),{kind:'cell',row_id:'H',column_id:'found'});
 assert.equal(locate([area(['C'],['element']),area(['H'],['found'])]).kind,'cells');
 assert.equal(locate([area(['H'],'all'),area(['C'],'all')]).kind,'table');
 assert.equal(locate([area(['H'],['found']),area(['C'],['found'])]).kind,'column');
 const reordered=structuredClone(table);reordered.data.rows.reverse();
 assert.deepEqual(tableMarkerLocation(reordered,anchor([area(['C'],['found'])])),{kind:'cell',row_id:'C',column_id:'found'});
 const empty=structuredClone(table);empty.data.rows=[];assert.equal(tableMarkerLocation(empty,anchor([area('all','all')])),null);
});
test('tables accept 100 rows by 20 columns and reject either dimension exceeding its limit',async()=>{
 const d=fresh();d.annotations=[];
 d.datasets[0].columns=Array.from({length:20},(_,i)=>({id:'c'+i,label:'Column '+i,type:'number'}));
 d.datasets[0].data.rows=Array.from({length:100},(_,i)=>({id:'r'+i,values:Object.fromEntries(d.datasets[0].columns.map(c=>[c.id,i]))}));
 d.molecules={ethanol:{smiles:'CCO'}};
 d.annotations=[{id:'last',title:'Last cell',summary:'Illustrative value',anchor:anchor([area(['r99'],['c19'])]),targets:[{molecule_id:'ethanol'}]}];
 const p=await loadDocument(d);assert.equal(inspectTable(p,{dataset_id:'t',limit:100}).rows.length,100);
 const preview=tableSelectionPreview(d.datasets[0],anchor([area('all','all')]));
 assert.equal(preview.selected_cell_count,2000);assert.equal(preview.cells.length,8);assert.equal(preview.truncated,true);
 const last=anchor([area(['r99'],['c19'])]);
 assert.equal(tableSelectionPreview(d.datasets[0],last).cells[0].value,99);
 assert.equal(selectionEvidence(summary(p),{selected_anchor:last}).observations[0].id,'last');
 const {inspectPage}=await import('../plugins/specdeck/src/report-operations.mjs');
 assert.equal(inspectPage(p,{section:'annotations',molecule_id:'ethanol',dataset_id:'t'}).records[0].id,'last');
 const reordered=structuredClone(d);reordered.datasets[0].data.rows.reverse();reordered.datasets[0].columns.reverse();
 const changed=await loadDocument(reordered);assert.deepEqual(summary(changed).annotations[0].anchor,d.annotations[0].anchor);
 const tall=structuredClone(d);tall.datasets[0].data.rows.push({...structuredClone(tall.datasets[0].data.rows[0]),id:'r100'});
 await assert.rejects(loadDocument(tall),/100/);
 const wide=structuredClone(d);wide.datasets[0].columns.push({id:'c20',label:'Extra',type:'number'});for(const row of wide.datasets[0].data.rows)row.values.c20=0;
 await assert.rejects(loadDocument(wide),/20/);
});
test('text cells accept 500 characters and reject 501 without truncating data',async()=>{
 const d=fresh();d.datasets[0].data.rows[0].values.element='x'.repeat(500);
 const p=await loadDocument(d);assert.equal(inspectTable(p,{dataset_id:'t'}).rows[0].values.element.length,500);
 const preview=tableSelectionPreview(d.datasets[0],anchor([area(['C'],['element'])]));
 assert.equal(preview.cells[0].truncated,true);assert.equal(preview.truncated,true);
 assert.equal(preview.cells[0].value.length,301);
 d.datasets[0].data.rows[0].values.element+='x';await assert.rejects(loadDocument(d),/500/);
});
test('typed tables validate and summaries exclude values; partial metadata updates preserve content',async()=>{
 const p=await loadDocument(fresh());assert.equal(summary(p).datasets[0].data,undefined);assert.equal(summary(p).datasets[0].row_count,2);
 const next=applyRecordUpdates(fresh(),{updates:[{target:{section:'datasets',id:'t'},set:{details:{summary:'CHN'}}}]});assert.deepEqual(next.datasets[0].data,table.data);
 assert.throws(()=>applyRecordUpdates(fresh(),{updates:[{target:{section:'datasets',id:'t'},set:{columns:[]}}]}),/cannot be changed/);
 for(const mutate of [d=>d.datasets[0].data.rows.push(d.datasets[0].data.rows[0]),d=>d.datasets[0].columns.push(d.datasets[0].columns[0]),d=>d.datasets[0].data.rows[0].values.found='36',d=>delete d.datasets[0].data.rows[0].values.found,d=>d.annotations[0].anchor.areas[0].row_ids=['missing'],d=>d.annotations[0].anchor.areas[0].column_ids=['missing'],d=>d.annotations[0].marker={placement:'above'},d=>d.annotations[0].entities[0].axis='x',d=>d.annotations[0].integral={mode:'computed'}]){
 const d=fresh();mutate(d);await assert.rejects(loadDocument(d));}
});
test('disjoint cells remain exact; all/row/column and overlap semantics agree',async()=>{
 const diagonal=anchor([area(['C'],['element']),area(['H'],['found'])]);
 assert.equal(tableCellSelected(diagonal.areas,'C','found'),false);assert.equal(tableCellSelected(diagonal.areas,'H','element'),false);
 assert.equal(tableLocationsOverlap(diagonal,doc.annotations[0].anchor),false);
 assert.equal(tableLocationsOverlap(anchor([area('all',['found'])]),doc.annotations[0].anchor),true);
 assert.equal(tableLocationsOverlap(anchor([area(['C'],'all')]),doc.annotations[0].anchor),true);
 const p=await loadDocument(fresh());const result=inspectTable(p,{dataset_id:'t',areas:diagonal.areas});assert.deepEqual(result.rows,[{id:'C',values:{element:'C'}},{id:'H',values:{found:null}}]);
 const preview=tableSelectionPreview(table,anchor([area('all','all'),area(['C'],['found'])]));assert.equal(preview.selected_cell_count,6);assert.equal(preview.cells.length,6);
 assert.equal(selectionKey({selected_anchor:diagonal}),selectionKey({selected_anchor:anchor([...diagonal.areas].reverse())}));
 assert.notEqual(selectionKey({selected_anchor:diagonal}),selectionKey({selected_anchor:doc.annotations[0].anchor}));
});
test('query pagination, revision guard, missing values and large value limits',async()=>{
 const p=await loadDocument(fresh());const one=inspectTable(p,{dataset_id:'t',limit:1});assert.equal(one.next_offset,1);assert.equal(inspectTable(p,{dataset_id:'t',offset:1}).rows[0].values.found,null);
 assert.throws(()=>inspectTable(p,{dataset_id:'t',expected_revision:'old'}),/Revision conflict/);
 assert.throws(()=>inspectTable(p,{dataset_id:'t',areas:[area(['X'],'all')]}),/Unknown table/);
 const d=fresh();d.datasets[0].data.rows=[];d.annotations=[];const empty=await loadDocument(d);assert.deepEqual(inspectTable(empty,{dataset_id:'t'}).rows,[]);
});
test('evidence scoping and bounded context preserve summaries, hidden evidence and exact selections',async()=>{
 const p=await loadDocument(fresh()),s=summary(p),a=anchor([area('all','all')]);
 assert.equal(evidenceView(s.views,null,s.annotations[0]).id,'v');assert.equal(displayedAnnotationsForView(s,{...s.views[0],observation_ids:[]}).length,0);assert.equal(displayedAnnotationsForView(s,{...s.views[0],observation_ids:[]},'a').length,1);
 assert.equal(selectionEvidence(s,{selected_anchor:a}).observations[0].explanation,'Measured value');
 const contexts=[],bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async v=>contexts.push(v)});await bridge.activate('report');
 await bridge.context({revision:p.revision,view_id:'v',selected_anchor:a,table:tableSelectionPreview(table,a),evidence:selectionEvidence(s,{selected_anchor:a})});
 const payload=JSON.parse(contexts.at(-1).content[0].text.split('\n').slice(1).join('\n'));assert.deepEqual(payload.selected_anchor,a);assert.equal(payload.table.selected_cell_count,6);
});
test('MCP create, inspect, edit, references, atomic failure and native resource read',async t=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-tables-'));const client=new Client({name:'tables',version:'1'});await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('plugins/specdeck/src/mcp-server.mjs')],env:{...process.env,SPECDECK_LIBRARY_HOME:home},stderr:'pipe'}));t.after(async()=>{await client.close();await fs.rm(home,{recursive:true,force:true});});
 const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;};
 const ref=await call('open_report',{report:fresh()}),base={report_id:ref.report_id};let revision=ref.revision;
 assert.equal((await call('inspect_report',base)).records[0].observation_count,1);
 assert.equal((await call('inspect_report',{...base,section:'views',dataset_id:'t'})).total,1);
 assert.equal((await call('inspect_report',{...base,section:'annotations',view_id:'v'})).total,1);
 assert.equal((await call('inspect_table',{...base,dataset_id:'t'})).rows[0].values.found,36.49);
 const resource=await client.readResource({uri:'specdeck://reports/'+ref.report_id+'/tables/t/'+revision+'/0'});assert.equal(JSON.parse(resource.contents[0].text).rows.length,2);
 const reordered=structuredClone(table);reordered.data.rows.reverse();reordered.columns.reverse();revision=(await call('write_datasets',{...base,expected_revision:revision,datasets:[reordered]})).revision;
 assert.deepEqual((await call('inspect_report',{...base,section:'annotations'})).records[0].anchor,doc.annotations[0].anchor);
 const before=await fs.readFile(path.join(home,ref.report_id,'current.json'),'utf8');reordered.data.rows=reordered.data.rows.filter(r=>r.id!=='C');
 assert.ok((await client.callTool({name:'write_datasets',arguments:{...base,expected_revision:revision,datasets:[reordered]}})).isError);
 assert.equal(await fs.readFile(path.join(home,ref.report_id,'current.json'),'utf8'),before);
 const oversized=structuredClone(table);oversized.data.rows.push(...Array.from({length:99},(_,i)=>({id:'extra'+i,values:{element:'Extra',found:0,accepted:false}})));
 assert.ok((await client.callTool({name:'write_datasets',arguments:{...base,expected_revision:revision,datasets:[oversized]}})).isError);
 assert.equal(await fs.readFile(path.join(home,ref.report_id,'current.json'),'utf8'),before);
 const longText=structuredClone(table);longText.data.rows[0].values.element='x'.repeat(501);
 assert.ok((await client.callTool({name:'write_datasets',arguments:{...base,expected_revision:revision,datasets:[longText]}})).isError);
 assert.equal(await fs.readFile(path.join(home,ref.report_id,'current.json'),'utf8'),before);
 revision=(await call('update_records',{...base,expected_revision:revision,updates:[{target:{section:'annotations',id:'a'},set:{title:'Updated'}}]})).revision;
 assert.equal((await call('inspect_report',{...base,section:'annotations'})).records[0].explanation,'Measured value');
 const reopened=await call('open_report',base);assert.equal(reopened.revision,revision);
});

test('table evidence supports molecular targets, shared entities and assignment ambiguity', async()=>{
 const d=fresh();d.molecules={ethanol:{smiles:'CCO'}};
 d.entities=[{id:'component',kind:'component',assignment:{mode:'exact',targets:[{molecule_id:'ethanol'}]}},{id:'possible-carbon',kind:'site',assignment:{mode:'ambiguous',targets:[{molecule_id:'ethanol',atom_ids:['a1']},{molecule_id:'ethanol',atom_ids:['a2']}]}}];
 d.annotations[0].entities.push({entity_id:'possible-carbon'});d.annotations[0].targets=[{molecule_id:'ethanol',atom_ids:['a3']}];
 const p=await loadDocument(d),a=summary(p).annotations[0];assert.equal(a.targets[0].atom_ids[0],'a3');assert.equal(a.entities.length,2);
 const {inspectPage}=await import('../plugins/specdeck/src/report-operations.mjs');
 assert.equal(inspectPage(p,{section:'annotations',molecule_id:'ethanol',dataset_id:'t'}).total,1);
 const bad=structuredClone(d);bad.annotations[0].targets[0].atom_ids=['absent'];await assert.rejects(loadDocument(bad));
});

test('bounded tables page faithfully and previews stay bounded; UI resources accept wide rows',async t=>{
 const d=fresh();d.annotations=[];d.datasets[0].data.rows=Array.from({length:10},(_,i)=>({id:'r'+i,values:{element:'row '+i,found:i,accepted:false}}));
 const p=await loadDocument(d);const rows=[];let offset=0;
 do{const page=inspectTable(p,{dataset_id:'t',offset,limit:3});rows.push(...page.rows);offset=page.next_offset;}while(offset!==null);
 assert.equal(rows.length,10);assert.deepEqual(rows.at(-1),d.datasets[0].data.rows.at(-1));
 const preview=tableSelectionPreview(d.datasets[0],anchor([area('all','all')]));assert.equal(preview.selected_cell_count,30);assert.equal(preview.cells.length,8);assert.equal(preview.truncated,true);
 const wide=fresh();wide.annotations=[];wide.datasets[0].columns=Array.from({length:8},(_,i)=>({id:'c'+i,label:'Column '+i,type:'text'}));wide.datasets[0].data.rows=[{id:'wide',values:Object.fromEntries(wide.datasets[0].columns.map(c=>[c.id,'x'.repeat(500)]))}];
 const w=await loadDocument(wide);assert.throws(()=>inspectTable(w,{dataset_id:'t'},{maxBytes:1000}),/select fewer columns/);assert.equal(inspectTable(w,{dataset_id:'t',areas:[area('all',['c0'])]}).rows[0].values.c0.length,500);
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-wide-table-'));const client=new Client({name:'wide-table',version:'1'});await client.connect(new StdioClientTransport({command:process.execPath,args:[path.resolve('plugins/specdeck/src/mcp-server.mjs')],env:{...process.env,SPECDECK_LIBRARY_HOME:home},stderr:'pipe'}));t.after(async()=>{await client.close();await fs.rm(home,{recursive:true,force:true});});
 const created=await client.callTool({name:'open_report',arguments:{report:wide}});assert.ok(!created.isError);const ref=created.structuredContent.result;
 const resource=await client.readResource({uri:'specdeck://reports/'+ref.report_id+'/tables/t/'+ref.revision+'/0'});assert.equal(Object.keys(JSON.parse(resource.contents[0].text).rows[0].values).length,8);
 const advertised=await client.listTools();assert.match(JSON.stringify(advertised.tools.find(t=>t.name==='write_datasets').inputSchema),/"table"/);
});
