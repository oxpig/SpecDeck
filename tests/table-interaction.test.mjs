import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createChatSelection} from '../plugins/specdeck-dev/web/chat-selection.mjs';
import {selectionEvidence} from '../plugins/specdeck-dev/web/selection-evidence.mjs';
import {tableSelectionPreview} from '../plugins/specdeck-dev/web/table-model.mjs';
import {createNativeTransport} from '../plugins/specdeck-dev/web/native-transport.mjs';

// Exercise actual input handlers; browser smoke tests cover DOM layout/cards.
const source=await fs.readFile(new URL('../plugins/specdeck-dev/web/table-view.mjs',import.meta.url),'utf8');
const handlers=source.slice(source.indexOf(" frame.addEventListener('pointerdown'"),source.indexOf('\n return {'));
function harness({pencil=false,annotated=true}={}){
 const events={},globalEvents={},opened=[],selections=[],focused=[],scrolled=[];
 const cell=(r,c)=>({dataset:{r:String(r),c:String(c)},focus(){focused.push(this);},scrollIntoView(options){scrolled.push({cell:this,options});},closest(selector){return selector==='[data-cell]'?this:null;}});
 const cells=Array.from({length:100},(_,r)=>Array.from({length:20},(_,c)=>cell(r,c)));
 const a=cells[0][0],b=cells[1][1];
 const ctx={frame:{addEventListener:(name,fn)=>events[name]=fn},window:{addEventListener:(name,fn)=>globalEvents[name]=fn},
   dataset:{data:{rows:cells},columns:cells[0]},body:{querySelector:selector=>{const [r,c]=[...selector.matchAll(/="(\d+)"/g)].map(m=>+m[1]);return cells[r][c];}},
   drag:null,pivot:null,collecting:()=>pencil,selecting:e=>pencil||e.shiftKey||e.metaKey||e.ctrlKey||e.altKey,
   paint(){},range:(a,b)=>({start:a,end:b}),
   emit:(area,add)=>selections.push({area,add}),activate:(cell,e)=>{if(pencil||e.shiftKey||!annotated)return false;opened.push(cell);return true;}};
 runInNewContext(handlers,ctx);
 const event=(target,extra={})=>({target,button:0,preventDefault(){},...extra});
 return {a,b,cells,opened,selections,focused,scrolled,down:(c=a,extra={})=>events.pointerdown(event(c,extra)),over:c=>events.pointerover(event(c)),up:()=>globalEvents.pointerup(event(a)),cancel:()=>globalEvents.pointercancel(),key:(key,extra={},target=a)=>events.keydown(event(target,{key,...extra}))};
}
test('plain annotated cell click opens evidence without selecting cells',()=>{
 const h=harness();h.down();h.up();assert.equal(h.opened.length,1);assert.equal(h.selections.length,0);
});
test('pencil and unannotated cells preserve exact cell selection',()=>{
 for(const options of [{pencil:true},{annotated:false}]){const h=harness(options);h.down();h.up();assert.equal(h.opened.length,0);assert.equal(h.selections.length,1);assert.equal(h.selections[0].area[0].start.r,0);assert.equal(h.selections[0].area[0].end.c,0);}
});
test('dragging selects a region, including returning to the start; cancel selects nothing',()=>{
 const h=harness();h.down();h.over(h.b);h.up();assert.equal(h.opened.length,0);assert.equal(h.selections[0].area[0].end.r,1);
 const back=harness();back.down();back.over(back.b);back.over(back.a);back.up();assert.equal(back.opened.length,0);assert.equal(back.selections.length,1);
 const cancelled=harness();cancelled.down();cancelled.cancel();cancelled.up();assert.equal(cancelled.opened.length,0);assert.equal(cancelled.selections.length,0);
});
test('Enter/Space open evidence normally and select in pencil mode',()=>{
 for(const key of ['Enter',' '])for(const pencil of [true,false]){const h=harness({pencil});h.key(key);assert.equal(h.opened.length,pencil?0:1);assert.equal(h.selections.length,pencil?1:0);}
});
test('arrow keys reveal the focused cell in both directions and respect table bounds',()=>{
 const h=harness();
 for(const [key,r,c,expectedR,expectedC] of [['ArrowDown',98,19,99,19],['ArrowRight',99,18,99,19],['ArrowUp',99,19,98,19],['ArrowLeft',99,19,99,18],['ArrowDown',99,19,99,19],['ArrowUp',0,0,0,0],['ArrowRight',99,19,99,19],['ArrowLeft',0,0,0,0]]){
   h.key(key,{},h.cells[r][c]);assert.equal(h.focused.at(-1),h.cells[expectedR][expectedC]);
   assert.equal(h.scrolled.at(-1).cell,h.focused.at(-1));
   assert.equal(h.scrolled.at(-1).options.block,'nearest');assert.equal(h.scrolled.at(-1).options.inline,'nearest');
 }
 assert.equal(h.selections.length,0);assert.equal(h.opened.length,0);
});
test('shift-arrow extends the selection from its pivot while revealing the endpoint',()=>{
 const h=harness();h.key('ArrowDown',{shiftKey:true},h.cells[97][18]);h.key('ArrowRight',{shiftKey:true},h.cells[98][18]);
 const area=h.selections.at(-1).area[0];
 assert.equal(area.start.r,97);assert.equal(area.start.c,18);assert.equal(area.end.r,98);assert.equal(area.end.c,19);
 assert.equal(h.scrolled.at(-1).cell,h.cells[98][19]);assert.equal(h.opened.length,0);
});

