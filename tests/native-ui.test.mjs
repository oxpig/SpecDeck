import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ReportLibrary } from '../plugins/specdeck/src/report-library.mjs';
import { createNativeTransport } from '../plugins/specdeck/web/native-transport.mjs';
import {isReportUpdate} from '../plugins/specdeck/web/error-notice.mjs';
const report={format:"specdeck-report", "schema_version": "2.0.0",id:'native',title:'Native test',datasets:[{id:'nmr',kind:'trace',source_ids:[],axes:{x:{label:'δ',unit:'ppm',quantity:'nmr_chemical_shift'},y:{label:'Signal',unit:null}},data:{x:[3,2,1],y:[0,-2,4]}}],views:[{id:'v',title:'¹H',kind:'line',series:[{dataset_id:'nmr'}]}]};
test('report replacement during native array loading is refreshable without weakening revision checks',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-update-notice-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const lib=new ReportLibrary(dir),ref=await lib.open({report});
 const bridge=createNativeTransport({getHostCapabilities:()=>({}),async readServerResource({uri}){
   const parts=new URL(uri).pathname.split('/').filter(Boolean),[,kind,...args]=parts;
   try {
     if(kind==='state')return {contents:[{text:JSON.stringify(await lib.state(ref.report_id,args[0]))}]};
     const [id,axis,revision,offset,count]=args;
     return {contents:[{blob:(await lib.array(ref.report_id,id,axis,revision,+offset,+count)).toString('base64')}]};
   }catch(error){throw new Error('MCP error -32603: '+JSON.stringify({error:error.message,code:'operation_failed'}));}
 }});
 await bridge.activate(ref.report_id);const old=await bridge.request('session');
 await lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{views:[{...report.views[0],summary:'Updated interpretation'}]}});
 await assert.rejects(bridge.fetch('api/arrays/nmr/y?revision='+old.revision),isReportUpdate);
 const fresh=await bridge.request('session');assert.notEqual(fresh.revision,old.revision);
 const bytes=await (await bridge.fetch('api/arrays/nmr/y?revision='+fresh.revision)).arrayBuffer();
 assert.equal(new DataView(bytes).getFloat64(8,true),-2);
});
test('two MCP owners share persistent state, revisions and exact array resources without a viewer',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-native-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const a=new ReportLibrary(dir),b=new ReportLibrary(dir),ref=await a.open({report});
 const initial=await a.state(ref.report_id);assert.deepEqual((await b.list()).reports.map(r=>r.report_id),[ref.report_id]);
 assert.equal((await b.state(ref.report_id,initial.version)).unchanged,true);
 const results=await Promise.allSettled([a,b].map((s,i)=>s.mutate(ref.report_id,{base_revision:ref.revision,edit:{views:[{...report.views[0],title:'Changed '+i}]}})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const fresh=await a.state(ref.report_id);assert.notEqual(fresh.revision,ref.revision);
 await assert.rejects(b.array(ref.report_id,'nmr','y',ref.revision,0,3),/Report changed/);
 const bytes=await b.array(ref.report_id,'nmr','y',fresh.revision,0,3);assert.equal(bytes.readDoubleLE(8),-2);
 await assert.rejects(b.array(ref.report_id,'nmr','y',fresh.revision,0,65537),/chunk/);
 const restarted=new ReportLibrary(dir);assert.equal((await restarted.state(ref.report_id)).revision,fresh.revision);
 await assert.rejects(restarted.inspect('../outside'),/Invalid report_id/);
});
test('native transport preserves full precision and shares context without triggering a turn',async()=>{
 const arrays={x:Array.from({length:70000},(_,i)=>i*0.00003),y:Array.from({length:70000},(_,i)=>i===4?null:Math.sin(i))};
 const state={revision:'r',version:'s',datasets:[{id:'a',lengths:{x:70000,y:70000}}]};
 const contexts=[],messages=[],calls=[];
 const app={getHostCapabilities:()=>({serverResources:{},serverTools:{},updateModelContext:{},message:{}}),
  async readServerResource({uri}){if(uri.includes('/state'))return {contents:[{text:JSON.stringify(state)}]};const parts=uri.split('/'),count=Number(parts.pop()),offset=Number(parts.pop());parts.pop();const axis=parts.pop();const b=Buffer.alloc(count*8);for(let i=0;i<count;i++)b.writeDoubleLE(arrays[axis][offset+i]===null?NaN:arrays[axis][offset+i],i*8);return {contents:[{blob:b.toString('base64')}]};},
  async callServerTool(v){calls.push(v);throw Error('Unexpected write');},
  async updateModelContext(v){contexts.push(v);},async sendMessage(v){messages.push(v);return {};}};
 const icon={src:'data:image/png;base64,dGVzdA==',mimeType:'image/png',sizes:['128x128']};
 const bridge=createNativeTransport(app,{icon});await bridge.activate('abc');await bridge.request('session');
 const bytes=await (await bridge.fetch('api/arrays/a/y?revision=r')).arrayBuffer();assert.equal(bytes.byteLength,560000);
 assert.ok(Number.isNaN(new DataView(bytes).getFloat64(32,true)));assert.equal(new DataView(bytes).getFloat64(69999*8,true),Math.sin(69999));
 await bridge.context({view_id:'v',selection_label:'¹H · 1 ppm',selected_anchor:{coordinates:{x:[1]}}});
 const count=contexts.length;
 await assert.rejects(bridge.request('comments'), /Unsupported viewer operation/);
 assert.equal(messages.length,0);assert.equal(contexts.length,count);
 assert.ok(!contexts.at(-1).content[0].text.includes('Why?'));
 assert.equal(contexts.at(-1).content[0]._meta['openai/title'],'¹H · 1 ppm');
 assert.deepEqual(contexts.at(-1).content[0]._meta['openai/thumbnail'],icon);
 assert.equal(calls.length,0);
 await bridge.pause();assert.deepEqual(contexts.at(-1),{content:[]});
});
test('background selection context failures are reported without an unhandled rejection', async () => {
  const messages=[];
  const app={getHostCapabilities:()=>({updateModelContext:{}}), updateModelContext:async()=>{throw new Error('host unavailable');}};
  const transport=createNativeTransport(app,{status:value=>messages.push(value)});
  await transport.activate('0123456789abcdef01234567');
  transport.context({view_id:'proton'});
  await new Promise(resolve=>setTimeout(resolve,250));
  assert.ok(messages.some(message=>message.includes('host unavailable')));
});

test('deliberate evidence selections replace context without saving records or sending messages', async () => {
  const contexts=[];
  let cleared=0;
  const app={getHostCapabilities:()=>({updateModelContext:{}}),
    updateModelContext:async value=>{contexts.push(value);},
    callServerTool:async()=>{throw new Error('Selection must not save anything');},
    sendMessage:async()=>{throw new Error('Selection must not start a turn');}};
  const bridge=createNativeTransport(app,{selectionChanged:()=>cleared++});
  await bridge.activate('report');
  assert.deepEqual(contexts,[{content:[]}]);
  for(const anchor of [
    {kind:'point',dataset_id:'proton',coordinates:{x:[7.2]}},
    {kind:'region',dataset_id:'noesy',coordinates:{x:[3.2,4.1],y:[7.1,7.6]}},
    {kind:'molecule',molecule_id:'product',atom_ids:['a1','a2']},
    {kind:'regions',anchors:[{kind:'region',dataset_id:'a',coordinates:{x:[1,2]}},{kind:'region',dataset_id:'b',coordinates:{x:[1,2]}}]},
  ]) {
    const selection={revision:'original',view_id:'v',view_title:'Experiment',selected_anchor:anchor};
    await bridge.context(selection);
    const content=contexts.at(-1).content;
    assert.equal(content.length,1);
    const payload=JSON.parse(content[0].text.split('\n')[1]);
    assert.deepEqual(payload,{report_id:'report',...selection});
    const count=contexts.length;
    await bridge.context(selection);
    assert.equal(contexts.length,count);
    bridge.hostContext({'openai/modelContext':null});
    assert.equal(contexts.length,count); // A dismissal is never silently reattached.
    await bridge.context(selection);
    assert.equal(contexts.length,count+1); // An explicit new click may reattach.
  }
  assert.equal(cleared,4);
  await bridge.context(null);
  assert.deepEqual(contexts.at(-1),{content:[]});
});

test('hosts without selection context can still open data without sending a message', async () => {
  const bridge=createNativeTransport({getHostCapabilities:()=>({}),sendMessage:()=>{throw new Error('No automatic message fallback');}});
  await bridge.activate('report');
  await bridge.context({selected_anchor:{kind:'point'}});
  await bridge.dispose();
});

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}

