import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createChatSelection} from '../plugins/specdeck-dev/web/chat-selection.mjs';
import {createNativeTransport} from '../plugins/specdeck-dev/web/native-transport.mjs';
import {normalize, hitAnnotation} from '../plugins/specdeck-dev/web/geometry.mjs';

// Exercise the actual canvas handlers and context publisher with deterministic
// hit targets. Canvas drawing/DOM layout are covered by the browser smoke test.
const source = await fs.readFile(new URL('../plugins/specdeck-dev/web/app.mjs', import.meta.url), 'utf8');
const handlers = source.slice(source.indexOf('canvas.onpointerdown ='), source.indexOf('canvas.addEventListener(\n  "wheel"'));
const publisher = source.slice(source.indexOf('function shareContext('), source.indexOf('function contextRegions('));
async function harness({native = true, comment = false} = {}) {
  const contexts = [];
  const transport = native ? createNativeTransport({
    getHostCapabilities: () => ({updateModelContext: {}}),
    updateModelContext: async value => {contexts.push(value);},
  }) : {};
  if (native) await transport.activate('report');
  const annotations = ['a','b'].map((id, i) => ({id, targets:[{molecule_id:'m',atom_ids:[id]}], anchor:{kind:'point',dataset_id:'trace',coordinates:{x:[20+i*40]}}}));
  const state = {windows:new Map(),generation:0,loaded:[{}], editing:null, comment, visible:true, selected:null, pending:null,
    view:{id:'one',label:'One'},session:{revision:'r',title:'Report',views:[{id:'one'},{id:'two'}],comments:[],datasets:[{id:'trace',axes:{},source_ids:[]}]}};
  const chatSelection = createChatSelection();
  const window = {x:[20,80],y:[20,80]};
  const nodes = new Map();
  const canvas = {focus(){},setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0})};
  const h = {state,chatSelection,transport,canvas,window,contexts,annotations,inspected:null,
    pointer:e=>({x:e.clientX,y:e.clientY}),structuredClone,normalize,
    rect:()=>({left:0,top:0,width:100,height:100}),fullWindow:()=>({x:[0,100],y:[0,100]}),win:()=>window,
    navigationAxes:()=>['x','y'],cfg:()=>({direction:'ascending',scale:'linear'}),
    focusAnchor:anchor=>{h.focused=anchor;},markerFor:anchor=>({x:anchor.coordinates.x[0],y:50}),
    hitAnnotation,observationHistory:[],
    hitRecord:p=>annotations.find((_,i)=>Math.hypot(p.x-(20+i*40),p.y-50)<=7),
    clearSelection(){state.selected=null;h.molecules.selectTargets([]);},setHover(){},draw(){},composer(){},
    renderInspector(){h.inspected=state.selected;},
    multiTrace:()=>false,navigatesY:()=>true,isGrid:()=>false,
    unproject:(v)=>v,forward:v=>v,records:()=>annotations,
    molecules:{targets:[],filter:null,get navigationState(){return structuredClone({targets:this.targets,filter:this.filter});},restoreNavigation(value){this.targets=value.targets;this.filter=value.filter;},selectTargets(targets){this.targets=targets;}},anchorText:a=>String(a.coordinates.x[0]),viewTitle:v=>v.label,
    $:id=>{if(!nodes.has(id)){const viewport={scrollTop:0};nodes.set(id,{querySelectorAll:()=>[],querySelector:()=>viewport});}return nodes.get(id);},
  };
  const navigation=source.slice(source.indexOf('function inspectorSnapshot('),source.indexOf('function clearSelection('));
  h.select=async id=>{h.state.generation++;h.state.view=h.state.session.views.find(v=>v.id===id);};
  runInNewContext(navigation+'\n'+handlers+'\n'+publisher,h);
  function event(x,y,shiftKey=false){return {clientX:x,clientY:y,button:0,pointerId:1,shiftKey};}
  h.down=(x,y,shift=false)=>canvas.onpointerdown(event(x,y,shift));
  h.move=(x,y)=>canvas.onpointermove(event(x,y));
  h.up=(x,y)=>canvas.onpointerup(event(x,y));
  h.click=(x,y=50,shift=false)=>{h.down(x,y,shift);h.up(x,y);};
  h.doubleClick=(x,y=50,shift=false)=>{h.click(x,y,shift);h.click(x,y,shift);canvas.ondblclick(event(x,y,shift));};
  h.ids=()=>chatSelection.values().map(v=>v.selected_annotation_id);
  h.flush=()=>new Promise(resolve=>setImmediate(resolve));
  return h;
}

