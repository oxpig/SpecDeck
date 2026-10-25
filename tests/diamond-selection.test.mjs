import {clearUpdateNotice} from '../plugins/specdeck/web/error-notice.mjs';
import {selectionEvidence, selectionMolecule} from '../plugins/specdeck/web/selection-evidence.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {createChatSelection, selectionKey} from '../plugins/specdeck/web/chat-selection.mjs';
import {createNativeTransport} from '../plugins/specdeck/web/native-transport.mjs';
import {regionModifier, selectedRegion, spectralAnchors} from '../plugins/specdeck/web/spectral-selection.mjs';
import {evidenceView,displayedAnnotationsForView} from '../plugins/specdeck/web/view-group-model.mjs';
import {normalize, hitAnnotation, forward as transformValue} from '../plugins/specdeck/web/geometry.mjs';
import {revealWindow} from '../plugins/specdeck/web/view-ranges.mjs';
import {displayValue} from '../plugins/specdeck/web/series-display.mjs';
import {imageRegion, imageContext} from '../plugins/specdeck/web/image-view.mjs';

// Exercise the actual canvas handlers and context publisher with deterministic
// hit targets. Canvas drawing/DOM layout are covered by the browser smoke test.
const source = await fs.readFile(new URL('../plugins/specdeck/web/app.mjs', import.meta.url), 'utf8');
const handlers = source.slice(source.indexOf('canvas.onpointerdown ='), source.indexOf('canvas.addEventListener(\n  "wheel"'));
const publisher = source.slice(source.indexOf('function shareContext('), source.indexOf('function contextRegions('));
async function harness({native = true, regionMode = false} = {}) {
  const contexts = [];
  const transport = native ? createNativeTransport({
    getHostCapabilities: () => ({updateModelContext: {}}),
    updateModelContext: async value => {contexts.push(value);},
  }) : {};
  if (native) await transport.activate('report');
  const annotations = ['a','b'].map((id, i) => ({id, targets:[{molecule_id:'m',atom_ids:[id]}], anchor:{kind:'point',dataset_id:'trace',coordinates:{x:[20+i*40]}}}));
  const state = {windows:new Map(),generation:0,loaded:[{id:"trace",kind:"trace",bounds:{x:[0,100],y:[0,100]}}], regionMode, visible:true, selected:null,
    view:{id:'one',title:'One'},session:{annotations,revision:'r',title:'Report',views:[{id:'one'},{id:'two'}],datasets:[{id:'trace',axes:{},source_ids:[]}]}};
  const chatSelection = createChatSelection();
  const window = {x:[20,80],y:[20,80]};
  const nodes = new Map();
  const canvas = {focus(){},setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0})};
  const h = {isTable:()=>false,tableView:{hide(){},reveal(){}},selectionEvidence,selectionMolecule,revealWindow,displayValue,displays:new Map(),visibleRegion:anchor=>anchor,fitImageWindow:(_asset,w)=>w,imageAsset:()=>({}),evidenceView,fail:error=>{throw error;},state,chatSelection,selectionKey,transport,canvas,window,contexts,annotations,inspected:null,
    pointer:e=>({x:e.clientX,y:e.clientY}),structuredClone,normalize,
    rect:()=>({left:0,top:0,width:100,height:100}),fullWindow:()=>({x:[0,100],y:[0,100]}),win:()=>state.windows.get(state.view.id) ?? window,
    navigationAxes:()=>['x','y'],cfg:()=>({direction:'ascending',scale:'linear'}),
    focusAnchor:anchor=>{h.focused=anchor;},markerFor:anchor=>({x:anchor.coordinates.x[0],y:50}),
    hitAnnotation,regionModifier,selectedRegion,updateRegionCursor(){},observationHistory:[],
    contextRegions:()=>chatSelection.values().filter(v=>!v.selected_annotation_id && spectralAnchors(v.selected_anchor).length),
    hitRecord:p=>h.displayedRecords().find(a=>Math.hypot(p.x-a.anchor.coordinates.x[0],p.y-50)<=7),
    clearSelection(){state.selected=null;h.molecules.selectTargets([]);},draw(){},
    renderInspector(){h.inspected=state.selected;},
    navigatesY:()=>true,isGrid:()=>false,
    ready:()=>h.isImage() ? !!state.image : state.loaded.length > 0,
    isImage:()=>state.view.kind==='image',isPlane:()=>h.isGrid()||h.isImage(),insideImage:()=>true,
    imageRegion,imageContext,
    unproject:(v)=>v,forward:v=>v,records:()=>annotations,displayedRecords:()=>displayedAnnotationsForView({annotations},state.view,state.selected),
    molecules:{targets:[],filter:null,get navigationState(){return structuredClone({targets:this.targets,filter:this.filter});},restoreNavigation(value){this.targets=value.targets;this.filter=value.filter;},selectTargets(targets){this.targets=targets;}},anchorText:a=>String((a.coordinates || a.anchors[0].coordinates).x[0]),viewTitle:v=>v.title,
    $:id=>{if(!nodes.has(id)){const viewport={scrollTop:0};nodes.set(id,{dataset:{},setAttribute(){},querySelectorAll:()=>[],querySelector:()=>viewport});}return nodes.get(id);},
  };
  const navigation=source.slice(source.indexOf('function inspectorSnapshot('),source.indexOf('function clearSelection('));
  h.select=async id=>{h.state.generation++;h.state.view=h.state.session.views.find(v=>v.id===id);};
  const regionGesture = source.slice(source.indexOf('function regionGesture('), source.indexOf('function updateRegionCursor('));
  const evidenceHandler=source.slice(source.indexOf('async function showEvidence('),source.indexOf('const inspector ='));
  const revealHandler=source.slice(source.indexOf('function viewAnchor('),source.indexOf('function focusAnchor('));
  runInNewContext(revealHandler+'\n'+regionGesture+'\n'+navigation+'\n'+handlers+'\n'+publisher+'\n'+evidenceHandler,h);
  function event(x,y,shiftKey=false,altKey=false){return {clientX:x,clientY:y,button:0,pointerId:1,shiftKey,altKey};}
  h.down=(x,y,shift=false,alt=false)=>canvas.onpointerdown(event(x,y,shift,alt));
  h.move=(x,y)=>canvas.onpointermove(event(x,y));
  h.up=(x,y)=>canvas.onpointerup(event(x,y));
  h.click=(x,y=50,shift=false)=>{h.down(x,y,shift);h.up(x,y);};
  h.doubleClick=(x,y=50,shift=false)=>{h.click(x,y,shift);h.click(x,y,shift);canvas.ondblclick(event(x,y,shift));};
  h.ids=()=>chatSelection.values().map(v=>v.selected_annotation_id);
  h.flush=()=>new Promise(resolve=>setImmediate(resolve));
  return h;
}

