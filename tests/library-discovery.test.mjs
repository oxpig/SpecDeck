import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {acquireSessionLock} from '../plugins/specdeck/src/session-lock.mjs';

const fixture = id => ({
  format:"specdeck-report", "schema_version": "2.0.0", id, title:`Sample ${id}`,
  datasets:[{id:'trace',kind:'trace',source_ids:[],
    axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Intensity',unit:null}},
    data:{x:[1,2,3],y:[0,2,0]}}],
  views:[{id:'trace',kind:'line',title:'Proton spectrum',series:[{dataset_id:'trace'}]}],
  annotations:[{id:'peak',title:'Observed peak',summary:'2 ppm',
    anchor:{dataset_id:'trace',kind:'point',coordinates:{x:[2]}}}],
});

async function setup(t, ids = ['healthy','unavailable']) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'sd-discovery-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const library = new ReportLibrary(root);
  const refs = await Promise.all(ids.map(id => library.open({report:fixture(id)})));
  const filename = (ref, file = 'current.json') => path.join(root,ref.report_id,file);
  return {root,library,refs,filename};
}

function assertUnavailable(result, ids, root) {
  assert.deepEqual(result.unavailable_reports?.map(record => record.report_id).sort(), [...ids].sort());
  for (const record of result.unavailable_reports) {
    assert.ok(Object.keys(record).every(k=>['reason','report_id','title','code','diagnostic'].includes(k)));
    assert.equal(typeof record.code,'string');
    assert.equal(typeof record.reason,'string');
    assert.ok(record.reason.length > 0 && record.reason.length <= 200);
    assert.ok(!record.reason.includes(root),'diagnostics must not expose local paths');
    assert.ok(!record.reason.includes('SyntaxError') && !record.reason.includes('\n'),
      'diagnostics should be compact recovery categories, not raw exception text');
  }
}

test('discovery skips a busy report, counts available data and recovers after its lock is released', async t => {
  const {root,library,refs:[healthy,busy],filename} = await setup(t);
  const original = await fs.readFile(filename(busy));
  const release = await acquireSessionLock(path.dirname(filename(busy)));
  let released = false;
  t.after(async () => {if (!released) await release();});
  for (const result of [await library.list(),await library.search({query:'Sample'})]) {
    assert.deepEqual(result.reports.map(record => record.report_id),[healthy.report_id]);
    assert.equal(result.total,1);
    assertUnavailable(result,[busy.report_id],root);
  }
  assert.deepEqual((await library.list()).statistics,
    {reports:1,sources:0,datasets:1,observations:1,molecules:0});
  assert.deepEqual(await fs.readFile(filename(busy)),original);
  await release(); released = true;
  for (const result of [await library.list(),await library.search({query:'Sample'})]) {
    assert.equal(result.total,2);
    assert.equal(result.unavailable_reports,undefined);
  }
  assert.equal((await library.inspect(busy.report_id,{section:'report'})).revision,busy.revision);
});

test('invalid authoritative JSON is isolated without rewriting it and explicit access remains strict', async t => {
  for (const file of ['current.json','info.json']) {
    const {root,refs:[healthy,broken],filename} = await setup(t);
    const original = await fs.readFile(filename(broken,file));
    const invalid = '{"private_path":"' + root + '",BROKEN';
    await fs.writeFile(filename(broken,file),invalid);
    const library = new ReportLibrary(root);
    for (const result of [await library.list(),await library.search({query:'Sample'})]) {
      assert.deepEqual(result.reports.map(record => record.report_id),[healthy.report_id]);
      assertUnavailable(result,[broken.report_id],root);
    }
    assert.equal(await fs.readFile(filename(broken,file),'utf8'),invalid);
    if (file === 'current.json') await assert.rejects(library.inspect(broken.report_id,{}),SyntaxError);
    await fs.writeFile(filename(broken,file),original);
    assert.equal((await library.list()).total,2);
    assert.equal((await library.list()).unavailable_reports,undefined);
  }
});