test('a stale resource cannot overwrite a reopened report with the same ID', async () => {
  const response = deferred();
  const bridge = createNativeTransport({getHostCapabilities: () => ({}),
    readServerResource: () => response.promise});
  await bridge.activate('same');
  const old = bridge.request('session');
  await bridge.activate('other');
  await bridge.activate('same');
  response.resolve({contents: [{text: JSON.stringify({version: 'old'})}]});
  await assert.rejects(old, /Report selection changed/);
});

test('teardown stops polling even when context delivery fails', async () => {
  const bridge = createNativeTransport({getHostCapabilities: () => ({updateModelContext: {}}),
    updateModelContext: async () => {throw new Error('host unavailable');},
    callServerTool: async () => {throw new Error('Unexpected write');}});
  await bridge.activate('report');
  const session = bridge.session();
  const closing = bridge.dispose();
  assert.equal(session.closed, true);
  await assert.rejects(closing, /unavailable/);
  assert.equal(bridge.closed, true);
});

test('disposed viewers cannot be activated again', async () => {
 const bridge = createNativeTransport({getHostCapabilities: () => ({})});
 await bridge.activate('first');
 await bridge.dispose();
 await assert.rejects(bridge.activate('second'), /Viewer has closed/);
 assert.equal(bridge.reportId, 'first');
});

