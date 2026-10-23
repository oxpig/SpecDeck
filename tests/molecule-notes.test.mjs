import test from 'node:test';
import assert from 'node:assert/strict';
import {renderMoleculeNotes} from '../plugins/specdeck/web/molecule-notes.mjs';

function fixture(molecules = {a:{title:'Component A',explanation:'Interpretation A'},b:{title:'Component B',explanation:'Interpretation B'}}, initiallyOpen = false) {
  let selection = null, resets = 0;
  const document = {
    getSelection:()=>selection,
    createElementNS(ns,tag){return this.createElement(tag);},
    createElement(tag){return {
      tag,ownerDocument:document,children:[],attributes:{},hidden:false,
      append(...nodes){this.children.push(...nodes);},
      prepend(...nodes){this.children.unshift(...nodes);},
      replaceChildren(...nodes){this.children=nodes;},
      setAttribute(name,value){this.attributes[name]=value;},
      focus(){document.activeElement=this;},
      contains(node){return this===node || this.children.some(child=>child.contains(node));},
    };},
  };
  const parent=document.createElement('div'),header=document.createElement('div'),evidence=document.createElement('div');
  const source=document.createElement('section');source.hidden=false;evidence.append(source);
  const headings=new Map(Object.keys(molecules).map(id=>[id,document.createElement('h3')]));
  const before=structuredClone(molecules);
  renderMoleculeNotes({parent,header,evidence,headings,molecules,preview:{reset(){resets++;}},initiallyOpen});
  return {parent,header,evidence,source,headings,document,molecules,before,get resets(){return resets;},setSelection(value){selection=value;}};
}

test('each info button opens only its own note, including identical molecule titles',()=>{
  const f=fixture({a:{title:'Same name',explanation:'First note'},b:{title:'Same name',explanation:'Second note'}});
  const [first,second]=f.parent.children;
  const [a,b]=[...f.headings.values()].map(h=>h.children[0]);
  assert.equal(first.hidden,true);assert.equal(second.hidden,true);
  assert.equal(a.attributes['aria-controls'],first.id);assert.equal(b.attributes['aria-controls'],second.id);
  assert.notEqual(first.id,second.id);
  b.onclick();
  assert.equal(first.hidden,true);assert.equal(second.hidden,false);
  assert.equal(f.document.activeElement,second);assert.equal(f.header.hidden,true);assert.equal(f.evidence.hidden,true);
  assert.equal(b.attributes['aria-expanded'],'true');assert.equal(a.attributes['aria-expanded'],'false');
  assert.equal(second.children[1].children[0].textContent,'Second note');
  second.onclick();
  assert.equal(f.header.hidden,false);assert.equal(f.evidence.hidden,false);assert.equal(second.hidden,true);
  assert.equal(f.document.activeElement,b);assert.equal(b.attributes['aria-expanded'],'false');
  assert.equal(f.source.hidden,false);assert.equal(f.evidence.children[0],f.source);
  assert.deepEqual(f.molecules,f.before);assert.equal(f.resets,2);
});

test('notes reuse observation cards and literal text without exposing details',()=>{
  const f=fixture({a:{title:'<b>Title</b>',explanation:'<script>text</script>\nSecond line',context:'Hidden background',details:'Supporting metadata'}});
  const card=f.parent.children[0],button=f.headings.get('a').children[0];
  assert.match(card.className,/observation-card/);
  assert.equal(card.children[0].children[0].textContent,'<b>Title</b>');
  assert.equal(card.children[1].className,'observation-body');
  assert.equal(card.children[1].children[0].textContent,'<script>text</script>\nSecond line');
  assert.equal(card.children.length,2);assert.equal(card.innerHTML,undefined);
  assert.equal(button.attributes['aria-label'],'Molecule note: <b>Title</b>');
  assert.equal(button.children[0].textContent,'<b>Title</b>');
  assert.equal(button.children[1].attributes['aria-hidden'],'true');
  assert.equal(button.className,'molecule-note-trigger');
});

test('keyboard activation, Escape and return keep focus in the selected molecule',()=>{
  const f=fixture();const card=f.parent.children[0],button=f.headings.get('a').children[0];
  for(const key of ['Enter',' ','Escape']) {
    button.onclick();let prevented=false;
    card.onkeydown({target:card,key,preventDefault(){prevented=true;}});
    assert.equal(prevented,true);assert.equal(card.hidden,true);assert.equal(f.document.activeElement,button);
  }
});

