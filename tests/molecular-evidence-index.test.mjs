import test from 'node:test';
import assert from 'node:assert/strict';
import {molecularEvidenceScopes,renderMolecularEvidenceSummary,molecularEvidenceGroups,renderMolecularEvidenceIndex,renderMoleculeInformation,molecularEvidenceTargets,molecularSiteChoices,evidenceSiteChoices} from '../plugins/specdeck/web/molecules.mjs';
const target=(atom,entity_id)=>({molecule_id:'m',atom_ids:[atom],...(entity_id?{entity_id}:{})});
const observation=(id,dataset_id,targets,evidence=[])=>({id,title:'Finding '+id,summary:'Full evidence',details:'Detailed methods',anchor:{dataset_id,kind:'point',coordinates:{x:[2]}},targets,evidence});
function fixture(){return {
 datasets:[{id:'h',axes:{x:{label:'1H',unit:'ppm'}}},{id:'c',axes:{x:{label:'13C',unit:'ppm'}}}],
 views:[{id:'h-wide',title:'1H',series:[{dataset_id:'h'}]},{id:'h-focus',title:'Focus',series:[{dataset_id:'h'}]},{id:'c',title:'13C',series:[{dataset_id:'c'}]}],
 annotations:[
 observation('direct','h',[target('H1')]),
 observation('resonance','h',[target('H1','r')],[{entity_id:'r',label:'Proton resonance',mode:'collective'}]),
 observation('candidate','c',[target('C1','c'),target('C2','c')],[{entity_id:'c',label:'Carbon resonance',mode:'ambiguous'}]),
 observation('other','h',[target('H9')]),
 ],
};}
const document={createElement(tag){return {tag,children:[],style:{},attributes:{},append(...children){this.children.push(...children);},setAttribute(k,v){this.attributes[k]=v;},getAttribute(k){return this.attributes[k];},replaceChildren(...children){this.children=children;},addEventListener(){},focus(){this.focused=true;}};}};

test('image evidence shares molecule cards and navigation without borrowing spectral axes', () => {
 globalThis.document=document;
 try {
  const session=fixture();
  session.views.push({id:'image',kind:'image',asset_id:'photo',title:'IR image'});
  session.annotations.push({id:'band',title:'Visible band',summary:'Image evidence',targets:[target('C1')],
   anchor:{asset_id:'photo',kind:'region',coordinates:{x:[0.1,0.2],y:[0.3,0.4]}}});
  const groups=molecularEvidenceGroups(session,[target('C1')],'image');
  assert.deepEqual(groups.map(g=>g.view.id),['c','image']);
  const scoped={...session,annotations:session.annotations.filter(a=>a.anchor.asset_id==='photo')};
  const parent=document.createElement('div'),clicked=[];
  renderMolecularEvidenceIndex(parent,scoped,[target('C1')],'image',a=>clicked.push(a),true);
  assert.equal(parent.children.length,1);
  const card=parent.children[0].children[0];
  assert.match(card.title,/Show in image/);
  assert.equal(card.children[0].textContent,'Visible band');
  assert.ok(!card.children.some(child=>child.className==='evidence-row-coordinates'));
  card.onclick();assert.equal(clicked[0].id,'band');
  assert.deepEqual(clicked[0].anchor.coordinates,{x:[0.1,0.2],y:[0.3,0.4]});
 } finally {delete globalThis.document;}
});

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
  assert.equal(cards[0].children.find(c=>c.className==='evidence-row-status').textContent,'Group assignment');
  assert.equal(cards[1].children.find(c=>c.className==='evidence-row-status').textContent,'Alternative assignment');
  delete globalThis.document;
 });
 test('repeated experiment labels retain their report group context',()=>{
  globalThis.document=document;
  const session=fixture();
  session.views[0].group_path=['Sample A'];session.views[2].title='1H';session.views[2].group_path=['Sample B'];
  const parent=document.createElement('div');
  renderMolecularEvidenceIndex(parent,session,[{molecule_id:'m',atom_ids:['H1','C1']}],null,()=>{});
  assert.deepEqual(parent.children[0].children.map(s=>s.textContent),['Sample A · 1H','Sample B · 1H']);
  delete globalThis.document;
 });

test('molecule explanations, details and structure notes remain intact without appearing in the human panel',()=>{
 globalThis.document=document;
 try {
  const session={molecules:{m:{title:'M',atoms:[{id:'a1',element:'C'}],explanation:'Proposed structure',details:'Full reasoning',stereo_notes:['Unspecified stereocentres: a1']}}};
  const before=structuredClone(session);
  for (const target of [{molecule_id:'m'},{molecule_id:'m',atom_ids:['a1']}]) {
   const parent=document.createElement('div');renderMoleculeInformation(parent,session,[target]);
   const info=parent.children[0],header=info.children[0];
   assert.equal(header.children.length,1);
   assert.equal(header.children[0].textContent,target.atom_ids ? 'M · C1' : 'M');
   assert.ok(!JSON.stringify(info).includes('Full reasoning'));
   assert.ok(!JSON.stringify(info).includes('Unspecified stereocentres'));
   assert.ok(!JSON.stringify(info).includes('Proposed structure'));
   const spectrumPanel=document.createElement('div');
   renderMoleculeInformation(spectrumPanel,session,[target],null,true);
   assert.equal(spectrumPanel.children.length,0);
   assert.deepEqual(session,before);
  }
 } finally {delete globalThis.document;}
});

