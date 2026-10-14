import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutScheme,validateScheme} from '../plugins/specdeck-dev/web/scheme-model.mjs';
import {renderSchemeSVG,arrowSVG} from '../plugins/specdeck-dev/web/scheme-svg.mjs';
import {pathsCross,pathAt} from '../plugins/specdeck-dev/web/scheme-geometry.mjs';
import {reactionSchemes} from './fixtures/reaction-schemes.mjs';
const item=(id,x,y)=>({id,kind:'text',text:id,size:[50,30],position:[x,y]});
const edge=(id,a,b,via)=>({id,from:{item:a},to:{item:b},...(via?{via}:{})});

for(const fixture of reactionSchemes)test(`${fixture.name}: real graph retains all occurrences, clears routes and is deterministic`,()=>{
 const before=JSON.stringify(fixture);
 for(const viewport of [{width:1000,height:650},{width:500,height:800}]){
  const l=layoutScheme(fixture.view,fixture.molecules,[],viewport);
  assert.deepEqual(l.warnings,[]);
  assert.equal(l.items.length,fixture.view.items.length);
  assert.deepEqual(l.connections.map(c=>c.id),fixture.view.connections.map(c=>c.id));
  assert.deepEqual(layoutScheme(fixture.view,fixture.molecules,[],viewport),l);
  if(fixture.name==='suzuki'){
   const radius=l.connections.find(c=>c.arc).arc.radius;
   for(const b of l.roots.filter(b=>!fixture.view.layout.order.includes(b.id)&&b.id!=='alternative')){
    const nearest=[Math.max(b.x,Math.min(0,b.x+b.w)),Math.max(b.y,Math.min(0,b.y+b.h))];
    assert.ok(Math.hypot(...nearest)>radius+40,`${b.id} intrudes into cycle`);
   }
  }else{
   const route=l.connections.find(c=>c.id==='ov-oxidize-direct');
   assert.equal(route.points.length,2,'direct oxidation should no longer require a perimeter detour');
  }
 }
 assert.equal(JSON.stringify(fixture),before,'layout must not alter authored records');
});

test('explicit crossing and coincident routes produce named diagnostics',()=>{
 const view={id:'cross',kind:'scheme',layout:{kind:'manual'},items:[item('a',0,0),item('b',300,200),item('c',0,200),item('d',300,0)],connections:[edge('ab','a','b',[[175,115]]),edge('cd','c','d',[[175,115]])]};
 assert.ok(layoutScheme(view,{}).warnings.some(s=>s.includes('Routes cross')&&s.includes('ab')&&s.includes('cd')));
 assert.equal(pathsCross([[0,0],[100,0]],[[100,0],[120,20]]),false,'shared terminal is not a crossing');
 assert.equal(pathsCross([[0,0],[100,0]],[[25,0],[80,0]]),true,'collinear overlap must be detected');
});

test('group siblings and plus signs remain routing obstacles for member endpoints',()=>{
 const view={id:'group',kind:'scheme',layout:{kind:'manual'},items:[{...item('a',0,0),position:undefined},{...item('b',0,0),position:undefined},item('c',400,0)],groups:[{id:'g',item_ids:['a','b'],separator:'plus',position:[0,0]}],connections:[edge('ac','a','c',[[250,15]])]};
 validateScheme(view,new Map());
 const bad=layoutScheme(view,{});assert.ok(bad.warnings.some(s=>s.includes('ac')&&s.includes('b')));
 const good=layoutScheme({...view,connections:[edge('ac','a','c')]},{});assert.deepEqual(good.warnings,[]);
 assert.ok(good.connections[0].points.length>2,'route must detour around sibling');
});

test('zero-length routes are diagnosed and do not paint misleading arrowheads',()=>{
 const view={id:'loop',kind:'scheme',items:[{id:'a',kind:'text',text:'A'}],connections:[edge('loop','a','a')]};
 const l=layoutScheme(view,{});assert.match(l.warnings.join(' '),/loop: route has no visible length/);
 assert.equal(arrowSVG(l.connections[0]),'');
});

