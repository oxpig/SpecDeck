import {selectionEvidence, selectionMolecule} from '../plugins/specdeck-dev/web/selection-evidence.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {selectMolecularAtom, molecularEvidenceTargets} from '../plugins/specdeck-dev/web/molecules.mjs';
import {annotationsForView} from '../plugins/specdeck-dev/web/view-group-model.mjs';
import {createChatSelection, selectionKey} from '../plugins/specdeck-dev/web/chat-selection.mjs';
import {createNativeTransport} from '../plugins/specdeck-dev/web/native-transport.mjs';
import {createMoleculeStage} from '../plugins/specdeck-dev/web/molecule-stage.mjs';
import {createConformerDrawing} from '../plugins/specdeck-dev/web/conformer.mjs';
const source=await fs.readFile(new URL('../plugins/specdeck-dev/web/molecules.mjs',import.meta.url),'utf8');
const app=await fs.readFile(new URL('../plugins/specdeck-dev/web/app.mjs',import.meta.url),'utf8');
const pick=source.slice(source.indexOf('  function showMoleculeEvidence()'),source.indexOf('  return {\n    update(next'));
const selectionFunctions=source.slice(source.indexOf('  function evidenceTargets()'),source.indexOf('  function renderEvidence(details)'));
const navigation=source.slice(source.indexOf('    get navigationState()'),source.indexOf('    resetEvidencePreview()'));
const handlers=source.slice(source.indexOf('      hit.onclick ='),source.indexOf('      layer.append(hit)'));
const publisher=app.slice(app.indexOf('function shareContext('),app.indexOf('function contextRegions('));
const callback=app.slice(app.indexOf('  onSelect: (targets, additive = false) => {')+12,app.indexOf('  onEvidence:')).trim().replace(/,$/,'');
async function harness() {
 const contexts=[],chatSelection=createChatSelection();
 const roots=[{},{}];
 for(const root of roots) root.addEventListener=(type,fn)=>{root[type]=fn;};
 const transport=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async value=>contexts.push(value)},{selectionChanged:values=>h.setChatSelection(values)});
 await transport.activate('report');
 const h={selectionEvidence,selectionMolecule,observationHistory:[],compact:roots[0],overview:roots[1],roots,annotationsForView,selectMolecularAtom,molecularEvidenceTargets,chatSelection,selectionKey,transport,contexts,structuredClone,
 state:{selected:null,view:{id:'v',label:'View'},session:{revision:'r',title:'Report',datasets:[],molecules:{m:{label:'M',atoms:[{id:'a1',element:'C'},{id:'a2',element:'C'},{id:'a3',element:'H',bonded_to:['a1']}]},n:{label:'N',atoms:[]}}}},
 highlight(){},renderInspector(){},draw(){},records:()=>[],viewTitle:v=>v.label,anchorText:()=>'',clearSelection(){h.selectTargets([]);},
 };
 h.molecules={get targets(){return h.getTargets();},selectTargets:(...args)=>h.selectTargets(...args)};
 const api=runInNewContext(`let targets=[],evidenceAtoms=null,evidenceMoleculeId=null,linkedSelection=false,wholeEvidence=false,allEvidenceMolecule=null,current;
 const view=state.view; function render(){};
 const collectionMode=()=>!!state.regionMode;
 const session=state.session;
 ${selectionFunctions}
 const onSelect=${callback};
 function contextTargets(){return chatSelection.values().filter(v=>!v.selected_annotation_id && v.selected_anchor?.kind==='molecule').flatMap(v=>v.molecular_targets || []); }
 ${publisher}\n${pick}
 ({${navigation}selectTargets(next,{linked=true}={}){targets=next;linkedSelection=linked;},getTargets:()=>selectedTargets(),showMoleculeEvidence,showAllEvidence,pick,clearEvidenceFilter,filter:ids=>{evidenceAtoms=ids;evidenceMoleculeId="m";onSelect(selectedTargets());},hit:(id,atom)=>{const hit={};${handlers};return hit;}})`,h);
 Object.defineProperties(h,Object.getOwnPropertyDescriptors(api));
 h.click=(m,a,shift=false)=>h.hit(m,{id:a}).onclick({shiftKey:shift});
 h.doubleClick=(m,a,shift=false)=>{h.click(m,a,shift);h.click(m,a,shift);h.hit(m,{id:a}).ondblclick({shiftKey:shift,preventDefault(){}});};
 h.setChatSelection=runInNewContext(app.slice(app.indexOf('export function setChatSelection('),app.indexOf('export async function reloadReport(')).replace('export function','function')+';setChatSelection',h);
 h.blank=(root=0,{shift=false,interactive=false}={})=>roots[root].click({shiftKey:shift,target:{closest:()=>interactive ? {} : null}});
 h.flush=()=>new Promise(resolve=>setImmediate(resolve));
 return h;
}

