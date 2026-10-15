import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {selectMolecularAtom, molecularEvidenceTargets} from '../plugins/specdeck-dev/web/molecules.mjs';
import {createChatSelection} from '../plugins/specdeck-dev/web/chat-selection.mjs';
import {createNativeTransport} from '../plugins/specdeck-dev/web/native-transport.mjs';
import {createMoleculeStage} from '../plugins/specdeck-dev/web/molecule-stage.mjs';
import {createConformerDrawing} from '../plugins/specdeck-dev/web/conformer.mjs';
const source=await fs.readFile(new URL('../plugins/specdeck-dev/web/molecules.mjs',import.meta.url),'utf8');
const app=await fs.readFile(new URL('../plugins/specdeck-dev/web/app.mjs',import.meta.url),'utf8');
const pick=source.slice(source.indexOf('  function clear()'),source.indexOf('  return {\n    update(next'));
const navigation=source.slice(source.indexOf('    get navigationState()'),source.indexOf('    setInteraction(options)'));
const handlers=source.slice(source.indexOf('      hit.onclick ='),source.indexOf('      layer.append(hit)'));
const publisher=app.slice(app.indexOf('function shareContext('),app.indexOf('function contextRegions('));
const callback=app.slice(app.indexOf('  onSelect: (targets, additive = false) => {')+12,app.indexOf('  commentActions,')).trim().replace(/,$/,'');
async function harness({comment=false}={}) {
 const contexts=[],chatSelection=createChatSelection();
 const roots=[{},{}];
 for(const root of roots) root.addEventListener=(type,fn)=>{root[type]=fn;};
 const transport=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async value=>contexts.push(value)},{selectionChanged:values=>h.setChatSelection(values)});
 await transport.activate('report');
 const h={observationHistory:[],compact:roots[0],overview:roots[1],roots,selectMolecularAtom,molecularEvidenceTargets,chatSelection,transport,contexts,structuredClone,
 state:{comment,selected:null,pending:null,editing:null,view:{id:'v',label:'View'},session:{revision:'r',title:'Report',comments:[],datasets:[],molecules:{m:{label:'M',atoms:[{id:'a1',element:'C'},{id:'a2',element:'C'},{id:'a3',element:'H',bonded_to:['a1']}]},n:{label:'N',atoms:[]}}}},
 highlight(){},renderInspector(){},draw(){},composer(){},records:()=>[],viewTitle:v=>v.label,anchorText:()=>'',clearSelection(){h.selectTargets([]);},draftSnapshot:()=>null,
 };
 h.molecules={get targets(){return h.getTargets();},selectTargets:(...args)=>h.selectTargets(...args)};
 const api=runInNewContext(`let targets=[],evidenceAtoms=null,evidenceMoleculeId=null,linkedSelection=false,current;
 const view=state.view; function render(){};
 const session=state.session;
 function selectedTargets(){return evidenceAtoms ? molecularEvidenceTargets(session,targets,evidenceAtoms) : targets;}
 const onSelect=${callback};
 function contextTargets(){return chatSelection.values().filter(v=>!v.selected_annotation_id && v.selected_anchor?.kind==='molecule').flatMap(v=>v.molecular_targets || []); }
 ${publisher}\n${pick}
 ({${navigation}selectTargets(next,{linked=true}={}){targets=next;linkedSelection=linked;},getTargets:()=>selectedTargets(),pick,clearEvidenceFilter,filter:ids=>{evidenceAtoms=ids;onSelect(selectedTargets());},hit:(id,atom)=>{const hit={};${handlers};return hit;}})`,h);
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
 assert.deepEqual(values.map(value=>value.molecular_targets),[[{molecule_id:'m',atom_ids:['a1','a2']}],[{molecule_id:'n',atom_ids:['a1']}]]);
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

test('comment mode does not accumulate stale selections or attach only the first molecule',async()=>{
 const h=await harness({comment:true});h.click('m','a1');h.click('m','a2',true);
 assert.deepEqual(h.state.pending.atom_ids,['a1','a2']);
 h.click('n','a1',true);assert.equal(h.state.pending,null);
 await h.flush();assert.equal(h.contexts.at(-1).content.length,2);
 h.click('m','a1',true);h.click('m','a2',true);h.click('n','a1',true);
 await h.flush();assert.equal(h.contexts.at(-1).content.length,0);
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

test('atom context excludes a saved-comment draft anchor while preserving the draft',async()=>{
 const h=await harness({comment:true});
 const anchor={kind:'region',dataset_id:'old-spectrum',coordinates:{x:[1,2]}};
 h.state.editing='saved-comment';h.state.pending=anchor;
 h.click('m','a1');h.click('m','a2',true);
 await h.flush();
 const value=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(value.molecular_targets,[{molecule_id:'m',atom_ids:['a1','a2']}]);
 assert.deepEqual(value.selected_anchor,{kind:'molecule',molecule_id:'m',atom_ids:['a1','a2']});
 assert.equal(value.dataset,undefined);
 assert.strictEqual(h.state.pending,anchor);
 assert.equal(h.state.editing,'saved-comment');
 h.click('m','a1',true);h.click('m','a2',true);
 await h.flush();
 assert.equal(h.contexts.at(-1).content.length,0);
 assert.strictEqual(h.state.pending,anchor);
});

test('saving a molecular comment can replace its temporary context without a duplicate',async()=>{
 const h=await harness({comment:true});
 h.click('m','a1');h.click('m','a2',true);
 await h.flush();
 assert.deepEqual(structuredClone(h.chatSelection.values()[0].selected_anchor),structuredClone(h.state.pending));
 // The comment save handler removes its temporary anchor before adding the record.
 h.chatSelection.remove({selected_anchor:h.state.pending});
 h.chatSelection.select({selected_annotation_id:'saved',selected_anchor:h.state.pending},{collect:true});
 assert.equal(h.chatSelection.values().length,1);
 assert.equal(h.chatSelection.values()[0].selected_annotation_id,'saved');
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
 assert.deepEqual(value.molecular_targets,[{molecule_id:'m',atom_ids:['a1']}]);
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


test('double-click selects the whole molecule and publishes whole-molecule context',async()=>{
 const h=await harness();
 h.click('m','a1');h.filter(['a3']);
 h.doubleClick('m','a2');await h.flush();
 assert.deepEqual(h.getTargets(),[{molecule_id:'m'}]);
 const value=JSON.parse(h.contexts.at(-1).content[0].text.split('\n')[1]);
 assert.deepEqual(value.selected_anchor,{kind:'molecule',molecule_id:'m'});
 assert.deepEqual(value.molecular_targets,[{molecule_id:'m'}]);
 h.click('m','a1');assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a1']}]);
 h.doubleClick('n','a1',true);await h.flush();
 assert.deepEqual(h.getTargets(),[{molecule_id:'m',atom_ids:['a1']},{molecule_id:'n'}]);
 assert.equal(h.contexts.at(-1).content.length,2);
 h.blank();assert.equal(h.getTargets().length,0);
});
