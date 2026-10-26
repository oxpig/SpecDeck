import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ReportLibrary } from '../plugins/specdeck/src/report-library.mjs';
import { libraryMilestones } from '../plugins/specdeck/web/report-library.mjs';

const dataset = {id:'a',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Intensity',unit:null}},data:{x:[1,2,3],y:[0,2,0]}};
const point = {id:'peak',title:"Test observation",summary:'Visible signal',anchor:{dataset_id:'a',kind:'point',coordinates:{x:[2]}}};
const integral = {id:'area',title:"Test observation",summary:'Area',anchor:{dataset_id:'a',kind:'region',coordinates:{x:[1,3]}},integral:{mode:'computed',baseline:{kind:'none'}}};
const doc = {format:"specdeck-report", "schema_version": "2.0.0",id:'first',title:'First sample',datasets:[dataset],views:[{id:'a',kind:'line',title:'¹H NMR',series:[{dataset_id:'a'}]}],annotations:[point,integral]};

test('library totals count all saved observations, including integral measurements, once', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'sd-catalogue-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const lib = new ReportLibrary(root), other = new ReportLibrary(root);
  assert.deepEqual(await lib.list(), {reports:[],total:0,statistics:{reports:0,sources:0,datasets:0,observations:0,molecules:0},folders:[],trash_count:0});
  let ref = await lib.open({report:{...doc,views:[...doc.views,{...doc.views[0],id:'zoom'}]}});
  let listing = await lib.list();
  assert.deepEqual(listing.statistics,{reports:1,sources:0,datasets:1,observations:2,molecules:0});
  assert.deepEqual(listing.reports[0].contents,['¹H NMR']);
  const time = listing.reports[0].updated_at;
  await lib.open({report:doc});
  assert.equal((await lib.list()).reports[0].updated_at,time);
  assert.deepEqual((await lib.list()).statistics,listing.statistics);
  const receipt = await other.mutate(ref.report_id,{base_revision:ref.revision,edit:{annotations:[{...point,summary:'Updated',classification:'non-analyte'},{...point,id:'new'}]}});
  assert.equal((await lib.list()).statistics.observations,3); // Refresh a cached row after another process edits it.
  await other.mutate(ref.report_id,{base_revision:receipt.revision,edit:{remove:{annotations:['new']}}});
  assert.equal((await lib.list()).statistics.observations,2);
  await fs.rm(path.join(root,ref.report_id),{recursive:true});
  assert.equal((await lib.list()).statistics.reports,0);
});

test('search and pagination cover the whole library; totals remain unfiltered and sorting is by modification', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'sd-catalogue-search-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const lib = new ReportLibrary(root);
  const first = await lib.open({report:doc});
  const second = await lib.open({report:{...doc,id:'second',title:'Geraniol',views:[{...doc.views[0],title:'IR film'}]}});
  const datedFile=path.join(root,first.report_id,'current.json');
  const datedDoc=JSON.parse(await fs.readFile(datedFile,'utf8'));
  await fs.writeFile(datedFile,JSON.stringify({...datedDoc,created_at:'2020-01-01T00:00:00.000Z',updated_at:'2020-01-01T00:00:00.000Z'}));
  let listing = await lib.list({limit:1});
  assert.equal(listing.reports[0].report_id,second.report_id);
  assert.equal(listing.total,2);
  assert.equal((await lib.list({sort:'oldest'})).reports[0].report_id,first.report_id);
  assert.equal((await lib.list({sort:'title'})).reports[0].report_id,first.report_id);
  assert.equal((await lib.list({offset:1,limit:1})).reports[0].report_id,first.report_id);
  listing = await lib.list({query:' ir FILM '});
  assert.equal(listing.total,1);
  assert.equal(listing.statistics.reports,2);
  assert.equal((await lib.list({query:'1H NMR'})).total,1);
  assert.equal((await lib.list({query:'absent'})).total,0);
  assert.equal((await lib.list({query:'GERANIOL'})).reports[0].title,'Geraniol');
  await assert.rejects(lib.list({query:'a'.repeat(257)}),/search/);
  // Catalogue reads metadata directly, without resolving missing binary files or molecular coordinates.
  const filename = path.join(root,first.report_id,'current.json');
  const saved = JSON.parse(await fs.readFile(filename,'utf8'));
  saved.molecules = {water:{smiles:'O'},other:{smiles:'O'}};
  saved.datasets[0].data.y = {path:'/does/not/exist.bin'};
  await fs.writeFile(filename,JSON.stringify(saved));
  assert.equal((await lib.list()).statistics.molecules,2);
});

