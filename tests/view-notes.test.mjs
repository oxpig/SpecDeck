import test from 'node:test';
import assert from 'node:assert/strict';
import {evidenceSummary} from '../plugins/specdeck/web/observation-display.mjs';
import {view} from '../plugins/specdeck/src/report-schema-bundle.mjs';
import {applyRecordUpdates} from '../plugins/specdeck/src/record-updates.mjs';
function fixture(value, options = {}) {
 const document={getSelection:()=>null,createElementNS(ns,tag){return this.createElement(tag)},createElement(tag){return {tag,ownerDocument:document,children:[],attributes:{},style:{},classList:{toggle(){}},append(...n){this.children.push(...n)},setAttribute(k,v){this.attributes[k]=v},focus(){document.activeElement=this},contains(n){return n===this}}}};
 const changes=[];const node=evidenceSummary(document,{title:'Original heading',prompt:'Original prompt',summary:'3 observations',visible:true,view:value,onNoteChange:open=>changes.push(open),...options});
 return {node,document,changes};
}
test('view note preserves the empty state and returns by click and keyboard',()=>{
 const original={title:'Spectrum',summary:'Takeaway',explanation:'<b>Literal</b>',context:'Hidden background',details:{summary:'Supporting metadata'}};
 const before=structuredClone(original);const f=fixture(original);
 const [button,card]=f.node.children;
 const [heading,prompt,footer]=button.children;
 assert.equal(button.tag,'button');assert.equal(button.attributes['aria-expanded'],'false');
 assert.equal(heading.textContent,'Original heading');assert.equal(prompt.children[0].textContent,'Original prompt');assert.equal(card.hidden,true);
 assert.equal(card.children[0].children[0].textContent,'Spectrum');
 assert.equal(card.children[1].children[0].textContent,'Takeaway');
 assert.equal(card.children[1].children[1].textContent,'<b>Literal</b>');assert.equal(card.children[1].children.length,2);
 for(const key of [null,'Enter',' ','Escape']){
  button.onclick();assert.equal(card.hidden,false);assert.equal(button.hidden,true);assert.equal(footer.hidden,true);assert.equal(f.document.activeElement,card);
  if(key)card.onkeydown({target:card,key,preventDefault(){}});else card.onclick();
  assert.equal(card.hidden,true);assert.equal(button.hidden,false);assert.equal(f.document.activeElement,button);
 }
 assert.deepEqual(f.changes,[true,false,true,false,true,false,true,false]);assert.deepEqual(original,before);
});
test('either visible field enables the note; absent and blank fields do not',()=>{
 for(const value of [{title:'A'},{title:'A',context:'Hidden background'},{title:'A',summary:' ',explanation:'\n',details:{summary:'Not a visible note'}}])assert.equal(fixture(value).node.children.length,3);
 for(const value of [{title:'A',summary:'Short'},{title:'A',explanation:'Long'}])assert.equal(fixture(value).node.children.length,2);
});
test('all view kinds validate, update and unset visible notes without changing context',()=>{
 const shapes=[{kind:'line',series:[{dataset_id:'d'}]},{kind:'sticks',series:[{dataset_id:'d'}]},{kind:'contour',series:[{dataset_id:'d'}]},{kind:'heatmap',series:[{dataset_id:'d'}]},{kind:'image',asset_id:'a',alt:'Figure'},{kind:'table',dataset_id:'d'},{kind:'molecules',molecule_ids:['m']},{kind:'scheme',items:[{id:'i',kind:'molecule',molecule_id:'m'}]}];
 for(const shape of shapes){
  const old={id:'v',title:'View',...shape,context:'View background',details:{summary:'Supporting metadata'}};assert.ok(view.safeParse(old).success);
  const result=applyRecordUpdates({views:[old]},{updates:[{target:{section:'views',id:'v'},set:{summary:'Takeaway',explanation:'Interpretation'}}]});
  assert.equal(result.views[0].explanation,'Interpretation');assert.equal(result.views[0].context,old.context);assert.deepEqual(result.views[0].details,old.details);assert.equal(old.summary,undefined);
  const cleared=applyRecordUpdates(result,{updates:[{target:{section:'views',id:'v'},unset:['summary','explanation']}]});assert.deepEqual(cleared.views[0],old);
  assert.equal(view.safeParse({...old,summary:42}).success,false);assert.equal(view.safeParse({...old,explanation:'x'.repeat(20001)}).success,false);
 }
});

test('table runtime admits view notes and preserves them in the loaded package',async()=>{
 const {loadDocument}=await import('../plugins/specdeck/src/package.mjs');
 const doc={format:'specdeck-viewer-v1',id:'notes',title:'Notes',datasets:[{id:'t',kind:'table',source_ids:[],columns:[{id:'c',label:'Value',type:'number'}],data:{rows:[{id:'r',values:{c:1}}]}}],views:[{id:'v',title:'Table',kind:'table',dataset_id:'t',summary:'Takeaway',explanation:'Interpretation',context:'View background',details:{summary:'Supporting metadata'}}],annotations:[]};
 const loaded=await loadDocument(doc);assert.equal(loaded.views[0].summary,'Takeaway');assert.equal(loaded.views[0].explanation,'Interpretation');assert.equal(loaded.views[0].context,'View background');assert.equal(loaded.views[0].details.summary,'Supporting metadata');
});

test('show annotations is a separate button and does not open the explanation',()=>{
 let shown=0;const f=fixture({title:'View',summary:'Finding'},{visible:false,onShow:()=>shown++});
 const [trigger,footer,card]=f.node.children;
 assert.equal(trigger.tag,'button');assert.equal(trigger.children.length,2);
 assert.equal(footer.children[0].textContent,'Show annotations');
 footer.children[0].onclick();assert.equal(shown,1);assert.equal(card.hidden,true);assert.deepEqual(f.changes,[]);
 trigger.onclick();assert.equal(card.hidden,false);assert.equal(footer.hidden,true);
 card.onclick();assert.equal(footer.hidden,false);assert.equal(f.document.activeElement,trigger);
});
test('copying explanation text does not dismiss it',()=>{
 const f=fixture({title:'View',explanation:'Scientific reasoning'});const [trigger,card]=f.node.children;
 trigger.onclick();f.document.getSelection=()=>({isCollapsed:false,anchorNode:card});card.onclick();
 assert.equal(card.hidden,false);
});