test('site filters distinguish carbon and individual hydrogens without altering collective or ambiguous evidence',()=>{
 const session=fixture();
 session.molecules={m:{atoms:[{id:'C1',element:'C'},{id:'H1',element:'H',bonded_to:['C1']},{id:'H2',element:'H',bonded_to:['C1']},{id:'H9',element:'H',bonded_to:['C9']}]}};
 const site=[target('C1')],before=structuredClone(site);
 assert.deepEqual(molecularEvidenceTargets(session,site)[0].atom_ids,['C1','H1','H2']);
 assert.deepEqual(molecularEvidenceTargets(session,site,['C1'])[0].atom_ids,['C1']);
 assert.deepEqual(molecularEvidenceTargets(session,site,['H2'])[0].atom_ids,['H2']);
 assert.deepEqual(molecularEvidenceTargets(session,[target('H1')])[0].atom_ids,['H1']);
 assert.deepEqual(molecularEvidenceTargets(session,site,['H9'])[0].atom_ids,['C1','H1','H2']);
 assert.deepEqual(site,before);
 session.annotations=[observation('h1','h',[target('H1')]),observation('h2','h',[target('H2')]),observation('shared','h',[target('H1','r'),target('H2','r')],[{entity_id:'r',mode:'ambiguous'}])];
 const rows=molecularEvidenceGroups(session,molecularEvidenceTargets(session,site,['H2']))[0].rows;
 assert.deepEqual(rows.map(r=>r.annotation.id),['h2','shared']);
 assert.equal(rows[1].status,'Ambiguous assignment');assert.strictEqual(rows[1].annotation,session.annotations[2]);
});

function chipFixture() {
 return {molecules:{m:{title:'M',atoms:[{id:'a1',element:'C'},{id:'a2',element:'H',bonded_to:['a1']},{id:'a3',element:'H',bonded_to:['a1']},{id:'a4',element:'H',bonded_to:['a1']}]}},annotations:[
 observation('shared','h',[target('a2','r'),target('a3','r'),target('a4','r')],[{entity_id:'r',mode:'ambiguous'}])],
 datasets:fixture().datasets,views:fixture().views};
}

test('hydrogens group only with identical observation and entity paths, without mutating evidence',()=>{
 const session=chipFixture(),before=structuredClone(session);
 assert.deepEqual(molecularSiteChoices(session,target('a1')), [{atomIds:['a1'],label:'C1'},{atomIds:['a2','a3','a4'],label:'H1'}]);
 const filtered=molecularEvidenceTargets(session,[target('a1')],['a2','a3','a4']);
 const rows=molecularEvidenceGroups(session,filtered)[0].rows;
 assert.equal(rows.length,1);assert.strictEqual(rows[0].annotation,session.annotations[0]);assert.equal(rows[0].status,'Ambiguous assignment');
 assert.deepEqual(session,before);
 session.annotations.push(observation('individual','h',[target('a2')]));
 assert.deepEqual(molecularSiteChoices(session,target('a1')).map(c=>c.atomIds),[['a1'],['a2'],['a3','a4']]);
 session.annotations[0].targets[2].entity_id='different';
 assert.deepEqual(molecularSiteChoices(session,target('a1')).map(c=>c.atomIds),[['a1'],['a2'],['a3'],['a4']]);
 // A direct path and an entity path to the same observation remain distinct.
 delete session.annotations[0].targets[2].entity_id;
 assert.equal(molecularSiteChoices(session,target('a1')).length,4);
 // Explicit hydrogen selection never expands to its siblings.
 assert.deepEqual(molecularSiteChoices(session,target('a2')),[{atomIds:['a2'],label:'H1a'}]);
});

test('grouped chips select explicit sites and clicking an active chip preserves the selection',()=>{
 globalThis.document=document;
 const session=chipFixture(),clicked=[],site=[target('a1')];
 session.annotations.push(observation('carbon','c',[target('a1')]));
 const render=atomIds=>{
  const parent=document.createElement('div');
  renderMoleculeInformation(parent,session,site,{atomIds,onSelect:(ids,key)=>clicked.push([ids,key])});
  const header=parent.children[0].children[0];
  assert.equal(header.children[0].textContent,'M');
  return header.children[1].children;
 };
 let chips=render(null);
 assert.deepEqual(chips.map(c=>c.textContent),['Selection','C1','H1']);
 assert.deepEqual(chips.map(c=>c.attributes['aria-pressed']),['true','false','false']);
 chips[2].onclick();
 assert.deepEqual(clicked.pop(),[['a2','a3','a4'],'a2,a3,a4']);
 chips=render(['a2','a3','a4']);
 assert.deepEqual(chips.map(c=>c.attributes['aria-pressed']),['false','false','true']);
 assert.match(chips[2].title,/Atom IDs: a2, a3, a4 · shared evidence/);
 chips[2].onclick();assert.equal(clicked.length,0);
 chips[1].onclick();assert.deepEqual(clicked.pop(),[['a1'],'a1']);
 chips=render(['a1']);chips[1].onclick();assert.equal(clicked.length,0);
 chips[0].onclick();assert.deepEqual(clicked.pop(),[null,null]);
 assert.deepEqual(molecularEvidenceTargets(session,site,null)[0].atom_ids,['a1','a2','a3','a4']);
 delete globalThis.document;
});


