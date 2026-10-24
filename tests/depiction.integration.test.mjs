import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {inspectReport} from '../plugins/specdeck/src/report-operations.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {loadDocument, materializedDocument, summary} from '../plugins/specdeck/src/package.mjs';

const clone = value => structuredClone(value);
const update = (section, id, set, unset) => ({target:{section,...(id === undefined ? {} : {id})},...(set ? {set} : {}),...(unset ? {unset} : {})});
const base = () => ({format:"specdeck-report", "schema_version": "1.0.0",id:'depiction-integration',title:'Depiction integration',
 molecules:{m:{smiles:'CCOC=O',title:'Ethyl formate',groups:{ethyl:{atom_ids:['a1','a2']}}}},
 datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Signal',unit:null}},data:{x:[0,1,2],y:[0,2,0]}}],
 views:[{id:'spectrum',kind:'line',title:'Spectrum',series:[{dataset_id:'trace'}]},{id:'molecules',kind:'molecules',title:'Structure',molecule_ids:['m']},
 {id:'scheme',kind:'scheme',title:'Occurrences',items:[{id:'inherited',kind:'molecule',molecule_id:'m'},{id:'custom',kind:'molecule',molecule_id:'m'}]}],
 entities:[{id:'ethyl',assignment:{mode:'collective',targets:[{molecule_id:'m',group_id:'ethyl'}]}}],
 annotations:[{id:'signal',title:'Signal',summary:'Linked evidence',anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[1]}},entities:[{entity_id:'ethyl'}],targets:[{molecule_id:'m',atom_ids:['a2']}]}],
});
const drawing = m => ({svg:m.svg,atoms:m.atoms.map(({id,x,y,visible})=>({id,x,y,visible}))});
const identity = m => ({graph:m.graph,fingerprint:m.fingerprint,groups:m.groups,geometry:m.geometry,hydrogen_reference:m.hydrogen_reference,
 atoms:m.atoms.map(({x,y,visible,...atom})=>atom)});
const authored = m => ({coordinates:Object.fromEntries(m.atoms.filter(a=>a.visible).map((a,i)=>[a.id,[i*2,(i%2)*3]]))});
async function setup(t, report=base()) {
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-depiction-'));
 t.after(()=>fs.rm(home,{recursive:true,force:true}));
 const library=new ReportLibrary(home),ref=await library.open({report});
 const filename=path.join(home,ref.report_id,'current.json');
 const read=async()=>JSON.parse(await fs.readFile(filename,'utf8'));
 const pkg=async()=>(await library.load(ref.report_id)).pkg;
 const mutate=async edit=>{const receipt=await library.mutate(ref.report_id,{base_revision:ref.revision,edit});ref.revision=receipt.revision;return receipt;};
 return {home,library,ref,filename,read,pkg,mutate};
}