test('copying note text and pointer dragging do not navigate away',()=>{
  const f=fixture();const card=f.parent.children[0],button=f.headings.get('a').children[0];
  button.onclick();f.setSelection({isCollapsed:false,anchorNode:card.children[1]});
  card.onclick();assert.equal(card.hidden,false);
  f.setSelection(null);card.onpointerdown({clientX:0,clientY:0});card.onpointermove({buttons:1,clientX:10,clientY:0});
  card.onclick();assert.equal(card.hidden,false);
  card.onpointerdown({clientX:0,clientY:0});card.onclick();assert.equal(card.hidden,true);
});

test('missing and whitespace-only explanations do not create controls',()=>{
  const f=fixture({a:{title:'A'},b:{title:'B',explanation:' \n '}});
  assert.equal(f.parent.children.length,0);
  assert.equal(f.headings.get('a').children.length,0);assert.equal(f.headings.get('b').children.length,0);
  assert.equal(f.header.hidden,false);assert.equal(f.evidence.hidden,false);
});

test('a note can open initially without evidence and without stealing focus',()=>{
  const f=fixture({a:{title:'A',explanation:'Available before evidence'}},true);
  const card=f.parent.children[0];assert.equal(card.hidden,false);assert.equal(f.document.activeElement,undefined);
  card.onclick();assert.equal(f.header.hidden,false);assert.equal(f.evidence.hidden,false);
  f.headings.get('a').children[0].onclick();assert.equal(card.hidden,false);
});

test('molecule takeaway and explanation share observation typography without displaying details',()=>{
 for(const fields of [{summary:'Short takeaway'},{summary:'Short takeaway',explanation:'Full interpretation'}]){
  const f=fixture({a:{title:'Name',...fields,context:'Hidden background',details:{summary:'Supporting metadata'}}});
  const card=f.parent.children[0],body=card.children[1];
  assert.equal(card.children[0].children[0].textContent,'Name');
  assert.equal(body.children[0].tag,'strong');assert.equal(body.children[0].textContent,fields.summary);
  assert.equal(body.children.length,fields.explanation?2:1);
  if(fields.explanation)assert.equal(body.children[1].textContent,fields.explanation);
  f.headings.get('a').children[0].onclick();assert.equal(card.hidden,false);
  card.onclick();assert.equal(card.hidden,true);assert.deepEqual(f.molecules,f.before);
 }
 assert.equal(fixture({a:{title:'Name',summary:' ',explanation:'\n',context:'Hidden background',details:{summary:'Supporting metadata'}}}).parent.children.length,0);
});

test('molecule text survives rendering and metadata updates without altering atoms or evidence',async()=>{
 const {molecule}=await import('../plugins/specdeck/src/report-schema-bundle.mjs');
 const {loadMolecules}=await import('../plugins/specdeck/src/molecules.mjs');
 const {applyRecordUpdates}=await import('../plugins/specdeck/src/record-updates.mjs');
 const record={smiles:'CCO',title:'Ethanol',summary:'Illustrative component',explanation:'Full interpretation',context:'Molecule background',details:{summary:'Supporting metadata'}};
 assert.equal(molecule.safeParse({...record,summary:'x'.repeat(2000)}).success,true);
 assert.equal(molecule.safeParse({...record,summary:'x'.repeat(2001)}).success,false);
 assert.equal(molecule.safeParse({...record,summary:42}).success,false);
 await assert.rejects(loadMolecules({a:{...record,summary:'x'.repeat(2001)}}),/2000/);
 const loaded=await loadMolecules({a:record});assert.equal(loaded.get('a').summary,record.summary);assert.equal(loaded.get('a').context,record.context);assert.deepEqual(loaded.get('a').details,record.details);
 const doc={molecules:{a:record},annotations:[{id:'signal',targets:[{molecule_id:'a',atom_ids:['a1']}]}]};
 const next=applyRecordUpdates(doc,{updates:[{target:{section:'molecules',id:'a'},set:{summary:'Revised takeaway'}}]});
 const revised=await loadMolecules(next.molecules);
 assert.equal(revised.get('a').summary,'Revised takeaway');assert.equal(revised.get('a').context,record.context);assert.deepEqual(revised.get('a').details,record.details);assert.deepEqual(revised.get('a').atoms,loaded.get('a').atoms);assert.deepEqual(next.annotations,doc.annotations);
 const cleared=applyRecordUpdates(next,{updates:[{target:{section:'molecules',id:'a'},unset:['summary']}]});assert.equal(cleared.molecules.a.summary,undefined);assert.equal(cleared.molecules.a.explanation,record.explanation);
});