test('parent hydrogen labels stay tied to atom IDs across partial grouping and reordered data',()=>{
 const session=chipFixture();
 session.annotations.push(observation('individual','h',[target('a2')]));
 assert.deepEqual(molecularSiteChoices(session,target('a1')).map(c=>c.label),['C1','H1a','H1b/H1c']);
 const before=molecularSiteChoices(session,target('a1'));
 session.molecules.m.atoms.reverse();session.annotations.reverse();
 for(const a of session.annotations) a.targets.reverse();
 assert.deepEqual(molecularSiteChoices(session,target('a1')),before);
 for(const [id,label] of [['a2','H1a'],['a3','H1b'],['a4','H1c']])
  assert.deepEqual(molecularSiteChoices(session,target(id)),[{atomIds:[id],label}]);
 session.annotations=[];
 assert.deepEqual(molecularSiteChoices(session,target('a1')).map(c=>c.label),['C1','H1']);
});

test('single hydrogens and heteroatom attachments use the parent number; detached and bridging H retain IDs',()=>{
 const session={annotations:[],molecules:{m:{atoms:[
 {id:'a10',element:'N'},{id:'a2',element:'O'},
 {id:'a11',element:'H',bonded_to:['a10']},{id:'a3',element:'H',bonded_to:['a2']},
 {id:'a12',element:'H',bonded_to:['a10','a2']},{id:'a13',element:'H',bonded_to:[]}
 ]}}};
 assert.deepEqual(molecularSiteChoices(session,target('a11')),[{atomIds:['a11'],label:'H10'}]);
 assert.deepEqual(molecularSiteChoices(session,target('a3')),[{atomIds:['a3'],label:'H2'}]);
 assert.deepEqual(molecularSiteChoices(session,target('a12')),[{atomIds:['a12'],label:'H12'}]);
 assert.deepEqual(molecularSiteChoices(session,target('a13')),[{atomIds:['a13'],label:'H13'}]);
});

test('hydrogen suffixes follow numeric ID order, not lexicographic order or observation order',()=>{
 const session={annotations:[observation('one','h',[target('a9')])],molecules:{m:{atoms:[
 {id:'a1',element:'C'},{id:'a10',element:'H',bonded_to:['a1']},{id:'a9',element:'H',bonded_to:['a1']}
 ]}}};
 assert.deepEqual(molecularSiteChoices(session,target('a1')).map(c=>c.label),['C1','H1a','H1b']);
 assert.deepEqual(molecularSiteChoices(session,target('a10')),[{atomIds:['a10'],label:'H1b'}]);
});

test('multi-atom selections retain clickable site tabs and restore combined evidence',()=>{
 globalThis.document=document;
 try {
  const session=chipFixture();
  session.molecules.m.atoms.push({id:'a10',element:'C'},{id:'a11',element:'H',bonded_to:['a10']});
  session.annotations.push(observation('carbon1','c',[target('a1')]),observation('carbon10','c',[target('a10')]),observation('hydrogen10','h',[target('a11')]));
  const sites=[{molecule_id:'m',atom_ids:['a1','a10']}],clicked=[];
  const render=atomIds=>{
   const parent=document.createElement('div');
   renderMoleculeInformation(parent,session,sites,{atomIds,moleculeId:'m',onSelect:(...args)=>clicked.push(args)});
   const header=parent.children[0].children[0];
   assert.equal(header.children[0].textContent,'M');
   return header.children[1].children;
  };
  let chips=render(null);
  assert.deepEqual(chips.map(c=>c.textContent),['Selection','C1','H1','C10','H10']);
  assert.ok(chips.every(c=>c.tag==='button' && c.className==='molecule-site-chip'));
  chips[4].onclick();assert.deepEqual(clicked.pop(),[['a11'],'a11','m']);
  assert.deepEqual(molecularEvidenceTargets(session,sites,['a11'],'m'),[{molecule_id:'m',atom_ids:['a11']}]);
  chips=render(['a11']);assert.equal(chips[4].attributes['aria-pressed'],'true');
  chips[4].onclick();assert.equal(clicked.length,0);
  chips[0].onclick();assert.deepEqual(clicked.pop(),[null,null,null]);
  assert.deepEqual(molecularEvidenceTargets(session,sites,null,'m')[0].atom_ids,['a1','a10','a2','a3','a4','a11']);
 } finally { delete globalThis.document; }
});

