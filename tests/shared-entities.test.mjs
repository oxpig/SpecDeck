import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument, summary} from '../plugins/specdeck/src/package.mjs';
import {inspectPage, mutationReceipt} from '../plugins/specdeck/src/report-operations.mjs';
import {convertResonances} from '../scripts/convert-resonances.mjs';
const dataset = id => ({id,kind:'trace',source_ids:[],axes:{x:{label:'Position',unit:null},y:{label:'Signal',unit:null}},data:{x:[1,2,3],y:[0,2,0]}});
const annotation = (id, d, e) => ({id,title: "Test observation", summary:id,anchor:{dataset_id:d,kind:'point',coordinates:{x:[2]}},entities:[{entity_id:e,axis:'x'}]});
const doc = () => ({format:"specdeck-report", "schema_version": "2.0.0",id:'generic',title:'Generic',datasets:['a','b'].map(dataset),views:['a','b'].map(id=>({id,title:'Source '+id,kind:'line',series:[{dataset_id:id}]})),entities:[{id:'unknown',kind:'something not anticipated',details:{properties:{conditions:{temperature:300}}}},{id:'unused'}],annotations:[annotation('a1','a','unknown'),annotation('b1','b','unknown')]});
test('open kinds link unassigned observations across sources; inspection is bounded and descriptive',async()=>{
 const p=await loadDocument(doc());
 const page=inspectPage(p,{section:'annotations',entity_ids:['unknown'],limit:1});
 assert.equal(page.total,2); assert.equal(page.records.length,1); assert.equal(page.records[0].dataset_label,'Source a');
 assert.equal(inspectPage(p,{section:'annotations',entity_ids:['unknown'],offset:1,limit:1}).records[0].id,'b1');
 assert.equal(inspectPage(p,{section:'annotations',entity_ids:['unused']}).total,0);
 assert.throws(()=>inspectPage(p,{entity_ids:['unknown']}),/only supported/);
 assert.throws(()=>inspectPage(p,{section:'annotations',entity_ids:['missing']}),/existing entities/);
 assert.equal(summary(p).annotations[0].evidence[0].mode,'unassigned');
 assert.equal(summary(p).annotations[0].targets,undefined);
 assert.deepEqual(inspectPage(p,{section:'entities'}).records[0].details.properties,{conditions:{temperature:300}});
});
test('whole molecule links coexist with NMR atom assignments, direct targets and 2D axes',async()=>{
 const d=doc(); d.molecules={m:{smiles:'CO'}};
 let p=await loadDocument(d); const atoms=p.molecules.get('m').atoms;
 d.entities[0].assignment={mode:'exact',targets:[{molecule_id:'m'}]};
 d.entities.push({id:'h',kind:'nmr_resonance',details:{properties:{nucleus:'1H'}},assignment:{mode:'exact',targets:[{molecule_id:'m',atom_ids:[atoms.find(a=>a.element==='H').id]}]}});
 d.annotations[0].entities.push({entity_id:'h',axis:'y'});
 d.annotations[0].targets=[{molecule_id:'m',atom_ids:[atoms[0].id]}];
 p=await loadDocument(d);
 const a=summary(p).annotations[0]; assert.equal(a.targets.length,3); assert.equal(a.evidence[1].axis,'y');
 assert.equal(summary(p).annotations[1].targets[0].molecule_id,'m');
 const before=await loadDocument(doc()),receipt=mutationReceipt(before,p,{entities:d.entities});
 assert.equal(receipt.counts.entities,3); assert.deepEqual(receipt.changes.entities.upserted_ids,['unknown','unused','h']);
 d.entities[0].assignment.mode='collective'; await assert.rejects(loadDocument(d),/Whole-molecule/);
 d.entities[0].assignment.mode='exact'; d.annotations[0].entities[0].axis='nope'; await assert.rejects(loadDocument(d),/axis/);
});
test('visibility warnings find linked molecules across views and respect disabled selectors',async()=>{
 const d=doc();
 d.molecules={base:{smiles:'O'}};
 d.views=d.views.map(v=>({...v,molecule_ids:['base']}));
 d.views.push({id:'structures',kind:'molecules',title:'Structures',molecule_ids:['base']});
 const before=await loadDocument(d);
 d.molecules.linked={smiles:'CO'};
 d.molecules.hidden={smiles:'C'};
 d.entities[0].assignment={mode:'exact',targets:[{molecule_id:'linked'}]};
 // The link is only displayed in the second spectrum.
 d.annotations=[d.annotations[1]];
 let after=await loadDocument(d);
 let receipt=mutationReceipt(before,after,{molecules:d.molecules});
 assert.equal(receipt.warnings.length,1);
 assert.match(receipt.warnings[0],/display: hidden\./);
 d.views[1].molecule_ids=[];
 after=await loadDocument(d);
 receipt=mutationReceipt(before,after,{molecules:d.molecules});
 assert.match(receipt.warnings[0],/display: linked, hidden\./);
});
test('explicit conversion preserves data, assignments, axis links and alternatives without mixed contracts',async()=>{
 const old=doc(); delete old.entities;
 old.resonances=[{id:'r',nucleus:'19F',label:'F',assignment:{mode:'exact',targets:[{molecule_id:'m',atom_ids:['a1']}]}}];
 old.annotations=[{...annotation('a','a','r'),resonances:[{resonance_id:'r',axis:'x'}]}]; delete old.annotations[0].entities;
 old.assignment_alternatives=[{id:'pair',alternatives:[[{resonance_id:'r',target:{molecule_id:'m',atom_ids:['a1']}}]]}];
 const copy=structuredClone(old),converted=convertResonances(old);
 assert.deepEqual(old,copy); assert.deepEqual(converted.datasets,old.datasets);
 assert.deepEqual(converted.entities[0].assignment,old.resonances[0].assignment);
 assert.deepEqual(converted.entities[0].details.properties,{nucleus:'19F'});
 assert.deepEqual(converted.annotations[0].entities,[{entity_id:'r',axis:'x'}]);
 assert.equal(converted.assignment_alternatives[0].alternatives[0][0].entity_id,'r');
 assert.throws(()=>convertResonances(converted),/already contains/);
 await assert.rejects(loadDocument(old),/Unrecognized key|Use entities/);
 const mixed=doc(); mixed.annotations[0].resonances=[]; await assert.rejects(loadDocument(mixed),/Unrecognized key|observation entities/);
});