test('report and observation milestones are independent at their exact thresholds', () => {
  for (const [reports,observations,green,gold,sparkles] of [
    [0,0,false,false,false], [1,99,false,false,false], [1,100,true,false,false],
    [100,0,false,true,false], [99,9999,true,false,false], [100,9999,true,true,false],
    [99,10000,true,false,true], [100,10000,true,true,true], [272,36574,true,true,true],
  ]) assert.deepEqual(libraryMilestones({reports,observations}),{green,gold,sparkles});
});

test('folders, report names and recoverable Trash preserve report data', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'sd-organize-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const lib = new ReportLibrary(root), other = new ReportLibrary(root);
  const ref = await lib.open({report:doc});
  const filename=path.join(root,ref.report_id,'current.json');
  const original=await fs.readFile(filename,'utf8');
  const [a,b]=await Promise.all([
    lib.organize({action:'create_folder',name:'Project A'}),
    other.organize({action:'create_folder',name:'Project B'})
  ]);
  assert.equal((await lib.list()).folders.length,2);
  await assert.rejects(lib.organize({action:'create_folder',name:'project a'}),/already exists/);
  await lib.organize({action:'move_reports',report_ids:[ref.report_id],folder_id:a.folder_id});
  assert.equal((await lib.list({folder:a.folder_id})).total,1);
  assert.equal((await lib.list({folder:'unfiled'})).total,0);
  await lib.organize({action:'rename_folder',folder_id:a.folder_id,name:'Chemistry'});
  assert.equal((await other.list()).folders[0].name,'Chemistry');
  await lib.organize({action:'trash_reports',report_ids:[ref.report_id]});
  assert.equal((await lib.list()).total,0);
  assert.equal((await lib.list()).statistics.observations,0);
  assert.equal((await lib.list({folder:'trash'})).total,1);
  assert.equal(await fs.readFile(filename,'utf8'),original);
  await assert.rejects(lib.organize({action:'move_reports',report_ids:[ref.report_id],folder_id:b.folder_id}),/Restore/);
  await lib.organize({action:'restore_reports',report_ids:[ref.report_id]});
  assert.equal((await lib.list({folder:a.folder_id})).total,1);
  await lib.organize({action:'delete_folder',folder_id:a.folder_id});
  assert.equal((await lib.list({folder:'unfiled'})).total,1);
  await lib.organize({action:'rename_report',report_id:ref.report_id,expected_revision:ref.revision,name:'Renamed sample'});
  assert.equal((await other.list()).reports[0].title,'Renamed sample');
  const renamed=JSON.parse(await fs.readFile(filename,'utf8'));
  assert.deepEqual(renamed.datasets,JSON.parse(original).datasets);
  assert.deepEqual(renamed.annotations,JSON.parse(original).annotations);
  await assert.rejects(lib.organize({action:'rename_report',report_id:ref.report_id,expected_revision:ref.revision,name:'Stale edit'}),/revision/i);
  await assert.rejects(lib.list({folder:a.folder_id}),/Unknown folder/);
  await assert.rejects(lib.organize({action:'create_folder',name:' '}),/Name/);
});

test('saved previews survive restarts without reading spectrum data and follow molecule edits', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-thumbnail-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const lib=new ReportLibrary(root);
  const ref=await lib.open({report:{...doc,molecules:{example:{smiles:'CCO',title:'Ethanol'}}}});
  const fresh=new ReportLibrary(root);
  const preview=await fresh.thumbnail(ref.report_id);
  assert.equal(preview.title,'Ethanol');
  assert.match(preview.svg,/<svg/);
  const filename=path.join(root,ref.report_id,'current.json');
  const original=await fs.readFile(filename,'utf8');
  // The decorative resource reads only its cache, even if report data cannot load.
  await fs.writeFile(filename,'temporarily unreadable spectral data');
  assert.deepEqual(await fresh.thumbnail(ref.report_id),preview);
  await fs.writeFile(filename,original);
  const changed=await lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{remove:{molecules:['example']},molecules:{acid:{smiles:'CC(=O)O',title:'Acetic acid'}}}});
  assert.equal((await fresh.thumbnail(ref.report_id)).title,'Acetic acid');
  assert.notEqual((await fresh.thumbnail(ref.report_id)).svg,preview.svg);
  await lib.mutate(ref.report_id,{base_revision:changed.revision,edit:{remove:{molecules:['acid']}}});
  assert.equal((await fresh.thumbnail(ref.report_id)).kind,'spectrum');
  const thumbnailFile=path.join(root,ref.report_id,'thumbnail.json');
  const before=(await fs.stat(thumbnailFile)).mtimeMs;
  const info=JSON.parse(await fs.readFile(path.join(root,ref.report_id,'info.json'),'utf8'));
  await lib.organize({action:'rename_report',report_id:ref.report_id,expected_revision:info.revision,name:'Renamed report'});
  assert.equal((await fs.stat(thumbnailFile)).mtimeMs,before);
  await fs.rm(thumbnailFile);
  const [a,b]=await Promise.all([fresh.thumbnail(ref.report_id),fresh.thumbnail(ref.report_id)]);
  assert.deepEqual(a,b);
  assert.equal(a.kind,'spectrum');
  assert.match(a.svg,/<svg/);
  assert.equal(fresh.thumbnailJobs.size,0);
});

