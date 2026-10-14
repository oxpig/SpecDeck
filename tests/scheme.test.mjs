import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {validateScheme,layoutScheme,normalizeScheme,schemeMoleculeIDs,ARROWS,arcPoint} from '../plugins/specdeck-dev/web/scheme-model.mjs';
import {resolveAssets,staticSVG} from '../plugins/specdeck-dev/src/scheme-assets.mjs';
import {renderSchemeSVG,arrowSVG,arrowShaft} from '../plugins/specdeck-dev/web/scheme-svg.mjs';
import {loadDocument,materializedDocument} from '../plugins/specdeck-dev/src/package.mjs';
import {applyEdits,inspectPage} from '../plugins/specdeck-dev/src/report-operations.mjs';
const molecule={id:'m',label:'Molecule',atoms:[{id:'a1',x:100,y:100,element:'C'},{id:'a2',x:130,y:100,element:'O'}],bonds:[{atoms:['a1','a2'],order:'single'}],svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 220"><path d="M100 100L130 100"/></svg>'};
const mols=new Map([['m',molecule]]);
const item=id=>({id,kind:'molecule',molecule_id:'m',caption:id});
const edge=(id,a,b)=>({id,from:{item:a},to:{item:b}});
const view={id:'s',kind:'scheme',label:'Scheme',items:[item('a'),item('b')],connections:[edge('ab','a','b')]};
test('scheme references distinguish occurrences from molecules and reject unsupported endpoints',()=>{
 validateScheme(view,mols);assert.deepEqual(schemeMoleculeIDs(view),['m','m']);
 for(const bad of [
  {...view,steps:[{from:['m'],to:['m']}]},
  {...view,items:[item('a'),item('a')]},
  {...view,connections:[edge('ab','a','missing')]},
  {...view,items:[{...item('a'),representation:'3d'},item('b')]},
  {...view,groups:[{id:'g',item_ids:['a','a']}]},
  {...view,groups:[{id:'g',item_ids:['a']},{id:'g2',item_ids:['a']}]},
  {...view,connections:[{...edge('ab','a','b'),arrow:'electron-pair'}]},
  {...view,layout:{kind:'cycle',order:['a','b','missing']}},
  {...view,layout:{kind:'manual'}},
  {...view,connections:[{...edge('ab','a','b'),from:{item:'a',atom_id:'a1'}}]},
 ])assert.throws(()=>validateScheme(bad,mols));
});
test('layout preserves every item, separates captions, fits bounds and keeps labels away from diagonals',()=>{
 const v={...view,items:[item('a'),item('b'),item('c')],connections:[{...edge('ab','a','b'),above:'A diagonal label'},{...edge('ac','a','c'),above:'Another label'}]};
 const l=layoutScheme(v,Object.fromEntries(mols));
 assert.equal(l.items.length,3);
 for(const b of l.items){assert.ok(b.x>=l.x&&b.y>=l.y);assert.ok(b.x+b.w<=l.x+l.width);assert.ok(b.y+b.h<=l.y+l.height);assert.ok(b.h>b.drawingHeight);}
 for(const c of l.connections){const [a,b]=[c.points[0],c.points.at(-1)],p=c.labelPositions.above;const distance=Math.abs((b[0]-a[0])*(a[1]-p[1])-(a[0]-p[0])*(b[1]-a[1]))/Math.hypot(b[0]-a[0],b[1]-a[1]);assert.ok(distance>8);}
});
test('manual placement, normalized anchors, cycle order and legacy rows share one renderer',()=>{
 const manual={...view,items:[{...item('a'),position:[-100,20]},{...item('b'),position:[300,20]}],layout:{kind:'manual'},connections:[{...edge('ab','a','b'),from:{item:'a',anchor:[1,0.5]},via:[[200,-50]]}]};
 const l=layoutScheme(manual,Object.fromEntries(mols));assert.equal(l.items[0].x,-100);assert.equal(l.connections[0].points[0][0],-100+l.items[0].w);
 const cycle={...view,items:[item('a'),item('b'),item('c')],connections:[edge('ab','a','b'),edge('bc','b','c'),edge('ca','c','a')],layout:{kind:'cycle',order:['a','b','c']}};
 validateScheme(cycle,mols);assert.ok(layoutScheme(cycle,Object.fromEntries(mols)).connections.every(c=>c.arc&&c.points.length>3));
 const legacy={id:'old',kind:'scheme',label:'Old',steps:[{from:['m'],to:['m'],label:'Long explanation '.repeat(20)}]};
 validateScheme(legacy,mols);assert.equal(normalizeScheme(legacy).items.length,2);assert.match(renderSchemeSVG(legacy,Object.fromEntries(mols)).svg,/Long explanation/);
 for(const arrow of ARROWS)assert.match(renderSchemeSVG({...view,connections:[{...edge('ab','a','b'),arrow}]},Object.fromEntries(mols)).svg,/<path/);
});
test('static assets reject active content and survive source removal without leaking bytes into inspection',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-scheme-'));try{
 const file=path.join(dir,'art.svg');await fs.writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80"><text x="3" y="20">A &amp; B</text></svg>');
 const assets=await resolveAssets([{id:'art',file}]);assert.equal(assets[0].width,100);
 const report={format:'specdeck-viewer-v1',id:'asset-report',title:'Assets',assets,views:[{id:'image',kind:'scheme',label:'Image',items:[{id:'i',kind:'image',asset_id:'art',alt:'Artwork'}]}]};
 const pkg=await loadDocument(report);await fs.unlink(file);const reloaded=await loadDocument(materializedDocument(pkg));assert.equal(reloaded.assets[0].sha256,assets[0].sha256);
 assert.equal(inspectPage(reloaded,{section:'assets'}).records[0].data,undefined);
 await assert.rejects(loadDocument(applyEdits(reloaded,{remove:{assets:['art']}})),/Unknown image asset/);
 for(const malicious of [
 '<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>',
 '<svg viewBox="0 0 1 1" onload="alert(1)"/>',
 '<!DOCTYPE svg [<!ENTITY a SYSTEM "file:///etc/passwd">]><svg viewBox="0 0 1 1"/>',
 '<svg viewBox="0 0 1 1"><image href="https://example.org/x"/></svg>',
 '<svg viewBox="0 0 1 1"><path style="fill:url(https://example.org/x)"/></svg>',
 '<svg viewBox="0 0 1 1"><foreignObject/></svg>',
 ])assert.throws(()=>staticSVG(malicious));
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('equilibrium harpoons face outward from their parallel shafts',()=>{
 const svg=arrowSVG({arrow:'equilibrium',points:[[0,0],[100,0]],mid:[50,0]});
 assert.match(svg,/M90,-9 L100,-4/);
 assert.match(svg,/M10,9 L0,4/);
});

test('compact chains adapt to the panel without omitting stages or tilting within-row arrows',()=>{
 const chain={...view,items:['a','b','c','d'].map(item),connections:[edge('ab','a','b'),edge('bc','b','c'),edge('cd','c','d')]};
 const wide=layoutScheme(chain,Object.fromEntries(mols),[],{width:1200,height:300});
 const compact=layoutScheme(chain,Object.fromEntries(mols),[],{width:400,height:500});
 assert.ok(new Set(wide.items.map(b=>b.y)).size===1);
 assert.ok(new Set(compact.items.map(b=>b.y)).size>1);
 assert.deepEqual(compact.warnings,[]);
 assert.equal(compact.connections.length,3);
 for(const c of compact.connections){const [a,b]=[c.points[0],c.points.at(-1)];assert.ok(Math.abs(a[0]-b[0])<1e-8||Math.abs(a[1]-b[1])<1e-8);}
 const simple=layoutScheme(view,Object.fromEntries(mols));
 assert.ok(Math.hypot(...simple.connections[0].points[1].map((n,i)=>n-simple.connections[0].points[0][i]))<90);
});
test('cyclic flow keeps branches compact and routes feedback around occupied boxes',()=>{
 const v={...view,items:['a','b','c','d','e'].map(item),connections:[edge('ab','a','b'),edge('bc','b','c'),edge('bd','b','d'),edge('ce','c','e'),{...edge('db','d','b'),above:'Return'}]};
 const l=layoutScheme(v,Object.fromEntries(mols));
 assert.deepEqual(l.warnings,[]);
 assert.equal(l.items.find(b=>b.id==='c').x,l.items.find(b=>b.id==='d').x);
 assert.ok(l.connections.find(c=>c.id==='db').points.length>2);
 assert.deepEqual(layoutScheme(v,Object.fromEntries(mols)),l);
});
test('cycle reserves its interior for an unconnected inset and reports manual collisions',()=>{
 const v={...view,items:['a','b','c','inset'].map(item),connections:[edge('ab','a','b'),edge('bc','b','c'),edge('ca','c','a')],layout:{kind:'cycle',order:['a','b','c']}};
 const l=layoutScheme(v,Object.fromEntries(mols));assert.deepEqual(l.warnings,[]);
 const inset=l.items.find(b=>b.id==='inset');assert.ok(Math.abs(inset.x+inset.w/2)<1e-8);
 const manual={...view,items:[{...item('a'),position:[0,0]},{...item('b'),position:[10,10]}],layout:{kind:'manual'}};
 assert.ok(layoutScheme(manual,Object.fromEntries(mols)).warnings.some(s=>s.includes('overlap')));
});
test('equilibrium harpoons also face outward after rotation and reversal',()=>{
 assert.match(arrowSVG({arrow:'equilibrium',points:[[100,0],[0,0]],mid:[50,0]}),/M10,9 L0,4/);
 const vertical=arrowSVG({arrow:'equilibrium',points:[[0,0],[0,100]],mid:[0,50]});
 assert.match(vertical,/M9,90 L4,100/);assert.match(vertical,/M-9,10 L-4,0/);
});

test('cycle nodes and shafts share a circle, with concentric reversible shafts and tangent heads',()=>{
 const v={...view,items:['a','b','c','d'].map(item),connections:[edge('ab','a','b'),{...edge('bc','b','c'),arrow:'equilibrium'},edge('cd','c','d'),edge('da','d','a')],layout:{kind:'cycle',order:['a','b','c','d']}};
 for(const viewport of [{width:400,height:800},{width:1200,height:500}]){
  const l=layoutScheme(v,Object.fromEntries(mols),[],viewport),r=l.connections[0].arc.radius;
  for(const b of l.items)assert.ok(Math.abs(Math.hypot(b.x+b.w/2,b.y+b.drawingHeight/2)-r)<1e-8);
  for(const c of l.connections){assert.equal(c.arc.radius,r);for(let i=0;i<=10;i++)assert.ok(Math.abs(Math.hypot(...arcPoint(c.arc,i/10))-r)<1e-8);assert.match(arrowSVG(c),/ A/);}
  const c=l.connections[1],outer=arrowShaft(c,-4),inner=arrowShaft(c,4);
  assert.equal(outer.radius-inner.radius,8);
  for(const shaft of [outer,inner]){const radial=shaft.last.map((n,i)=>n-c.arc.center[i]),tangent=shaft.last.map((n,i)=>n-shaft.endPrevious[i]);assert.ok(Math.abs(radial[0]*tangent[0]+radial[1]*tangent[1])<1e-7);}
 }
 const overridden={...v,connections:[{...v.connections[0],via:[[150,150]]}]};assert.equal(layoutScheme(overridden,Object.fromEntries(mols)).connections[0].arc,null);
});
test('bent double arrows offset each segment locally instead of translating the whole path',()=>{
 const c={arrow:'reversible',points:[[0,0],[100,0],[100,100],[200,100]],mid:[100,50]};
 assert.deepEqual(arrowShaft(c,4).points,[[0,4],[96,4],[96,104],[200,104]]);
 assert.deepEqual(arrowShaft(c,-4).points,[[0,-4],[104,-4],[104,96],[200,96]]);
 const curve={...c,points:[[0,0],[100,150],[200,0]]};
 assert.ok(arrowShaft(curve,4).points.length>3);assert.ok(arrowShaft(curve,4).first[0]<0);
});
test('large inset remains supported and every label is painted above arrow strokes',()=>{
 const v={...view,items:[...['a','b','c'].map(item),{id:'inset',kind:'text',text:'Inset',size:[2000,2000]}],connections:[{...edge('ab','a','b'),above:'A label'},edge('bc','b','c'),edge('ca','c','a')],layout:{kind:'cycle',order:['a','b','c']}};
 const l=layoutScheme(v,Object.fromEntries(mols));assert.ok(l.width>2000);assert.deepEqual(l.warnings,[]);
 const svg=renderSchemeSVG(v,Object.fromEntries(mols)).svg;
 assert.ok(svg.lastIndexOf('class="scheme-arrows"')<svg.indexOf('class="scheme-connection-labels"'));
});

test('empty routes preserve automatic routing and cycle member endpoints stay on the member',()=>{
 const cycle={...view,items:['a','partner','b','c'].map(item),groups:[{id:'reactants',item_ids:['a','partner'],separator:'plus'}],connections:[{id:'ab',from:{group:'reactants'},to:{item:'b'},above:'Reaction'},edge('bc','b','c'),{id:'ca',from:{item:'c'},to:{group:'reactants'}}],layout:{kind:'cycle',order:['reactants','b','c']}};
 const automatic=layoutScheme(cycle,Object.fromEntries(mols));
 const empty=layoutScheme({...cycle,connections:cycle.connections.map(c=>({...c,via:[]}))},Object.fromEntries(mols));
 for(let i=0;i<automatic.connections.length;i++){
  assert.deepEqual(empty.connections[i].points,automatic.connections[i].points);
  assert.deepEqual(empty.connections[i].arc,automatic.connections[i].arc);
  assert.deepEqual(empty.connections[i].labelPositions,automatic.connections[i].labelPositions);
 }
 const member=layoutScheme({...cycle,connections:[{...cycle.connections[0],from:{item:'a'}}]},Object.fromEntries(mols));
 const connection=member.connections[0],a=member.items.find(b=>b.id==='a');
 assert.equal(connection.arc,null);
 const [x,y]=connection.points[0];
 assert.ok(x>=a.x-12&&x<=a.x+a.w+12);
 assert.ok(y>=a.y-12&&y<=a.y+a.h+12);
 assert.ok(Math.abs(x-(a.x+a.w+12))<1e-8||Math.abs(y-(a.y+a.h+12))<1e-8);
});