test('2D Shift-click toggles atoms across molecules and replaces native context with the complete selection',async()=>{
 const h=await harness();
 h.click('m','a1');h.click('m','a2',true);h.click('n','a1',true);
 await h.flush();
 const values=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
 assert.equal(values.length,2);
 assert.deepEqual(values.map(value=>value.molecule.id),['m','n']);
 assert.deepEqual(values[0].molecule.selected_atoms,[{id:'a1',element:'C'},{id:'a2',element:'C'}]);
 assert.deepEqual(values.map(value=>value.selected_anchor),[{kind:'molecule',molecule_id:'m',atom_ids:['a1','a2']},{kind:'molecule',molecule_id:'n',atom_ids:['a1']}]);
 h.click('m','a1',true);assert.deepEqual(h.getTargets()[0].atom_ids,['a2']);
 h.click('n','a1');assert.deepEqual(h.getTargets(),[{molecule_id:'n',atom_ids:['a1']}]);
 h.click('n','a1',true);await h.flush();assert.equal(h.contexts.at(-1).content.length,0);
});

test('Shift keyboard selection works and a filtered proton selection retains its exact IDs',async()=>{
 const h=await harness();h.click('m','a1');h.filter(['a3']);
 let prevented=false;
 h.hit('m',{id:'a2'}).onkeydown({key:'Enter',shiftKey:true,preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a3','a2']}]);
 h.hit('m',{id:'a3'}).onkeydown({key:' ',shiftKey:true,preventDefault(){}});
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a2']}]);
});

test('3D forwards Shift on clicks and keyboard activation, while rotation and cancellation never select',()=>{
 const picks=[],whole=[];
 const make=()=>({children:[],dataset:{},setAttribute(k,v){this[k]=v;},append(...xs){this.children.push(...xs);},replaceChildren(...xs){this.children=xs;},setPointerCapture(){},hasPointerCapture(){return false;}});
 const oldDocument=globalThis.document,oldRAF=globalThis.requestAnimationFrame;
 globalThis.document={createElementNS:make};globalThis.requestAnimationFrame=()=>1;
 try {
  const molecule={id:'m',label:'M',atoms:[{id:'a1',element:'C'}],bonds:[],geometry:{coordinates:{a1:[0,0,0]}}};
  const svg=createConformerDrawing(molecule,{onPick:(id,shift)=>picks.push([id,shift]),onSelectMolecule:shift=>whole.push(shift)}).element;
  const event=(x,shift=true)=>({button:0,pointerId:1,clientX:x,clientY:0,shiftKey:shift,target:{dataset:{atomId:'a1'}},stopPropagation(){}});
  svg.onpointerdown(event(0));svg.onpointerup(event(0,false));assert.deepEqual(picks,[['a1',true]]);
  svg.ondblclick({shiftKey:true,preventDefault(){}});assert.deepEqual(whole,[true]);
  svg.onpointerdown(event(0));svg.onpointermove(event(10));svg.onpointermove(event(0));svg.onpointerup(event(0));assert.equal(picks.length,1);
  svg.onpointerdown(event(0));svg.onpointercancel();svg.onpointerup(event(0));assert.equal(picks.length,1);
  svg.ondblclick({shiftKey:false,preventDefault(){}});assert.equal(whole.length,1);
  const blank=event(0);blank.target.dataset={};
  svg.onpointerdown(blank);svg.onpointerup(blank);
  svg.ondblclick({shiftKey:false,preventDefault(){}});assert.equal(whole.length,1);
  const hit=svg.children.flatMap(g=>g.children).find(n=>n.class==='atom-target');
  hit.onkeydown({key:'Enter',shiftKey:true,preventDefault(){}});assert.deepEqual(picks.at(-1),['a1',true]);
 } finally {globalThis.document=oldDocument;globalThis.requestAnimationFrame=oldRAF;}
});

test('blank clicks clear atom selection and context in overview and compact views; Shift and controls preserve it',async()=>{
 const h=await harness();
 for(const root of [0,1]) {
  h.click('m','a1');h.click('n','a1',true);
  h.blank(root,{shift:true});assert.equal(h.getTargets().length,2);
  h.blank(root,{interactive:true});assert.equal(h.getTargets().length,2);
  h.blank(root);await h.flush();
  assert.equal(h.getTargets().length,0);assert.equal(h.contexts.at(-1).content.length,0);
 }
});

test('removing one molecule context preserves the other exact selection and subsequent Shift additions',async()=>{
 const h=await harness();h.click('m','a1');h.click('n','a1',true);await h.flush();
 const blocks=h.contexts.at(-1).content;
 h.transport.hostContext({'openai/modelContext':{content:[blocks[1]]}});
 assert.deepEqual(h.getTargets(),[{molecule_id:'n',atom_ids:['a1']}]);
 h.click('m','a2',true);await h.flush();
 assert.deepEqual(structuredClone(h.chatSelection.values().map(value=>value.molecular_targets)),[[{molecule_id:'n',atom_ids:['a1']}],[{molecule_id:'m',atom_ids:['a2']}]]);
 assert.equal(blocks.length,2);
});


test('collection panning suppresses click-away even when the pointer returns to its start',async()=>{
 const h=await harness();h.click('m','a1');
 const oldDocument=globalThis.document,oldResizeObserver=globalThis.ResizeObserver;
 const listeners={};
 const stage={clientWidth:500,clientHeight:500,setAttribute(){},append(){},addEventListener(type,fn){listeners[type]=fn;},setPointerCapture(){},hasPointerCapture(){return false;}};
 const scene={classList:{add(){}},style:{setProperty(){}}};
 globalThis.document={createElement:()=>stage};
 globalThis.ResizeObserver=class {constructor(fn){this.fn=fn;}observe(){this.fn();}disconnect(){}};
 try {
  createMoleculeStage({append(){}},scene,()=>({width:360,height:250}));
  const event=x=>({button:0,pointerId:1,clientX:x,clientY:0,target:{closest:()=>null}});
  const click=()=>{let stopped=false;listeners.click({stopPropagation(){stopped=true;},preventDefault(){}});if(!stopped)h.blank(1);return stopped;};
  listeners.pointerdown(event(0));listeners.pointermove(event(10));listeners.pointermove(event(0));listeners.pointerup(event(0));
  assert.equal(click(),true);assert.equal(h.getTargets().length,1);
  listeners.pointerdown(event(0));listeners.pointerup(event(0));assert.equal(click(),false);
  await h.flush();assert.equal(h.contexts.at(-1).content.length,0);
 } finally {globalThis.document=oldDocument;globalThis.ResizeObserver=oldResizeObserver;}
});


test('Shift-click whole molecules toggles independent contexts and preserves whole targets alongside atoms',async()=>{
 const h=await harness();
 h.pick('m');h.pick('n',undefined,true);await h.flush();
 assert.deepEqual(structuredClone(h.chatSelection.values().map(v=>v.selected_anchor)),[{kind:'molecule',molecule_id:'m'},{kind:'molecule',molecule_id:'n'}]);
 assert.equal(h.contexts.at(-1).content.length,2);
 h.pick('m',undefined,true);assert.deepEqual(h.getTargets(),[{molecule_id:'n'}]);
 h.pick('m','a1',true);assert.deepEqual(h.getTargets(),[{molecule_id:'n'},{molecule_id:'m',atom_ids:['a1']}]);
 h.pick('m',undefined,true);assert.deepEqual(h.getTargets(),[{molecule_id:'n'},{molecule_id:'m'}]);
 h.pick('m','a2',true);assert.deepEqual(h.getTargets(),[{molecule_id:'n'},{molecule_id:'m',atom_ids:['a2']}]);
 h.pick('n');assert.deepEqual(h.getTargets(),[{molecule_id:'n'}]);
});

test('Shift molecular selection preserves diamonds and restores explicit molecular context after linked highlights',async()=>{
 const h=await harness();
 const diamond={revision:'r',selected_annotation_id:'peak',selected_anchor:{kind:'point',dataset_id:'trace',coordinates:{x:[7]}},molecular_targets:[{molecule_id:'m',atom_ids:['a2']}]};
 h.pick('n');
 // A Shift-selected diamond contributes context but its molecular highlight is derived.
 h.chatSelection.select(diamond,{collect:true});h.selectTargets(diamond.molecular_targets);
 h.pick('m',undefined,true);await h.flush();
 assert.equal(h.contexts.at(-1).content.length,3);
 assert.deepEqual(h.chatSelection.values()[0],diamond);
 assert.deepEqual(h.getTargets(),[{molecule_id:'n'},{molecule_id:'m'}]);
 h.pick('n',undefined,true);h.pick('m',undefined,true);await h.flush();
 assert.deepEqual(h.chatSelection.values(),[diamond]);
 assert.equal(h.contexts.at(-1).content.length,1);
 h.pick('m');assert.equal(h.chatSelection.values().length,1);
 assert.equal(h.chatSelection.values()[0].selected_annotation_id,undefined);
});

test('whole-molecule title and scheme captions forward Shift to selection',async()=>{
 const picks=[];
 const title={};
 runInNewContext(source.slice(source.indexOf('    if (!small) title.onclick ='),source.indexOf('    const representation =')), {title,small:false,id:'m',pick:(...args)=>picks.push(args)});
 title.onclick({shiftKey:true});assert.deepEqual(picks,[['m',undefined,true]]);
 const scheme=await fs.readFile(new URL('../plugins/specdeck-dev/web/scheme-view.mjs',import.meta.url),'utf8');
 for (const name of ['body','caption']) {
  const target={},start=scheme.indexOf(name+'.onclick=');
  const handler=scheme.slice(start,scheme.indexOf(';',start));
  runInNewContext(handler,{[name]:target,i:{molecule_id:'n'},pick:(...args)=>picks.push(args)});
  target.onclick({shiftKey:true});assert.deepEqual(picks.at(-1),['n',undefined,true]);
 }
});


test('clicking blank evidence space clears only the site filter and restores context',async()=>{
 const h=await harness();
 let click;
 runInNewContext(app.slice(app.indexOf('$("annotationList").addEventListener("click"'),app.indexOf('const dataLoader =')), {
  $:()=>({addEventListener:(type,handler)=>{click=handler;}}),
  molecules:{clearEvidenceFilter:h.clearEvidenceFilter},
 });
 h.click('m','a1');h.filter(['a3']);
 for(const event of [{shiftKey:true,target:{matches:()=>true}},{shiftKey:false,target:{matches:()=>false}}]) {
  click(event);assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a3']}]);
 }
 click({shiftKey:false,target:{matches:selector=>selector.includes('.inspector-page-viewport')}});
 await h.flush();
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a1']}]);
 const value=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(value.selected_anchor,{kind:'molecule',molecule_id:'m',atom_ids:['a1']});
 const count=h.contexts.length;
 click({shiftKey:false,target:{matches:()=>true}});await h.flush();
 assert.equal(h.contexts.length,count);
});


test('molecule navigation snapshot preserves unfiltered atoms alongside the active proton filter', async()=>{
 const h=await harness();
 h.click('m','a1');h.filter(['a3']);
 const saved=h.navigationState;
 assert.deepEqual(saved.targets,[{molecule_id:'m',atom_ids:['a1']}]);
 assert.deepEqual(saved.evidenceAtoms,['a3']);
 h.click('m','a2');h.restoreNavigation(saved);
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a3']}]);
 h.clearEvidenceFilter();assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a1']}]);
 assert.deepEqual(saved.evidenceAtoms,['a3']);
});


test('dismissing an unrelated region preserves the active molecular filter', async()=>{
 const h=await harness();
 h.click('m','a1');h.filter(['a3']);
 const before=h.navigationState, molecule=h.chatSelection.values()[0];
 h.chatSelection.select({selected_anchor:{kind:'region',dataset_id:'trace',coordinates:{x:[1,2]}}},{collect:true});
 h.setChatSelection([molecule]);
 assert.deepEqual(h.navigationState,before);
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a3']}]);
});

test('double-click selects the whole molecule and publishes whole-molecule context',async()=>{
 const h=await harness();
 h.click('m','a1');h.filter(['a3']);
 h.doubleClick('m','a2');await h.flush();
 assert.deepEqual(structuredClone(h.getTargets()),[{molecule_id:'m'}]);
 const value=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(value.selected_anchor,{kind:'molecule',molecule_id:'m'});
 assert.equal(value.molecular_targets,undefined);assert.equal(value.molecule.id,'m');
 h.click('m','a1');assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a1']}]);
 h.doubleClick('n','a1',true);await h.flush();
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a1']},{molecule_id:'n'}]);
 assert.equal(h.contexts.at(-1).content.length,2);
 h.blank();assert.equal(h.getTargets().length,0);
});


test('molecule-only evidence scope returns with navigation and resets on a new selection',async()=>{
 const h=await harness();h.click('m','a1');
 h.showMoleculeEvidence();await h.flush();
 const saved=h.navigationState;
 assert.equal(saved.wholeEvidence,true);
 assert.deepEqual(structuredClone(h.getTargets()),[{molecule_id:'m'}]);
 assert.deepEqual(saved.targets,[{molecule_id:'m',atom_ids:['a1']}]);
 const context=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(context.selected_anchor,{kind:'molecule',molecule_id:'m'});
 h.click('m','a2');assert.equal(h.navigationState.wholeEvidence,false);
 h.restoreNavigation(saved);h.clearEvidenceFilter();assert.equal(h.navigationState.wholeEvidence,false);
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a1']}]);
 h.restoreNavigation(saved);h.blank();assert.equal(h.navigationState.wholeEvidence,false);
});


test('atom picks keep combined evidence without replacing the selected site with a hydrogen',async()=>{
 const h=await harness();
 h.state.session.annotations=[
  {id:'carbon',targets:[{molecule_id:'m',atom_ids:['a1']}]},
  {id:'proton',targets:[{molecule_id:'m',atom_ids:['a3']}]},
 ];
 h.click('m','a1');assert.equal(h.navigationState.evidenceAtoms,null);
 h.state.session.annotations=h.state.session.annotations.filter(a=>a.id==='proton');
 h.click('m','a1');assert.equal(h.navigationState.evidenceAtoms,null);
 await h.flush();
 const value=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(value.selected_anchor,{kind:'molecule',molecule_id:'m',atom_ids:['a1']});
 h.pick('m');assert.equal(h.navigationState.evidenceAtoms,null);
 assert.deepEqual(structuredClone(h.getTargets()),[{molecule_id:'m'}]);
});


test('All evidence preserves single and multiple atom selections for return and navigation history',async()=>{
 const h=await harness();
 h.click('m','a1');h.click('m','a2',true);
 const original=structuredClone(h.getTargets());
 h.showAllEvidence('m');await h.flush();
 assert.deepEqual(structuredClone(h.getTargets()),[{molecule_id:'m'}]);
 assert.deepEqual(h.navigationState.targets,original);
 const saved=h.navigationState;
 const context=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(context.selected_anchor,{kind:'molecule',molecule_id:'m'});
 h.clearEvidenceFilter();assert.deepEqual(h.getTargets(),original);
 h.restoreNavigation(saved);assert.deepEqual(structuredClone(h.getTargets()),[{molecule_id:'m'}]);
 h.clearEvidenceFilter();assert.deepEqual(h.getTargets(),original);
 h.showAllEvidence('m');h.click('m','a2');
 assert.equal(h.navigationState.allEvidenceMolecule,null);
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a2']}]);
});


test('pencil collects exact atoms and whole molecules alongside spectral context across views',async()=>{
 const h=await harness();h.state.regionMode=true;
 const region={selected_anchor:{kind:'region',dataset_id:'trace',coordinates:{x:[1,2]}}};
 h.chatSelection.select(region);
 h.click('m','a1');h.click('m','a2');
 h.blank();assert.equal(h.chatSelection.values().length,2);
 // A view change clears local molecular highlights, not accumulated context.
 h.selectTargets([]);h.state.view={id:'scheme',kind:'scheme',label:'Scheme'};
 h.pick('n');await h.flush();
 assert.deepEqual(structuredClone(h.chatSelection.values().map(v=>v.selected_anchor)),[
  region.selected_anchor,{kind:'molecule',molecule_id:'m',atom_ids:['a1','a2']},{kind:'molecule',molecule_id:'n'}]);
 h.click('m','a1');assert.deepEqual(h.getTargets()[0],{molecule_id:'m',atom_ids:['a2']});
 h.pick('n');assert.equal(h.chatSelection.values().length,2);
 h.doubleClick('m','a2');await h.flush();
 assert.deepEqual(structuredClone(h.chatSelection.values().map(v=>v.selected_anchor)),[region.selected_anchor,{kind:'molecule',molecule_id:'m'}]);
 h.state.regionMode=false;h.click('n','a1');
 assert.deepEqual(structuredClone(h.chatSelection.values().map(v=>v.selected_anchor)),[{kind:'molecule',molecule_id:'n',atom_ids:['a1']}]);
});

test('real publisher carries molecule summary for whole and atom selections without expanding linked evidence',async()=>{
 const h=await harness();
 h.state.session.molecules.m.details={summary:'Candidate identity supported; stereochemistry unresolved.',private:'Do not send'};
 h.state.session.annotations=Array.from({length:40},(_,i)=>({id:'peak'+i,title:'Peak',targets:[{molecule_id:'m',atom_ids:['a1']}]}));
 h.pick('m');await h.flush();
 let value=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.equal(value.molecule.details.summary,h.state.session.molecules.m.details.summary);
 assert.equal(value.evidence,undefined);assert.equal(value.molecule.details.private,undefined);
 assert.deepEqual(value.selected_anchor,{kind:'molecule',molecule_id:'m'});
 h.click('m','a1');h.click('m','a2',true);await h.flush();
 value=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(value.selected_anchor,{kind:'molecule',molecule_id:'m',atom_ids:['a1','a2']});
 assert.deepEqual(value.molecule.selected_atoms,[{id:'a1',element:'C'},{id:'a2',element:'C'}]);
 assert.equal(value.molecule.details.summary,h.state.session.molecules.m.details.summary);
 assert.equal(value.evidence,undefined);
});