test('shared-cell inspector renders every card and retains the list when selecting molecular evidence',async()=>{
 const app=await fs.readFile(new URL('../plugins/specdeck-dev/web/app.mjs',import.meta.url),'utf8');
 const node=()=>({children:[],dataset:{},attributes:{},style:{setProperty(){}},append(...children){this.children.push(...children);},replaceChildren(){this.children=[];},setAttribute(k,v){this.attributes[k]=v;},querySelectorAll(){return this.children;}});
 const content=node(),observations=['a','b','c'].map(id=>({id,title:id,text:'Measurement '+id,explanation:'Explanation '+id,anchor:{kind:'table'},targets:[{molecule_id:id}]}));
 const previews=[],contexts=[];let scrollable=false;
 const h={document:{},state:{selected:null,tableObservationIds:['a','b','c'],session:{},view:{kind:'table'}},records:()=>observations,
  molecules:{targets:[],resetEvidencePreview(){},update(){},selectTargets(targets){this.targets=targets;}},
  inspector:{content,setScrollable:value=>scrollable=value},isTable:()=>true,isMolecularView:()=>false,ready:()=>true,el:node,
  annotationAppearance:()=>({color:'teal'}),observationText:(_doc,observation)=>({text:observation.text,explanation:observation.explanation}),anchorText:()=>'',
  bindObservationReturn:(card,_label,action)=>card.activate=action,tableView:{previewObservation:id=>previews.push(id)},
  shareContext:()=>contexts.push(h.state.selected),draw(){}};
 const render=runInNewContext(app.slice(app.indexOf('function renderInspector()'),app.indexOf('function viewAnchor('))+';renderInspector',h);
 render();assert.equal(scrollable,true);assert.equal(content.children.length,3);
 assert.deepEqual(content.children.map(c=>c.children[1].text),observations.map(a=>a.text));
 const card=content.children[1];card.onpointerenter();assert.equal(previews.at(-1),'b');card.onpointerleave();assert.equal(previews.at(-1),null);
 card.activate();assert.equal(h.state.selected,'b');assert.deepEqual(h.molecules.targets,observations[1].targets);assert.deepEqual(contexts,['b']);
 assert.equal(content.children.length,3);assert.equal(card.attributes['aria-pressed'],'true');assert.equal(content.children[0].attributes['aria-pressed'],'false');
 render();assert.equal(content.children.length,3);
 h.state.tableObservationIds=[];h.state.selected='a';h.canReturnFromObservation=()=>false;
 render();assert.equal(content.children.length,1);
});