test('multiple evidence blocks are individually removable, with no report writes', async () => {
  const calls=[], changes=[];
  const app={getHostCapabilities:()=>({updateModelContext:{}}),
    updateModelContext:async value=>{calls.push(value);},
    callServerTool:async()=>{throw Error('No persistence for context');}};
  const bridge=createNativeTransport(app,{selectionChanged:values=>changes.push(values)});
  await bridge.activate('report');
  const a={selected_annotation_id:'a',view_id:'proton'}, b={selected_annotation_id:'b',view_id:'cosy'};
  await bridge.context([a,b]);
  assert.equal(calls.at(-1).content.length,2);
  const second=calls.at(-1).content[1];
  bridge.hostContext({'openai/modelContext':{updateId:'remove-a',content:[second]}});
  assert.deepEqual(changes.at(-1),[b]);
  await bridge.context([b]);
  assert.equal(calls.length,2); // No reattachment or redundant update.
  bridge.hostContext({'openai/modelContext':null});
  assert.deepEqual(changes.at(-1),[]);
});

test('older in-flight context echoes do not drop newer clicks', async () => {
  const gate=deferred(), changes=[], calls=[];
  const app={getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async value=>{
    calls.push(value);if(calls.length===2)await gate.promise;
  }};
  const bridge=createNativeTransport(app,{selectionChanged:values=>changes.push(values)});
  await bridge.activate('report');
  const a={selected_annotation_id:'a'},b={selected_annotation_id:'b'};
  const first=bridge.context([a]);const second=bridge.context([a,b]);
  await Promise.resolve();
  bridge.hostContext({'openai/modelContext':{content:calls[1]?.content || []}});
  gate.resolve();await Promise.all([first,second]);
  assert.equal(calls.at(-1).content.length,2);assert.equal(changes.length,0);
});

