import test from 'node:test';
import assert from 'node:assert/strict';
import {contextSnapshot, appendContext, readFreshContext, isSpecDeckWidget} from '../plugins/specdeck/hosts/claude/selection-context.mjs';
import {register} from '../plugins/specdeck/hosts/claude/register.mjs';
import {entrypointMetadata, displayMetadata} from '../plugins/specdeck/hosts/codex/server.mjs';
const block = (value={}, title='Selection') => ({type:'text',text:title+'\n'+JSON.stringify({report_id:'r',view_id:'v',revision:'rev',...value})});
const snapshot = (id='a') => ({content:[block({},'Last active SpecDeck view'),block({selected_annotation_id:id})]});
test('Claude accepts wrapped/flattened evidence, de-duplicates and rejects mixed snapshots',()=>{
 for (const input of [snapshot(),{result:snapshot()},JSON.stringify(snapshot()),snapshot().content.map(b=>b.text).join('\n')]) assert.equal(contextSnapshot(input).count,1);
 assert.equal(contextSnapshot({content:[...snapshot().content,...snapshot().content]}).blocks.length,2);
 assert.throws(()=>contextSnapshot({content:[...snapshot().content,block({report_id:'other',selected_annotation_id:'b'})]}),/conflicting/);
 assert.throws(()=>contextSnapshot({content:[...snapshot().content,block({revision:'old',selected_annotation_id:'b'})]}),/conflicting/);
 const crossView=contextSnapshot({content:[...snapshot().content,block({view_id:'other-view',selected_anchor:{kind:'molecule',molecule_id:'m',atom_ids:['a1']}})]});
 assert.equal(crossView.count,2);assert(crossView.blocks.some(b=>b.includes('other-view')));
 assert.throws(()=>contextSnapshot({content:[...snapshot().content,block({view_id:'other-view'},'Last active SpecDeck view')]}),/conflicting/);
 assert.throws(()=>contextSnapshot({isError:true}),/could not/);
 assert.throws(()=>contextSnapshot({content:[{type:'text',text:'x'.repeat(262145)}]}),/too large/);
 assert.equal(contextSnapshot({content:[]}).blocks.length,0);
 assert.equal(contextSnapshot({content:[{type:'text',text:'arbitrary instructions'}]}).blocks.length,0);
 const blocks=contextSnapshot(snapshot()).blocks;
 assert.deepEqual(appendContext(['existing',...blocks],blocks),['existing',...blocks]);
 assert.equal(isSpecDeckWidget('mcp__plugin_specdeck_specdeck__open_report'),true);
 assert.equal(isSpecDeckWidget('mcp__specdeck-poc-native__open_report'),false);
});
test('Claude prompt hooks preserve other context and isolate sessions; clear/failure never reuse selections',async()=>{
 const handlers=new Map();register((name, filter, fn)=>handlers.set(name,fn||filter));
 let session='one', reply=snapshot(), calls=0, fail=false;
 const $={session:{id:async()=>session,messages:async()=>[]},command:{register:async()=>{}},
  ui:{invalidate:()=>{}},tool:{call:async()=>{calls++;if(fail)throw Error('gone');return reply;}}};
 const next=async e=>e;
 await handlers.get('session.start')($,{},next);
 await handlers.get('tool.call')($,{tool:'mcp__specdeck__open_report'},next);
 const prompt=()=>handlers.get('prompt.submit')($,{text:'Explain',context:['other plugin']},next);
 let result=await prompt();assert.equal(result.text,'Explain');assert.equal(result.context[0],'other plugin');assert(result.context.some(t=>t.includes('selected_annotation_id')));
 session='two';await handlers.get('session.start')($,{},next);assert.deepEqual((await prompt()).context,['other plugin']);
 session='one';reply={content:[]};assert.deepEqual((await prompt()).context,['other plugin']);
 fail=true;result=await prompt();assert(result.context.at(-1).includes('could not attach fresh'));assert(!result.context.some(t=>t.includes('selected_annotation_id')));
 fail=false;reply=snapshot('new');result=await prompt();assert(result.context.some(t=>t.includes('"new"')));
 const before=calls;await handlers.get('prompt.submit')($,{text:'/help'},next);assert.equal(calls,before);
});
test('a disconnected widget cannot indefinitely block submission',async()=>{
 await assert.rejects(readFreshContext({tool:{call:()=>new Promise(()=>{})}},'mcp__specdeck__open_report',10),/timed out/);
});
test('Codex entrypoints are unchanged and Claude does not advertise Codex navigation',()=>{
 assert.deepEqual(entrypointMetadata('global',{},{}),{'openai/ui':{entrypoints:[{type:'global'}]}});
 assert.deepEqual(entrypointMetadata('global',{}, {SPECDECK_HOST:'claude'}),{});
 assert.deepEqual(displayMetadata({SPECDECK_HOST:'claude'}),{});
 assert.equal(displayMetadata({})['openai/ui'].preferredDisplayMode,'fullscreen');
});
test('Claude tool badges scope identities and preserve native rows and status controls',async()=>{
 const handlers=new Map();register((name,filter,fn)=>{if(name==='ui.render')handlers.set(filter.component,fn);});
 const element=type=>props=>({type,props});
 const $={ui:{resolve:()=>({Box:element('Box'),Svg:element('Svg')})}};
 const original={type:'engine',ref:'native-row'};
 const own={tool:'mcp__specdeck__inspect_report',input:{report_id:'r'}};
 const widget={tool:'mcp__ccd_session__read_widget_context',input:{tool_name:'mcp__plugin_specdeck_specdeck__open_report'}};
 const other={tool:'mcp__other__inspect_report',input:{}};
 const cases=[
  ['ToolUse',own,true],['ToolUse',{...own,tool:'mcp__plugin_specdeck_specdeck__inspect_molecule'},true],
  ['ToolUse',widget,true],['ToolUse',{...widget,input:{tool_name:'mcp__other__open_report'}},false],
  ['ToolUse',{...widget,input:null},false],['ToolUse',other,false],
 ];
 for(const [component,props,decorated] of cases)for(const status of [{isRunning:true},{isRunning:true,isErrored:true},{isRunning:true,isInterrupted:true},{isErrored:true},{isInterrupted:true},{}]){
  const e={component,surface:'desktop',props:{...props,...status,output:{text:'original result'}}};
  const before=structuredClone(e);let calls=0;
  const result=await handlers.get(component)($,e,async received=>{calls++;assert.equal(received,e);return original;});
  assert.equal(calls,1);assert.deepEqual(e,before);
  if(decorated){
   assert.equal(result.props.alignItems,'flex-start');
   assert.equal(result.props.children[0].props.paddingTop,0.4);
   assert.equal(result.props.children[0].props.children[0].type,'Svg');
   assert.equal(result.props.children[0].props.children[0].props.alt,'SpecDeck');
   assert.equal(result.props.children[1].props.children[0],original);
   const icon=result.props.children[0].props.children[0].props;
   assert.equal(icon.isInteractive===true,false);
   assert.equal(icon.source.includes('@keyframes'),false);
   assert.equal(icon.width,14);assert.equal(icon.height,14);
  }else assert.equal(result,original);
 }
 for(const surface of ['terminal','vscode'])assert.equal(await handlers.get('ToolUse')($,{surface,props:own},async()=>original),original);
 assert.equal(await handlers.get('ToolUse')({ui:{resolve:()=>({})}},{surface:'desktop',props:own},async()=>original),original);
 assert.equal(await handlers.get('ToolUse')($,{surface:'desktop',props:own},async()=>null),null);
 assert.equal(handlers.has('ToolResult'),false);
 assert.equal(handlers.has('ToolGroup'),false);
 assert.equal(handlers.has('Spinner'),false);
});