test('table callbacks publish exact cells, ranges and headers with bounded evidence through native context',async()=>{
 const app=await fs.readFile(new URL('../plugins/specdeck-dev/web/app.mjs',import.meta.url),'utf8');
 const dataset={id:'table',kind:'table',source_ids:['source'],columns:Array.from({length:20},(_,i)=>({id:'c'+i,label:'Column '+i,type:'number',unit:'%'}))};
 dataset.data={rows:Array.from({length:100},(_,i)=>({id:'r'+i,values:Object.fromEntries(dataset.columns.map(c=>[c.id,i]))}))};
 const anchor=(row_ids,column_ids)=>({kind:'table',dataset_id:'table',areas:[{row_ids,column_ids}]});
 const observation={id:'a',title:'Whole-table evidence',text:'Measured values',details:{summary:'Scientific summary'},anchor:anchor('all','all'),targets:[{molecule_id:'m'}]};
 const calls=[],transport=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async value=>calls.push(value)});
 await transport.activate('report');
 const state={regionMode:false,selected:null,view:{id:'v',label:'Results',kind:'table'},session:{revision:'rev',title:'Report',datasets:[dataset],annotations:[observation]}};
 await transport.viewContext({...state.view,view_id:'v',view_label:'Results',revision:'rev',title:'Report'});
 let callbacks;
 const h={state,canvas:{parentElement:{}},createTableView:options=>{callbacks=options;return {dataset};},
  clearSelection:()=>{state.selected=null;state.tableObservationIds=[];},selectObservation:a=>{state.selected=a.id;},
  observationHistory:[],renderInspector(){},draw(){},records:()=>state.session.annotations,
  molecules:{targets:[]},chatSelection:createChatSelection(),transport,tableSelectionPreview,selectionEvidence,
  viewTitle:v=>v.label,anchorText:()=> 'Selected cells'};
 runInNewContext(app.slice(app.indexOf('const tableView='),app.indexOf('const observationHistory ='))+'\n'+app.slice(app.indexOf('function shareContext('),app.indexOf('function contextRegions(')),h);
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const payload=()=>JSON.parse(calls.at(-1).content.at(-1).text.split('\n')[1]);
 // A broad observation must not replace the exact cell the user clicked.
 const cell=anchor(['r0'],['c0']);callbacks.onObservations([observation],cell);await flush();
 assert.deepEqual(payload().selected_anchor,cell);assert.equal(payload().selected_annotation_id,undefined);
 assert.equal(payload().table.selected_cell_count,1);assert.equal(payload().table.cells[0].unit,'%');
 assert.equal(payload().evidence.observations[0].details.summary,'Scientific summary');
 assert.deepEqual(payload().evidence.observations[0].targets,observation.targets);assert.equal(state.selected,'a');
 for(const [location,count] of [[anchor(['r0','r1'],['c0','c1']),4],[anchor(['r99'],'all'),20],[anchor('all',['c19']),100],[anchor('all','all'),2000]]){
  callbacks.onSelection(location,false);await flush();assert.deepEqual(payload().selected_anchor,location);
  assert.equal(payload().table.selected_cell_count,count);assert.equal(payload().table.cells.length,Math.min(count,8));
 }
 callbacks.onSelection(cell,false);callbacks.onSelection(anchor(['r99'],['c19']),true);await flush();
 assert.equal(calls.at(-1).content.length,3); // Current view plus two independent selections.
 const second={...observation,id:'b'};state.session.annotations.push(second);
 callbacks.onObservations([observation,second],cell);await flush();
 assert.deepEqual(payload().selected_anchor,cell);assert.equal(payload().evidence.matched_count,2);
 assert.deepEqual(state.tableObservationIds,['a','b']);
 // After a message consumes context, another selection restores the current tab.
 transport.hostContext({'openai/modelContext':{content:[]}});
 callbacks.onSelection(cell,false);await flush();
 assert.equal(calls.at(-1).content.length,2);
 assert.equal(JSON.parse(calls.at(-1).content[0].text.split('\n')[1]).view_id,'v');
});
