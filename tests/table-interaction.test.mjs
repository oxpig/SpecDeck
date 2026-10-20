import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';

// Exercise actual input handlers; browser smoke tests cover DOM layout/cards.
const source=await fs.readFile(new URL('../plugins/specdeck-dev/web/table-view.mjs',import.meta.url),'utf8');
const handlers=source.slice(source.indexOf(" frame.addEventListener('pointerdown'"),source.indexOf('\n return {'));
function harness({pencil=false,annotated=true}={}){
 const events={},globalEvents={},opened=[],selections=[];
 const cell=(r,c)=>({dataset:{r:String(r),c:String(c)},focus(){},closest(selector){return selector==='[data-cell]'?this:null;}});
 const a=cell(0,0),b=cell(1,1);
 const ctx={frame:{addEventListener:(name,fn)=>events[name]=fn},window:{addEventListener:(name,fn)=>globalEvents[name]=fn},
   drag:null,pivot:null,collecting:()=>pencil,selecting:e=>pencil||e.shiftKey||e.metaKey||e.ctrlKey||e.altKey,
   paint(){},range:(a,b)=>({start:a,end:b}),
   emit:(area,add)=>selections.push({area,add}),activate:(cell,e)=>{if(pencil||e.shiftKey||!annotated)return false;opened.push(cell);return true;}};
 runInNewContext(handlers,ctx);
 const event=(target,extra={})=>({target,button:0,preventDefault(){},...extra});
 return {a,b,opened,selections,down:(c=a,extra={})=>events.pointerdown(event(c,extra)),over:c=>events.pointerover(event(c)),up:()=>globalEvents.pointerup(event(a)),cancel:()=>globalEvents.pointercancel(),key:(key,extra={})=>events.keydown(event(a,{key,...extra}))};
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