test('site tabs scope filtering and active state to the molecule when atom IDs repeat',()=>{
 globalThis.document=document;
 try {
  const session=chipFixture();session.molecules.n=structuredClone(session.molecules.m);session.molecules.n.title='N';
  session.annotations.push(observation('carbon','c',[target('a1')]));
  session.annotations.push(...session.annotations.map(a=>({...a,id:a.id+'-n',targets:a.targets.map(t=>({...t,molecule_id:'n'}))})));
  const sites=[target('a1'),{molecule_id:'n',atom_ids:['a1']}],parent=document.createElement('div'),clicked=[];
  renderMoleculeInformation(parent,session,sites,{atomIds:['a1'],moleculeId:'n',onSelect:(...args)=>clicked.push(args)});
  const chips=parent.children.map(s=>s.children[0].children[1].children[1]);
  assert.deepEqual(chips.map(c=>c.attributes['aria-pressed']),['false','true']);
  chips[0].onclick();assert.deepEqual(clicked.pop(),[['a1'],'a1','m']);
  assert.deepEqual(molecularEvidenceTargets(session,sites,['a1'],'n'),[{molecule_id:'n',atom_ids:['a1']}]);
  assert.equal(molecularEvidenceTargets(session,sites,null,'n').length,2);
 } finally { delete globalThis.document; }
});

test('spectrum evidence shows local cards without experiment tabs and preserves exact source records',async()=>{
 const {annotationsForView}=await import('../plugins/specdeck/web/view-group-model.mjs');
 globalThis.document=document;
 try {
  const session=fixture(),before=structuredClone(session),view=session.views[1];
  view.x={range:[8,9]}; // Observations outside the current framing remain navigable.
  const annotations=annotationsForView(session,view),parent=document.createElement('div'),clicked=[];
  renderMolecularEvidenceIndex(parent,{...session,annotations},[target('H1'),target('C1')],view.id,a=>clicked.push(a),true);
  assert.equal(parent.children.length,1);
  const panel=parent.children[0];assert.equal(panel.attributes.role,'group');
  assert.equal(panel.attributes['aria-labelledby'],undefined);
  assert.equal(panel.children.length,2);
  panel.children[0].onclick();assert.strictEqual(clicked[0],session.annotations[0]);
  assert.deepEqual(session.annotations,before.annotations);
  const empty=document.createElement('div');
  renderMolecularEvidenceIndex(empty,{...session,annotations},[target('C1')],view.id,()=>{},true);
  assert.equal(empty.children[0].textContent,'No linked observations in this spectrum.');
  assert.strictEqual(annotationsForView(session,{kind:'molecules'}),session.annotations);
 } finally {delete globalThis.document;}
});

test('overlay navigation retains all displayed sources and authored trace labels',async()=>{
 const {annotationsForView}=await import('../plugins/specdeck/web/view-group-model.mjs');
 globalThis.document=document;
 try {
  const session=fixture(),view={id:'overlay',series:[{dataset_id:'h',label:'Measured'},{dataset_id:'c',label:'Reference'}]};
  session.views.push(view);session.annotations.push(observation('excluded','other',[target('H1')]));
  const parent=document.createElement('div');
  renderMolecularEvidenceIndex(parent,{...session,annotations:annotationsForView(session,view)},[target('H1'),target('C1')],view.id,()=>{},true);
  assert.deepEqual(parent.children[0].children.map(c=>c.textContent),['Measured','Reference']);
  assert.equal(parent.children[2].children[0].children.find(c=>c.className==='evidence-row-status').textContent,'Ambiguous assignment');
 } finally {delete globalThis.document;}
});

test('spectrum atom choices omit unrelated sites and redundant selectors without inferring element rules',()=>{
 globalThis.document=document;
 try {
  const session=chipFixture(),sites=[target('a1')];
  session.annotations.push(observation('carbon','c',[target('a1')]));
  const local=session.annotations.filter(a=>a.anchor.dataset_id==='h');
  const render=annotations=>{
   const parent=document.createElement('div');
   renderMoleculeInformation(parent,session,sites,{annotations,onSelect(){}});
   return parent.children[0].children[0];
  };
  let header=render(local);
  assert.equal(header.children.length,1);assert.equal(header.children[0].textContent,'M · H1');
  assert.equal(render([]).children.length,1);
  // The Components view still offers both the carbon and its grouped hydrogens.
  assert.deepEqual(render(null).children[1].children.map(c=>c.textContent),['Selection','C1','H1']);
  // Explicit carbon evidence in this dataset must be retained.
  assert.deepEqual(render([...local,session.annotations[1]]).children[1].children.map(c=>c.textContent),['Selection','C1','H1']);
  // Different hydrogen evidence remains separately selectable with stable labels.
  session.annotations.push(observation('separate','h',[target('a2')]));
  header=render(session.annotations.filter(a=>a.anchor.dataset_id==='h'));
  assert.deepEqual(header.children[1].children.map(c=>c.textContent),['Selection','H1a','H1b/H1c']);
 } finally {delete globalThis.document;}
});

 test('evidence cards use the same classification colour as their diamond',()=>{
  globalThis.document=document;
  for(const [classification,color] of [['analyte','#0f766e'],['non-analyte','#dc2626'],[undefined,'#72777b']]) {
   const session=fixture();session.annotations[2].classification=classification;
   const parent=document.createElement('div');
   renderMolecularEvidenceIndex(parent,session,[target('C1')],null,()=>{});
   assert.equal(parent.children[1].children[0].style.color,color);
  }
  delete globalThis.document;
 });


