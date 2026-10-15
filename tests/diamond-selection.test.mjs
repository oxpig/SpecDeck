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
  const state = {loaded:[{}], editing:null, comment, visible:true, selected:null, pending:null,
    view:{id:'one',label:'One'},session:{revision:'r',title:'Report',comments:[],datasets:[{id:'trace',axes:{},source_ids:[]}]}};
  const chatSelection = createChatSelection();
  const window = {x:[20,80],y:[20,80]};
  const nodes = new Map();
  const canvas = {focus(){},setPointerCapture(){},getBoundingClientRect:()=>({left:0,top:0})};
  const h = {state,chatSelection,transport,canvas,window,contexts,annotations,inspected:null,
    pointer:e=>({x:e.clientX,y:e.clientY}),structuredClone,normalize,
    rect:()=>({left:0,top:0,width:100,height:100}),fullWindow:()=>({x:[0,100],y:[0,100]}),win:()=>window,
    navigationAxes:()=>['x','y'],cfg:()=>({direction:'ascending',scale:'linear'}),
    focusAnchor:anchor=>{h.focused=anchor;},markerFor:anchor=>({x:anchor.coordinates.x[0],y:50}),
    hitAnnotation,
    hitRecord:p=>annotations.find((_,i)=>Math.hypot(p.x-(20+i*40),p.y-50)<=7),
    clearSelection(){state.selected=null;},setHover(){},draw(){},composer(){},
    renderInspector(){h.inspected=state.selected;},
    multiTrace:()=>false,navigatesY:()=>true,isGrid:()=>false,
    unproject:(v)=>v,forward:v=>v,records:()=>annotations,
    molecules:{targets:[]},anchorText:a=>String(a.coordinates.x[0]),viewTitle:v=>v.label,
    $:id=>{if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);},
  };
  runInNewContext(handlers+'\n'+publisher,h);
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