test('invalid catalogue and thumbnail caches can be rebuilt without changing the saved report', async t => {
  const {root,refs:[ref],filename} = await setup(t,['cached']);
  const original = await fs.readFile(filename(ref));
  const before = await fs.stat(filename(ref));
  await fs.writeFile(filename(ref,'catalogue.json'),'{corrupt catalogue');
  await fs.writeFile(filename(ref,'thumbnail.json'),'{corrupt thumbnail');
  const library = new ReportLibrary(root);
  const listing = await library.list();
  assert.equal(listing.total,1);
  assert.equal(listing.unavailable_reports,undefined);
  assert.equal((await library.search({query:'cached'})).total,1);
  const thumbnail = await library.thumbnail(ref.report_id);
  assert.ok(thumbnail);
  const catalogue = JSON.parse(await fs.readFile(filename(ref,'catalogue.json'),'utf8'));
  assert.equal(catalogue.row.report_id,ref.report_id);
  assert.ok(JSON.parse(await fs.readFile(filename(ref,'thumbnail.json'),'utf8')).preview);
  assert.deepEqual(await fs.readFile(filename(ref)),original);
  assert.equal((await fs.stat(filename(ref))).mtimeMs,before.mtimeMs);
  assert.equal((await new ReportLibrary(root).list()).unavailable_reports,undefined);
  await fs.writeFile(filename(ref,'catalogue.json'),JSON.stringify({...catalogue,molecule_index:{...catalogue.molecule_index,records:[null]}}));
  const structures=await new ReportLibrary(root).listMolecules();
  assert.equal(structures.total,0);
  assert.equal(structures.unavailable_reports,undefined);
  assert.deepEqual(await fs.readFile(filename(ref)),original);
});

test('matching cache stamps do not make structurally invalid catalogue rows or previews authoritative', async t => {
  const {root,refs:[ref],filename} = await setup(t,['cache-shape']);
  const original = await fs.readFile(filename(ref));
  const before = await fs.stat(filename(ref));
  const catalogue = JSON.parse(await fs.readFile(filename(ref,'catalogue.json'),'utf8'));
  const thumbnail = JSON.parse(await fs.readFile(filename(ref,'thumbnail.json'),'utf8'));
  // Keep the accepted stamp/index and thumbnail key so freshness checks alone
  // cannot mask invalid derived payloads.
  await fs.writeFile(filename(ref,'catalogue.json'),JSON.stringify({...catalogue,row:null}));
  await fs.writeFile(filename(ref,'thumbnail.json'),JSON.stringify({...thumbnail,
    preview:{kind:'spectrum',label:'Invalid preview',svg:42}}));
  const library = new ReportLibrary(root);
  const listing = await library.list();
  assert.equal(listing.total,1);
  assert.equal(listing.reports[0].title,'Sample cache-shape');
  assert.equal(listing.unavailable_reports,undefined);
  assert.equal((await library.search({query:'cache-shape'})).total,1);
  const rebuiltCatalogue = JSON.parse(await fs.readFile(filename(ref,'catalogue.json'),'utf8'));
  assert.equal(rebuiltCatalogue.stamp,catalogue.stamp);
  assert.equal(rebuiltCatalogue.row.report_id,ref.report_id);
  const preview = await library.thumbnail(ref.report_id);
  assert.equal(preview.kind,'spectrum');
  assert.equal(preview.dataset_id,'trace');
  assert.equal(preview.title,'Proton spectrum');
  assert.match(preview.svg,/<svg\b/);
  assert.deepEqual(JSON.parse(await fs.readFile(filename(ref,'thumbnail.json'),'utf8')).preview,preview);
  assert.deepEqual(await fs.readFile(filename(ref)),original);
  assert.equal((await fs.stat(filename(ref))).mtimeMs,before.mtimeMs);
});

test('folder and trash searches avoid unrelated unavailable reports; explicit scoped discovery does too', async t => {
  const {root,library,refs:[healthy,broken,trashed],filename} = await setup(t,['healthy','broken','trashed']);
  const {folder_id} = await library.organize({action:'create_folder',name:'Selected project'});
  await library.organize({action:'move_reports',report_ids:[healthy.report_id],folder_id});
  await library.organize({action:'trash_reports',report_ids:[trashed.report_id]});
  await fs.writeFile(filename(broken,'server.lock.guard'),'invalid lock owner');
  const original = await fs.readFile(filename(broken));
  for (const [folder,id] of [[folder_id,healthy.report_id],['trash',trashed.report_id]]) {
    const result = await library.search({folder,query:'Sample'});
    assert.deepEqual(result.reports.map(record => record.report_id),[id]);
    assert.equal(result.unavailable_reports,undefined);
  }
  const organization = await library.organization();
  const selected = await library.catalogueRows(organization,{report_id:healthy.report_id});
  assert.deepEqual(selected.rows.map(row => row.report_id),[healthy.report_id]);
  assert.deepEqual(selected.unavailable_reports,[]);
  const scoped = await library.catalogueRows(organization,{folder:folder_id});
  assert.deepEqual(scoped.rows.map(row => row.report_id),[healthy.report_id]);
  assert.deepEqual(scoped.unavailable_reports,[]);
  assertUnavailable(await library.search({query:'Sample'}),[broken.report_id],root);
  await assert.rejects(library.inspect(broken.report_id,{}), error => error.code === 'invalid_viewer_lock');
  assert.deepEqual(await fs.readFile(filename(broken)),original);
  await fs.unlink(filename(broken,'server.lock.guard'));
  assert.equal((await library.search({query:'Sample'})).unavailable_reports,undefined);
});

