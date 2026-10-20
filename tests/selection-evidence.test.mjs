import test from 'node:test';
import assert from 'node:assert/strict';
import {selectionEvidence} from '../plugins/specdeck-dev/web/selection-evidence.mjs';
import {createNativeTransport} from '../plugins/specdeck-dev/web/native-transport.mjs';
const region = (id, x, y) => ({kind:'region', dataset_id:id, coordinates:{x,...(y?{y}:{})}});
const observation = {id:'a', title:'Minor component', text:'Weak line', explanation:'Tentative identity',
  classification:'non-analyte', anchor:region('d',[1,2]), entities:[{entity_id:'e',axis:'x'}],
  details:{summary:'Uncertain assignment', private_context:'Full analysis'},
  integral:{curve:{x:[1,2],y:[0,1]}},
  targets:[{molecule_id:'m',atom_ids:['a1'],mode:'ambiguous',alternative_id:'alt',alternative_index:0}]};
const session = {annotations:[observation],entities:[{id:'e',label:'Resonance',kind:'nmr_resonance',properties:{nucleus:'1H'},details:{summary:'Not established',full:'Supporting analysis'}}]};
test('diamond includes interpretation and uncertainty, not full details or curves; does not mutate records',()=>{
  const before=structuredClone(session);
  const result=selectionEvidence(session,{selected_annotation_id:'a'});
  assert.equal(result.matched_count,1); assert.equal(result.truncated,false);
  assert.equal(result.observations[0].explanation,'Tentative identity');
  assert.deepEqual(result.observations[0].details,{summary:'Uncertain assignment'});
  assert.equal(result.observations[0].integral,undefined);
  assert.deepEqual(result.observations[0].targets,observation.targets);
  assert.deepEqual(result.entities[0].details,{summary:'Not established'});
  assert.deepEqual(session,before);
});
test('regions match inclusive original coordinates, every selected axis and exact dataset/image identity',()=>{
  const rows=[observation,{id:'b',anchor:region('other',[1,2])},{id:'c',anchor:region('d',[3,4])},
    {id:'p',anchor:{kind:'point',dataset_id:'d',coordinates:{x:[2],y:[7]}}},
    {id:'q',anchor:region('d',[1,2],[9,10])}];
  const ids=anchor=>selectionEvidence({annotations:rows},{selected_anchor:anchor}).observations.map(r=>r.id);
  assert.deepEqual(ids(region('d',[2,1.5])),['a','p','q']);
  assert.deepEqual(ids(region('d',[1.5,2],[6,8])),['p']);
  assert.deepEqual(ids(region('d',[10,11])),[]);
  assert.deepEqual(ids({kind:'regions',anchors:[region('other',[1,2]),region('d',[3,4])]}),['b','c']);
  const image={id:'i',anchor:{kind:'region',asset_id:'img',coordinates:{x:[.1,.3],y:[.2,.4]}}};
  assert.equal(selectionEvidence({annotations:[image]},{selected_anchor:image.anchor}).matched_count,1);
  assert.equal(selectionEvidence({annotations:[image]},{selected_anchor:{...image.anchor,asset_id:'else'}}).matched_count,0);
});
test('molecular selections use existing atom specificity and retain assignment modes',()=>{
  const s={...session,annotations:[observation,{id:'whole',targets:[{molecule_id:'m'}]}]};
  const evidence=targets=>selectionEvidence(s,{molecular_targets:targets});
  assert.deepEqual(evidence([{molecule_id:'m',atom_ids:['a1']}]).observations.map(r=>r.id),['a']);
  assert.equal(evidence([{molecule_id:'m'}]).matched_count,2);
  assert.equal(evidence([{molecule_id:'else'}]).matched_count,0);
});
test('large matches and text are explicitly bounded, with IDs retained for full retrieval',()=>{
  const annotations=Array.from({length:1000},(_,i)=>({...observation,id:'a'+i,text:'t'.repeat(3000),details:{summary:'s'.repeat(3000),blob:'x'.repeat(100000)}}));
  const result=selectionEvidence({...session,annotations},{selected_anchor:region('d',[1,2])});
  assert.equal(result.matched_count,1000); assert.equal(result.truncated,true);
  assert.ok(result.observations.length>0 && result.observations.length<=8);
  assert.ok(JSON.stringify(result).length<=12000);
  assert.deepEqual(result.observations[0].truncated_fields,['text','details.summary']);
  const huge=selectionEvidence({annotations:[{...observation,targets:Array.from({length:1000},()=>observation.targets[0])}]},{selected_annotation_id:'a'});
  assert.equal(huge.observations[0].targets,undefined);
  assert.ok(huge.observations[0].truncated_fields.includes('targets'));
});
test('native context carries compact evidence and report identity without writing or starting a turn',async()=>{
  const contexts=[];
  const bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async v=>contexts.push(v)});
  await bridge.activate('report');
  for(const selection of [{selected_annotation_id:'a'},{selected_anchor:region('d',[1.5,1.8])}]) {
    const evidence=selectionEvidence(session,selection);
    await bridge.context({revision:'rev',...selection,evidence});
    const payload=JSON.parse(contexts.at(-1).content[0].text.split('\n').slice(1).join('\n'));
    assert.equal(payload.report_id,'report'); assert.equal(payload.revision,'rev');
    assert.deepEqual(payload.evidence,evidence);
  }
});
