import test from 'node:test';
import assert from 'node:assert/strict';
import {selectionEvidence, selectionMolecule} from '../plugins/specdeck-dev/web/selection-evidence.mjs';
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
  assert.equal(result.entities,undefined);
  assert.deepEqual(result.observations[0].entities,[{entity_id:'e',axis:'x',label:'Resonance',kind:'nmr_resonance'}]);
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
test('molecular selections include their own summary and exact atom identity, without evidence expansion',()=>{
  const molecule={label:'Candidate',details:{summary:'Relative configuration only; no NOE.',private:'large'},atoms:[{id:'a1',element:'C',label:'C2',bonds:['a2']},{id:'a2',element:'H'}]};
  const s={...session,molecules:{m:molecule}};const before=structuredClone(s);
  const whole=selectionMolecule(s,{molecule_id:'m'});
  assert.deepEqual(whole,{id:'m',label:'Candidate',details:{summary:molecule.details.summary}});
  const atoms=selectionMolecule(s,{molecule_id:'m',atom_ids:['a2','a1']});
  assert.deepEqual(atoms.selected_atoms,[{id:'a2',element:'H'},{id:'a1',element:'C',label:'C2'}]);
  assert.deepEqual(atoms.details,whole.details);assert.deepEqual(s,before);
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

test('compact links preserve entity axis, collective groups, ambiguity branches and unassigned entities',()=>{
  const targets=[{molecule_id:'m',group_id:'methines',atom_ids:['a1','a2'],mode:'collective',entity_id:'e'},
    {molecule_id:'m',group_id:'methyl-a',atom_ids:['a3','a4','a5'],mode:'collective',entity_id:'methyl',alternative_id:'pair',alternative_index:0},
    {molecule_id:'m',group_id:'methyl-b',atom_ids:['a6','a7','a8'],mode:'collective',entity_id:'methyl',alternative_id:'pair',alternative_index:1}];
  const row={...observation,entities:[{entity_id:'e',axis:'x'},{entity_id:'methyl',axis:'y'},{entity_id:'unknown'}],targets,
    evidence:[{entity_id:'e',label:'Ring CH',kind:'nmr_resonance',mode:'collective'},
      {entity_id:'methyl',label:'Methyl A or B',kind:'nmr_resonance',mode:'paired ambiguity'},
      {entity_id:'unknown',label:'Unknown signal',kind:'nmr_resonance',mode:'unassigned'}]};
  const result=selectionEvidence({annotations:[row],entities:session.entities},{selected_annotation_id:'a'});
  const item=result.observations[0];
  assert.deepEqual(item.targets,targets);
  assert.deepEqual(item.entities,row.evidence.map((link,i)=>({...link,...row.entities[i]})));
  assert.equal(item.evidence,undefined);assert.equal(result.entities,undefined);
  assert.deepEqual(item.anchor,row.anchor);
});

test('serialization removes duplicate observation fields but host dismissal returns complete original selection',async()=>{
  const calls=[],removed=[];
  const bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async v=>calls.push(v)}, {selectionChanged:v=>removed.push(v)});
  await bridge.activate('report');
  const selected={revision:'r',view_id:'v',selected_annotation_id:'a',selected_annotation_title:observation.title,
    selected_annotation_classification:observation.classification,selected_anchor:observation.anchor,
    molecular_targets:observation.targets,selection_label:'Spectrum selection',evidence:selectionEvidence(session,{selected_annotation_id:'a'})};
  const region={revision:'r',view_id:'other',selected_anchor:regionAnchor(),evidence:selectionEvidence(session,{selected_anchor:regionAnchor()})};
  function regionAnchor(){return {kind:'region',dataset_id:'d',coordinates:{x:[1.00000000001,2.00000000002]}};}
  const before=structuredClone(selected);await bridge.context([selected,region]);
  const blocks=calls.at(-1).content,payload=JSON.parse(blocks[0].text.split('\n')[1]);
  assert.deepEqual(payload.selected_anchor,observation.anchor);
  assert.equal(payload.selected_annotation_title,undefined);assert.equal(payload.molecular_targets,undefined);
  assert.equal(payload.evidence.observations[0].anchor,undefined);
  assert.equal(payload.evidence.observations[0].explanation,observation.explanation);
  assert.deepEqual(payload.evidence.observations[0].details,observation.details && {summary:observation.details.summary});
  assert.deepEqual(JSON.parse(blocks[1].text.split('\n')[1]).selected_anchor,regionAnchor());
  assert.deepEqual(JSON.parse(blocks[1].text.split('\n')[1]).evidence.observations[0].anchor,observation.anchor);
  bridge.hostContext({'openai/modelContext':{content:[blocks[0]]}});
  assert.deepEqual(removed.at(-1),[selected]);assert.deepEqual(selected,before);
});