test('split spectrum omits molecule headings and empty headers while retaining site controls',()=>{
 globalThis.document=document;
 try {
  const session={molecules:{m:{title:'Molecule name',atoms:[{id:'a1',element:'C'},{id:'a2',element:'H',bonded_to:['a1']}]}},annotations:[]};
  session.annotations.push(observation('carbon','c',[target('a1')]),observation('hydrogen','h',[target('a2')]));
  const before=structuredClone(session),clicked=[];
  const whole=document.createElement('div');
  renderMoleculeInformation(whole,session,[{molecule_id:'m'}],null,true);
  assert.equal(whole.children.length,0);
  const sites=[{molecule_id:'m',atom_ids:['a1']}];
  const options={onSelect:(...args)=>clicked.push(args)};
  const split=document.createElement('div'),components=document.createElement('div');
  const navigation=document.createElement('div');
  renderMoleculeInformation(split,session,sites,{...options,showScope:true,onAll(){},onScope(){}},true,navigation);
  assert.equal(navigation.children.length,0);
  renderMoleculeInformation(components,session,sites,options);
  const header=split.children[0].children[0],fullHeader=components.children[0].children[0];
  assert.equal(header.children.length,1);
  assert.equal(header.children[0].className,'molecule-site-chips');
  assert.deepEqual(header.children[0].children.map(c=>c.textContent),['C1','H1']);
  header.children[0].children[1].onclick();assert.deepEqual(clicked,[[['a2'],'a2','m']]);
  assert.equal(fullHeader.children[0].textContent,'Molecule name');
  assert.deepEqual(session,before);
 } finally {delete globalThis.document;}
});


test('spectrum filters compare observation identities, preserve separate proton evidence across spectrum and molecule views',()=>{
 globalThis.document=document;
 try {
  const site=target('a1'), session={molecules:{m:{title:'M',atoms:[
   {id:'a1',element:'C'},{id:'a2',element:'H',bonded_to:['a1']},{id:'a3',element:'H',bonded_to:['a1']}
  ]}},annotations:[
   observation('cross-a','hsqc',[target('a1','carbon'),target('a2','ha')]),
   observation('cross-b','hsqc',[target('a1','carbon'),target('a3','hb')]),
   observation('other','ir',[target('a2')]),
  ]};
  const before=structuredClone(session), local=session.annotations.slice(0,2);
  assert.deepEqual(evidenceSiteChoices(session,site,local).map(c=>c.label),['C1','H1a','H1b']);
  // Same coordinates or title do not make distinct observations the same evidence.
  assert.deepEqual(local[0].anchor,local[1].anchor);
  const one=[local[0]];
  assert.deepEqual(evidenceSiteChoices(session,site,one),[{label:'C1 / H1a',atomIds:['a1','a2']}]);
  const empty=document.createElement('div');
  renderMoleculeInformation(empty,session,[site],{annotations:one,onSelect(){}},true);
  assert.equal(empty.children.length,0);
  assert.deepEqual(evidenceSiteChoices(session,site,[]),[]);
  const clicked=[],parent=document.createElement('div');
  renderMoleculeInformation(parent,session,[site],{annotations:local,atomIds:['a2'],moleculeId:'m',onSelect:(...v)=>clicked.push(v)},true);
  const buttons=parent.children[0].children[0].children[0].children;
  assert.equal(buttons[1].attributes['aria-pressed'],'true');buttons[1].onclick();
  assert.deepEqual(clicked,[[null,'a2','m']]);
  const components=document.createElement('div');
  renderMoleculeInformation(components,session,[site],{onSelect(){}});
  assert.deepEqual(components.children[0].children[0].children[1].children.map(c=>c.textContent),['Selection','C1','H1a','H1b']);
  assert.deepEqual(session,before);
 } finally {delete globalThis.document;}
});

test('identical options merge their exact atom IDs when another distinct choice remains',()=>{
 const session={molecules:{m:{atoms:[{id:'a1',element:'C'},{id:'a2',element:'H',bonded_to:['a1']},{id:'a3',element:'H',bonded_to:['a1']}]}},annotations:[
  observation('shared','hsqc',[target('a1'),target('a2')]),observation('separate','hsqc',[target('a3')])
 ]};
 assert.deepEqual(evidenceSiteChoices(session,target('a1'),session.annotations),[
  {label:'C1 / H1a',atomIds:['a1','a2']},{label:'H1b',atomIds:['a3']}
 ]);
});

test('Components and schemes suppress empty and identical filters but retain distinct evidence', async()=>{
 const {annotationsForView}=await import('../plugins/specdeck/web/view-group-model.mjs');
 globalThis.document=document;
 try {
  for (const kind of ['molecules','scheme']) {
   const session=chipFixture(),sites=[target('a1')];
   session.molecules.m.title='A long molecule name that must remain complete';
   const render=()=>{
    const parent=document.createElement('div');
    renderMoleculeInformation(parent,session,sites,{annotations:annotationsForView(session,{kind}),onSelect(){}});
    return parent.children[0].children[0];
   };
   session.annotations=[];
   let header=render();
   assert.equal(header.children.length,1);
   assert.equal(header.children[0].textContent,session.molecules.m.title);
   session.annotations=[observation('shared','h',[target('a1'),target('a2'),target('a3'),target('a4')])];
   assert.equal(render().children.length,1);
   session.annotations.push(observation('carbon','c',[target('a1')]));
   header=render();
   assert.deepEqual(header.children[1].children.map(c=>c.textContent),['Selection','C1','H1']);
   session.annotations=[observation('carbon','c',[target('a1')])];
   assert.equal(render().children.length,1);
  }
 } finally {delete globalThis.document;}
});


