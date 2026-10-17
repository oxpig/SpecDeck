import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {moleculeHighlightPath, createMoleculeHighlight} from '../plugins/specdeck-dev/web/molecule-highlight.mjs';

test('silhouette joins visible atoms only, including isolated atoms and coincident projections', () => {
 const atoms=[{id:'a',x:0,y:0},{id:'b',x:30,y:0},{id:'c',x:30,y:0},{id:'d',x:70,y:20}];
 const d=moleculeHighlightPath(atoms,[{atoms:['a','b']},{atoms:['b','c']},{atoms:['a','hidden']}]);
 assert.equal((d.match(/M /g)||[]).length,5); // Four discs, one nondegenerate visible bond.
 const bridge = d.split(' Z').filter(part => part.includes(' C '))[0];
 const values = bridge.match(/-?\d+(?:\.\d+)?/g).map(Number);
 // A 30-unit bond remains broad: the cubic midpoint is within 15% of the
 // atom radius, with an identical mirrored lower edge.
 const midpoint = (values[1] + 3 * values[3] + 3 * values[5] + values[7]) / 8;
 assert.ok(midpoint > 8.5 && midpoint < 10);
 assert.equal(values[9], -values[7]);
 assert.doesNotMatch(d,/NaN|Infinity|undefined/);
 assert.equal(moleculeHighlightPath([],[]),'');
});

test('one translucent fill covers the union; its opaque outline masks internal edges and cannot intercept clicks', () => {
 const oldDocument=globalThis.document;
 globalThis.document={createElementNS:(_ns,tag)=>({tag,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},append(...nodes){this.children.push(...nodes);}})};
 try {
  const atoms=[{id:'a',x:0,y:0},{id:'b',x:30,y:0}],bonds=[{atoms:['a','b']}];
  const group=createMoleculeHighlight(atoms,bonds),[defs,fill,outline]=group.children;
  assert.equal(group.attrs['pointer-events'],'none');
  assert.equal(fill.attrs['fill-opacity'],4/15);
  assert.equal(outline.attrs['stroke-width'] / 2, 1.2);
  assert.equal(fill.attrs.d,outline.attrs.d);
  const mask=defs.children[0];
  assert.equal(mask.children[1].attrs.d,fill.attrs.d);
  assert.equal(mask.children[1].attrs.fill,'black');
  assert.equal(outline.attrs.mask,`url(#${mask.attrs.id})`);
  assert.notEqual(createMoleculeHighlight(atoms,bonds).children[0].children[0].attrs.id,mask.attrs.id);
 } finally {globalThis.document=oldDocument;}
});

test('continuous highlight follows target scope for direct selection, evidence and hover', async () => {
 const source=await fs.readFile(new URL('../plugins/specdeck-dev/web/molecules.mjs',import.meta.url),'utf8');
 const card=id=>{const classes=new Set();return {dataset:{moleculeId:id},classes,classList:{toggle(name,on){on?classes.add(name):classes.delete(name);}}};};
 const m=card('m'),n=card('n');
 const root={querySelectorAll:s=>s==='.molecule-card'?[m,n]:[]};
 let selection=[{molecule_id:'m'}];
 const h={compact:root,overview:{querySelectorAll:()=>[]},visible:true,linkedSelection:false,evidencePreview:{targets:null},selectedTargets:()=>selection};
 const update=runInNewContext(source.slice(source.indexOf('  function highlight()'),source.indexOf('  // Evidence filtering'))+';highlight',h);
 const selected=c=>c.classes.has('whole-molecule-selected');
 update();assert.equal(selected(m),true);assert.equal(selected(n),false);
 selection=[{molecule_id:'m',atom_ids:['a','b']}];update();assert.equal(selected(m),false);
 selection=[{molecule_id:'m'}];h.evidencePreview.targets=[{molecule_id:'m',atom_ids:['a']}];update();assert.equal(selected(m),false);
 h.evidencePreview.targets=null;update();assert.equal(selected(m),true);
 h.linkedSelection=true;update();assert.equal(selected(m),true);
 selection=[{molecule_id:'m',atom_ids:['a','b']}];update();assert.equal(selected(m),false);
 selection=[{molecule_id:'m',group_id:'fragment',atom_ids:['a','b']}];update();assert.equal(selected(m),false);
 h.evidencePreview.targets=[{molecule_id:'m'}];update();assert.equal(selected(m),true);
 h.evidencePreview.targets=[{molecule_id:'n',mode:'exact',entity_id:'ion'}];update();
 assert.equal(selected(m),false);assert.equal(selected(n),true);
 h.evidencePreview.targets=[];update();assert.equal(selected(m),false);assert.equal(selected(n),false);
 h.evidencePreview.targets=null;selection=[{molecule_id:'m'}];update();assert.equal(selected(m),true);
 h.linkedSelection=false;h.visible=false;update();assert.equal(selected(m),false);
 h.visible=true;selection=[{molecule_id:'n'}];update();assert.equal(selected(m),false);assert.equal(selected(n),true);
 selection=[];update();assert.equal(selected(n),false);
});