test('molecule depiction survives library edits, reopen and materialized export while identity and evidence stay stable',async t=>{
 const s=await setup(t),before=await s.pkg(),original=before.molecules.get('m'),stored=await s.read();
 assert.equal(original.depiction,undefined);
 const depiction=authored(original);
 depiction.bonds=[{from:'a1',to:'a2',style:'wedge'}];
 const receipt=await s.mutate({updates:[update('molecules','m',{depiction})]});
 assert.notEqual(receipt.revision,before.revision);
 const after=await s.pkg(),m=after.molecules.get('m');
 assert.deepEqual(m.depiction,depiction);
 assert.notDeepEqual(drawing(m),drawing(original));
 assert.deepEqual(identity(m),identity(original));
 assert.deepEqual(after.doc.annotations,stored.annotations);
 assert.deepEqual(after.doc.entities,stored.entities);
 assert.deepEqual(summary(after).annotations,summary(before).annotations);
 assert.deepEqual((await s.library.molecule(s.ref.report_id,'m')).molecule.depiction,depiction);
 assert.equal((await s.library.inspect(s.ref.report_id,{section:'molecules'})).records[0].depiction,undefined);
 const persisted=await s.read();
 assert.deepEqual(persisted.molecules.m.depiction,depiction);
 assert.equal(persisted.molecules.m.svg,undefined);
 assert.equal(persisted.molecules.m.atoms,undefined);
 assert.ok(!JSON.stringify(persisted).includes('"_drawing"'));
 const reopened=await new ReportLibrary(s.home).load(s.ref.report_id);
 assert.equal(reopened.pkg.revision,s.ref.revision);
 assert.deepEqual(drawing(reopened.pkg.molecules.get('m')),drawing(m));
 const {package_path:exportPath}=await s.library.export(s.ref.report_id,path.join(s.home,'portable'));
 const roundtrip=await loadDocument(JSON.parse(await fs.readFile(exportPath,'utf8')),{base:path.dirname(exportPath)});
 assert.deepEqual(roundtrip.molecules.get('m').depiction,depiction);
 assert.deepEqual(drawing(roundtrip.molecules.get('m')),drawing(m));
 const imported=new ReportLibrary(path.join(s.home,'imported'));
 const created=await imported.open({package_path:exportPath});
 assert.deepEqual(drawing((await imported.load(created.report_id)).pkg.molecules.get('m')),drawing(m));
 await s.mutate({updates:[update('molecules','m',null,['depiction'])]});
 const restored=await s.read();
 assert.ok(Date.parse(restored.updated_at)>=Date.parse(stored.updated_at));
 assert.deepEqual(restored,{...stored,updated_at:restored.updated_at});
 assert.deepEqual(drawing((await s.pkg()).molecules.get('m')),drawing(original));
});

test('scheme occurrences inherit the default or render an independent persisted override',async t=>{
 const s=await setup(t),before=await s.pkg(),automatic=drawing(before.molecules.get('m'));
 const defaultDepiction=authored(before.molecules.get('m'));
 await s.mutate({updates:[update('molecules','m',{depiction:defaultDepiction})]});
 const override={coordinates:Object.fromEntries(Object.keys(defaultDepiction.coordinates).map((id,i)=>[id,[i%2,i*3]]))};
 const views=clone((await s.read()).views);
 views.find(v=>v.id==='scheme').items[1].depiction=override;
 await s.mutate({views});
 const pkg=await s.pkg(),m=pkg.molecules.get('m'),items=pkg.views.find(v=>v.id==='scheme').items;
 assert.deepEqual(items[1].depiction,override);
 assert.ok(items[1]._drawing,'occurrence override has a derived runtime drawing');
 assert.notDeepEqual(drawing(items[1]._drawing),drawing(m));
 assert.deepEqual(identity(m),identity(before.molecules.get('m')));
 assert.ok(!items[0]._drawing || JSON.stringify(drawing(items[0]._drawing))===JSON.stringify(drawing(m)));
 const saved=await s.read();
 assert.deepEqual(saved.views.find(v=>v.id==='scheme').items[1].depiction,override);
 assert.ok(!JSON.stringify(saved).includes('"_drawing"'));
 assert.ok(!JSON.stringify(materializedDocument(pkg)).includes('"_drawing"'));
 assert.ok(!JSON.stringify(inspectReport(pkg)).includes('"_drawing"'));
 const reopened=(await new ReportLibrary(s.home).load(s.ref.report_id)).pkg;
 assert.deepEqual(drawing(reopened.views.find(v=>v.id==='scheme').items[1]._drawing),drawing(items[1]._drawing));
 const removed=clone(saved.views);delete removed.find(v=>v.id==='scheme').items[1].depiction;
 await s.mutate({views:removed});
 const inherited=(await s.pkg()).views.find(v=>v.id==='scheme').items[1];
 assert.equal(inherited.depiction,undefined);
 assert.ok(!inherited._drawing || JSON.stringify(drawing(inherited._drawing))===JSON.stringify(drawing(m)));
 await s.mutate({updates:[update('molecules','m',null,['depiction'])]});
 assert.deepEqual(drawing((await s.pkg()).molecules.get('m')),automatic);
});