test('background previews ignore unrelated annotations and do not overwrite report data', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-background-preview-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const lib=new ReportLibrary(root);
  const ref=await lib.open({report:{...doc,molecules:{ethanol:{smiles:'CCO',title:'Ethanol'}}}});
  const filename=path.join(root,ref.report_id,'current.json');
  const old=JSON.parse(await fs.readFile(filename,'utf8'));
  old.annotations[0].marker={invalid_old_display_field:true};
  old.datasets[0].data.y={file:'missing.bin',dtype:'float64-le',length:3};
  const original=JSON.stringify(old);
  await fs.writeFile(filename,original);
  await fs.rm(path.join(root,ref.report_id,'thumbnail.json'));
  const preview=await lib.thumbnail(ref.report_id);
  assert.equal(preview.kind,'molecule');
  assert.equal(preview.title,'Ethanol');
  assert.equal(await fs.readFile(filename,'utf8'),original);
  assert.ok(Buffer.byteLength(preview.svg)<64000);
});

test('library contents follow authored groups and search includes nested views and molecule labels', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-content-search-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const lib = new ReportLibrary(root);
  const ref = await lib.open({report:{...doc, molecules:{water:{smiles:'O',title:'Water reference'}}, views:[
    {...doc.views[0], group_path:['Small molecules','S5']},
    {id:'structures',kind:'molecules',title:'Structures',molecule_ids:['water']},
    {...doc.views[0],id:'other',title:'Carbon comparison',group_path:['Small molecules','S6']},
    {...doc.views[0],id:'power',title:'Power',group_path:['ITC','Left cell']},
    {id:'scheme',kind:'scheme',title:'Exchange model',steps:[{from:['water'],to:['water'],arrow:'equilibrium'}]},
  ]}});
  const list = await lib.list();
  assert.deepEqual(list.reports[0].contents, ['Small molecules','Structures','ITC','Exchange model']);
  assert.deepEqual(list.reports[0].counts, {sources:0,datasets:1,observations:2,molecules:1});
  assert.equal('search_text' in list.reports[0], false);
  assert.equal('experiments' in list.reports[0], false);
  for (const query of [' s5 ', 'left CELL', '1H NMR', 'carbon comparison', 'WATER REFERENCE', 'Exchange model']) {
    assert.equal((await lib.list({query})).reports[0].report_id, ref.report_id, query);
  }
  const updated = await lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{
    molecules:{water:{smiles:'O',title:'Renamed standard'}},
    views:[{...doc.views[0],group_path:['Reclassified','Sample 9']}],
  }});
  const fresh = new ReportLibrary(root);
  assert.equal((await fresh.list({query:'water reference'})).total,0);
  assert.equal((await fresh.list({query:'s5'})).total,0);
  assert.equal((await fresh.list({query:'sample 9'})).reports[0].revision,updated.revision);
  assert.equal((await fresh.list({query:'renamed standard'})).total,1);
  const molecules = await fresh.open({report:{format:doc.format,schema_version:doc.schema_version,id:'molecule-only',title:'Only structures',molecules:{water:{smiles:'O',title:'Water'}},views:[{id:'structures',kind:'molecules',title:'Molecules',molecule_ids:['water']}]}});
  assert.deepEqual((await fresh.list({query:'Only structures'})).reports[0].contents,['Molecules']);
  assert.equal((await fresh.list({query:'Water'})).reports[0].report_id,molecules.report_id);
});

