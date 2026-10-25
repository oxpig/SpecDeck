import test from 'node:test';
import assert from 'node:assert/strict';
import {report,view,molecule,annotation,record,dataset,entity,assignmentAlternative,reportAsset} from '../plugins/specdeck/src/report-schema-bundle.mjs';
import {loadDocument} from '../plugins/specdeck/src/package.mjs';
import {selectionMolecule,selectionEvidence} from '../plugins/specdeck/web/selection-evidence.mjs';
const trace={id:'d',kind:'trace',source_ids:[],axes:{x:{label:'Time',unit:'s'},y:{label:'Signal',unit:null}},data:{x:[0,1],y:[0,1]}};
const point={id:'a',title:'Signal',summary:'1 s',anchor:{kind:'point',dataset_id:'d',coordinates:{x:[1]}}};
const spectral={id:'v',title:'Trace',kind:'line',series:[{dataset_id:'d',label:'Measured'}]};
test('all note surfaces share names, retain limits and reject retired fields',async()=>{
 for(const shape of [{kind:'line',series:spectral.series},{kind:'sticks',series:spectral.series},{kind:'contour',series:spectral.series},{kind:'heatmap',series:spectral.series},{kind:'table',dataset_id:'d'},{kind:'image',asset_id:'i',alt:'Figure'},{kind:'molecules',molecule_ids:['m']},{kind:'scheme',items:[{id:'formula',kind:'text',text:'H₂O'}]}]){
  const value={id:'v',title:'View',summary:'Takeaway',explanation:'Interpretation',context:'Agent context',details:{summary:'Arbitrary JSON'},...shape};
  assert.deepEqual(view.parse(value),value);
  for(const fields of [{label:'Old'},{text:'Old'},{summary:'x'.repeat(2001)},{explanation:'x'.repeat(20001)},{context:[]},{context:null}])assert.equal(view.safeParse({...value,...fields}).success,false);
 }
 for(const [schema,value] of [[molecule,{smiles:'O',title:'Water'}],[annotation,point]]){
  assert.ok(schema.safeParse({...value,summary:'Measurement',explanation:'Interpretation',context:'Background'}).success);
  assert.equal(schema.safeParse({...value,text:'Old'}).success,false);
 }
 assert.equal(molecule.safeParse({smiles:'O',label:'Old'}).success,false);
 const doc={format:"specdeck-report", "schema_version": "2.0.0",id:'contract',title:'Report',datasets:[trace],views:[spectral],annotations:[point]};
 for(const fields of [{label:'Old'},{text:'Old'}])await assert.rejects(loadDocument({...doc,views:[{...spectral,...fields}]}),/Unrecognized key|Removed field/);
 await assert.rejects(loadDocument({...doc,annotations:[{...point,text:'Old'}]}),/Unrecognized key|Removed field/);
 assert.ok(report.safeParse({...doc,summary:'Report takeaway',explanation:'Report reasoning',context:'Agent background'}).success);
});
test('context is typed on every supporting record without reserving arbitrary details keys',()=>{
 for(const [schema,value] of [[record,{id:'s'}],[dataset,trace],[dataset,{id:'t',kind:'table',source_ids:[],columns:[{id:'c',label:'Value',type:'text'}],data:{rows:[]}}],[entity,{id:'e',label:'Resonance'}],[assignmentAlternative,{id:'alt',label:'Alternatives',alternatives:[[{entity_id:'e',target:{molecule_id:'m'}}],[{entity_id:'e',target:{molecule_id:'n'}}]]}],[reportAsset,{id:'i',file:'/figure.svg'}]]){
  for(const details of [{summary:'Independent metadata',label:'Unchanged'},['data'],false,0,'text']){
   const parsed=schema.parse({...value,context:'Background',details});assert.equal(parsed.context,'Background');assert.deepEqual(parsed.details,details);
  }
  assert.equal(schema.safeParse({...value,context:42}).success,false);
 }
});
test('hidden context is separate from visible summary and arbitrary metadata',()=>{
 const a={...point,context:'Agent background',details:{summary:'Do not promote',nested:{context:'Do not promote either'}}};
 const compact=selectionEvidence({annotations:[a]},{selected_annotation_id:a.id}).observations[0];
 assert.equal(compact.summary,'1 s');assert.equal(compact.context,'Agent background');assert.equal(compact.details,undefined);
 const m=selectionMolecule({molecules:{m:{title:'Water',details:{summary:'Do not promote'}}}},{molecule_id:'m'});
 assert.deepEqual(m,{id:'m',title:'Water'});
});