test('Shift-click adds/removes only the clicked observation across views, sharing native context',async()=>{
  const h=await harness();
  h.click(20); h.state.view={id:'two',label:'Two'}; h.click(60,50,true);
  assert.deepEqual(h.ids(),['a','b']); assert.equal(h.inspected,'b');
  assert.deepEqual(h.chatSelection.values().map(v=>v.view_id),['one','two']);
  await h.flush();
  const attached=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
  assert.deepEqual(attached.map(v=>v.selected_annotation_id),['a','b']);
  assert.deepEqual(attached.map(v=>v.molecular_targets[0].atom_ids),[['a'],['b']]);
  assert.ok(attached.every(v=>v.report_id==='report'&&v.revision==='r'));
  h.click(20,50,true); assert.deepEqual(h.ids(),['b']); assert.equal(h.inspected,null);
  h.click(60,50,true); assert.deepEqual(h.ids(),[]);
  await h.flush(); assert.equal(h.contexts.at(-1).content.length,0);
});

test('plain clicks replace the collection; blank clicks clear, Shift-blank preserves it',async()=>{
  const h=await harness(); h.click(20);h.click(60,50,true);
  h.click(95,95,true);assert.deepEqual(h.ids(),['a','b']);
  h.click(60);assert.deepEqual(h.ids(),['b']);
  h.click(95,95);assert.deepEqual(h.ids(),[]);
  await h.flush();assert.equal(h.contexts.at(-1).content.length,0);
});

test('Shift-click tolerates small movement without panning',async()=>{
  const h=await harness();const before=structuredClone(h.window);
  h.down(20,50,true);h.move(23,52);h.up(23,52);
  assert.deepEqual(h.window,before);assert.deepEqual(h.ids(),['a']);
});

test('Shift-drag pans both axes and never replaces or adds context',async()=>{
  const h=await harness();h.click(20);await h.flush();const count=h.contexts.length;
  h.down(60,50,true);h.move(70,60);h.up(70,60);
  assert.deepEqual(h.window,{x:[14,74],y:[26,86]});
  assert.deepEqual(h.ids(),['a']);await h.flush();assert.equal(h.contexts.length,count);
});

test('a pan returning to its starting diamond stays a pan; cancelled gestures do not select',async()=>{
  const h=await harness();h.click(20);
  h.down(60,50,true);h.move(75,60);h.move(60,50);h.up(60,50);
  assert.deepEqual(h.ids(),['a']);assert.deepEqual(h.window,{x:[20,80],y:[20,80]});
  h.down(60,50,true);h.canvas.onpointercancel();h.up(60,50);
  assert.deepEqual(h.ids(),['a']);
});

test('ordinary drag still zooms without altering context',async()=>{
  const h=await harness();h.click(20);h.down(30,35);h.move(65,70);h.up(65,70);
  assert.deepEqual(h.window,{x:[30,65],y:[35,70]});assert.deepEqual(h.ids(),['a']);
});