test('empty molecular summary lists unique linked sources without observation counts across repeated scheme occurrences',()=>{
 globalThis.document=document;
 try {
  const session=fixture();
  session.annotations.push(observation('elsewhere','h',[{molecule_id:'other'}]));
  session.annotations.push({...observation('area','h',[{molecule_id:'m'}]),integral:{}});
  session.views.push({id:'ir',kind:'image',asset_id:'ir-image',title:'IR image'});
  session.annotations.push({id:'band',anchor:{asset_id:'ir-image'},targets:[{molecule_id:'m'},{molecule_id:'other'}]});
  const before=structuredClone(session);
  for (const view of [
   {id:'components',kind:'molecules',molecule_ids:['m']},
   {id:'scheme',kind:'scheme',items:[{id:'a',kind:'molecule',molecule_id:'m'},{id:'b',kind:'molecule',molecule_id:'m'}]},
  ]) {
   const parent=document.createElement('div');renderMolecularEvidenceSummary(parent,session,view);
   const children=parent.children[0].children;
   assert.equal(children[2].children[0].textContent,'1H · 13C · IR image');
   assert.equal(children.length,3);
   assert.deepEqual(session,before);
  }
 } finally {delete globalThis.document;}
});

test('integral-bearing observations alone supply molecular summary sources and prompt',()=>{
 globalThis.document=document;
 try {
  const session=fixture();
  session.annotations=[{...observation('area','h',[{molecule_id:'m'}]),integral:{mode:'computed'}}];
  const before=structuredClone(session);
  for(const view of [
   {id:'components',kind:'molecules',molecule_ids:['m']},
   {id:'scheme',kind:'scheme',items:[{id:'a',kind:'molecule',molecule_id:'m'},{id:'b',kind:'molecule',molecule_id:'m'}]},
  ]) {
   const parent=document.createElement('div');renderMolecularEvidenceSummary(parent,session,view);
   const children=parent.children[0].children;
   assert.equal(children[1].children[0].textContent,'Select an atom or molecule to explore its evidence.');
   assert.equal(children[2].children[0].textContent,'1H');
   assert.deepEqual(session,before);
  }
 } finally {delete globalThis.document;}
});

test('molecular summary truncates source lists and handles absent evidence',()=>{
 globalThis.document=document;
 try {
  const session=fixture();
  for(let i=0;i<5;i++) {
   session.datasets.push({id:'extra'+i});session.views.push({id:'extra'+i,title:'Source '+i,series:[{dataset_id:'extra'+i}]});
   session.annotations.push(observation('extra'+i,'extra'+i,[target('H1')]));
  }
  const view={id:'molecules',kind:'molecules',molecule_ids:['m']};
  const parent=document.createElement('div');renderMolecularEvidenceSummary(parent,session,view);
  const children=parent.children[0].children;
  assert.equal(children[2].children[0].textContent,'1H · 13C · Source 0 · Source 1 · +3');
  assert.equal(children.length,3);
  const empty=document.createElement('div');renderMolecularEvidenceSummary(empty,session,{...view,molecule_ids:['absent']});
  assert.equal(empty.children[0].children[1].children[0].textContent,'No linked observations yet.');
  assert.equal(empty.children[0].children[2].children.length,0);
 } finally {delete globalThis.document;}
});


test('whole-molecule scope excludes atom and group assignments while preserving original records and paths',()=>{
 const session=fixture();
 const whole=observation('whole','h',[{molecule_id:'m',entity_id:'molecular'},target('C1','atomic')],
  [{entity_id:'molecular',mode:'exact'},{entity_id:'atomic',mode:'exact'}]);
 session.annotations.push(whole,observation('group','h',[{molecule_id:'m',group_id:'g',atom_ids:['C1']}]),
  observation('unrelated','h',[{molecule_id:'n'}]));
 const before=structuredClone(session);
 const groups=molecularEvidenceGroups(session,[{molecule_id:'m'}],'h-wide',true);
 assert.equal(groups.length,1);assert.equal(groups[0].rows.length,1);
 assert.strictEqual(groups[0].rows[0].annotation,whole);
 assert.deepEqual(groups[0].rows[0].evidence.map(e=>e.entity_id),['molecular']);
 assert.deepEqual(session,before);
});

test('empty atom selections fall back to whole-molecule evidence without overriding nonempty atom evidence',()=>{
 const session=fixture(),atom=[target('Cl')],molecule=[{molecule_id:'m'}];
 assert.equal(molecularEvidenceScopes(session,atom).show,false);
 assert.equal(molecularEvidenceScopes(session,atom).fallback,false);
 session.annotations.push(observation('whole','h',molecule));
 const empty=molecularEvidenceScopes(session,atom);
 assert.equal(empty.show,false);assert.equal(empty.selectedCount,0);assert.equal(empty.wholeCount,1);
 assert.equal(empty.atomSelection,true);assert.equal(empty.fallback,true);
 assert.equal(molecularEvidenceScopes(session,[target('H1')]).fallback,false);
 assert.equal(molecularEvidenceScopes(session,[target('H1')]).show,true);
 const all=molecularEvidenceScopes(session,molecule);
 assert.equal(all.show,true);assert.equal(all.atomSelection,false);assert.equal(all.fallback,false);
 session.annotations=session.annotations.filter(a=>a.id==='whole');
 assert.equal(molecularEvidenceScopes(session,molecule).show,false);
 session.annotations[0].targets.push(target('Cl'));
 assert.equal(molecularEvidenceScopes(session,atom).show,false);
 // A joint observation is counted once even when more than one molecule matches.
 session.annotations[0].targets.push({molecule_id:'n'});
 assert.equal(molecularEvidenceScopes(session,[...molecule,{molecule_id:'n'}]).wholeCount,1);
});