test('image Alt-drag sends two coordinate contexts without pixels, with image identity and source reference', async () => {
  const h = await harness();
  h.state.view={id:'image',kind:'image',asset_id:'photo',title:'Photo'};
  h.state.loaded=[];h.state.image={};
  h.state.session.assets=[{id:'photo',width:800,height:400,sha256:'hash',details:{provenance:{path:'/source.png'}},data:'pixels not sent'}];
  h.unproject=v=>v/100;
  h.down(10,20,false,true);h.up(40,60);
  h.down(60,30,false,true);h.up(90,80);
  await h.flush();
  const contexts=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
  assert.equal(contexts.length,2);
  assert.deepEqual(contexts[0].selected_anchor,{asset_id:'photo',kind:'region',coordinates:{x:[0.1,0.4],y:[0.2,0.6]}});
  assert.deepEqual(contexts[1].selected_anchor.coordinates,{x:[0.6,0.9],y:[0.3,0.8]});
  assert.equal(contexts[0].image.width,800);
  assert.equal(contexts[0].image.data,undefined);
  assert.equal(contexts[0].image.provenance.path,'/source.png');
  assert.match(contexts[0].image.coordinate_system,/top-left/);
  h.click(95,95);await h.flush();
  assert.equal(h.contexts.at(-1).content.length,0);
});

test('Alt-drag cannot create region context when host selection is unavailable', async () => {
  const h = await harness();
  h.$('regionModeButton').disabled = true;
  h.down(30,30,false,true);h.up(60,70);
  assert.equal(h.chatSelection.values().length,0);
});

test('dismissing a region preserves the active observation and prunes its return context', async () => {
  const h = await harness();
  const receive = runInNewContext(source.slice(source.indexOf('export function setChatSelection('),
    source.indexOf('export async function reloadReport(')).replace('export function','function')+';setChatSelection',h);
  h.click(20);
  h.down(30,30,false,true);h.up(60,70);
  const [observation,region] = h.chatSelection.values();
  h.observationHistory.push({context:[region]});
  receive([observation]);
  assert.equal(h.state.selected,'a');assert.equal(h.inspected,'a');
  assert.equal(h.observationHistory[0].context.length,0);
  receive([]);assert.equal(h.state.selected,null);
});