test('catalogue format changes rebuild once; warm searches do not read reports or change saved data', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-search-cache-'));
  t.after(() => fs.rm(root, {recursive:true, force:true}));
  const lib = new ReportLibrary(root);
  const ref = await lib.open({report:doc});
  const filename = path.join(root,ref.report_id,'current.json');
  const catalogue = path.join(root,ref.report_id,'catalogue.json');
  const original = await fs.readFile(filename,'utf8');
  const before = await fs.stat(filename);
  const saved = JSON.parse(await fs.readFile(catalogue,'utf8'));
  saved.stamp = `5:${before.ino}:${before.mtimeMs}:${before.size}`;
  delete saved.row.counts.sources; // Previous catalogue did not contain source counts.
  await fs.writeFile(catalogue,JSON.stringify(saved));
  let reads = 0;
  const readFile = fs.readFile.bind(fs);
  t.mock.method(fs,'readFile',async (file,...args) => {
    if (file === filename) reads++;
    return readFile(file,...args);
  });
  const fresh = new ReportLibrary(root);
  const listing=await fresh.list({query:'1H NMR'});
  assert.equal(listing.total,1);
  assert.equal(listing.statistics.sources,0);
  assert.equal(listing.reports[0].counts.sources,0);
  assert.equal(listing.statistics.observations,2);
  assert.equal(listing.reports[0].counts.observations,2);
  assert.equal(reads,1);
  await fresh.list({query:'first'});
  assert.equal((await new ReportLibrary(root).list({query:'1H NMR'})).statistics.observations,2);
  assert.equal(reads,1,'memory and disk catalogue searches should not reread report arrays');
  assert.equal(await readFile(filename,'utf8'),original);
  assert.equal((await fs.stat(filename)).mtimeMs,before.mtimeMs);
});

test('missing report directories return actionable errors without creating state', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-missing-report-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const id = '0'.repeat(24);
  for (const home of [root, path.join(root, 'absent-library')]) {
    const lib = new ReportLibrary(home);
    await assert.rejects(lib.inspect(id, {}), error => {
      assert.equal(error.code, 'report_not_found');
      assert.equal(error.message, `Report not found: ${id}`);
      assert.match(error.recovery, /list_reports/);
      assert.equal(error.cause.code, 'ENOENT');
      return true;
    });
  }
  assert.deepEqual(await fs.readdir(root), []);
});

test('missing-report handling preserves file, invalid-lock and permission errors', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-report-errors-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  const lib = new ReportLibrary(root);
  const ref = await lib.open({report: doc});
  const dir = lib.directory(ref.report_id);
  const before = await fs.readFile(path.join(dir, 'current.json'));
  const missing = path.join(dir, 'missing-data.bin');
  await assert.rejects(lib.locked(ref.report_id, () => fs.readFile(missing)), e => e.code === 'ENOENT' && e.path === missing);
  const emptyId = '1'.repeat(24);
  await fs.mkdir(lib.directory(emptyId));
  await assert.rejects(lib.inspect(emptyId, {}), e => e.code === 'ENOENT' && e.path.endsWith('current.json'));
  const guard = path.join(dir, 'server.lock.guard');
  await fs.writeFile(guard, 'invalid owner');
  await assert.rejects(lib.inspect(ref.report_id, {}), e => e.code === 'invalid_viewer_lock' && e.path === guard);
  await fs.unlink(guard);
  assert.deepEqual(await fs.readFile(path.join(dir, 'current.json')), before);
  assert.equal((await lib.inspect(ref.report_id, {})).revision, ref.revision);
  const denied = Object.assign(new Error('Access denied'), {code: 'EACCES'});
  const failing = new ReportLibrary(root);
  failing.lockDirectory = async () => {throw denied;};
  await assert.rejects(failing.inspect(ref.report_id, {}), e => e === denied);
});