test('host removal during final write is reconciled after acknowledgement', async () => {
 const gate=deferred(),changes=[];
 const app={getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async ({content})=>{
   if(content.length)await gate.promise;
   return {_meta:{'openai/modelContext':{updateId:content.length?'write':'clear'}}};
 }};
 const bridge=createNativeTransport(app,{selectionChanged:v=>changes.push(v)});
 await bridge.activate('report');const write=bridge.context([{selected_annotation_id:'a'}]);
 await new Promise(resolve=>setImmediate(resolve));
 bridge.hostContext({'openai/modelContext':null});gate.resolve();await write;
 assert.deepEqual(changes,[[]]);
});


test('human-friendly selection previews preserve agent data and host removal matching', async () => {
  const contexts = [], removals = [];
  const bridge = createNativeTransport({getHostCapabilities: () => ({updateModelContext: {}}),
    updateModelContext: async value => {contexts.push(value);}}, {selectionChanged: value => removals.push(value)});
  await bridge.activate('report');
  const observation = {revision:'r', view_id:'v', selected_annotation_id:'nh',
    selected_annotation_title:'Broad NH · site unresolved', selected_annotation_classification:'analyte',
    selection_label:'¹H NMR · 12.25 – 12.75 ppm',
    dataset:{id:'nmr', source_ids:['source'], axes:{x:{label:'1H',unit:'ppm'}}},
    selected_anchor:{kind:'region', dataset_id:'nmr', coordinates:{x:[12.25,12.75]}},
    molecular_targets:[{molecule_id:'m',entity_id:'nh',mode:'exact'}]};
  const region = {...observation, selected_annotation_id:undefined, selected_annotation_title:undefined,
    selected_annotation_classification:undefined};
  await bridge.context([observation, region]);
  const blocks = contexts.at(-1).content;
  assert.deepEqual(blocks.map(b=>b._meta['openai/title']), ['Broad NH · site unresolved','Selected region']);
  for (const [i, selection] of [observation, region].entries()) {
    assert.equal(blocks[i].text.split('\n')[0], selection.selection_label);
    const {selection_label,molecular_targets,...expected}=selection;
    assert.deepEqual(JSON.parse(blocks[i].text.split('\n')[1]), JSON.parse(JSON.stringify({report_id:'report',...expected})));
  }
  bridge.hostContext({'openai/modelContext':{content:[blocks[1]]}});
  assert.deepEqual(removals.at(-1), [region]);
  for (const [selection, title] of [
    [{selected_anchor:{kind:'point'},selection_label:'UV–Vis · 520 nm'},'Selected point'],
    [{selected_anchor:{kind:'regions'},selection_label:'IR · 1500 – 1700 cm⁻¹ · 3 spectra'},'Selected regions'],
    [{selected_anchor:{kind:'molecule'},selection_label:'Product · a1'},'Product · a1'],
  ]) {
    await bridge.context(selection);
    assert.equal(contexts.at(-1).content[0]._meta['openai/title'],title);
  }
});

