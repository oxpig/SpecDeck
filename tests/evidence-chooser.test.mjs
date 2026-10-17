import test from 'node:test';
import assert from 'node:assert/strict';
import {createEvidenceChooser} from '../plugins/specdeck-dev/web/molecules.mjs';

function harness() {
 const previous={document:globalThis.document,window:globalThis.window};
 const node=()=>({children:[],attributes:{},listeners:{},style:{},offsetWidth:110,offsetHeight:96,
  append(...xs){this.children.push(...xs);},replaceChildren(...xs){this.children=xs;},
  setAttribute(k,v){this.attributes[k]=v;},getAttribute(k){return this.attributes[k];},
  addEventListener(k,fn){this.listeners[k]=fn;},contains(t){return t===this||this.children.some(c=>c.contains(t));},
  matches(){return !!this.open;},showPopover(){this.open=true;},hidePopover(){this.open=false;this.listeners.beforetoggle?.({newState:'closed'});},
  focus(){document.activeElement=this;},getBoundingClientRect(){return {left:20,top:100,bottom:120};},
 });
 globalThis.document={createElement:node};globalThis.window={innerWidth:400,innerHeight:600};
 const choices=node(),selected=[];
 for(const label of ['C14','H14','Mol.']) {const row=node();row.textContent=label;row.setAttribute('aria-pressed',String(label==='C14'));row.onclick=()=>selected.push(label);choices.append(row);}
 const rows=[...choices.children];createEvidenceChooser(choices);
 const [button,menu]=choices.children;
 return {button,menu,rows,selected,restore(){Object.assign(globalThis,previous);}};
}
const key=key=>({key,preventDefault(){},stopPropagation(){}});

test('hover opens scope choices without selecting, crossing into the adjacent menu keeps it open',()=>{
 const h=harness();try {
  assert.equal(h.button.getAttribute('aria-label'),'Evidence scope: C14');
  h.button.onpointerenter({pointerType:'touch'});assert.equal(!!h.menu.open,false);
  h.button.onpointerenter({pointerType:'mouse'});assert.equal(h.menu.open,true);
  assert.equal(h.rows[0].getAttribute('aria-current'),'true');assert.deepEqual(h.selected,[]);
  h.button.onpointerleave({pointerType:'mouse',relatedTarget:h.rows[1]});assert.equal(h.menu.open,true);
  h.rows[1].onclick();assert.deepEqual(h.selected,['H14']);assert.equal(h.menu.open,false);
  assert.equal(h.button.getAttribute('aria-expanded'),'false');
 }finally{h.restore();}
});

test('click after hover focuses the current choice; keyboard navigation and escape restore the trigger',()=>{
 const h=harness();try {
  h.button.onpointerenter({pointerType:'mouse'});h.button.onclick();
  assert.equal(h.menu.open,true);assert.equal(document.activeElement,h.rows[0]);
  h.menu.onkeydown(key('ArrowDown'));assert.equal(document.activeElement,h.rows[1]);
  h.menu.onkeydown(key('End'));assert.equal(document.activeElement,h.rows[2]);
  h.menu.onkeydown(key('Home'));assert.equal(document.activeElement,h.rows[0]);
  h.menu.onkeydown(key('Escape'));assert.equal(h.menu.open,false);assert.equal(document.activeElement,h.button);
  h.button.onkeydown(key('ArrowDown'));assert.equal(h.menu.open,true);
  h.menu.onfocusout({relatedTarget:{}});assert.equal(h.menu.open,false);
 }finally{h.restore();}
});

test('menu closes on pointer exit and light dismissal; it opens upwards near the viewport bottom',()=>{
 const h=harness();try {
  h.button.getBoundingClientRect=()=>({left:380,top:560,bottom:580});
  h.button.onclick();assert.equal(h.menu.style.top,'464px');assert.equal(h.menu.style.left,'283px');
  h.menu.onpointerleave({pointerType:'mouse',relatedTarget:null});assert.equal(h.menu.open,false);
  h.button.onclick();h.menu.hidePopover();assert.equal(h.button.getAttribute('aria-expanded'),'false');
 }finally{h.restore();}
});
