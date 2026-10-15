import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ReportLibrary } from '../plugins/specdeck-dev/src/report-library.mjs';
import { createNativeTransport } from '../plugins/specdeck-dev/web/native-transport.mjs';
const report={format:'specdeck-viewer-v1',id:'native',title:'Native test',datasets:[{id:'nmr',kind:'trace',source_ids:[],axes:{x:{label:'δ',unit:'ppm',quantity:'nmr_chemical_shift'},y:{label:'Signal',unit:null}},data:{x:[3,2,1],y:[0,-2,4]}}],views:[{id:'v',label:'¹H',kind:'line',series:[{dataset_id:'nmr'}]}]};
test('two MCP owners share persistent state, revisions and exact array resources without a viewer',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-native-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const a=new ReportLibrary(dir),b=new ReportLibrary(dir),ref=await a.open({report});
 const initial=await a.state(ref.report_id);assert.deepEqual((await b.list()).reports.map(r=>r.report_id),[ref.report_id]);
 assert.equal((await b.state(ref.report_id,initial.version)).unchanged,true);
 const results=await Promise.allSettled([a,b].map((s,i)=>s.mutate(ref.report_id,{base_revision:ref.revision,edit:{views:[{...report.views[0],label:'Changed '+i}]}})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const fresh=await a.state(ref.report_id);assert.notEqual(fresh.revision,ref.revision);
 await assert.rejects(b.array(ref.report_id,'nmr','y',ref.revision,0,3),/Report changed/);
 const bytes=await b.array(ref.report_id,'nmr','y',fresh.revision,0,3);assert.equal(bytes.readDoubleLE(8),-2);
 await assert.rejects(b.array(ref.report_id,'nmr','y',fresh.revision,0,65537),/chunk/);
 const anchor={kind:'point',dataset_id:'nmr',coordinates:{x:[2]}};
 await b.comment(ref.report_id,{action:'create',revision:fresh.revision,anchor,text:'Check this signal'});
 assert.equal((await a.comments(ref.report_id))[0].text,'Check this signal');
 assert.notEqual((await a.state(ref.report_id)).version,fresh.version);
 const restarted=new ReportLibrary(dir);assert.equal((await restarted.state(ref.report_id)).comments.length,1);
 await assert.rejects(restarted.inspect('../outside'),/Invalid report_id/);
});
test('native transport preserves full precision and shares context without triggering a turn',async()=>{
 const arrays={x:Array.from({length:70000},(_,i)=>i*0.00003),y:Array.from({length:70000},(_,i)=>i===4?null:Math.sin(i))};
 const state={revision:'r',version:'s',datasets:[{id:'a',lengths:{x:70000,y:70000}}],comments:[]};
 const contexts=[],messages=[],calls=[];
 const app={getHostCapabilities:()=>({serverResources:{},serverTools:{},updateModelContext:{},message:{}}),
  async readServerResource({uri}){if(uri.includes('/state'))return {contents:[{text:JSON.stringify(state)}]};const parts=uri.split('/'),count=Number(parts.pop()),offset=Number(parts.pop());parts.pop();const axis=parts.pop();const b=Buffer.alloc(count*8);for(let i=0;i<count;i++)b.writeDoubleLE(arrays[axis][offset+i]===null?NaN:arrays[axis][offset+i],i*8);return {contents:[{blob:b.toString('base64')}]};},
  async callServerTool(v){calls.push(v);return {structuredContent:{result:{comment:{id:'comment',text:'Why?',anchor:{kind:'point'}}}}};},
  async updateModelContext(v){contexts.push(v);},async sendMessage(v){messages.push(v);return {};}};
 const icon={src:'data:image/png;base64,dGVzdA==',mimeType:'image/png',sizes:['128x128']};
 const bridge=createNativeTransport(app,{icon});await bridge.activate('abc');await bridge.request('session');
 const bytes=await (await bridge.fetch('api/arrays/a/y?revision=r')).arrayBuffer();assert.equal(bytes.byteLength,560000);
 assert.ok(Number.isNaN(new DataView(bytes).getFloat64(32,true)));assert.equal(new DataView(bytes).getFloat64(69999*8,true),Math.sin(69999));
 await bridge.context({view_id:'v',selection_label:'¹H · 1 ppm',selected_anchor:{coordinates:{x:[1]}}});
 const count=contexts.length;
 await bridge.request('comments',{method:'POST',body:JSON.stringify({text:'Why?',anchor:{kind:'point'}})});
 assert.equal(messages.length,0);assert.equal(contexts.length,count);
 assert.ok(!contexts.at(-1).content[0].text.includes('Why?'));
 assert.equal(contexts.at(-1).content[0]._meta['openai/title'],'¹H · 1 ppm');
 assert.deepEqual(contexts.at(-1).content[0]._meta['openai/thumbnail'],icon);
 assert.equal(calls[0].name,'viewer_comment');
 await bridge.pause();assert.deepEqual(contexts.at(-1),{content:[]});
});
test('saved comment stays successful when host context delivery fails',async()=>{
 const app={getHostCapabilities:()=>({updateModelContext:{}}),readServerResource:async()=>({contents:[{text:JSON.stringify({revision:'r',comments:[]})}]}),callServerTool:async()=>({structuredContent:{result:{ok:true,comment:{id:'c'}}}}),updateModelContext:async()=>{throw new Error('Host unavailable');}};
 const bridge=createNativeTransport(app);await bridge.activate('abc');await bridge.request('session');
 assert.equal((await bridge.request('comments',{method:'POST',body:'{}'})).ok,true);
});
test('draft recovery is explicit and prevents another panel overwriting recovered text',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-draft-native-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const library=new ReportLibrary(dir),ref=await library.open({report}),first=crypto.randomUUID(),second=crypto.randomUUID();
 const draft={text:'Unsent research question',view_id:'v',anchor:{kind:'point',dataset_id:'nmr',coordinates:{x:[2]}},editing:null};
 await library.draft(ref.report_id,first,{sequence:1,draft});
 const list=await library.draft(ref.report_id,second);assert.equal(list.length,1);
 assert.equal((await library.state(ref.report_id)).comments.length,0);
 const recovered=await library.draft(ref.report_id,second,undefined,{id:first,updated_at:list[0].updated_at});assert.equal(recovered.text,draft.text);
 await assert.rejects(library.draft(ref.report_id,first,{sequence:2,draft:{...draft,text:'Late write'}}),/recovered/);
 await library.draft(ref.report_id,second,{sequence:1,draft:null});assert.deepEqual(await library.draft(ref.report_id,second),[]);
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
    const selection={revision:'original',view_id:'v',view_label:'Experiment',selected_anchor:anchor};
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

test('teardown stops polling even when both draft persistence and context delivery fail', async () => {
  const bridge = createNativeTransport({getHostCapabilities: () => ({updateModelContext: {}}),
    updateModelContext: async () => {throw new Error('host unavailable');},
    callServerTool: async () => {throw new Error('save unavailable');}});
  await bridge.activate('report');
  const session = bridge.session({snapshot: () => ({text: 'Unsent'}), status() {}, error() {}});
  const closing = bridge.dispose();
  assert.equal(session.closed, true);
  await assert.rejects(closing, /unavailable/);
  assert.equal(bridge.closed, true);
});

for (const change of ['report', 'typing', 'pause']) {
  test('late draft recovery cannot replace the current panel after ' + change, async () => {
    const choice = deferred(), offered = deferred(), calls = [], restored = [];
    let snapshot = null;
    const bridge = createNativeTransport({getHostCapabilities: () => ({}),
      callServerTool: async request => {
        calls.push(request.arguments);
        return {structuredContent: {result: request.arguments.value ? {ok: true} : [{id:'old',text:'Old draft',updated_at:'then'}]}};
      }});
    await bridge.activate('first');
    const session = bridge.session({snapshot: () => snapshot, restore: value => restored.push(value), status() {}, error() {}});
    bridge.chooseDraft = async drafts => {offered.resolve(); return choice.promise;};
    const recovery = session.restore();
    await offered.promise;
    if (change === 'report') await bridge.activate('second');
    if (change === 'typing') snapshot = {text: 'New typing'};
    if (change === 'pause') await bridge.pause();
    choice.resolve({id:'old',updated_at:'then'});
    assert.equal(await recovery, false);
    assert.deepEqual(restored, []);
    assert.ok(calls.every(call => !call.recovery));
  });
}

test('draft recovery applies to the original report when the panel is unchanged', async () => {
  const draft = {text: 'Recovered', view_id:'v', anchor:null, editing:null};
  let restored;
  const calls=[];
  const bridge = createNativeTransport({getHostCapabilities: () => ({}), callServerTool: async request => {
    calls.push(request.arguments);
    return {structuredContent:{result:request.arguments.recovery ? draft : [{id:'old',text:draft.text,updated_at:'then'}]}};
  }});
  await bridge.activate('first');
  bridge.chooseDraft = async drafts => drafts[0];
  const session=bridge.session({snapshot:()=>null,restore:value=>{restored=value;},status(){},error(){}});
  assert.equal(await session.restore(),true);
  assert.deepEqual(restored,draft);
  assert.equal(calls[1].report_id,'first');
  assert.equal(calls[1].client,calls[0].client);
});

test('an activation waiting on a draft save cannot reopen a disposed viewer', async () => {
  const save = deferred();
  const bridge = createNativeTransport({getHostCapabilities: () => ({}),
    callServerTool: () => save.promise});
  await bridge.activate('first');
  bridge.session({snapshot: () => null, status() {}, error() {}});
  const opening = bridge.activate('second');
  const closing = bridge.dispose();
  save.resolve({structuredContent:{result:{ok:true}}});
  await assert.rejects(opening, /Viewer has closed/);
  await closing;
  assert.equal(bridge.reportId, 'first');
  assert.equal(bridge.closed, true);
  await assert.rejects(bridge.activate('third'), /Viewer has closed/);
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
    assert.deepEqual(JSON.parse(blocks[i].text.split('\n')[1]), JSON.parse(JSON.stringify({report_id:'report',...selection})));
  }
  bridge.hostContext({'openai/modelContext':{content:[blocks[1]]}});
  assert.deepEqual(removals.at(-1), [region]);
  for (const [selection, title] of [
    [{selected_anchor:{kind:'point'},selection_label:'UV–Vis · 520 nm'},'Selected point'],
    [{selected_anchor:{kind:'regions'},selection_label:'IR · 1500 – 1700 cm⁻¹ · 3 spectra'},'Selected regions'],
    [{selected_anchor:{kind:'molecule'},selection_label:'Product · a1'},'Product · a1'],
    [{selected_comment:{id:'c',text:'Check this'},selection_label:'¹H · 7 ppm'},'Selected comment'],
  ]) {
    await bridge.context(selection);
    assert.equal(contexts.at(-1).content[0]._meta['openai/title'],title);
  }
});
