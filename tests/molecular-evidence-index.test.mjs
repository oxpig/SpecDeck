import test from 'node:test';
import assert from 'node:assert/strict';
import {molecularEvidenceGroups,renderMolecularEvidenceIndex,renderMoleculeInformation} from '../plugins/specdeck-dev/web/molecules.mjs';
const target=(atom,entity_id)=>({molecule_id:'m',atom_ids:[atom],...(entity_id?{entity_id}:{})});
const observation=(id,dataset_id,targets,evidence=[])=>({id,title:'Finding '+id,text:'Full evidence',details:'Detailed methods',anchor:{dataset_id,kind:'point',coordinates:{x:[2]}},targets,evidence});
function fixture(){return {
 datasets:[{id:'h',axes:{x:{label:'1H',unit:'ppm'}}},{id:'c',axes:{x:{label:'13C',unit:'ppm'}}}],
 views:[{id:'h-wide',label:'1H',series:[{dataset_id:'h'}]},{id:'h-focus',label:'Focus',series:[{dataset_id:'h'}]},{id:'c',label:'13C',series:[{dataset_id:'c'}]}],
 annotations:[
 observation('direct','h',[target('H1')]),
 observation('resonance','h',[target('H1','r')],[{entity_id:'r',label:'Proton resonance',mode:'collective'}]),
 observation('candidate','c',[target('C1','c'),target('C2','c')],[{entity_id:'c',label:'Carbon resonance',mode:'ambiguous'}]),
 observation('other','h',[target('H9')]),
 ],
};}
const document={createElement(tag){return {tag,children:[],attributes:{},append(...children){this.children.push(...children);},setAttribute(k,v){this.attributes[k]=v;},focus(){this.focused=true;}};}};

test('source groups retain each exact observation, direct links and ambiguous entity paths',()=>{
 const session=fixture(),before=structuredClone(session);
 const groups=molecularEvidenceGroups(session,[{molecule_id:'m',atom_ids:['H1','C1']}],'h-focus');
 assert.deepEqual(groups.map(g=>g.dataset.id),['h','c']);
 assert.equal(groups[0].view.id,'h-focus');
 assert.deepEqual(groups[0].rows.map(r=>r.status),['Direct link','Group assignment']);
 assert.equal(groups[1].rows[0].status,'Ambiguous assignment');
 assert.strictEqual(groups[1].rows[0].annotation,session.annotations[2]);
 assert.equal(groups[1].rows[0].annotation.targets.length,2);
 assert.deepEqual(session,before);
});

test('two-axis evidence describes only the entity matching the selected atom',()=>{
 const session=fixture();
 session.annotations=[observation('crosspeak','h',[target('H1','h'),target('C1','c')],[{entity_id:'h',label:'H',mode:'exact',axis:'x'},{entity_id:'c',label:'C',mode:'ambiguous',axis:'y'}])];
 const row=molecularEvidenceGroups(session,[target('H1')])[0].rows[0];
 assert.equal(row.status,'Assigned');assert.deepEqual(row.evidence.map(e=>e.entity_id),['h']);
 assert.equal(row.annotation.evidence.length,2);
});

test('paired ambiguity remains explicit; unrelated and whole-molecule links do not leak into atom evidence',()=>{
 const session=fixture();
 session.annotations=[observation('paired','h',[target('H1','r'),target('H2','r')],[{entity_id:'r',label:'Pair',mode:'paired ambiguity'}]),observation('whole','h',[{molecule_id:'m'}])];
 const groups=molecularEvidenceGroups(session,[target('H1')]);
 assert.equal(groups[0].rows.length,1);assert.equal(groups[0].rows[0].status,'Alternative assignment');
 assert.equal(molecularEvidenceGroups(session,[{molecule_id:'m'}])[0].rows.length,2);
});

test('compact rows navigate to the unchanged source records, with no full annotation prose duplicated',()=>{
 globalThis.document=document;
 const session=fixture(),parent=document.createElement('div'),clicked=[];
 renderMolecularEvidenceIndex(parent,session,[target('C1')],null,a=>clicked.push(a));
 const section=parent.children[1],tab=parent.children[0].children[0];assert.equal(section.tag,'section');assert.equal(section.hidden,false);

 assert.equal(tab.textContent,'13C');
 assert.equal(tab.children[0].textContent,'1');
 assert.equal(tab.attributes['aria-label'],'13C · 1 observation');
 const button=section.children.find(n=>n.tag==='button');
 assert.match(button.title,/Carbon resonance/);
 assert.equal(button.children.find(n=>n.className==='evidence-row-status').textContent,'Ambiguous assignment');button.onclick();
 assert.strictEqual(clicked[0],session.annotations[2]);
 const text=JSON.stringify(parent);assert.ok(!text.includes('Detailed methods'));assert.ok(!text.includes('Full evidence'));
 assert.ok(text.includes('Finding candidate'));
 delete globalThis.document;
});