test('incompatible metadata is explained and cached across instances without rereading arrays', async t => {
  const {root,refs:[healthy,broken],filename}=await setup(t);
  const doc=fixture('unavailable');doc.views[0].label=doc.views[0].title;delete doc.views[0].title;
  await fs.writeFile(filename(broken),JSON.stringify(doc));
  const before=await fs.readFile(filename(broken));const read=fs.readFile;let reads=0;
  fs.readFile=async function(file,...args){if(String(file)===filename(broken))reads++;return read.call(this,file,...args);};
  try {
    let library=new ReportLibrary(root);const cold=await library.list();
    assert.equal(cold.total,1);assert.equal(cold.unavailable_reports[0].title,'Sample unavailable');
    assert.equal(cold.unavailable_reports[0].code,'invalid_report');
    assert.match(cold.unavailable_reports[0].diagnostic,/views\[0\].title/);
    assert.equal(reads,1);
    await library.list();library=new ReportLibrary(root);await library.list();
    assert.equal(reads,1,'warm failure must not reread the report, even after restart');
    const cache=JSON.parse(await read(filename(broken,'catalogue.json')));cache.failureVersion='obsolete-implementation';
    await fs.writeFile(filename(broken,'catalogue.json'),JSON.stringify(cache));
    await new ReportLibrary(root).list();assert.equal(reads,2,'code changes must retry failures');
    assert.deepEqual(await read(filename(broken)),before);
    await fs.writeFile(filename(broken),JSON.stringify(fixture('unavailable')));
    const recovered=await library.list();assert.equal(recovered.total,2);assert.equal(recovered.unavailable_reports,undefined);
  } finally {fs.readFile=read;}
});

test('unsupported format fails before touching absent external data and recovers on explicit open', async t=>{
  const {root,library,refs:[ref],filename}=await setup(t,['format']);
  const doc=fixture('format');doc.format='specdeck-viewer-future';
  doc.datasets[0].data.y={file:'does-not-exist.bin',dtype:'float64-le',length:3};
  await fs.writeFile(filename(ref),JSON.stringify(doc));
  const result=await library.list();assert.equal(result.unavailable_reports[0].code,'unsupported_report_format');
  await assert.rejects(library.inspect(ref.report_id,{section:'report'}),e=>e.code==='unsupported_report_format');
  await fs.writeFile(filename(ref),JSON.stringify(fixture('format')));
  await library.inspect(ref.report_id,{section:'report'});
  assert.equal((await library.list()).total,1);
});

test('unexpected indexing failures are temporary and explicit load bypasses them', async t=>{
  const {root,refs:[ref],filename}=await setup(t,['retry']);await fs.rm(filename(ref,'catalogue.json'));
  const library=new ReportLibrary(root),save=library.saveSummary.bind(library);let attempts=0;
  library.saveSummary=async(...args)=>{attempts++;if(attempts===1)throw new Error('unexpected private implementation failure');return save(...args);};
  const first=await library.list();assert.equal(first.unavailable_reports[0].code,'operation_failed');
  assert.equal(first.unavailable_reports[0].diagnostic,undefined);
  await library.list();assert.equal(attempts,1);
  await library.inspect(ref.report_id,{section:'report'});
  assert.equal((await library.list()).total,1);assert.equal(attempts,2);
});

test('cached malformed JSON is retried after repair without modifying the original', async t=>{
  const {root,refs:[ref],filename}=await setup(t,['json']);await fs.writeFile(filename(ref),'{broken');
  const first=await new ReportLibrary(root).list();assert.equal(first.unavailable_reports[0].code,'invalid_report_json');
  assert.equal(await fs.readFile(filename(ref),'utf8'),'{broken');
  await fs.writeFile(filename(ref),JSON.stringify(fixture('json')));
  assert.equal((await new ReportLibrary(root).list()).total,1);
});


test('explicit opening repairs discovery after a transient failure with a warm package cache',async t=>{
 const {root,refs:[ref],filename}=await setup(t,['warm-retry']);
 const library=new ReportLibrary(root);await library.inspect(ref.report_id,{section:'report'});
 library.catalogue.clear();await fs.rm(filename(ref,'catalogue.json'));
 const save=library.saveSummary.bind(library);let attempts=0;
 library.saveSummary=async(...args)=>{if(++attempts===1)throw new Error('temporary');return save(...args);};
 assert.equal((await library.list()).unavailable_reports[0].code,'operation_failed');
 await library.inspect(ref.report_id,{section:'report'});
 assert.equal((await library.list()).total,1);assert.equal(attempts,2);
});