test('browser-only selection works, and pencil collection still toggles existing records',async()=>{
  const browser=await harness({native:false});browser.click(20);browser.click(60,50,true);
  assert.deepEqual(browser.ids(),['a','b']);browser.click(20,50,true);assert.deepEqual(browser.ids(),['b']);
  const pencil=await harness({comment:true});pencil.click(20);pencil.click(60);
  assert.deepEqual(pencil.ids(),['a','b']);pencil.click(60,50,true);
  assert.deepEqual(pencil.ids(),['a']);assert.equal(pencil.state.pending,null);
});

 test('double-click focuses the exact diamond and leaves it selected and attached',async()=>{
  for (const comment of [false,true]) {
   const h=await harness({comment}); h.doubleClick(20);
   assert.strictEqual(h.focused,h.annotations[0].anchor);
   assert.equal(h.state.selected,'a');assert.equal(h.inspected,'a');assert.deepEqual(h.ids(),['a']);
   await h.flush();assert.equal(h.contexts.at(-1).content.length,1);
  }
 });
 test('double-click blank space, hidden markers, or Shift gestures do not focus',async()=>{
  for (const mode of ['blank','hidden','shift','editing','integral']) {
   const h=await harness();
   if(mode==='hidden')h.state.visible=false;
   if(mode==='editing')h.state.editing='draft';
   if(mode==='integral')h.annotations[0].integral={};
   h.doubleClick(mode==='blank'?95:20,50,mode==='shift');
   assert.equal(h.focused,undefined,mode);
  }
 });

 test('Back restores the preceding atom selection, plot window and context',async()=>{
  const h=await harness();
  h.state.windows.set('one',{x:[10,90]});
  h.molecules.targets=[{molecule_id:'m',atom_ids:['a']}];
  const previous=h.inspectorSnapshot();
  h.state.view={id:'two'};h.selectObservation(h.annotations[0],previous);
  h.state.windows.set('one',{x:[19,21]});
  await h.returnFromObservation();
  assert.equal(h.state.selected,null);
  assert.deepEqual(h.molecules.targets,[{molecule_id:'m',atom_ids:['a']}]);
  assert.deepEqual(h.state.windows.get('one'),{x:[10,90]});
  assert.deepEqual(h.ids(),[]);
 });
 test('direct diamonds retain one atom-evidence destination across repeated selections',async()=>{
  const h=await harness();
  const targets=[{molecule_id:'m',atom_ids:['a']}];
  h.molecules.targets=targets;
  h.click(20);h.click(60);h.doubleClick(20);
  assert.equal(h.observationHistory.length,1);
  assert.equal(h.canReturnFromObservation(),true);
  await h.returnFromObservation();
  assert.equal(h.state.selected,null);assert.deepEqual(h.molecules.targets,targets);
  assert.equal(h.observationHistory.length,0);
 });
 test('Back ignores history from a replaced report and superseded asynchronous navigation',async()=>{
  const h=await harness();h.click(20);h.state.session={...h.state.session};
  await h.returnFromObservation();assert.equal(h.state.selected,null);
  h.molecules.targets=[{molecule_id:'m',atom_ids:['a']}];
  const previous=h.inspectorSnapshot();h.state.view={id:'two'};h.selectObservation(h.annotations[0],previous);
  let finish;h.select=()=>{h.state.generation++;return new Promise(r=>finish=r);};
  const pending=h.returnFromObservation();h.state.generation++;h.state.selected='newer';finish();
  await pending;assert.equal(h.state.selected,'newer');
 });

test('hover previews only the finding and measurements; selecting retains the full observation',async()=>{
  const h=await harness({native:false});
  const {observationText}=await import('../plugins/specdeck-dev/web/observation-display.mjs');
  const document={createElement:tag=>({tag,children:[],append(...children){this.children.push(...children);}})};
  const tip={style:{setProperty(){}},replaceChildren(...children){this.children=children;},offsetWidth:80,offsetHeight:30};
  const lookup=h.$;
  Object.assign(h,{document,observationText,$:id=>id==='annotationTooltip'?tip:lookup(id),
    el:(tag,className,textContent)=>Object.assign(document.createElement(tag),{className,textContent}),
    annotationAppearance:()=>({color:'#0f766e'}),tooltipLayout:()=>({left:0,top:0,maxHeight:100})});
  Object.assign(h.annotations[0],{title:'Finding',text:'Measured feature',explanation:'Essential caveat',details:'Complete provenance',integral:{}});
  h.move(20,50);
  assert.equal(tip.hidden,false);assert.equal(tip.children.length,3);
  assert.equal(tip.children[0].textContent,'Finding');
  assert.equal(tip.children[2].textContent,'20');
  assert.equal(tip.children[1].children.length,1);
  assert.equal(tip.children[1].children[0].textContent,'Measured feature');
  h.click(20);assert.equal(h.state.selected,'a');
  assert.equal(h.annotations[0].explanation,'Essential caveat');
  assert.equal(h.annotations[0].details,'Complete provenance');
});

test('direct diamonds without evidence clear selection and attached context without changing zoom',async()=>{
  const h=await harness();h.state.windows.set('one',{x:[19,21]});
  h.click(20);h.click(60);
  assert.equal(h.canReturnFromObservation(),false);assert.equal(h.observationHistory.length,0);
  // Annotation-linked atoms are not an independent evidence selection.
  h.molecules.targets=[{molecule_id:'m',atom_ids:['b']}];
  await h.returnFromObservation();await h.flush();
  assert.equal(h.state.selected,null);assert.deepEqual(h.molecules.targets,[]);
  assert.deepEqual(h.ids(),[]);assert.equal(h.contexts.at(-1).content.length,0);
  assert.deepEqual(h.state.windows.get('one'),{x:[19,21]});
});

test('clearing a direct diamond preserves other independently attached context',async()=>{
  const h=await harness();h.click(20);h.click(60,50,true);
  await h.returnFromObservation();await h.flush();
  assert.equal(h.state.selected,null);assert.deepEqual(h.ids(),['a']);
  assert.equal(h.contexts.at(-1).content.length,1);
});

