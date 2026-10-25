import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {unavailableReport} from '../plugins/specdeck/src/library-discovery.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {calculateStructures, MOLECULE_METHOD, tanimoto} from '../plugins/specdeck/src/molecule-search.mjs';

const a='CC(C)(C)OC(=O)N1CCc2[nH]ncc2C1',b='CC(C)(C)OC(=O)N1CCc2n[nH]cc2C1';
test('exact identity ignores notation and maps but preserves chemical distinctions',async()=>{
  const inputs=['CCO','OCC','[CH3:4][CH2:8][OH:2]','[H]OC([H])([H])C([H])([H])[H]',
    'c1ccccc1','C1=CC=CC=C1','F[C@H](Cl)Br','F[C@@H](Cl)Br','FC(Cl)Br',
    '[13CH3]CO','CC[O-]','CCO.[Na+]','[Na+].OCC',a,b,
    'C[C@H](O)F |&1:1|','C[C@@H](O)F |&7:1|','C[C@H](O)F |o1:1|','C[C@H](O)F',
    'CCO |$foo;bar;baz$|','not a molecule',''];
  const r=await calculateStructures(inputs),key=i=>r[i].canonical_structure;
  for(const i of [1,2,3,19])assert.equal(key(i),key(0));
  assert.equal(key(4),key(5));
  assert.notEqual(key(6),key(7));assert.notEqual(key(6),key(8));
  for(const i of [9,10,11])assert.notEqual(key(0),key(i));
  assert.equal(key(11),key(12));assert.notEqual(key(13),key(14));
  assert.equal(key(15),key(16));assert.notEqual(key(15),key(17));assert.notEqual(key(15),key(18));
  assert.ok(r[20].error);assert.ok(r[21].error);
  assert.equal(tanimoto(r[0].similarity_fingerprint,r[1].similarity_fingerprint),1);
  assert.ok(tanimoto(r[0].similarity_fingerprint,r[4].similarity_fingerprint)<1);
});
async function setup(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-molecular-search-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const library=new ReportLibrary(root);
  const add=(id,molecules)=>library.open({report:{format:"specdeck-report", "schema_version": "2.0.0",id,title:id,datasets:[],views:[{id:'structures',kind:'molecules',title:'Molecules',molecule_ids:Object.keys(molecules)}],molecules}});
  const first=await add('First',{ethanol:{smiles:'CCO',title:'Alcohol'},repeat:{smiles:'OCC'},tautomer:{smiles:a}});
  const second=await add('Second',{ethanol:{smiles:'OCC',title:'Different name'},propanol:{smiles:'CCCO'},benzene:{smiles:'c1ccccc1'},tautomer:{smiles:b}});
  const folder=(await library.organize({action:'create_folder',name:'Chemistry'})).folder_id;
  await library.organize({action:'move_reports',report_ids:[first.report_id],folder_id:folder});
  return {root,library,first,second,folder};
}
test('molecule search finds exact occurrences, ranks similarity and paginates molecules',async t=>{
  const {root,library,first,second,folder}=await setup(t);
  const before=await fs.readFile(path.join(root,first.report_id,'current.json'));
  const result=await library.searchMolecules({query:{smiles:'[CH3:1]CO'},mode:'exact',limit:2});
  assert.equal(result.total,3);assert.equal(result.total_reports,2);assert.equal(result.next_offset,2);
  const last=await library.searchMolecules({query:{report_id:first.report_id,molecule_id:'ethanol'},mode:'exact',limit:2,offset:2});
  assert.equal(last.records.length,1);assert.equal(last.next_offset,null);
  assert.equal(new Set([...result.records,...last.records].map(r=>r.report_id+':'+r.molecule_id)).size,3);
  assert.ok(result.records.every(r=>!('similarity_fingerprint' in r)&&!('structure_signature' in r)));
  const scoped=await library.searchMolecules({query:{smiles:'CCO'},mode:'exact',folder});assert.equal(scoped.total,2);
  const similar=await library.searchMolecules({query:{smiles:'CCO'},mode:'similarity',limit:100});
  assert.equal(similar.records[0].score,1);assert.ok(similar.records.findIndex(r=>r.molecule_id==='propanol')<similar.records.findIndex(r=>r.molecule_id==='benzene'));
  assert.ok(similar.records.every((r,i)=>!i||similar.records[i-1].score>=r.score));
  assert.equal((await library.searchMolecules({query:{smiles:'CCO'},mode:'similarity',min_similarity:1})).total,3);
  assert.equal((await library.searchMolecules({query:{smiles:a},mode:'exact'})).total,1);
  await library.organize({action:'trash_reports',report_ids:[second.report_id]});
  assert.equal((await library.searchMolecules({query:{smiles:'CCO'},mode:'exact'})).total,2);
  assert.equal((await library.searchMolecules({query:{smiles:'CCO'},mode:'exact',folder:'trash'})).total,1);
  assert.deepEqual(await fs.readFile(path.join(root,first.report_id,'current.json')),before);
});
test('catalogue reuse, export and refresh retain labels, provenance and current membership',async t=>{
  const {root,library,first,second,folder}=await setup(t);
  const cold=await library.listMolecules({limit:100});assert.equal(cold.total,7);
  const files=[first,second].map(r=>path.join(root,r.report_id,'current.json'));
  const read=fs.readFile.bind(fs),reads=[];
  const spy=t.mock.method(fs,'readFile',async(...args)=>{reads.push(String(args[0]));return read(...args);});
  const fresh=new ReportLibrary(root);
  await fresh.listMolecules({limit:100});
  assert.equal(reads.some(p=>files.includes(p)),false,'warm catalogue must not read spectral reports');spy.mock.restore();
  const file=path.join(root,'molecules.json');const exported=await fresh.listMolecules({folder,export_path:file});
  assert.equal(exported.total,3);assert.equal('records' in exported,false);
  const data=JSON.parse(await fs.readFile(file));assert.equal(data.records.length,3);assert.deepEqual(data.method,MOLECULE_METHOD);
  await assert.rejects(()=>fresh.listMolecules({export_path:file}),/EEXIST/);
  await assert.rejects(()=>fresh.listMolecules({export_path:path.join(root,'unused'),limit:1}),/omit offset and limit/);
  const cacheFile=path.join(root,first.report_id,'catalogue.json');const old=JSON.parse(await fs.readFile(cacheFile));
  const state=await library.state(first.report_id);
  await library.mutate(first.report_id,{base_revision:state.version,edit:{updates:[{target:{section:'molecules',id:'ethanol'},set:{title:'Renamed'}}]}});
  const renamed=(await fresh.listMolecules({report_id:first.report_id})).records.find(r=>r.molecule_id==='ethanol');
  assert.equal(renamed.title,'Renamed');
  const next=JSON.parse(await fs.readFile(cacheFile));
  assert.equal(next.molecule_index.records[0].similarity_fingerprint,old.molecule_index.records[0].similarity_fingerprint);
  const current=await library.state(first.report_id);
  await library.mutate(first.report_id,{base_revision:current.version,edit:{remove:{molecules:['repeat']},molecules:{methanol:{smiles:'CO'}},views:[{id:'structures',kind:'molecules',title:'Molecules',molecule_ids:['ethanol','tautomer','methanol']}]}});
  const changed=await fresh.listMolecules({report_id:first.report_id});
  assert.equal(changed.records.some(r=>r.molecule_id==='repeat'),false);assert.ok(changed.records.some(r=>r.molecule_id==='methanol'));
  const invalidated=JSON.parse(await fs.readFile(cacheFile));invalidated.molecule_index.version=0;await fs.writeFile(cacheFile,JSON.stringify(invalidated));
  // A method-version change must rebuild derived chemistry, even if report bytes did not change.
  const rebuilt=await new ReportLibrary(root).listMolecules({report_id:first.report_id});assert.equal(rebuilt.total,3);
});
test('invalid queries throw and broad catalogue failures return available matches with diagnostics',async t=>{
  const {root,library,first}=await setup(t);
  for(const args of [
    {query:{smiles:'bad smiles'},mode:'exact'},
    {query:{smiles:'CCO',report_id:first.report_id},mode:'exact'},
    {query:{smiles:'CCO'},mode:'exact',min_similarity:.5},
    {query:{smiles:'CCO'},mode:'similarity',min_similarity:2},
    {query:{report_id:first.report_id,molecule_id:'missing'},mode:'exact'},
    {query:{smiles:'CCO'},mode:'exact',folder:'missing'},
  ])await assert.rejects(()=>library.searchMolecules(args));
  await assert.rejects(()=>library.listMolecules({report_id:first.report_id,folder:'all'}),/OR/);
  const file=path.join(root,first.report_id,'current.json'),doc=JSON.parse(await fs.readFile(file));
  doc.molecules.ethanol.smiles='broken smiles';await fs.writeFile(file,JSON.stringify(doc));
  const bytes=await fs.readFile(file);
  const partial=await library.searchMolecules({query:{smiles:'CCO'},mode:'exact'});
  assert.equal(partial.total,1);
  assert.equal(partial.unavailable_reports.length,1);
  assert.equal(partial.unavailable_reports[0].report_id,first.report_id);
  await assert.rejects(()=>library.listMolecules({report_id:first.report_id}),e=>e.code==='molecule_index_failed'&&e.molecule_id==='ethanol');
  await assert.rejects(()=>library.searchMolecules({query:{report_id:first.report_id,molecule_id:'ethanol'},mode:'exact'}),e=>e.code==='molecule_index_failed');
  assert.deepEqual(await fs.readFile(file),bytes);
});
test('an edit during indexing rejects stale results and the next search sees the edit',async t=>{
  const {root,library,first}=await setup(t),locked=library.locked.bind(library);
  const file=path.join(root,first.report_id,'current.json');
  let calls=0;
  const spy=t.mock.method(library,'locked',async(id,action)=>{
    // The third lock follows catalogue discovery and the index snapshot.
    if(id===first.report_id && ++calls===3) {
      const doc=JSON.parse(await fs.readFile(file));doc.molecules.ethanol.smiles='CO';
      await fs.writeFile(file,JSON.stringify(doc));
    }
    return locked(id,action);
  });
  await assert.rejects(()=>library.listMolecules({report_id:first.report_id}),e=>e.code==='revision_conflict'&&e.report_id===first.report_id);
  spy.mock.restore();
  const result=await library.listMolecules({report_id:first.report_id});
  assert.equal(result.records.find(r=>r.molecule_id==='ethanol').canonical_structure,'CO');
});