test('Shift-click adds/removes only the clicked observation across views, sharing native context',async()=>{
  const h=await harness();
  h.click(20); h.state.view={id:'two',title:'Two'}; h.click(60,50,true);
  assert.deepEqual(h.ids(),['a','b']); assert.equal(h.inspected,'b');
  assert.deepEqual(h.chatSelection.values().map(v=>v.view_id),['one','two']);
  await h.flush();
  const attached=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
  assert.deepEqual(attached.map(v=>v.selected_annotation_id),['a','b']);
  assert.deepEqual(attached.map(v=>v.evidence.observations[0].targets[0].atom_ids),[['a'],['b']]);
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

test('browser-only diamond selection works',async()=>{
  const browser=await harness({native:false});browser.click(20);browser.click(60,50,true);
  assert.deepEqual(browser.ids(),['a','b']);browser.click(20,50,true);assert.deepEqual(browser.ids(),['b']);

});

 test('double-click focuses the exact diamond and leaves it selected and attached',async()=>{
  {
   const h=await harness(); h.doubleClick(20);
   assert.strictEqual(h.focused,h.annotations[0].anchor);
   assert.equal(h.state.selected,'a');assert.equal(h.inspected,'a');assert.deepEqual(h.ids(),['a']);
   await h.flush();assert.equal(h.contexts.at(-1).content.length,1);
  }
 });
 test('double-click blank space, hidden markers, or Shift gestures do not focus',async()=>{
  for (const mode of ['blank','hidden','shift','regionMode']) {
   const h=await harness();
   if(mode==='hidden')h.state.visible=false;
   if(mode==='regionMode')h.state.regionMode=true;
   h.doubleClick(mode==='blank'?95:20,50,mode==='shift');
   assert.equal(h.focused,undefined,mode);
  }
 });

 test('integral curve and diamond select the same observation card and molecular targets',async()=>{
  const h=await harness();installViewSwitching(h);
  const row=h.annotations[0];
  row.anchor.kind='region';row.anchor.coordinates.x=[20,30];
  row.integral={mode:'provided',area:2,method:'External'};
  h.state.integralHits=[{row,hit:p=>Math.hypot(p.x-25,p.y-20)}];
  const hit=source.slice(source.indexOf('function hitRecord('),source.indexOf('let spectrumFrameKey'));
  runInNewContext(hit,h);
  h.click(25,20);
  assert.equal(h.state.selected,row.id);assert.equal(h.inspected,row.id);
  assert.deepEqual(h.molecules.targets,row.targets);assert.deepEqual(h.ids(),[row.id]);
  h.click(20,50);
  assert.equal(h.state.selected,row.id);assert.equal(h.inspected,row.id);
  assert.deepEqual(h.molecules.targets,row.targets);assert.deepEqual(h.ids(),[row.id]);
  h.doubleClick(20,50);assert.strictEqual(h.focused,row.anchor);
  // No supplied cumulative curve is required for the diamond interaction.
  h.state.integralHits=[];h.click(95,95);h.click(20,50);
  assert.equal(h.inspected,row.id);assert.deepEqual(h.ids(),[row.id]);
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

test('hover shows finding and measurements without coordinates; selecting retains the full observation',async()=>{
  const h=await harness({native:false});
  const {observationText}=await import('../plugins/specdeck/web/observation-display.mjs');
  const document={createElement:tag=>({tag,children:[],append(...children){this.children.push(...children);}})};
  const tip={style:{setProperty(){}},replaceChildren(...children){this.children=children;},offsetWidth:80,offsetHeight:30};
  const lookup=h.$;
  Object.assign(h,{document,observationText,$:id=>id==='annotationTooltip'?tip:lookup(id),
    el:(tag,className,textContent)=>Object.assign(document.createElement(tag),{className,textContent}),
    annotationAppearance:()=>({color:'#0f766e'}),tooltipLayout:point=>{h.tooltipPoint=point;return {left:0,top:0,maxHeight:100};}});
  Object.assign(h.annotations[0],{title:'Finding',summary:'Measured feature',explanation:'Essential caveat',details:'Complete provenance',integral:{}});
  h.move(22,49);
  assert.equal(h.tooltipPoint.x,20);assert.equal(h.tooltipPoint.y,50);
  assert.equal(tip.hidden,false);assert.equal(tip.children.length,2);
  assert.equal(tip.children[0].textContent,'Finding');
  assert.equal(tip.children[1].children.length,1);
  assert.equal(tip.children[1].children[0].textContent,'Measured feature');
  const hit=h.hitRecord;h.hitRecord=()=>h.annotations[0];h.move(30,20);
  assert.equal(h.tooltipPoint.x,30);assert.equal(h.tooltipPoint.y,20);
  h.hitRecord=hit;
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
  Object.assign(h.annotations[0], {title:'Broad NH · site unresolved',classification:'analyte',summary:'Measured feature',details:'Full provenance'});
  h.click(20);await h.flush();
  const block=h.contexts.at(-1).content[0], value=JSON.parse(block.text.split('\n')[1]);
  assert.equal(block._meta['openai/title'],h.annotations[0].title);
  assert.equal(value.evidence.observations[0].title,h.annotations[0].title);
  assert.equal(value.selected_annotation_title,undefined);
  assert.equal(value.evidence.observations[0].classification,'analyte');
  assert.equal(value.selected_annotation_id,'a');
  assert.deepEqual(value.selected_anchor,h.annotations[0].anchor);
  assert.ok(!block.text.includes('Full provenance'));
});

test('compact context coordinates omit a redundant single axis label but retain both axes for 2D', () => {
  const code=source.slice(source.indexOf('function anchorText('),source.indexOf('function inspectorSnapshot('));
  const h={state:{loaded:[{}]},coordinateRows:anchor=>anchor.rows};
  runInNewContext(code,h);
  const one={kind:'region',rows:[{label:'1H range',value:'7.05 – 7.75 ppm'}]};
  assert.equal(h.anchorText(one,{compact:true}),'7.05 – 7.75 ppm');
  assert.equal(h.anchorText(one),'1H range: 7.05 – 7.75 ppm');
  const two={kind:'point',rows:[{label:'1H',value:'7.2 ppm'},{label:'13C',value:'120 ppm'}]};
  assert.equal(h.anchorText(two,{compact:true}),'1H: 7.2 ppm · 13C: 120 ppm');
  assert.equal(h.anchorText({asset_id:'photo',kind:'region',coordinates:{x:[0.1,0.3],y:[0.4,0.5]}},{compact:true}),'Image region');
  assert.equal(h.anchorText({asset_id:'photo',kind:'point',coordinates:{x:[0.1],y:[0.4]}}),'Image point');
});


test('Shift-clicking a diamond retains independently selected whole molecules',async()=>{
 const h=await harness();
 const molecule={revision:'r',selected_anchor:{kind:'molecule',molecule_id:'m'},molecular_targets:[{molecule_id:'m'}]};
 h.chatSelection.select(molecule);h.click(20,50,true);await h.flush();
 const values=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
 assert.equal(values.length,2);
 const {molecular_targets,...expected}=molecule;assert.deepEqual(values[0],{report_id:'report',...expected});
 assert.equal(values[1].selected_annotation_id,'a');
 h.click(20,50,true);assert.deepEqual(h.chatSelection.values(),[molecule]);
});


test('same-spectrum evidence return preserves current framing and restores atoms, filter, source tab, scroll and context', async () => {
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
  assert.deepEqual(h.state.windows.get('one'),{x:[19,21]});
  assert.deepEqual(h.chatSelection.values(),[context]);
  assert.equal(restoredTab,1);assert.equal(viewport.scrollTop,37);
  assert.equal(h.canReturnFromObservation(),false);
});

test('Alt-drag adds independent region blocks without disturbing the selected evidence or zoom', async()=>{
 const h=await harness();h.click(20);const window=structuredClone(h.window);
 h.down(30,20,false,true);h.move(45,70);h.up(45,70); // Alt released before mouse-up.
 h.down(65,30,false,true);h.move(80,60);h.up(80,60);
 await h.flush();
 assert.equal(h.state.selected,'a');assert.deepEqual(h.window,window);
 const blocks=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
 assert.equal(blocks.length,3);assert.equal(blocks[0].selected_annotation_id,'a');
 assert.deepEqual(blocks.slice(1).map(b=>b.selected_anchor.coordinates),[{x:[30,45]},{x:[65,80]}]);
 for(const block of blocks.slice(1)) {
  assert.equal(block.selected_annotation_id,undefined);assert.equal(block.molecular_targets,undefined);
  assert.equal(block.report_id,'report');assert.equal(block.revision,'r');assert.equal(block.view_id,'one');
  assert.equal(block.dataset.id,'trace');
 }
});
test('region button uses the same gesture; tiny clicks, cancellations and degenerate 2D boxes add nothing',async()=>{
 const h=await harness({regionMode:true});
 h.down(30,30);h.up(32,32);assert.equal(h.chatSelection.values().length,0);
 h.down(30,30);h.move(80,70);h.canvas.onpointercancel();h.up(80,70);assert.equal(h.chatSelection.values().length,0);
 h.isGrid=()=>true;h.state.loaded[0].kind='grid';
 h.down(30,30);h.up(80,31);assert.equal(h.chatSelection.values().length,0);
 h.down(80,70);h.up(30,20);
 assert.deepEqual(h.chatSelection.values()[0].selected_anchor.coordinates,{x:[30,80],y:[20,70]});
});
test('a comparison drag is one block, and hidden region markers have no hit targets',async()=>{
 const h=await harness({regionMode:true});
 h.state.loaded.push({...h.state.loaded[0],id:'second'});
 h.state.session.datasets.push({id:'second',axes:{},source_ids:['source-2']});
 h.down(30,30);h.up(60,70);await h.flush();
 const block=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.equal(h.contexts.at(-1).content.length,1);assert.equal(block.selected_anchor.kind,'regions');
 assert.equal(block.datasets.length,2);assert.deepEqual(block.datasets[1].source_ids,['source-2']);
 // Single trace makes the deterministic marker helper directly addressable.
 h.state.loaded.pop();h.chatSelection.replace([]);
 h.down(30,30);h.up(60,70);h.down(70,30);h.up(90,70);
 h.click(30,50);assert.equal(h.chatSelection.values().length,2);
 assert.deepEqual(h.chatSelection.values()[0].selected_anchor.coordinates.x,[30,60]);
});
test('Escape cancels a region gesture and leaves completed selections intact',async()=>{
 const h=await harness({regionMode:true});h.down(30,30);h.up(60,70);
 const listeners={};
 h.window={addEventListener:(name,fn)=>{listeners[name]=fn;}};
 h.document={activeElement:{tagName:'CANVAS'}};
 h.setRegionMode=on=>{h.state.regionMode=on;};
 const start=source.indexOf('window.addEventListener("keydown"');
 runInNewContext(source.slice(start,source.indexOf('function pointer(e)',start)),h);
 h.down(70,30);h.move(90,70);listeners.keydown({key:'Escape'});h.up(90,70);
 assert.equal(h.state.regionMode,false);assert.equal(h.chatSelection.values().length,1);
 h.down(70,30,false,true);listeners.blur();h.up(90,70);
 assert.equal(h.chatSelection.values().length,1);assert.equal(h.state.alt,false);
});

for (const kind of ['line','contour','image']) for (const visible of [true,false]) {
 test(`opening ${kind} evidence (overlays ${visible}) shows the full view and preserves the return destination`, async()=>{
  const h=await harness();
  h.state.visible=visible;
  const origin={id:'components',kind:'molecules',title:'Components'};
  const destination={id:'evidence',kind,title:'Evidence',...(kind==='image'?{asset_id:'photo'}:{series:[{dataset_id:'trace'}]})};
  h.state.session.views=[origin,destination];h.state.view=origin;
  if(kind==='image') {h.state.image={};h.state.session.assets=[{id:'photo',width:800,height:400}];h.annotations[0].anchor={asset_id:'photo',kind:'point',coordinates:{x:[0.4],y:[0.5]}};}
  const full=kind==='image'?{x:[0,1],y:[0,1]}:{x:[0,100],y:[0,100]};h.fullWindow=()=>structuredClone(full);
  h.molecules.targets=[{molecule_id:'m',atom_ids:['a']}];
  h.molecules.filter={scope:'molecule'};
  h.state.windows.set('evidence',{x:[39,41],y:[49,51]});
  await h.showEvidence(h.annotations[0]);
  assert.equal(h.state.visible,visible);
  assert.equal(h.state.view,destination);assert.equal(h.state.selected,'a');
  assert.deepEqual(h.state.windows.get('evidence'),full);
  assert.equal(h.focused,undefined);assert.equal(h.canReturnFromObservation(),true);
  await h.returnFromObservation();
  assert.equal(h.state.view,origin);assert.equal(h.state.selected,null);
  assert.deepEqual(h.molecules.targets,[{molecule_id:'m',atom_ids:['a']}]);
  assert.deepEqual(h.molecules.filter,{scope:'molecule'});
 });
}
for (const kind of ['line','contour','image']) for (const visible of [true,false]) {
 test(`same-view ${kind} evidence (overlays ${visible}) preserves zoom and Return restores the atom selection`,async()=>{
  const h=await harness();h.state.view=h.state.session.views[0];
  h.state.visible=visible;
  Object.assign(h.state.view,{kind,...(kind==='image'?{asset_id:'photo'}:{series:[{dataset_id:'trace'}]})});
  if(kind==='image') {h.state.image={};h.state.session.assets=[{id:'photo',width:800,height:400}];h.annotations[0].anchor={asset_id:'photo',kind:'point',coordinates:{x:[0.4],y:[0.5]}};}
  const previous=kind==='image'?{x:[0.2,0.6],y:[0.3,0.7]}:{x:[10,30],y:[5,50]};
  h.state.windows.set('one',previous);
  h.molecules.targets=[{molecule_id:'m',atom_ids:['a']}];
  await h.showEvidence(h.annotations[0]);
  assert.equal(h.state.visible,visible);
  assert.equal(h.state.windows.get('one'),previous);
  assert.equal(h.state.selected,'a');assert.equal(h.focused,undefined);
  await h.returnFromObservation();
  assert.deepEqual(h.state.windows.get('one'),previous);
  assert.equal(h.state.selected,null);
  assert.deepEqual(h.molecules.targets,[{molecule_id:'m',atom_ids:['a']}]);
 });
}

for (const kind of ['line','contour','image']) for (const visible of [true,false]) {
 test(`off-screen ${kind} evidence stays revealed when returning to the evidence list`,async()=>{
  const h=await harness();h.state.view=h.state.session.views[0];
  Object.assign(h.state.view,{kind,...(kind==='image'?{asset_id:'photo'}:{series:[{dataset_id:'trace'}]})});
  h.navigationAxes=()=>kind==='line'?['x']:['x','y'];
  const previous={x:[10,30],y:[5,50]};h.state.windows.set('one',previous);
  h.annotations[0].anchor={kind:'point',coordinates:{x:[60],y:[80]},...(kind==='image'?{asset_id:'photo'}:{dataset_id:'trace'})};
  if(kind==='image'){h.state.image={};h.state.session.assets=[{id:'photo',width:800,height:400}];}
  await h.showEvidence(h.annotations[0]);
  const next=h.state.windows.get('one');
  assert.equal(next.x[1]-next.x[0],20);assert.ok(next.x[0]<60 && next.x[1]>60);
  if(kind==='line')assert.deepEqual(next.y,previous.y);
  else {assert.equal(next.y[1]-next.y[0],45);assert.ok(next.y[0]<80 && next.y[1]>80);}
  assert.equal(h.state.selected,'a');assert.equal(h.focused,undefined);
  await h.returnFromObservation();assert.equal(h.state.windows.get('one'),next);
 });
}

test('evidence reveal uses logarithmic and stacked display coordinates',async()=>{
 const h=await harness();h.state.view=h.state.session.views[0];
 Object.assign(h.state.view,{kind:'line',navigation:'xy',series:[{dataset_id:'trace'}]});
 h.cfg=axis=>({scale:axis==='x'?'log':'linear'});h.forward=transformValue;
 h.displays.set('trace',{y_scale:2,y_offset:10});
 const previous={x:[0,1],y:[0,10]};h.state.windows.set('one',previous);
 h.annotations[0].anchor={dataset_id:'trace',kind:'point',coordinates:{x:[100],y:[20]}};
 await h.showEvidence(h.annotations[0]);
 const next=h.state.windows.get('one');
 assert.ok(next.x[0]<2 && next.x[1]>2);assert.equal(next.x[1]-next.x[0],1);
 assert.ok(next.y[0]<50 && next.y[1]>50);assert.equal(next.y[1]-next.y[0],10);
});

// Run real view switching and clearing as well as evidence selection. The
// renderer only projects annotation targets here; it must not become the source
// of the persistent molecular selection.
function installViewSwitching(h) {
 Object.assign(h,{clearUpdateNotice,dataLoader:{cancel(){},async load(){return [{id:'trace'}];}},seriesProjections:new Map(),
  document:{body:{classList:{toggle(){}}}},isMolecularView:v=>v.kind==='molecules'||v.kind==='scheme',
  controls(){},renderTabs(){},measureIntegrals:()=>new Map(),reset(){},
  renderInspector(){
   if(h.state.selected) h.molecules.selectTargets(h.annotations.find(a=>a.id===h.state.selected)?.targets || []);
   h.inspected=h.state.selected;
  }});
 h.state.integrals=new Map();
 h.molecules.linkedSelection=false;
 Object.defineProperties(h.molecules,{
  navigationState:{get(){return structuredClone({targets:this.targets,filter:this.filter,linkedSelection:this.linkedSelection});}},
  evidenceTargets:{get(){return this.linkedSelection?[]:this.targets;}}
 });
 h.molecules.selectTargets=function(targets,{linked=true}={}){this.targets=targets;this.linkedSelection=linked;};
 h.molecules.restoreNavigation=function(value){this.targets=value.targets;this.filter=value.filter;this.linkedSelection=value.linkedSelection;};
 const select=source.slice(source.indexOf('async function select('),source.indexOf('function records('));
 const clear=source.slice(source.indexOf('function clearSelection('),source.indexOf('function renderInspector('));
 runInNewContext(select+'\n'+clear,h);
}

for (const target of [{molecule_id:'m',atom_ids:['original']},{molecule_id:'m',atom_ids:['first','second']},{molecule_id:'m'}]) {
 test(`evidence inspection retains ${target.atom_ids?.length || 'whole-molecule'} selection across spectrum switches`,async()=>{
  const h=await harness();installViewSwitching(h);
  h.state.session.views=[{id:'one',kind:'line',series:[{dataset_id:'trace'}]},{id:'two',kind:'line',series:[{dataset_id:'trace'}]},{id:'three',kind:'contour',series:[{dataset_id:'trace'}]}];
  h.state.view=h.state.session.views[0];
  h.molecules.selectTargets([target],{linked:false});
  const context={view_id:'one',selected_anchor:{kind:'molecule',...target},molecular_targets:[target]};
  h.chatSelection.replace([context]);
  h.state.windows.set('two',{x:[30,40],y:[0,100]});
  await h.showEvidence(h.annotations[0]);
  assert.equal(h.state.selected,'a');
  assert.deepEqual(h.molecules.targets,h.annotations[0].targets);
  await h.select('two');
  assert.equal(h.state.view.id,'two');assert.equal(h.state.selected,null);
  assert.deepEqual(h.molecules.targets,[target]);assert.equal(h.molecules.linkedSelection,false);
  assert.deepEqual(h.chatSelection.values(),[context]);
  assert.deepEqual(h.state.windows.get('two'),{x:[30,40],y:[0,100]});
  assert.equal(h.observationHistory.length,0);
  await h.select('three');assert.deepEqual(h.molecules.targets,[target]);
 });
}

test('direct annotation inspection without a prior atom selection does not persist linked atoms',async()=>{
 const h=await harness();installViewSwitching(h);
 h.state.session.views=[{id:'one',kind:'line',series:[{dataset_id:'trace'}]},{id:'two',kind:'line',series:[{dataset_id:'trace'}]}];
 h.state.view=h.state.session.views[0];
 h.selectObservation(h.annotations[0]);h.renderInspector();
 await h.select('two');assert.equal(h.molecules.targets.length,0);
});

test('view switches ignore molecular history from a replaced report',async()=>{
 const h=await harness();installViewSwitching(h);
 h.molecules.selectTargets([{molecule_id:'m',atom_ids:['original']}],{linked:false});
 h.selectObservation(h.annotations[0]);h.renderInspector();
 h.state.session={...h.state.session};
 await h.select('two');assert.equal(h.molecules.targets.length,0);
});

test('opening evidence from Components retains the original atoms on the next spectrum tab',async()=>{
 const h=await harness();installViewSwitching(h);
 h.state.session.views=[{id:'components',kind:'molecules'},{id:'one',kind:'line',series:[{dataset_id:'trace'}]},{id:'two',kind:'contour',series:[{dataset_id:'trace'}]}];
 h.state.view=h.state.session.views[0];
 const targets=[{molecule_id:'m',atom_ids:['original']}];
 h.molecules.selectTargets(targets,{linked:false});
 await h.showEvidence(h.annotations[0]);
 assert.equal(h.state.view.id,'one');assert.equal(h.state.selected,'a');
 await h.select('two');
 assert.deepEqual(h.molecules.targets,targets);
 assert.equal(h.state.selected,null);assert.equal(h.observationHistory.length,0);
});

for (const supersede of [false, true]) {
 test(`cross-view evidence highlights its atoms while loading${supersede ? ' and preserves selection when superseded' : ' and on completion'}`, async()=>{
  const h=await harness();installViewSwitching(h);
  h.state.session.views=[{id:'components',kind:'molecules'},{id:'one',kind:'contour',series:[{dataset_id:'trace'}]},{id:'two',kind:'line',series:[{dataset_id:'trace'}]}];
  h.state.view=h.state.session.views[0];
  const original=[{molecule_id:'m'}];
  h.molecules.selectTargets(original,{linked:false});
  let resolveLoad;
  h.dataLoader.load=()=>new Promise(resolve=>{resolveLoad=resolve;});
  const pending=h.showEvidence(h.annotations[0]);
  const finishFirst=resolveLoad;
  assert.equal(h.state.view.id,'one');
  assert.equal(h.state.selected,'a');
  assert.deepEqual(h.molecules.targets,h.annotations[0].targets);
  assert.equal(h.molecules.linkedSelection,true);
  assert.equal(h.canReturnFromObservation(),true);
  assert.deepEqual(h.observationHistory[0].molecular.targets,original);
  if(supersede) {
   h.dataLoader.load=async()=>[{id:'trace'}];
   await h.select('two');
   assert.deepEqual(h.molecules.targets,original);
  }
  finishFirst([{id:'trace'}]);
  await pending;
  if(supersede) {
   assert.equal(h.state.view.id,'two');assert.equal(h.state.selected,null);
   assert.deepEqual(h.molecules.targets,original);
  } else {
   assert.equal(h.state.selected,'a');
   assert.deepEqual(h.molecules.targets,h.annotations[0].targets);
   await h.returnFromObservation();
   assert.equal(h.state.view.id,'components');
   assert.deepEqual(h.molecules.targets,original);
  }
 });
}

// Exercise the inspector routing independently of canvas visibility.
test('hidden plot overlays do not suppress selected details or molecular evidence',()=>{
 const node=()=>({children:[],style:{setProperty(){}},append(...children){this.children.push(...children);},replaceChildren(){this.children=[];}});
 const content=node(),selected={id:'a',title:'Peak',summary:'Measurement',targets:[{molecule_id:'m'}],anchor:{dataset_id:'trace'}};
 let evidence=0,summary=0;
 const h={document:{},state:{visible:false,selected:null,session:{},view:{kind:'line',title:'Spectrum'}},
 molecules:{targets:[{molecule_id:'m'}],resetEvidencePreview(){},update(){},selectTargets(){},renderEvidence(){evidence++;}},
 inspector:{content,setScrollable(){}},records:()=>[selected],isTable:()=>false,isMolecularView:v=>['molecules','scheme'].includes(v.kind),ready:()=>true,
 el:node,annotationAppearance:()=>({color:'teal'}),bindObservationReturn(){},canReturnFromObservation:()=>false,
 observationText:node,anchorText:()=>'',showAnnotations(){},evidenceSummary:()=>{summary++;return node();}};
 const render=runInNewContext(source.slice(source.indexOf('function setViewNoteOpen('),source.indexOf('function viewAnchor('))+';renderInspector',h);
 render();assert.equal(evidence,1);assert.equal(summary,0);
 h.state.selected='a';render();assert.equal(content.children.length,1);assert.equal(summary,0);
 h.state.selected=null;h.molecules.targets=[];render();assert.equal(summary,1);
 for (const kind of ['molecules','scheme']) {h.state.view.kind=kind;render();}
 assert.equal(evidence,3);assert.equal(summary,1);
});

 test('omitted observation markers cannot be clicked or double-clicked; selected evidence is temporarily available',async()=>{
  const h=await harness(); h.state.view.observation_ids=['a'];
  h.click(60);assert.equal(h.state.selected,null);assert.deepEqual(h.ids(),[]);
  h.doubleClick(60);assert.equal(h.focused,undefined);assert.equal(h.state.selected,null);
  h.click(20);assert.equal(h.state.selected,'a');
  h.state.selected='b';assert.deepEqual(h.displayedRecords().map(a=>a.id),['a','b']);
  h.clearSelection();assert.deepEqual(h.displayedRecords().map(a=>a.id),['a']);
  assert.deepEqual(h.state.view.observation_ids,['a']);
 });

test('only successfully loaded current views update viewing context, without blocking navigation',async()=>{
 const h=await harness();installViewSwitching(h);
 h.state.session.views=[{id:'one',title:'¹H',kind:'line'},{id:'two',title:'¹³C',kind:'line'},{id:'m',title:'Components',kind:'molecules',context:'Supported products, with unresolved stereochemistry.'},{id:'s',title:'Reaction',kind:'scheme'},{id:'i',title:'IR image',kind:'image'}];
 const views=[];
 h.transport.viewContext=value=>{views.push(structuredClone(value));return new Promise(()=>{});};
 await h.select('one');assert.equal(views.at(-1).view_id,'one');
 let finish;
 h.dataLoader.load=()=>new Promise(resolve=>{finish=resolve;});
 const pending=h.select('two');
 await h.select('m');finish([{id:'trace'}]);await pending;
 assert.equal(views.at(-1).view_id,'m');assert.equal(views.length,2);
 assert.equal(views.at(-1).context,'Supported products, with unresolved stereochemistry.');assert.equal(views.at(-1).revision,'r');
 await h.select('s');assert.equal(views.at(-1).view_id,'s');
 h.Image=class {async decode(){}};
 await h.select('i');assert.equal(views.at(-1).view_id,'i');
 h.state.session.views.push({id:'t',kind:'table',title:'Measured results',dataset_id:'table',context:'Original readings'});
 h.state.session.datasets.push({id:'table',kind:'table',columns:[]});
 h.isTable=()=>h.state.view?.kind==='table';
 let tableRows;
 h.tableView.show=d=>{tableRows=d.data.rows;};
 h.transport.table=async(_id,_revision,offset)=>offset?{rows:[{id:'second'}],next_offset:null}:{rows:[{id:'first'}],next_offset:1};
 await h.select('t');assert.equal(views.at(-1).view_id,'t');assert.equal(views.at(-1).context,'Original readings');
 assert.deepEqual(Array.from(tableRows,r=>r.id),['first','second']);
 h.dataLoader.load=async()=>{throw Error('bad data');};
 await assert.rejects(h.select('two'),/bad data/);
 assert.equal(views.at(-1).view_id,'t');
});