test('bulk organization is atomic, deduplicated and safe to retry across library instances', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-bulk-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const lib=new ReportLibrary(root), other=new ReportLibrary(root);
  const refs=[];
  for (let i=0;i<3;i++) refs.push(await lib.open({report:{...doc,id:`bulk-${i}`}}));
  const ids=refs.map(r=>r.report_id), pair=ids.slice(0,2);
  const contents=await Promise.all(ids.map(id=>fs.readFile(path.join(root,id,'current.json'),'utf8')));
  const folder=await lib.organize({action:'create_folder',name:'Batch'});
  const saved=()=>fs.readFile(path.join(root,'organization.json'),'utf8');
  const original=await saved();
  const missing='000000000000000000000000';
  for(const action of ['move_reports','trash_reports','restore_reports']) {
    await assert.rejects(lib.organize({action,report_ids:[ids[0],missing],folder_id:folder.folder_id}),new RegExp(missing));
    assert.equal(await saved(),original);
  }
  for(const report_ids of [undefined,[],Array(101).fill(ids[0]),[ids[0],'../invalid'],[ids[0],null]]) {
    await assert.rejects(lib.organize({action:'trash_reports',report_ids}),/report_ids/);
    assert.equal(await saved(),original);
  }
  await assert.rejects(lib.organize({action:'move_reports',report_ids:pair,folder_id:'missing'}),/Unknown folder/);
  assert.equal(await saved(),original);
  assert.deepEqual(await lib.organize({action:'move_reports',report_ids:pair,folder_id:null}),{ok:true,changed:0,unchanged:2});
  assert.equal(await saved(),original);
  assert.deepEqual(await lib.organize({action:'move_reports',report_ids:[...pair,pair[0]],folder_id:folder.folder_id}),{ok:true,changed:2,unchanged:0});
  assert.equal((await lib.list({folder:folder.folder_id})).total,2);
  assert.deepEqual(await other.organize({action:'move_reports',report_ids:pair,folder_id:folder.folder_id}),{ok:true,changed:0,unchanged:2});
  assert.deepEqual(await lib.organize({action:'trash_reports',report_ids:[pair[1]]}),{ok:true,changed:1,unchanged:0});
  const before=await saved();
  await assert.rejects(lib.organize({action:'move_reports',report_ids:pair,folder_id:null}),new RegExp(pair[1]));
  assert.equal(await saved(),before);
  const timestamp=JSON.parse(before).reports[pair[1]].deleted_at;
  assert.deepEqual(await lib.organize({action:'trash_reports',report_ids:pair}),{ok:true,changed:1,unchanged:1});
  assert.equal(JSON.parse(await saved()).reports[pair[1]].deleted_at,timestamp);
  const trashed=await saved();
  assert.deepEqual(await other.organize({action:'trash_reports',report_ids:[...pair,pair[0]]}),{ok:true,changed:0,unchanged:2});
  assert.equal(await saved(),trashed);
  assert.equal((await lib.list({folder:'trash'})).total,2);
  assert.deepEqual(await lib.organize({action:'restore_reports',report_ids:pair}),{ok:true,changed:2,unchanged:0});
  assert.deepEqual(await lib.organize({action:'restore_reports',report_ids:pair}),{ok:true,changed:0,unchanged:2});
  assert.equal((await lib.list({folder:folder.folder_id})).total,2);
  assert.deepEqual(await lib.organize({action:'move_reports',report_ids:pair,folder_id:null}),{ok:true,changed:2,unchanged:0});
  assert.equal((await lib.list({folder:'unfiled'})).total,3);
  // Concurrent instances serialize overlapping batches without losing either change.
  const results=await Promise.all([
    lib.organize({action:'trash_reports',report_ids:pair}),
    other.organize({action:'trash_reports',report_ids:[pair[1],ids[2]]})
  ]);
  assert.equal(results.reduce((sum,r)=>sum+r.changed,0),3);
  assert.equal(results.reduce((sum,r)=>sum+r.unchanged,0),1);
  assert.equal((await lib.list({folder:'trash'})).total,3);
  assert.deepEqual(await Promise.all(ids.map(id=>fs.readFile(path.join(root,id,'current.json'),'utf8'))),contents);
});

test('source totals count provenance records independently of datasets, pagination and Trash', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'sd-source-counts-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const lib = new ReportLibrary(root);
  const report = {...doc,sources:[{id:'original',details:{path:'/measurements.csv'}}],
    datasets:[{...dataset,source_ids:['original']},{...dataset,id:'derived',source_ids:['original']}]};
  const first = await lib.open({report});
  const second = await lib.open({report:{...report,id:'second',title:'Second sample',
    sources:[...report.sources,{id:'metadata',details:{path:'/metadata.txt'}}]}});
  await lib.open({report:{...doc,id:'generated',title:'Generated example'}});
  const page = await lib.list({query:'First sample',limit:1});
  assert.equal(page.reports.length,1);
  assert.deepEqual(page.reports[0].counts,{sources:1,datasets:2,observations:2,molecules:0});
  assert.deepEqual(page.statistics,{reports:3,sources:3,datasets:5,observations:6,molecules:0});
  assert.equal((await lib.list({query:'Generated example'})).reports[0].counts.sources,0);
  await lib.organize({action:'trash_reports',report_ids:[second.report_id]});
  const trash = await lib.list({folder:'trash'});
  assert.equal(trash.reports[0].counts.sources,2);
  assert.equal(trash.statistics.sources,1);
  await lib.organize({action:'restore_reports',report_ids:[second.report_id]});
  assert.equal((await lib.list()).statistics.sources,3);
  const other = new ReportLibrary(root);
  await other.mutate(first.report_id,{base_revision:first.revision,edit:{sources:[{id:'extra',details:{path:'/extra.csv'}}]}});
  assert.equal((await lib.list()).statistics.sources,4);
});