test('molecule discovery scopes before reading reports and exposes skipped reports in lists and exports',async t=>{
  const {root,library,first,second,folder}=await setup(t);
  const file=path.join(root,second.report_id,'current.json');
  await fs.writeFile(file,'invalid JSON');
  const bytes=await fs.readFile(file);
  const fresh=new ReportLibrary(root);
  const scoped=await fresh.listMolecules({folder});
  assert.equal(scoped.total,3);
  assert.equal(Object.hasOwn(scoped,'unavailable_reports'),false);
  const direct=await fresh.listMolecules({report_id:first.report_id});
  assert.equal(direct.total,3);
  assert.equal(Object.hasOwn(direct,'unavailable_reports'),false);
  const broad=await fresh.listMolecules();
  assert.equal(broad.total,3);
  assert.equal(broad.unavailable_reports.length,1);
  assert.equal(broad.unavailable_reports[0].report_id,second.report_id);
  assert.ok(broad.unavailable_reports[0].reason);
  const export_path=path.join(root,'partial-molecules.json');
  const exported=await fresh.listMolecules({export_path});
  assert.deepEqual(exported.unavailable_reports,broad.unavailable_reports);
  const contents=JSON.parse(await fs.readFile(export_path));
  assert.deepEqual(contents.unavailable_reports,broad.unavailable_reports);
  assert.equal(contents.records.length,3);
  await assert.rejects(()=>fresh.listMolecules({report_id:second.report_id}),e=>e.code==='invalid_report_json');
  assert.deepEqual(await fs.readFile(file),bytes);
});

