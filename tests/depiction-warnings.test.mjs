import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {loadDocument, materializedDocument} from '../plugins/specdeck/src/package.mjs';
import {depictionWarnings} from '../plugins/specdeck/src/depiction-warnings.mjs';

const fixtures = JSON.parse(await fs.readFile(new URL('./fixtures/coordination-depictions.json', import.meta.url)));
const report = molecules => ({format:"specdeck-report", "schema_version": "2.0.0",id:'drawings',title:'Drawings',molecules,
  views:[{id:'gallery',kind:'molecules',title:'Structures',molecule_ids:Object.keys(molecules)}]});

test('real Ru overlap is detected, while valid coordination and organic drawings remain quiet',async()=>{
  const bad=await loadDocument(report({ru:{smiles:fixtures['ru-bpy3'].smiles}}));
  const warnings=depictionWarnings(bad);
  assert.equal(warnings.length,1);
  assert.match(warnings[0],/4 overlapping atom pair/);
  assert.match(warnings[0],/a2\/a37/);
  assert.match(bad.molecules.get('ru').svg,/#FF0000/i); // RDKit flags the same layout.
  const good=await loadDocument(report({...fixtures,ethanol:{smiles:'CCO'},chiral:{smiles:'N[C@@H](C)C(=O)O'}}));
  assert.deepEqual(depictionWarnings(good),[]);
  assert.ok(!JSON.stringify(materializedDocument(bad)).includes('overlapping'));
  // Hidden H use parent positions for interaction and must not trigger warnings.
  assert.ok(good.molecules.get('ethanol').atoms.some(a=>!a.visible));
});

test('warnings follow occurrence overrides and skip 3D displays',async()=>{
  const doc=report({ru:{smiles:fixtures['ru-bpy3'].smiles}});
  doc.views=[{id:'scheme',kind:'scheme',title:'Custom',items:[{id:'ru-item',kind:'molecule',molecule_id:'ru',depiction:fixtures['ru-bpy3'].depiction}]}];
  const pkg=await loadDocument(doc);
  assert.deepEqual(depictionWarnings(pkg),[]);
  assert.deepEqual(depictionWarnings(pkg,[{kind:'molecules',molecule_ids:['ru'],representation:'3d'}]),[]);
  assert.deepEqual(depictionWarnings(pkg,[{kind:'scheme',items:[{kind:'molecule',molecule_id:'ru',representation:'3d'}]}]),[]);
  // A defective occurrence identifies its view/item, rather than the default.
  const item=pkg.views[0].items[0];
  item._drawing.atoms.filter(a=>a.visible).slice(0,2).forEach(a=>{a.x=0;a.y=0;});
  const warnings=depictionWarnings(pkg);
  assert.equal(warnings.length,1);
  assert.match(warnings[0],/^scheme\/ru-item \(ru\):.*Revise depiction/);
});

test('messages are deduplicated and bounded for crowded reports',()=>{
  const atoms=Array.from({length:20},(_,i)=>({id:'a'+i,x:0,y:0,visible:true}));
  const molecules=new Map(Array.from({length:30},(_,i)=>['m'+i,{atoms}]));
  const view={kind:'molecules',molecule_ids:[...molecules.keys()]};
  const warnings=depictionWarnings({molecules,views:[view,view]});
  assert.equal(warnings.length,21);
  assert.match(warnings[0],/190 overlapping atom pair/);
  assert.match(warnings[0],/list truncated/);
  assert.match(warnings.at(-1),/^10 additional drawings/);
});