test('source tabs switch one panel at a time, retain exact observations, and support keyboard navigation',()=>{
 globalThis.document=document;
 const session=fixture();session.annotations[0].title='<img src=x onerror=bad>';
 const parent=document.createElement('div');
 renderMolecularEvidenceIndex(parent,session,[{molecule_id:'m',atom_ids:['H1','C1']}],null,()=>{});
 const [tabs,first,second]=parent.children;
 assert.deepEqual([first.hidden,second.hidden],[false,true]);
 tabs.children[1].onclick();
 assert.deepEqual([first.hidden,second.hidden],[true,false]);
 assert.equal(tabs.children[1].attributes['aria-selected'],'true');
 assert.equal(tabs.children[0].tabIndex,-1);
 let prevented=false;
 tabs.children[1].onkeydown({key:'ArrowRight',preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.equal(tabs.children[0].focused,true);
 assert.deepEqual([first.hidden,second.hidden],[false,true]);
 assert.equal(tabs.children[0].attributes['aria-controls'],first.id);
 assert.equal(first.attributes['aria-labelledby'],tabs.children[0].id);
 const rows=parent.children[1].children.filter(n=>n.tag==='button');assert.equal(rows.length,2);
 assert.equal(rows[0].children[1].textContent,'<img src=x onerror=bad>');
 assert.equal(rows[0].children[1].innerHTML,undefined);
 delete globalThis.document;
});

 test('entity paths stay in tooltips while cards retain distinct observations and visible uncertainty',()=>{
  globalThis.document=document;
  const session=fixture();
  session.annotations=['r1','r2'].map((entity,i)=>observation('obs'+i,'h',[target('H1',entity)],[{entity_id:entity,label:'Shared label',mode:i?'paired ambiguity':'collective'}]));
  const parent=document.createElement('div'),clicked=[];
  renderMolecularEvidenceIndex(parent,session,[target('H1')],null,a=>clicked.push(a));
  const cards=parent.children[1].children;
  assert.equal(cards.length,2);assert.ok(cards.every(c=>c.tag==='button'));
  for(const [i,card] of cards.entries()) {
   assert.match(card.title,/via Shared label/);
   assert.ok(!card.children.some(c=>c.textContent?.includes('Shared label')));
   card.onclick();assert.strictEqual(clicked[i],session.annotations[i]);
  }
  assert.ok(!cards[0].children.some(c=>c.className==='evidence-row-status'));
  assert.equal(cards[1].children.find(c=>c.className==='evidence-row-status').textContent,'Alternative assignment');
  delete globalThis.document;
 });
 test('repeated experiment labels retain their report group context',()=>{
  globalThis.document=document;
  const session=fixture();
  session.views[0].group_path=['Sample A'];session.views[2].label='1H';session.views[2].group_path=['Sample B'];
  const parent=document.createElement('div');
  renderMolecularEvidenceIndex(parent,session,[{molecule_id:'m',atom_ids:['H1','C1']}],null,()=>{});
  assert.deepEqual(parent.children[0].children.map(s=>s.textContent),['Sample A · 1H','Sample B · 1H']);
  delete globalThis.document;
 });

test('molecule heading and explanation are visible; dense information uses one native popover',()=>{
 globalThis.document=document;
 const session={molecules:{m:{label:'M',atoms:[{id:'a1',element:'C'}],explanation:'Proposed structure',details:'<b>Full reasoning</b>\nSecond line',stereo_notes:['Unspecified stereocentres: a1']}}};
 const whole=document.createElement('div');renderMoleculeInformation(whole,session,[{molecule_id:'m'}]);
 const info=whole.children[0],header=info.children[0],popup=header.children[2];
 assert.equal(header.children[0].textContent,'M');assert.equal(info.children[1].textContent,'Proposed structure');
 assert.equal(popup.attributes.popover,'auto');assert.strictEqual(header.children[1].popoverTargetElement,popup);
 assert.equal(header.children[1].attributes['aria-label'],'Additional information for M');
 assert.equal(header.children[1].textContent,'ⓘ');
 assert.equal(popup.children[0].textContent,'About M');
 assert.equal(popup.children[2].textContent,'<b>Full reasoning</b>\nSecond line');assert.equal(popup.children[2].innerHTML,undefined);
 assert.equal(popup.children[3].textContent,'Structure notes');
 for(const selected of [[target('a1')],[{molecule_id:'m',group_id:'g'}]]) {
  const parent=document.createElement('div');renderMoleculeInformation(parent,session,selected);
  const section=parent.children[0],header=section.children[0];
  assert.equal(section.children.length,1);assert.equal(header.children.length,3);
  assert.equal(header.children[0].textContent,selected[0].atom_ids ? 'M · C1' : 'M · g');
  assert.equal(header.children[2].children[0].textContent,'About M');
  assert.strictEqual(header.children[1].popoverTargetElement,header.children[2]);
  assert.ok(JSON.stringify(header.children[2]).includes('Full reasoning'));
  assert.ok(!JSON.stringify(section).includes('Proposed structure'));
 }
 session.molecules.m={label:'M',explanation:'',details:' '};
 const empty=document.createElement('div');renderMoleculeInformation(empty,session,[{molecule_id:'m'}]);
 assert.equal(empty.children[0].children[0].children.length,1);
 delete globalThis.document;
});