test('Whole-molecule evidence is one count-free control beside atom filters and remains available when active',()=>{
 globalThis.document=document;
 try {
  const session=fixture();session.molecules={m:{title:'M',atoms:[{id:'C1',element:'C'},{id:'H1',element:'H',bonded_to:['C1']}]}};
  const clicks=[];
  for(const wholeEvidence of [false,true]) {
   const parent=document.createElement('div');
   renderMoleculeInformation(parent,session,[target('C1')],{showScope:true,wholeEvidence,
    annotations:session.annotations,atomIds:['C1'],onSelect:ids=>clicks.push(ids),onScope:()=>clicks.push('molecule')});
   const header=parent.children[0].children[0],row=header.children[1];
   assert.equal(header.children.length,2);
   assert.equal(row.className,'molecule-site-chips');
   const button=row.children.at(-1);
   assert.equal(button.textContent,'Molecule');assert.equal(button.attributes['aria-pressed'],String(wholeEvidence));
   assert.equal(row.children.length,4);
   assert.equal(row.children[1].attributes['aria-pressed'],String(!wholeEvidence));
   button.onclick();row.children[1].onclick();
  }
  assert.deepEqual(clicks,['molecule','molecule',['C1']]);
  const empty=document.createElement('div');
  session.molecules.m.atoms.push({id:'Cl',element:'Cl'});
  renderMoleculeInformation(empty,session,[target('Cl')],{showScope:false,wholeEvidence:true,annotations:[],onScope(){}});
  assert.equal(empty.children[0].children[0].children.length,1);
  const whole=document.createElement('div');
  renderMoleculeInformation(whole,session,[{molecule_id:'m'}],{showScope:false,annotations:session.annotations});
  assert.equal(whole.children[0].children[0].children.length,1);
 }finally{delete globalThis.document;}
});


test('Selection combines selected atoms and attached hydrogens, deduplicating shared observations and excluding whole-only evidence',()=>{
 const session=chipFixture();
 session.datasets=[{id:'h'},{id:'c'}];session.views=[];
 session.annotations.push(observation('carbon','c',[target('a1')]),observation('joint','h',[target('a1'),target('a2')]),observation('whole','h',[{molecule_id:'m'}]));
 const selected=molecularEvidenceTargets(session,[target('a1')]);
 const groups=molecularEvidenceGroups(session,selected);
 const ids=groups.flatMap(g=>g.rows.map(r=>r.annotation.id));
 assert.ok(ids.includes('carbon'));assert.ok(ids.includes('joint'));
 assert.equal(ids.filter(id=>id==='joint').length,1);assert.ok(!ids.includes('whole'));
 assert.deepEqual(selected[0].atom_ids,['a1','a2','a3','a4']);
});

test('atom and experiment controls share navigation while retaining separate accessible groups and cards',()=>{
 globalThis.document=document;
 try {
  const session=chipFixture();
  session.datasets=[{id:'h',axes:{x:{label:'1H',unit:'ppm'}}},{id:'c',axes:{x:{label:'13C',unit:'ppm'}}}];
  session.views=[{id:'components',kind:'molecules'},{id:'h',kind:'spectrum',series:[{dataset_id:'h'}]},{id:'c',kind:'spectrum',series:[{dataset_id:'c'}]}];
  session.annotations.push(observation('carbon','c',[target('a1')]));
  const details=document.createElement('div'),navigation=document.createElement('div');
  renderMoleculeInformation(details,session,[target('a1')],{atomIds:['a1'],showScope:true,wholeEvidence:false,onSelect(){},onScope(){}},false,navigation);
  details.append(navigation);
  renderMolecularEvidenceIndex(details,session,[target('a1')],'components',()=>{},false,false,navigation);
  assert.equal(details.children[0].children[0].children.length,1); // Heading only.
  assert.deepEqual(navigation.children.map(n=>n.attributes.role),['group','tablist']);
  assert.equal(navigation.children[0].children[0].attributes['aria-label'],'Evidence scope: C1');
  assert.equal(navigation.children[0].children[1].children.at(-1).textContent,'Molecule');
  assert.equal(navigation.children[1].children[0].attributes['aria-selected'],'true');
  assert.equal(details.children.at(-1).attributes.role,'tabpanel');
 } finally {delete globalThis.document;}
});


