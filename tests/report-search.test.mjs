import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';

const dataset={id:'d',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Intensity',unit:null}},data:{x:[1,2],y:[0,1]}};
const doc={format:"specdeck-report", "schema_version": "2.0.0",id:'sample',title:'Sample',datasets:[dataset],views:[{id:'v',kind:'line',title:'¹H NMR',series:[{dataset_id:'d'}]}]};
async function setup(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-search-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const lib=new ReportLibrary(root);
  const add=(id,title,extra={})=>lib.open({report:{...doc,id,title,...extra}});
  return {root,lib,add};
}

test('agent search finds the agreed lab, source, demo and alternative-analysis examples',async t=>{
  const {lib,add}=await setup(t);
  const lab=await add('lab','Bipyridyl complexes · Co, Fe & Ru',{sources:[{id:'lab-source',details:{path:'/missing/Labs/Inorganic/Experiment 5/Co.txt'}}]});
  const organic=await add('organic','Sharpless epoxidation of geraniol',{sources:[{id:'nmr',details:{files:[{path:'/missing/Labs/Organic/Good NMR/1r'}]}}]});
  const demo=await add('aspirin','Aspirin · mass spectrometry fragmentation demo');
  const a=await add('nc-a','NC-4 · independent analysis A');
  const b=await add('nc-b','NC-4 · independent analysis B');
  await add('unrelated','Different report');
  await add('near-id','NC-40 · unrelated sample');
  const folder=await lib.organize({action:'create_folder',name:'Undergraduate labs'});
  await lib.organize({action:'move_reports',report_ids:[lab.report_id,organic.report_id],folder_id:folder.folder_id});
  assert.equal((await lib.search({query:'Labs Inorganic'})).reports[0].report_id,lab.report_id);
  const source=await lib.search({query:'Co.txt'});
  assert.deepEqual(source.reports[0].matches,[{field:'source',text:'/missing/Labs/Inorganic/Experiment 5/Co.txt'}]);
  assert.equal(source.reports[0].folder_name,'Undergraduate labs');
  assert.equal((await lib.search({query:'  CO   inorganic  '})).total,1);
  assert.equal((await lib.search({query:'Good NMR/1r'})).reports[0].report_id,organic.report_id);
  assert.equal((await lib.search({query:'undergraduate labs'})).total,2);
  assert.equal((await lib.search({folder:folder.folder_id})).total,2);
  assert.equal((await lib.search({query:'aspirin fragmentation'})).reports[0].report_id,demo.report_id);
  assert.deepEqual(new Set((await lib.search({query:'NC-4'})).reports.map(r=>r.report_id)),new Set([a.report_id,b.report_id]));
  assert.equal((await lib.search({query:'not-present'})).total,0);
  assert.equal((await lib.search({query:'.*'})).total,0,'regex syntax is treated literally');
  assert.equal((await lib.search({query:'Labs Organic'})).total,1);
  assert.equal((await lib.search({query:'Co.txt Organic'})).total,0,'all words must match the same report');
  // The human-facing listing keeps its existing search semantics and payload.
  assert.equal((await lib.list({query:'Co.txt'})).total,0);
  assert.equal((await lib.list()).reports.some(r=>'search_fields' in r || 'search_text' in r),false);
});

test('search ranks exact titles first, finds cross-field metadata and bounds excerpts',async t=>{
  const {lib,add}=await setup(t);
  const exact=await add('exact','Aspirin');
  const partial=await add('partial','Aspirin fragmentation');
  const incidental=await add('incidental','Other material',{sources:[{id:'s',details:{label:'Aspirin reference',path:'/private/'+('long/'.repeat(100))+'aspirin.txt'}}]});
  const ranks=await lib.search({query:'aspirin'});
  assert.deepEqual(ranks.reports.map(r=>r.report_id),[exact.report_id,partial.report_id,incidental.report_id]);
  for(const row of ranks.reports) {
    assert.ok(row.matches.length<=3);
    assert.ok(row.matches.every(m=>m.text.length<=162));
    assert.equal('contents' in row,false);
    assert.equal('revision' in row,false);
  }
  const cross=await add('cross','Mixture',{molecules:{water:{smiles:'O',title:'Water standard'}},views:[{...doc.views[0],title:'¹H overview',group_path:['Comparisons','Reference set']}],sources:[{id:'s',details:{label:'Export 42'}}]});
  assert.equal((await lib.search({query:'water 1H reference 42'})).reports[0].report_id,cross.report_id);
  const repeated=await lib.search({query:'aspirin aspirin'});
  assert.deepEqual(repeated.reports.map(r=>r.report_id),ranks.reports.map(r=>r.report_id));
});

test('search count/date filters, Trash and pagination have explicit complete results',async t=>{
  const {root,lib,add}=await setup(t);
  const refs=[];
  for(let i=0;i<12;i++) refs.push(await add('series-'+i,'Series '+i));
  const empty=await add('empty','Molecule only',{datasets:[],views:[{id:'structures',kind:'molecules',title:'Water',molecule_ids:['water']}],molecules:{water:{smiles:'O'}}});
  const first=await lib.search();assert.equal(first.reports.length,10);assert.equal(first.total,13);assert.equal(first.next_offset,10);
  const second=await lib.search({offset:first.next_offset});assert.equal(second.reports.length,3);assert.equal(second.next_offset,null);
  assert.equal(new Set([...first.reports,...second.reports].map(r=>r.report_id)).size,13);
  assert.equal((await lib.search({offset:100})).next_offset,null);
  assert.deepEqual((await lib.search({datasets_max:0})).reports.map(r=>r.report_id),[empty.report_id]);
  assert.equal((await lib.search({datasets_min:1,datasets_max:1})).total,12);
  const date='2020-01-02T00:00:00.000Z';
  const datedFile=path.join(root,refs[0].report_id,'current.json');
  const datedDoc=JSON.parse(await fs.readFile(datedFile,'utf8'));
  await fs.writeFile(datedFile,JSON.stringify({...datedDoc,created_at:date,updated_at:date}));
  assert.equal((await lib.search({updated_since:date,updated_until:'2020-01-02T01:00:00+01:00'})).reports[0].report_id,refs[0].report_id);
  assert.equal((await lib.search({updated_until:'2019-01-01T00:00:00Z'})).total,0);
  await lib.organize({action:'trash_reports',report_ids:[refs[0].report_id]});
  assert.equal((await lib.search({query:'Series'})).total,11);
  assert.equal((await lib.search({query:'Series',folder:'trash'})).reports[0].report_id,refs[0].report_id);
  assert.equal((await lib.search({folder:'unfiled'})).total,12);
  for(const args of [{limit:0},{limit:101},{offset:-1},{query:'x'.repeat(257)},{datasets_min:-1},{datasets_max:1.5},{datasets_min:2,datasets_max:1},{updated_since:'yesterday'},{updated_until:'2020-01-01'},{updated_since:'2022-01-01T00:00:00Z',updated_until:'2021-01-01T00:00:00Z'},{folder:'absent'}]) {
    await assert.rejects(lib.search(args),undefined,JSON.stringify(args));
  }
});

test('search refreshes edited metadata and folders without changing report bytes or warm-reading arrays',async t=>{
  const {root,lib,add}=await setup(t);
  const ref=await add('edit','Before',{sources:[{id:'s',details:{path:'/old-file.txt'}}]});
  const filename=path.join(root,ref.report_id,'current.json'), catalogue=path.join(root,ref.report_id,'catalogue.json');
  const bytes=await fs.readFile(filename,'utf8'), stat=await fs.stat(filename);
  const cached=JSON.parse(await fs.readFile(catalogue,'utf8'));
  cached.stamp='old-format';delete cached.row.search_fields;await fs.writeFile(catalogue,JSON.stringify(cached));
  let reads=0;const read=fs.readFile.bind(fs);
  t.mock.method(fs,'readFile',async(file,...args)=>{if(file===filename)reads++;return read(file,...args);});
  const fresh=new ReportLibrary(root);
  assert.equal((await fresh.search({query:'old-file'})).total,1);
  assert.equal(reads,1);
  await fresh.search({query:'Before'});await new ReportLibrary(root).search({query:'old-file'});
  assert.equal(reads,1);
  assert.equal(await read(filename,'utf8'),bytes);assert.equal((await fs.stat(filename)).mtimeMs,stat.mtimeMs);
  await lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{title:'After',sources:[{id:'s',details:{path:'/new-file.txt'}}]}});
  assert.equal((await fresh.search({query:'old-file'})).total,0);
  assert.equal((await fresh.search({query:'After new-file'})).total,1);
  const folder=await lib.organize({action:'create_folder',name:'Initial folder'});
  await lib.organize({action:'move_reports',report_ids:[ref.report_id],folder_id:folder.folder_id});
  assert.equal((await fresh.search({query:'Initial folder'})).total,1);
  await lib.organize({action:'rename_folder',folder_id:folder.folder_id,name:'Renamed folder'});
  assert.equal((await fresh.search({query:'Initial folder'})).total,0);
  assert.equal((await fresh.search({query:'Renamed folder'})).total,1);
});