test('per-report index snapshot and final read failures preserve other molecular results',async t=>{
  const {library,first,second}=await setup(t);
  await library.listMolecules({limit:100});
  const catalogueRows=library.catalogueRows.bind(library);
  for(const stage of ['snapshot','final']) {
    const failure=Object.assign(new Error('Test report cache read failed'),{code:'EIO'});
    let scoped=false,locks=0;
    const rowsSpy=t.mock.method(library,'catalogueRows',async(...args)=>{
      const result=await catalogueRows(...args);scoped=true;return result;
    });
    const locked=library.locked.bind(library);
    const lockSpy=t.mock.method(library,'locked',async(id,action)=>{
      if(scoped && id===first.report_id && ++locks===(stage==='snapshot'?1:2))throw failure;
      return locked(id,action);
    });
    const result=await library.listMolecules({limit:100});
    assert.equal(result.total,4);
    assert.ok(result.records.every(r=>r.report_id===second.report_id));
    assert.deepEqual(result.unavailable_reports,[unavailableReport(first.report_id,failure)]);
    rowsSpy.mock.restore();lockSpy.mock.restore();
  }
});

test('an edit during broad indexing reports only the changing report unavailable',async t=>{
  const {root,library,first,second}=await setup(t),locked=library.locked.bind(library);
  const file=path.join(root,first.report_id,'current.json');let calls=0;
  const spy=t.mock.method(library,'locked',async(id,action)=>{
    if(id===first.report_id && ++calls===3) {
      const doc=JSON.parse(await fs.readFile(file));doc.molecules.ethanol.smiles='CO';
      await fs.writeFile(file,JSON.stringify(doc));
    }
    return locked(id,action);
  });
  const result=await library.listMolecules({limit:100});
  assert.equal(result.total,4);
  assert.ok(result.records.every(r=>r.report_id===second.report_id));
  assert.equal(result.unavailable_reports[0].report_id,first.report_id);
  assert.ok(result.unavailable_reports[0].reason);
  spy.mock.restore();
});
