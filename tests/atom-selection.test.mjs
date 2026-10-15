import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {selectMolecularAtom, molecularEvidenceTargets} from '../plugins/specdeck-dev/web/molecules.mjs';
import {createChatSelection} from '../plugins/specdeck-dev/web/chat-selection.mjs';
import {createNativeTransport} from '../plugins/specdeck-dev/web/native-transport.mjs';
import {createConformerDrawing} from '../plugins/specdeck-dev/web/conformer.mjs';
const source=await fs.readFile(new URL('../plugins/specdeck-dev/web/molecules.mjs',import.meta.url),'utf8');
const app=await fs.readFile(new URL('../plugins/specdeck-dev/web/app.mjs',import.meta.url),'utf8');
const pick=source.slice(source.indexOf('  function pick(id, atom,'),source.indexOf('  return {\n    update(next'));
const handlers=source.slice(source.indexOf('      hit.onclick ='),source.indexOf('      layer.append(hit)'));
const publisher=app.slice(app.indexOf('function shareContext('),app.indexOf('function contextRegions('));
const callback=app.slice(app.indexOf('  onSelect: (targets) => {')+12,app.indexOf('  commentActions,')).trim().replace(/,$/,'');
async function harness({comment=false}={}) {
 const contexts=[],chatSelection=createChatSelection();
 const transport=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async value=>contexts.push(value)});
 await transport.activate('report');
 const h={selectMolecularAtom,molecularEvidenceTargets,chatSelection,transport,contexts,structuredClone,
 state:{comment,selected:null,pending:null,editing:null,view:{id:'v',label:'View'},session:{revision:'r',title:'Report',comments:[],datasets:[],molecules:{m:{label:'M',atoms:[{id:'a1',element:'C'},{id:'a2',element:'C'},{id:'a3',element:'H',bonded_to:['a1']}]},n:{label:'N',atoms:[]}}}},
 highlight(){},renderInspector(){},draw(){},composer(){},records:()=>[],viewTitle:v=>v.label,anchorText:()=>'',clearSelection(){},
 };
 h.molecules={get targets(){return h.getTargets();}};
 const api=runInNewContext(`let targets=[],evidenceAtoms=null,linkedSelection=false,current;
 const session=state.session;
 function selectedTargets(){return evidenceAtoms ? molecularEvidenceTargets(session,targets,evidenceAtoms) : targets;}
 const onSelect=${callback};
 ${publisher}\n${pick}
 ({getTargets:()=>selectedTargets(),filter:ids=>{evidenceAtoms=ids;},hit:(id,atom)=>{const hit={};${handlers};return hit;}})`,h);
 Object.assign(h,api);
 h.click=(m,a,shift=false)=>h.hit(m,{id:a}).onclick({shiftKey:shift});
 h.flush=()=>new Promise(resolve=>setImmediate(resolve));
 return h;
}

test('2D Shift-click toggles atoms across molecules and replaces native context with the complete selection',async()=>{
 const h=await harness();
 h.click('m','a1');h.click('m','a2',true);h.click('n','a1',true);
 await h.flush();
 const values=h.contexts.at(-1).content.map(b=>JSON.parse(b.text.split('\n')[1]));
 assert.equal(values.length,1);
 assert.deepEqual(values[0].molecular_targets,[{molecule_id:'m',atom_ids:['a1','a2']},{molecule_id:'n',atom_ids:['a1']}]);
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
 await h.flush();assert.equal(h.contexts.at(-1).content.length,1);
 h.click('m','a1',true);h.click('m','a2',true);h.click('n','a1',true);
 await h.flush();assert.equal(h.contexts.at(-1).content.length,0);
});

test('3D forwards Shift on clicks and keyboard activation, while rotation and cancellation never select',()=>{
 const picks=[];
 const make=()=>({children:[],dataset:{},setAttribute(k,v){this[k]=v;},append(...xs){this.children.push(...xs);},replaceChildren(...xs){this.children=xs;},setPointerCapture(){},hasPointerCapture(){return false;}});
 const oldDocument=globalThis.document,oldRAF=globalThis.requestAnimationFrame;
 globalThis.document={createElementNS:make};globalThis.requestAnimationFrame=()=>1;
 try {
  const molecule={id:'m',label:'M',atoms:[{id:'a1',element:'C'}],bonds:[],geometry:{coordinates:{a1:[0,0,0]}}};
  const svg=createConformerDrawing(molecule,{onPick:(id,shift)=>picks.push([id,shift])}).element;
  const event=(x,shift=true)=>({button:0,pointerId:1,clientX:x,clientY:0,shiftKey:shift,target:{dataset:{atomId:'a1'}},stopPropagation(){}});
  svg.onpointerdown(event(0));svg.onpointerup(event(0,false));assert.deepEqual(picks,[['a1',true]]);
  svg.onpointerdown(event(0));svg.onpointermove(event(10));svg.onpointermove(event(0));svg.onpointerup(event(0));assert.equal(picks.length,1);
  svg.onpointerdown(event(0));svg.onpointercancel();svg.onpointerup(event(0));assert.equal(picks.length,1);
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
 assert.deepEqual(h.chatSelection.values()[0].selected_anchor,structuredClone(h.state.pending));
 // The comment save handler removes its temporary anchor before adding the record.
 h.chatSelection.remove({selected_anchor:h.state.pending});
 h.chatSelection.select({selected_annotation_id:'saved',selected_anchor:h.state.pending},{collect:true});
 assert.equal(h.chatSelection.values().length,1);
 assert.equal(h.chatSelection.values()[0].selected_annotation_id,'saved');
});