test('cross-view diamond selection never becomes a return destination',async()=>{
  const h=await harness();h.click(20);
  const previous=h.inspectorSnapshot();h.state.view={id:'two'};
  h.selectObservation(h.annotations[1],previous,{fromEvidence:true});
  assert.equal(h.observationHistory.length,0);
  await h.returnFromObservation();
  assert.equal(h.state.selected,null);assert.equal(h.state.view.id,'two');
});

test('diamond attachments include the authored finding and classification without copying full prose', async () => {
  const h=await harness();
  Object.assign(h.annotations[0], {title:'Broad NH · site unresolved',classification:'analyte',text:'Measured feature',details:'Full provenance'});
  h.click(20);await h.flush();
  const block=h.contexts.at(-1).content[0], value=JSON.parse(block.text.split('\n')[1]);
  assert.equal(block._meta['openai/title'],h.annotations[0].title);
  assert.equal(value.selected_annotation_title,h.annotations[0].title);
  assert.equal(value.selected_annotation_classification,'analyte');
  assert.equal(value.selected_annotation_id,'a');
  assert.deepEqual(value.selected_anchor,h.annotations[0].anchor);
  assert.ok(!block.text.includes('Full provenance'));
});

test('compact context coordinates omit a redundant single axis label but retain both axes for 2D', () => {
  const code=source.slice(source.indexOf('function anchorText('),source.indexOf('function commentActions('));
  const h={state:{loaded:[{}]},coordinateRows:anchor=>anchor.rows};
  runInNewContext(code,h);
  const one={kind:'region',rows:[{label:'1H range',value:'7.05 – 7.75 ppm'}]};
  assert.equal(h.anchorText(one,{compact:true}),'7.05 – 7.75 ppm');
  assert.equal(h.anchorText(one),'1H range: 7.05 – 7.75 ppm');
  const two={kind:'point',rows:[{label:'1H',value:'7.2 ppm'},{label:'13C',value:'120 ppm'}]};
  assert.equal(h.anchorText(two,{compact:true}),'1H: 7.2 ppm · 13C: 120 ppm');
});


test('Shift-clicking a diamond retains independently selected whole molecules',async()=>{
 const h=await harness();
 const molecule={revision:'r',selected_anchor:{kind:'molecule',molecule_id:'m'},molecular_targets:[{molecule_id:'m'}]};
 h.chatSelection.select(molecule);h.click(20,50,true);await h.flush();
 const values=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
 assert.equal(values.length,2);assert.deepEqual(values[0],{report_id:'report',...molecule});
 assert.equal(values[1].selected_annotation_id,'a');
 h.click(20,50,true);assert.deepEqual(h.chatSelection.values(),[molecule]);
});


test('same-spectrum evidence return restores the original atoms, filter, source tab, scroll, zoom and context', async () => {
  const h=await harness();
  h.molecules.targets=[{molecule_id:'m',atom_ids:['a','b']}];
  h.molecules.filter={moleculeId:'m',atomIds:['b']};
  h.state.windows.set('one',{x:[10,90]});
  const context={selected_anchor:{kind:'molecule',molecule_id:'m',atom_ids:['b']}};
  h.chatSelection.replace([context]);
  const panel=h.$('annotationList'),viewport=panel.querySelector();
  viewport.scrollTop=37;
  let restoredTab;
  panel.querySelectorAll=()=>[0,1,2].map(i=>({getAttribute:()=>String(i===1),click:()=>{restoredTab=i;}}));
  const previous=h.inspectorSnapshot();
  h.selectObservation(h.annotations[0],previous,{fromEvidence:true});
  assert.equal(h.canReturnFromObservation(),true);
  h.molecules.targets=[];h.molecules.filter=null;h.chatSelection.replace([]);
  h.state.windows.set('one',{x:[19,21]});viewport.scrollTop=0;
  await h.returnFromObservation();
  assert.equal(h.state.selected,null);assert.equal(h.state.view.id,'one');
  assert.deepEqual(h.molecules.targets,[{molecule_id:'m',atom_ids:['a','b']}]);
  assert.deepEqual(h.molecules.filter,{moleculeId:'m',atomIds:['b']});
  assert.deepEqual(h.state.windows.get('one'),{x:[10,90]});
  assert.deepEqual(h.chatSelection.values(),[context]);
  assert.equal(restoredTab,1);assert.equal(viewport.scrollTop,37);
  assert.equal(h.canReturnFromObservation(),false);
});