test('report references append to the active draft without sending or replacing selection context', async () => {
  const messages=[], contexts=[];
  const icon={src:"data:image/png;base64,dGVzdA==",mimeType:"image/png",sizes:["128x128"]};
  const bridge=createNativeTransport({
    getHostCapabilities:()=>({message:{text:{}},experimental:{'openai/message':{}},updateModelContext:{}}),
    sendMessage:async value=>{messages.push(value);return {};},
    updateModelContext:async value=>{contexts.push(value);},
    callServerTool:async()=>{throw Error('Attaching a reference must not read or write report data');},
    readServerResource:async()=>{throw Error('Attaching a reference must not load report data');},
  }, {icon});
  await bridge.activate('viewed');
  await bridge.context({selection_label:'Selected peak'});
  const priorContexts=contexts.length;
  const report={report_id:'0123456789abcdef01234567',title:'Ethanol',revision:'r1',datasets:[{data:[1,2,3]}]};
  await bridge.addReportToChat(report);
  assert.equal(contexts.length,priorContexts);
  assert.equal(bridge.reportId,'viewed');
  assert.deepEqual(messages[0]._meta,{'openai/message':{target:'active',send:false}});
  assert.equal(messages[0].role,'user');
  assert.equal(messages[0].content.length,1);
  assert.equal(messages[0].content[0]._meta['openai/title'],'Ethanol');
  assert.deepEqual(messages[0].content[0]._meta['openai/thumbnail'],icon);
  assert.deepEqual(JSON.parse(messages[0].content[0].text.split('\n')[1]),{report_id:report.report_id,title:'Ethanol'});
  await bridge.pause();
  await bridge.addReportToChat(report); // Library mode does not require an active report.
  await bridge.activate('another');
  assert.equal(messages.length,2); // Viewer navigation does not resend or remove draft items.
  await bridge.dispose();
  await assert.rejects(bridge.addReportToChat(report),/closed/);
});

test('report attachment requires draft support and surfaces host rejection without fallback', async () => {
  for (const capabilities of [{}, {message:{text:{}}}, {experimental:{'openai/message':{}}}]) {
    const bridge=createNativeTransport({getHostCapabilities:()=>capabilities,
      sendMessage:async()=>{throw Error('Must not send without draft capability');}});
    assert.equal(bridge.canAddReportToChat(),false);
    await assert.rejects(bridge.addReportToChat({report_id:'r',title:'Report'}),/does not support/);
  }
  let sends=0;
  const bridge=createNativeTransport({
    getHostCapabilities:()=>({message:{text:{}},experimental:{'openai/message':{}}}),
    sendMessage:async()=>{sends++;return {isError:true};},
  });
  await assert.rejects(bridge.addReportToChat({report_id:'r',title:'Report'}),/could not be added/);
  assert.equal(sends,1);
});

test('active view stays compact, replaces on navigation and preserves independently removable selections', async()=>{
 const calls=[],changes=[];
 const icon={src:"data:image/png;base64,dGVzdA==",mimeType:"image/png",sizes:["128x128"]};
 const bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async v=>{calls.push(v);},sendMessage(){assert.fail('No messages');}}, {icon,selectionChanged:v=>changes.push(v)});
 await bridge.activate('report');
 const view={title:'Sample',view_id:'h',view_title:'¹H',group_path:['NMR'],data:[1,2],annotations:['not shared']};
 await bridge.viewContext(view);
 assert.deepEqual(calls.at(-1).content[0]._meta['openai/thumbnail'],icon);
 const data=()=>JSON.parse(calls.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(data(),{report_id:'report',title:'Sample',view_id:'h',view_title:'¹H',group_path:['NMR']});
 const count=calls.length;await bridge.viewContext(view);assert.equal(calls.length,count);
 const region={selected_anchor:{kind:'region',dataset_id:'h',coordinates:{x:[1,2]}}};
 await bridge.context(region);
 const selected=calls.at(-1).content[1];
 await bridge.viewContext({...view,view_id:'c',view_title:'¹³C'});
 assert.equal(calls.at(-1).content.length,2);assert.deepEqual(calls.at(-1).content[1],selected);
 assert.equal(data().view_id,'c');
 bridge.hostContext({'openai/modelContext':{content:[selected]}});
 assert.deepEqual(changes,[]); // Dismissing the view is not a selection change.
 const beforeReselect=calls.length;
 await bridge.context(region);assert.equal(calls.length,beforeReselect+1);
 assert.equal(calls.at(-1).content.length,2);assert.equal(data().view_id,'c');
 await bridge.viewContext(view);
 const current=calls.at(-1).content[0];
 bridge.hostContext({'openai/modelContext':{content:[current]}});
 assert.deepEqual(changes,[[]]);
 await bridge.context(null);assert.equal(calls.at(-1).content.length,2); // Dismissal already reconciled.
 await bridge.pause();assert.deepEqual(calls.at(-1),{content:[]});
 await bridge.viewContext(view);assert.deepEqual(calls.at(-1),{content:[]});
 await bridge.activate('other');await bridge.viewContext(view);
 assert.equal(data().report_id,'other');assert.equal(calls.at(-1).content.length,1);
});