test('malformed evidence fails at import with an actionable contract error', async () => {
  const cases = [
    d => { d.entities = null; },
    d => { d.assignment_alternatives = null; },
    d => { d.entities[0].assignment = false; },
    d => { d.entities[0].assignment = null; },
    d => { d.entities[0].assignment = []; },
    d => { d.assignment_alternatives = [{id:'pair', alternatives:[[null],[null]]}]; },
    d => { d.annotations[0].entities = [null]; },
    d => { d.annotations[0].entities.push({...d.annotations[0].entities[0]}); },
  ];
  for (const change of cases) {
    const report = doc();
    change(report);
    await assert.rejects(loadDocument(report), error => {
      if(error.issues) assert.ok(error.issues.every(i=>['entities','annotations','assignment_alternatives'].includes(i.path[0])));
      else {assert.equal(error.code, 'invalid_evidence');assert.ok(error.recovery);}
      assert.doesNotMatch(error.message, /Cannot read properties|is not a function/);
      return true;
    });
  }
});

test('a diagonal 2D observation may link the same entity on both axes, but not repeat a link', async () => {
  const report = doc();
  report.datasets[0] = {
    ...dataset('a'), kind:'grid',
    axes:{x:{label:'F2',unit:'ppm'},y:{label:'F1',unit:'ppm'},z:{label:'Signal',unit:null}},
    data:{x:[1,2],y:[1,2],z:[4,0,0,4]},
  };
  report.views[0].kind = 'contour';
  report.annotations[0].anchor.coordinates = {x:[2],y:[2]};
  report.annotations[0].entities.push({entity_id:'unknown',axis:'y'});
  const state = summary(await loadDocument(report));
  assert.deepEqual(state.annotations[0].evidence.map(e => e.axis), ['x','y']);
  report.annotations[0].entities.push({entity_id:'unknown',axis:'y'});
  await assert.rejects(loadDocument(report), /repeats an entity\/axis link/);
});

test('explicit resonance conversion preserves properties without a nucleus and refuses conflicting details',()=>{
 const old=doc();delete old.entities;old.annotations=[];
 old.resonances=[{id:'r',properties:{conditions:{temperature:300}},details:{note:'Retain'}}];const before=structuredClone(old);
 assert.deepEqual(convertResonances(old).entities[0].details,{note:'Retain',properties:{conditions:{temperature:300}}});assert.deepEqual(old,before);
 for(const details of ['Original note',{properties:{conditions:'conflict'}}]){old.resonances[0].details=details;assert.throws(()=>convertResonances(old),/conflicts/);}
});