test('view and molecule summaries are optional and visibly shortened, never replaced by other details',async()=>{
  const calls=[];const bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async v=>calls.push(v)});
  await bridge.activate('report');
  const view={revision:'r',title:'Report',view_id:'v',view_label:'Diagnostic',summary:'Normalized for shape comparison only; not quantitative.'};
  await bridge.viewContext(view);
  const current=()=>JSON.parse(calls.at(-1).content[0].text.split('\n')[1]);
  assert.deepEqual(current(),{report_id:'report',...view});
  await bridge.viewContext({...view,summary:'x'.repeat(2000)});
  assert.deepEqual(current().truncated_fields,['summary']);assert.equal(current().summary.length,1001);
  await bridge.viewContext({...view,summary:undefined});assert.equal(current().summary,undefined);
  const molecule=selectionMolecule({molecules:{m:{label:'M',details:{summary:'s'.repeat(2000),full:'private'}}}},{molecule_id:'m'});
  assert.deepEqual(molecule.truncated_fields,['details.summary']);assert.equal(molecule.details.summary.length,1001);
  assert.deepEqual(selectionMolecule({molecules:{m:{label:'M',details:{full:'private'}}}},{molecule_id:'m'}),{id:'m',label:'M'});
});

test('only incomplete drawn-region lists carry the scope reminder, with actual counts and exact coordinates',async()=>{
  const calls=[];const bridge=createNativeTransport({getHostCapabilities:()=>({updateModelContext:{}}),updateModelContext:async v=>calls.push(v)});
  await bridge.activate('report');
  const anchor=region('d',[-.14539201076953634,7.819971507647631],[4.787081729098656,188.17553684902435]);
  const evidence={observations:Array.from({length:8},(_,i)=>({id:'obs'+i})),matched_count:148,truncated:true};
  const read=()=>JSON.parse(calls.at(-1).content[0].text.split('\n')[1]);
  await bridge.context({selected_anchor:anchor,evidence});
  assert.equal(read().selection_note,'8 of 148 overlapping observations included. The question concerns the selected region, not just these observations; inspect further as needed.');
  assert.deepEqual(read().selected_anchor,anchor);
  await bridge.context({selected_anchor:{kind:'regions',anchors:[anchor]},evidence:{...evidence,observations:evidence.observations.slice(0,3)}});
  assert.match(read().selection_note,/^3 of 148/);
  await bridge.context({selected_anchor:{kind:'region',asset_id:'image',coordinates:{x:[.1,.5],y:[.2,.8]}},evidence});
  assert.match(read().selection_note,/^8 of 148/);
  for(const selection of [
    {selected_anchor:anchor,evidence:{observations:[],matched_count:0,truncated:false}},
    {selected_anchor:anchor,evidence:{...evidence,matched_count:8}}, // Only text shortening, not missing observations.
    {selected_annotation_id:'obs0',selected_anchor:anchor,evidence},
    {selected_anchor:{kind:'molecule',molecule_id:'m'},evidence},
  ]){await bridge.context(selection);assert.equal(read().selection_note,undefined);}
});