test('rapid navigation skips superseded queued contexts and ends with the latest view',async()=>{
 const gate=deferred(),calls=[];
 const bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async value=>{calls.push(value);if(calls.length===2)await gate.promise;}});
 await bridge.activate('report');
 const first=bridge.viewContext({title:'Sample',view_id:'first',view_title:'First'});
 await new Promise(resolve=>setImmediate(resolve));
 const skipped=bridge.viewContext({title:'Sample',view_id:'skipped',view_title:'Skipped'});
 const last=bridge.viewContext({title:'Sample',view_id:'last',view_title:'Last'});
 gate.resolve();await Promise.all([first,skipped,last]);
 assert.equal(calls.length,3);
 assert.equal(JSON.parse(calls.at(-1).content[0].text.split('\n')[1]).view_id,'last');
});


test('sending clears selections but the next click republishes the remembered tab in one update',async()=>{
 const calls=[],changes=[];
 const bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async v=>{calls.push(v);}}, {selectionChanged:v=>changes.push(v)});
 await bridge.activate('report');
 await bridge.viewContext({title:'Sample',view_id:'carbon',view_title:'¹³C NMR'});
 await bridge.context({selected_annotation_id:'first'});
 const count=calls.length;
 bridge.hostContext({'openai/modelContext':null});
 assert.equal(calls.length,count);assert.deepEqual(changes,[[]]);
 await bridge.context({selected_annotation_id:'second'});
 assert.equal(calls.length,count+1);
 const values=calls.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
 assert.equal(values.length,2);assert.equal(values[0].view_id,'carbon');
 assert.equal(values[1].selected_annotation_id,'second');
 await bridge.pause();assert.deepEqual(calls.at(-1),{content:[]});
 await bridge.activate('other');await bridge.context({selected_annotation_id:'third'});
 assert.equal(calls.at(-1).content.length,1);
});

test('library note transport fetches only the requested text resource without activating a report',async()=>{
 const requests=[];const app={readServerResource:async ({uri})=>{requests.push(uri);return {contents:[{text:JSON.stringify({title:'Sample',summary:'Finding',explanation:'Reasoning'})}]};},callServerTool:async()=>{throw Error('No tool call expected')}};
 const transport=createNativeTransport(app);
 assert.deepEqual(await transport.note('a'.repeat(24)),{title:'Sample',summary:'Finding',explanation:'Reasoning'});
 assert.deepEqual(requests,['specdeck://reports/'+ 'a'.repeat(24)+'/note']);
});

test('native incomplete reads remain distinguishable from host errors and table updates',async()=>{
 let response={contents:[]};
 const transport=createNativeTransport({getHostCapabilities:()=>({}),readServerResource:async()=>response});await transport.activate('report');
 await assert.rejects(transport.request('session'),e=>e.code==='incomplete_resource');
 response={error:{message:'Report changed while loading data; refresh the view'}};
 await assert.rejects(transport.request('session'),isReportUpdate);
 response={isError:true,content:[{type:'text',text:JSON.stringify({error:'damaged evidence',code:'invalid_report'})}]};
 await assert.rejects(transport.request('session'),e=>e.code==='invalid_report');
 response={error:{message:'Revision conflict; inspect the current report'}};
 await assert.rejects(transport.table('table','old'),isReportUpdate);
});