test('invalid depiction updates reject atomically and stale revisions cannot replace a valid drawing',async t=>{
 const s=await setup(t),initial=await s.pkg(),valid=authored(initial.molecules.get('m'));
 await s.mutate({updates:[update('molecules','m',{depiction:valid})]});
 const bad=[null,{}, {coordinates:{a1:[0,0]}}, {coordinates:{...valid.coordinates,missing:[0,0]}},
 {...valid,coordinates:{...valid.coordinates,a1:[0,0,0]}}, {...valid,coordinates:{...valid.coordinates,a1:[true,0]}},
 {...valid,coordinates:{...valid.coordinates,a1:[null,0]}},
 ...[
 [{from:'a1',to:'missing',style:'wedge'}],
 [{from:'a1',to:'a5',style:'wedge'}],
 [{from:'a4',to:'a5',style:'hashed'}],
 [{from:'a1',to:'a2',style:'solid'}],
 [{from:'a1',to:'a2',style:'wedge'},{from:'a2',to:'a1',style:'hashed'}],
 ].map(bonds=>({...valid,bonds}))];
 const bytes=await fs.readFile(s.filename,'utf8'),revision=s.ref.revision;
 for(const depiction of bad) for(const occurrence of [false,true]) {
  const edit=occurrence ? {title:'Must not save',views:(await s.read()).views.map(v=>v.id==='scheme'?{...v,items:v.items.map((item,i)=>i?{...item,depiction}:item)}:v)}
   : {updates:[update('report',undefined,{title:'Must not save'}),update('molecules','m',{depiction})]};
  await assert.rejects(s.library.mutate(s.ref.report_id,{base_revision:revision,edit}),error=>{
   assert.match(error.message,/depiction|coordinates|bonds/,JSON.stringify({depiction,occurrence}));
   return true;
  });
  assert.equal(await fs.readFile(s.filename,'utf8'),bytes);
  assert.equal((await s.pkg()).revision,revision);
  assert.deepEqual((await s.pkg()).molecules.get('m').depiction,valid);
 }
 const invalidView=clone((await s.read()).views.find(v=>v.id==='scheme'));
 invalidView.items[1].depiction={coordinates:{a1:[0,0]}};
 await assert.rejects(s.library.mutate(s.ref.report_id,{base_revision:revision,edit:{views:[invalidView]}}),error=>{
  assert.equal(error.molecule_id,'m');assert.equal(error.view_id,'scheme');assert.equal(error.item_id,'custom');
  assert.match(error.message,/scheme\/custom/);return true;
 });
 await assert.rejects(s.library.mutate(s.ref.report_id,{base_revision:initial.revision,edit:{updates:[update('molecules','m',null,['depiction'])]}}),/Revision conflict/);
 assert.equal(await fs.readFile(s.filename,'utf8'),bytes);
});

test('2D depiction leaves established 3D geometry unchanged and 3D occurrence overrides reject',async t=>{
 const report=base(),prepared=await loadDocument(report),m=prepared.molecules.get('m');
 report.molecules.m.geometry={unit:'angstrom',method:'Explicit test coordinates',coordinates:Object.fromEntries(m.atoms.map((a,i)=>[a.id,[i,Math.sin(i),Math.cos(i)]]))};
 report.views.push({id:'3d',kind:'molecules',title:'3D coordinates',molecule_ids:['m'],representation:'3d'});
 const s=await setup(t,report),before=(await s.pkg()).molecules.get('m'),valid=authored(before);
 await s.mutate({updates:[update('molecules','m',{depiction:valid})]});
 const after=await s.pkg();
 assert.deepEqual(after.molecules.get('m').geometry,before.geometry);
 assert.deepEqual(identity(after.molecules.get('m')),identity(before));
 assert.equal(after.views.find(v=>v.id==='3d').representation,'3d');
 const bytes=await fs.readFile(s.filename,'utf8'),views=clone((await s.read()).views);
 Object.assign(views.find(v=>v.id==='scheme').items[1],{representation:'3d',depiction:valid});
 await assert.rejects(s.library.mutate(s.ref.report_id,{base_revision:s.ref.revision,edit:{views}}));
 assert.equal(await fs.readFile(s.filename,'utf8'),bytes);
});