test('multiline text is centred above its caption, and undersized text boxes warn',()=>{
 const view={id:'text',kind:'scheme',items:[{id:'a',kind:'text',text:'One\nTwo\nThree\nFour',caption:'Caption'}]};
 const l=layoutScheme(view,{}),b=l.items[0],svg=renderSchemeSVG(view,{}).svg;
 const baseline=Number(svg.match(/<text x="[^"]+" y="([^"]+)"[^>]*font-size="20"/)[1]);
 assert.ok(baseline+3*24<b.y+b.drawingHeight,'last line must stay in the drawing area');
 assert.ok(baseline+3*24+12<b.y+b.drawingHeight+23,'caption needs clearance');
 assert.deepEqual(l.warnings,[]);
 const small={...view,items:[{...view.items[0],size:[24,24]}]};assert.match(layoutScheme(small,{}).warnings.join(' '),/text exceeds/);
});

test('authored descriptions and molecular qualifications stay outside figure geometry',()=>{
 const molecule={label:'Example',atoms:[{x:100,y:100}],svg:'<svg/>',stereo_notes:['Relative configuration; absolute configuration unassigned']};
 const view={id:'stereo',kind:'scheme',items:['a','b'].map(id=>({id,kind:'molecule',molecule_id:'m'}))};
 const svg=renderSchemeSVG(view,{m:molecule}).svg;
 const text=svg.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
 assert.ok(!text.includes(molecule.stereo_notes[0]));
 assert.deepEqual(layoutScheme(view,{m:molecule}).noteLines,[]);
 const described={...view,note_title:'How to read this comparison',note:'Authored description\n\n'+ 'A longer paragraph. '.repeat(50)};
 const authored=renderSchemeSVG(described,{m:molecule});
 assert.equal(authored.svg,svg);
 assert.equal(layoutScheme(described,{m:molecule}).view.note,described.note);
 assert.deepEqual(molecule.stereo_notes,['Relative configuration; absolute configuration unassigned']);
});

test('legacy long step conditions retain numbered explanations in the figure and export',()=>{
 const molecule={label:'Example',atoms:[{x:100,y:100}],svg:'<svg/>'};
 const label='A deliberately long reaction condition with solvent, temperature and work-up details that must remain intact.';
 const view={id:'legacy',kind:'scheme',note_title:'Reaction overview',note:'Authored prose belongs in the panel.',steps:[
  {from:['m'],to:['m'],label:'Short condition'},
  {from:['m'],to:['m'],label},
 ]};
 const original=JSON.stringify(view);
 const normalized=validateScheme(view,new Map([['m',molecule]]));
 assert.equal(normalized.note,view.note,'conditions must not be mixed into authored prose');
 assert.equal(normalized.connections[1].above,label);
 const layout=layoutScheme(view,{m:molecule});
 assert.deepEqual(layout.connections[1].above,['[1]'],'number only actual footnotes');
 assert.equal(layout.noteLines.join(' '),'1. '+label);
 const svg=renderSchemeSVG(view,{m:molecule}).svg;
 const text=svg.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ');
 assert.ok(text.includes('1. '+label));
 assert.ok(!text.includes(view.note));
 assert.equal(JSON.stringify(view),original);
});

test('label locations follow distance along a segmented route, not its vertex count',()=>{
 const at=pathAt([[0,0],[10,0],[1000,0]],0.5);
 assert.deepEqual(at.point,[500,0]);
});

test('nonadjacent cycle shortcuts avoid ring nodes while neighbour arcs stay circular',()=>{
 const items=Array.from({length:12},(_,i)=>({id:`n${i}`,kind:'text',text:`State ${i}`}));
 const order=items.map(i=>i.id);
 const view={id:'cycle-shortcut',kind:'scheme',layout:{kind:'cycle',order},items:[...items,{id:'inset',kind:'text',text:'Centre inset'}],
  connections:[...order.map((id,i)=>edge(`ring${i}`,id,order[(i+1)%order.length])),edge('shortcut','n2','n8')]};
 const before=JSON.stringify(view),l=layoutScheme(view,{});
 assert.equal(l.connections.filter(c=>c.arc).length,12,'including the last-to-first edge');
 assert.equal(l.connections.at(-1).arc,null);
 assert.deepEqual(l.warnings,[],'shortcut must avoid nodes, captions, inset and ring edges');
 assert.equal(JSON.stringify(view),before);
 const via=[[0,-600],[500,-600]];
 const explicit=layoutScheme({...view,connections:[edge('authored','n2','n8',via)]},{}).connections[0];
 assert.deepEqual(explicit.points.slice(1,-1),via,'authored nonadjacent route must be preserved');
});

test('dense return paths are reconsidered without losing edges or changing authored data',()=>{
 const items=Array.from({length:7},(_,i)=>({id:`n${i}`,kind:'text',text:`State ${i}`}));
 const pairs=[[0,1],[1,2],[2,3],[3,4],[4,5],[5,6],[2,0],[6,3],[6,5],[4,1]];
 const view={id:'dense',kind:'scheme',items,connections:pairs.map(([a,b],i)=>edge(`e${i}`,`n${a}`,`n${b}`))};
 const original=JSON.stringify(view),l=layoutScheme(view,{});
 // The old greedy router crossed e6 and e9 on this seven-state return network.
 assert.deepEqual(l.warnings,[]);
 assert.equal(l.connections.length,pairs.length);
 assert.deepEqual(l.connections.map(c=>[c.from.item,c.to.item]),pairs.map(([a,b])=>[`n${a}`,`n${b}`]));
 assert.deepEqual(layoutScheme(view,{}),l);
 assert.equal(JSON.stringify(view),original);
});

test('short molecular captions fit whole words using the same sizing and wrapping metric',()=>{
 const labels=['Methylamine','Formaldehyde','Hydroxide'];
 const molecules=Object.fromEntries(labels.map(label=>[label,{label,atoms:[{x:0,y:0}],svg:'<svg/>'}]));
 const view={id:'captions',kind:'scheme',items:labels.map(id=>({id,kind:'molecule',molecule_id:id}))};
 const l=layoutScheme(view,molecules);
 assert.deepEqual(l.items.map(b=>b.captionLines),labels.map(label=>[label]));
 assert.deepEqual(l.warnings,[]);
 const long='Abcdefghijklmnopqrstuvwxyz'.repeat(5);
 const wide=layoutScheme({id:'long',kind:'scheme',items:[{id:'t',kind:'text',text:'Text',caption:long}]},{}).items[0];
 assert.equal(wide.captionLines.join(''),long,'long unbroken captions still preserve every character');
 assert.ok(wide.captionLines.every(line=>line.length*13*0.55<=wide.w+1e-6));
});

test('fast crossing checks preserve interior intersections and shared-terminal semantics',()=>{
 const line=Array.from({length:65},(_,i)=>[i,0]);
 assert.equal(pathsCross(line,[[32,-50],[32,50]]),true);
 assert.equal(pathsCross(line,[[0,50],[64,50]]),false);
 assert.equal(pathsCross(line,[[64,0],[90,30]]),false);
 assert.equal(pathsCross(line,[[12,0],[55,0]]),true,'sampling must not hide collinear overlap');
 assert.equal(pathsCross([[0,0],[64,0]],[[12,0],[55,0]]),true);
});

test('cyclic layered flow coordinates grouped ports and long routes without crowding labels',()=>{
 const pairs=[[1,3],[2,4],[3,5],[4,5],[3,6],[4,7],[5,8],[6,9],[7,10],[8,11],[9,12],[10,12],[11,13],[12,13],[11,14],[12,15],[13,16],[14,17],[15,17],[16,18],[17,18],[18,1],[6,12],[7,11],[5,13],[10,16],[19,20],[20,19]];
 const arrows=['forward','equilibrium','reversible','resonance','retrosynthetic','blocked'];
 const view={id:'coordinated-flow',kind:'scheme',layout:{kind:'flow',direction:'right'},
  items:Array.from({length:20},(_,i)=>({id:`f${i+1}`,kind:'text',text:`Fixture ${i+1}\nstate ${String.fromCharCode(65+i)}`,size:[112,66],caption:i%5===0?`Multiline caption ${i+1}\nsecond line`:`Node ${i+1}`})),
  groups:[{id:'g1',item_ids:['f1','f2'],separator:'plus'},{id:'g2',item_ids:['f8','f9'],separator:'plus'},{id:'g3',item_ids:['f14','f15'],separator:'none'}],
  connections:[...pairs.map(([a,b],i)=>({...edge(`fe${i+1}`,`f${a}`,`f${b}`),arrow:arrows[i%6],above:`Link ${i+1}\ncondition ${i%4+1}`,below:i%4===0?'stage A\nstage B':''})),
   {id:'fe29',from:{group:'g1'},to:{item:'f7'},arrow:'equilibrium',above:'Group to single\npaired pathway'},
   {id:'fe30',from:{item:'f6'},to:{group:'g3'},arrow:'forward',above:'Single to group'}]};
 const original=JSON.stringify(view),l=layoutScheme(view,{});
 // This nonplanar fixture previously had eight crossing pairs and a crowded
 // label. Require progress without pretending every connection can be planar.
 assert.ok(l.warnings.filter(w=>w.startsWith('Routes cross')).length<=5,l.warnings.join('\n'));
 assert.ok(l.warnings.every(w=>w.startsWith('Routes cross')),l.warnings.join('\n'));
 assert.ok(l.width<3000,'the return edge should not force a long single-rank spine');
 assert.equal(l.items.length,20);assert.equal(l.connections.length,30);
 for(const c of l.connections){const authored=view.connections.find(e=>e.id===c.id);assert.deepEqual(c.from,authored.from);assert.deepEqual(c.to,authored.to);assert.equal(c.arrow,authored.arrow);}
 assert.deepEqual(layoutScheme(view,{}),l,'layout is deterministic');
 assert.equal(JSON.stringify(view),original,'layout does not mutate input');
});

test('automatic routing preserves positioned groups, member anchors and authored waypoints',()=>{
 const view={id:'constraints',kind:'scheme',layout:{kind:'flow'},
  items:[{id:'a',kind:'text',text:'A'},{id:'b',kind:'text',text:'B'},item('c',350,0),item('d',350,220)],
  groups:[{id:'g',item_ids:['a','b'],separator:'plus',position:[0,0]}],
  connections:[{...edge('ac','a','c',[[120,-80],[300,-80]]),from:{item:'a',anchor:[0.5,0]}},edge('ad','a','d'),edge('bc','b','c'),edge('dc','d','c')]};
 const original=JSON.stringify(view),l=layoutScheme(view,{}),a=l.items.find(b=>b.id==='a'),route=l.connections[0];
 assert.deepEqual([l.roots.find(b=>b.id==='g').x,l.roots.find(b=>b.id==='g').y],[0,0]);
 for(const id of ['c','d']){const b=l.items.find(b=>b.id===id);assert.deepEqual([b.x,b.y],view.items.find(i=>i.id===id).position);}
 assert.deepEqual(route.points[0],[a.x+a.w*0.5,a.y]);
 assert.deepEqual(route.points.slice(1,-1),view.connections[0].via);
 assert.equal(JSON.stringify(view),original);
});