test('named groups retain their identity through projection and exclude overlapping atom or other-group evidence',async()=>{
 const {projectedAnnotations}=await import('../plugins/specdeck/src/evidence.mjs');
 const molecule={title:'M',atoms:[{id:'a1',element:'C'},{id:'a2',element:'O'},{id:'a3',element:'H',bonded_to:['a1']}],groups:{
  carbonyl:{label:'Carbonyl',atom_ids:['a1','a2']},overlap:{label:'Other group',atom_ids:['a1','a2']},unused:{label:'Unused',atom_ids:['a3']}
 }};
 const group={molecule_id:'m',group_id:'carbonyl'};
 const direct=observation('band','ir',[group]);
 const entity=observation('linked-band','ir',[]);entity.entities=[{entity_id:'vibration'}];
 const doc={annotations:[direct,entity,observation('atom','h',[target('a1')]),observation('other','ir',[{molecule_id:'m',group_id:'overlap'}]),observation('whole','ir',[{molecule_id:'m'}])],entities:[{id:'vibration',assignment:{mode:'collective',targets:[group]}}]};
 const session={molecules:{m:molecule},datasets:[{id:'ir'},{id:'h'}],views:[],annotations:projectedAnnotations({doc,molecules:new Map([['m',molecule]])})};
 const targets=[{...group,atom_ids:['a1','a2']}];
 assert.deepEqual(targets,[{...group,atom_ids:['a1','a2']}]);
 assert.deepEqual(molecularEvidenceTargets(session,targets),targets); // Do not expand named groups to attached H.
 const rows=molecularEvidenceGroups(session,targets).flatMap(g=>g.rows);
 assert.deepEqual(rows.map(r=>r.annotation.id),['band','linked-band']);
 assert.equal(rows[1].evidence[0].entity_id,'vibration');
 assert.ok(molecularEvidenceGroups(session,[target('a1')]).flatMap(g=>g.rows).some(r=>r.annotation.id==='band'));
});




test('atom and molecule menus omit group entries while retaining all evidence and molecule filters',()=>{
 globalThis.document=document;
 try {
  const session={molecules:{m:{title:'M',atoms:[{id:'a1',element:'C'},{id:'a2',element:'C'},{id:'a3',element:'O'}],groups:{ring:{label:'Ring',atom_ids:['a1','a2']},ether:{label:'Ether',atom_ids:['a2','a3']}}}},annotations:[
   observation('ring','ir',[{molecule_id:'m',group_id:'ring',atom_ids:['a1','a2']}]),
   observation('ether','ir',[{molecule_id:'m',group_id:'ether',atom_ids:['a2','a3']}]),
   observation('whole','ir',[{molecule_id:'m'}])
  ]};
  const clicked=[];
  const menu=(targets,extra={})=>{
   const parent=document.createElement('div');
   renderMoleculeInformation(parent,session,targets,{showScope:true,onAll:id=>clicked.push(id),onScope(){},onSelect(){},...extra});
   return parent.children[0].children[0].children[1].children;
  };
  let rows=menu([target('a1')]);
  assert.deepEqual(rows.map(r=>r.textContent),['Selection','Molecule','All evidence']);
  rows.find(r=>r.textContent==='All evidence').onclick();assert.deepEqual(clicked,['m']);
  rows=menu([{molecule_id:'m'}]);
  assert.deepEqual(rows.map(r=>r.textContent),['Molecule','All evidence']);
  rows=menu([{molecule_id:'m',atom_ids:['a1','a2']}]);
  assert.ok(!rows.some(r=>r.textContent==='Ring'||r.textContent==='Ether'));
 } finally {delete globalThis.document;}
});

test('a molecule without evidence has no dropdown, while evidence on another atom remains reachable',()=>{
 globalThis.document=document;
 try {
  const session={molecules:{m:{title:'No evidence yet',atoms:[{id:'a1',element:'C'},{id:'a2',element:'C'}]}},
   annotations:[observation('unrelated','h',[{molecule_id:'other',atom_ids:['a1']}])]};
  const render=()=>{
   const parent=document.createElement('div'),navigation=document.createElement('div');
   renderMoleculeInformation(parent,session,[target('a1')],{onAll(){},onSelect(){}},false,navigation);
   return {parent,navigation};
  };
  let result=render();
  assert.equal(result.navigation.children.length,0);
  assert.equal(result.parent.children[0].children[0].children[0].textContent,'No evidence yet');
  session.annotations.push(observation('other-atom','h',[target('a2')]));
  result=render();
  assert.equal(result.navigation.children.length,1);
  assert.ok(result.navigation.children[0].children[1].children.some(row=>row.textContent==='All evidence'));
 } finally {delete globalThis.document;}
});


test('molecular headings retain their molecule identity for note controls',()=>{
 globalThis.document=document;
 try {
  const session={molecules:{first:{title:'Same name'},second:{title:'Same name'}}};
  const parent=document.createElement('div');
  const headings=renderMoleculeInformation(parent,session,[{molecule_id:'first'},{molecule_id:'second'}]);
  assert.deepEqual([...headings.keys()],['first','second']);
  assert.notEqual(headings.get('first'),headings.get('second'));
  assert.equal(headings.get('first'),parent.children[0].children[0].children[0]);
  assert.equal(headings.get('second'),parent.children[1].children[0].children[0]);
  const compact=renderMoleculeInformation(document.createElement('div'),session,[{molecule_id:'first'}],null,true);
  assert.equal(compact.size,0);
 } finally {delete globalThis.document;}
});
