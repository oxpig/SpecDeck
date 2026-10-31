import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {encodeArray,pack} from '../plugins/specdeck/src/html-codec.mjs';
import {decodeArray} from '../plugins/specdeck/web/offline-codec.mjs';
import {createOfflineTransport} from '../plugins/specdeck/web/offline-transport.mjs';
import {createHTMLPayload,exportHTML} from '../plugins/specdeck/src/html-export.mjs';
import {loadDocument,summary} from '../plugins/specdeck/src/package.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
const doubles=buffer=>{const v=new DataView(buffer);return Array.from({length:v.byteLength/8},(_,i)=>v.getFloat64(i*8,true));};
const image=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#0f766e"/></svg>').toString('base64');
const axes={x:{label:'x',unit:'ppm'},y:{label:'Signal',unit:null}};
export const document={format:'specdeck-report',schema_version:'2.0.0',id:'offline',title:'Offline <report>',
 assets:[{id:'image',data:image,mime_type:'image/svg+xml'}],
 datasets:[{id:'trace',kind:'trace',source_ids:[],axes,data:{x:[3,1,0],y:[10,null,-4]}},
 {id:'grid',kind:'grid',source_ids:[],axes:{...axes,z:{label:'Intensity',unit:null}},data:{x:[3,1,0],y:[3,1],z:[1,-1,0.0002,-0.0002,0,0.25]}},
 {id:'table',kind:'table',source_ids:[],columns:[{id:'value',label:'Value',type:'number'}],data:{rows:[{id:'r1',values:{value:12.5}},{id:'r2',values:{value:null}}]}}],
 views:[{id:'image',kind:'image',asset_id:'image',title:'Image',alt:'Teal rectangle'},{id:'line',title:'Line',kind:'line',series:[{dataset_id:'trace'}]},
 {id:'sticks',title:'Sticks',kind:'sticks',series:[{dataset_id:'trace'}]},
 {id:'contour',title:'Contour',kind:'contour',series:[{dataset_id:'grid'}]},
 {id:'heatmap',title:'Heatmap',kind:'heatmap',series:[{dataset_id:'grid'}]},
 {id:'table',title:'Table',kind:'table',dataset_id:'table'},
 {id:'scheme',title:'Scheme',kind:'scheme',items:[{id:'a',kind:'text',text:'Reactant'},{id:'b',kind:'text',text:'Product'}],connections:[{id:'c',from:{item:'a'},to:{item:'b'},arrow:'forward'}]}],
 annotations:[{id:'point',title:'Signed peak',summary:'An observation',anchor:{kind:'point',dataset_id:'trace',coordinates:{x:[0]}}}]};
async function temporary(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-html-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}

test('lossless codec preserves floating point values, signed zero, extremes and gap sentinels',async()=>{
 for(const values of [[0,-0,NaN,Infinity,-Infinity,Number.MIN_VALUE,Number.MAX_VALUE,Math.PI],[],[1e-308,-1e-308]]){
  const {block}=encodeArray(values);assert.deepEqual(doubles(await decodeArray(block)),values);
 }
});
test('compact codec preserves signs, bounds rounding error and records grid suppression',async()=>{
 const values=Array.from({length:1000},(_,i)=>Math.sin(i)*400);values.push(0.00001,-0.00001,0);
 for(const grid of [true,false]){
  const {block,stats}=encodeArray(values,{compact:true,grid}),out=doubles(await decodeArray(block));
  assert.equal(block.kind,'delta');assert.equal(out.length,values.length);
  for(let i=0;i<out.length;i++){
   if(grid&&Math.abs(values[i])<stats.maximum*0.001)assert.equal(out[i],0);
   else assert.ok(Math.abs(values[i]-out[i])<=block.step/2+1e-12);
  }
  assert.ok(grid?stats.suppressed>0:stats.suppressed===0);
 }
 for(const values of [[0,0],[1,null,2],[Number.MIN_VALUE,-Number.MIN_VALUE],[Number.MAX_VALUE,-Number.MAX_VALUE]]){
  const {block}=encodeArray(values,{compact:true});assert.equal(block.kind,'shuffle');
  assert.deepEqual(doubles(await decodeArray(block)),values.map(x=>x===null?NaN:x));
 }
});
test('decoder rejects corrupt arrays and honours cancellation',async()=>{
 for(const block of [
  {kind:'shuffle',n:2,data:pack(Buffer.alloc(8))},
  {kind:'delta',n:1,step:1,data:pack(Buffer.from([128]))},
  {kind:'delta',n:1,step:1,data:pack(Buffer.from([128,128,128,1]))},
  {kind:'delta',n:1,step:0,data:pack(Buffer.from([0]))},
  {kind:'unknown',n:1,data:''},
  {kind:'shuffle',n:-1,data:''},
 ])await assert.rejects(()=>decodeArray(block));
 const c=new AbortController();c.abort();await assert.rejects(()=>decodeArray(encodeArray([1]).block,c.signal),{name:'AbortError'});
});
test('offline transport preserves metadata, irregular axes, grids, tables and gaps',async()=>{
 const pkg=await loadDocument(document),before=JSON.stringify(summary(pkg));
 for(const quality of ['compact','lossless']){
  const p=createHTMLPayload(pkg,{quality}),transport=await createOfflineTransport(p);
  const s=await transport.request('session');assert.equal((await transport.asset('image',pkg.revision)).data,image);assert.equal(s.views.length,7);assert.deepEqual(s.annotations,summary(pkg).annotations);
  for(const [id,d]of pkg.datasets){
   if(d.kind==='table'){assert.deepEqual((await transport.table(id,pkg.revision)).rows,d.data.rows);continue;}
   for(const [axis,values]of Object.entries(d.data)){
    const result=await transport.fetch(`api/arrays/${id}/${axis}?revision=${pkg.revision}`);
    const decoded=doubles(await result.arrayBuffer());
    if(quality==='lossless'||axis==='x'||d.kind==='grid'&&axis==='y'||values.includes(null))assert.deepEqual(decoded,Array.from(values,x=>x===null?NaN:x));
   }
  }
  assert.equal(p.refs.trace.x,p.refs.grid.x); // identical coordinate arrays are stored once
  assert.equal(transport.session().closed,true);
  await assert.rejects(transport.request('mutate'),/viewing copies/);
  await assert.rejects(transport.table('table','old'),/revision/);
  await assert.rejects(transport.fetch('https://example.com'),/Unknown/);
  await assert.rejects(transport.fetch('api/arrays/missing/x?revision='+pkg.revision),/Unknown/);
 }
 assert.equal(JSON.stringify(summary(pkg)),before);
});
test('portable export is deterministic, self-contained, script-safe and never overwrites',async t=>{
 const dir=await temporary(t),source=path.join(dir,'report.json');
 const doc=structuredClone(document);doc.title='</title><script>alert(1)</script>';
 doc.summary='Summary <img src=x onerror=alert(1)> & evidence';
 doc.explanation='First paragraph.\n\nSecond paragraph with </dialog><script>alert(2)</script>.';
 await fs.writeFile(source,JSON.stringify(doc));
 const sourceBefore=await fs.readFile(source);
 const one=await exportHTML({package_path:source,output:path.join(dir,'one.html'),view_id:'contour'});
 await exportHTML({package_path:source,output:path.join(dir,'two.html'),view_id:'contour'});
 const html=await fs.readFile(one.path,'utf8');
 assert.equal(html,await fs.readFile(path.join(dir,'two.html'),'utf8'));
 assert.equal(one.bytes,Buffer.byteLength(html));assert.ok(one.bytes<1_000_000);
 assert.ok(html.includes('connect-src \'none\''));assert.ok(html.includes('Compact viewing copy'));
 assert.ok(!html.includes('<script>alert(1)</script>'));
 assert.ok(!html.includes('<script>alert(2)</script>'));
 assert.ok(html.includes('Summary &lt;img src=x onerror=alert(1)&gt; &amp; evidence'));
 assert.ok(html.includes('<p>First paragraph.</p><p>Second paragraph'));
 assert.ok(html.includes('aria-label="About this report"'));
 // Header is outside the original workspace: no changed tabs, panels or viewer CSS.
 const shell=await fs.readFile('plugins/specdeck/web/browser.html','utf8');
 assert.ok(html.includes(shell.match(/<style>[\s\S]*?<\/style>/)[0]));
 const workspace=text=>text.slice(text.indexOf('<main class="specdeck-workspace">'),text.indexOf('</main>')+7);
 assert.equal(workspace(html),workspace(shell));
 assert.ok(html.indexOf('aria-label="Report header"')<html.indexOf('<main class="specdeck-workspace">'));
assert.ok(!/<script[^>]+src=/.test(html));assert.ok(!/<link[^>]+href=/.test(html));
 const p=JSON.parse(html.match(/id="specdeck-snapshot" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 assert.equal(p.view_id,'contour');assert.equal((await createOfflineTransport(p)).state.title,doc.title);
 await assert.rejects(exportHTML({package_path:source,output:one.path}),/already exists/);
 await assert.rejects(exportHTML({package_path:source,output:path.join(dir,'invalid.html'),view_id:'missing'}),/Unknown view/);
 await assert.rejects(fs.stat(path.join(dir,'invalid.html')),{code:'ENOENT'});
 const link=path.join(dir,'symlink.html');await fs.symlink(source,link);
 await assert.rejects(exportHTML({package_path:source,output:link}),/already exists/);
 assert.deepEqual(await fs.readFile(source),sourceBefore);
});
test('library export pins revision, leaves stored report unchanged, and releases pins on errors',async t=>{
 const dir=await temporary(t),root=path.join(dir,'library'),lib=new ReportLibrary(root);clearTimeout(lib.cleanupTimer);lib.saveThumbnail=async()=>{};
 const ref=await lib.open({report:document});
 const source=path.join(root,ref.report_id,'current.json'),before=await fs.readFile(source);
 const result=await exportHTML({report_id:ref.report_id,library:root,output:path.join(dir,'saved.html'),expected_revision:ref.revision});
 assert.equal(result.revision,ref.revision);assert.deepEqual(await fs.readFile(source),before);
 await assert.rejects(exportHTML({report_id:ref.report_id,library:root,output:path.join(dir,'bad.html'),expected_revision:'old'}),/Revision conflict/);
 await assert.rejects(exportHTML({report_id:ref.report_id,library:root,output:path.join(dir,'bad-view.html'),view_id:'bad'}),/Unknown view/);
 assert.ok(!(await fs.readdir(root)).some(n=>n.startsWith('.export-pin-')));
 clearTimeout(lib.cleanupTimer);
});
test('CLI rejects unknown options and does not require npm',()=>{
 const run=spawnSync(process.execPath,['plugins/specdeck/scripts/export-html.mjs','--help'],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/--quality/);
 const bad=spawnSync(process.execPath,['plugins/specdeck/scripts/export-html.mjs','--typo'],{encoding:'utf8'});
 assert.equal(bad.status,1);assert.match(bad.stderr,/Unknown option/);
});

test('concurrent exports cannot replace each other',async t=>{
 const dir=await temporary(t),source=path.join(dir,'report.json'),output=path.join(dir,'race.html');
 await fs.writeFile(source,JSON.stringify(document));
 const results=await Promise.allSettled([exportHTML({package_path:source,output}),exportHTML({package_path:source,output})]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.match(await fs.readFile(output,'utf8'),/<!doctype html>/);
 assert.ok(!(await fs.readdir(dir)).some(n=>n.startsWith('.specdeck-html-')));
});

test('copied installed plugin exports without repository or npm dependencies',async t=>{
 const dir=await temporary(t),plugin=path.join(dir,'plugin');
 await fs.cp('plugins/specdeck',plugin,{recursive:true,filter:src=>!src.includes('__pycache__')});
 const source=path.join(dir,'report.json'),output=path.join(dir,'standalone.html');
 await fs.writeFile(source,JSON.stringify(document));
 const result=spawnSync(process.execPath,[path.join(plugin,'scripts/export-html.mjs'),'--package',source,'--output',output],{encoding:'utf8',cwd:dir});
 assert.equal(result.status,0,result.stderr);
 assert.ok(JSON.parse(result.stdout).bytes>0);
});

test('collection reuses library thumbnails, links back, escapes titles and is deterministic',async t=>{
 const {exportHTMLCollection}=await import('../plugins/specdeck/src/html-collection.mjs');
 const {thumbnailSpec}=await import('../plugins/specdeck/src/report-thumbnail.mjs');
 const dir=await temporary(t),source=path.join(dir,'report.json');
 await fs.writeFile(source,JSON.stringify(document));
 const manifest={title:'Collection </title><script>bad()</script>',reports:[{package_path:source},{package_path:source,view_id:'contour'}]};
 const a=await exportHTMLCollection({manifest,output:path.join(dir,'a')});
 const b=await exportHTMLCollection({manifest,output:path.join(dir,'b')});
 assert.equal(a.reports.length,2);
 assert.deepEqual((await fs.readdir(a.path)).sort(),['SpecDeck-library.html','report-001.html','report-002.html']);
 for(const name of await fs.readdir(a.path))assert.equal(await fs.readFile(path.join(a.path,name),'utf8'),await fs.readFile(path.join(b.path,name),'utf8'));
 const index=await fs.readFile(a.index,'utf8');
 assert.ok(!index.includes('<script>bad()</script>'));assert.ok(index.includes('Collection &lt;/title&gt;'));
 assert.ok(!/\d+\.\d{2} MB/.test(index));
 for(const css of ['theme.css','styles.css','native.css'])assert.ok(index.includes(await fs.readFile('plugins/specdeck/web/'+css,'utf8')));
 assert.ok(index.includes('id="libraryStatistics"'));
 assert.ok(index.includes('data-stat-count="reports">2 reports'));
 for(const key of ['sources','observations','molecules'])assert.match(index,new RegExp('data-stat-count="'+key+'">[0-9,]+ '+key));
 assert.ok(!index.includes('id="reportSearch"'));assert.ok(!index.includes('id="reportSort"'));
 assert.ok(index.includes('class="collection-techniques"'));
 assert.ok(index.includes('href="report-001.html"'));assert.ok(index.includes('href="report-002.html"'));
 const thumb=thumbnailSpec(await loadDocument(document)).create();
 assert.ok(index.includes(Buffer.from(thumb.svg).toString('base64')));
 for(const r of a.reports){const html=await fs.readFile(path.join(a.path,r.file),'utf8');assert.ok(html.includes('href="SpecDeck-library.html" aria-label="SpecDeck — back to collection"'));}
 const payload=JSON.parse((await fs.readFile(path.join(a.path,'report-002.html'),'utf8')).match(/id="specdeck-snapshot" type="application\/json">([\s\S]*?)<\/script>/)[1]);
 assert.equal(payload.view_id,'contour');
 const single=await exportHTML({package_path:source,output:path.join(dir,'single.html')});
 assert.ok(!(await fs.readFile(single.path,'utf8')).includes('href="SpecDeck-library.html"'));
 await assert.rejects(exportHTMLCollection({manifest,output:a.path}),{code:'EEXIST'});
 assert.equal(await fs.readFile(a.index,'utf8'),index);
});

test('collection validates inputs and cleans up a failed partial export',async t=>{
 const {exportHTMLCollection}=await import('../plugins/specdeck/src/html-collection.mjs');
 const dir=await temporary(t),source=path.join(dir,'report.json');await fs.writeFile(source,JSON.stringify(document));
 for(const manifest of [{reports:[]},{reports:[{package_path:'relative.json'}]},{reports:[{package_path:source,report_id:'both'}]},{reports:[{package_path:source,typo:true}]},{reports:[{package_path:source}],typo:true}])await assert.rejects(exportHTMLCollection({manifest,output:path.join(dir,'invalid')}));
 await assert.rejects(fs.stat(path.join(dir,'invalid')),{code:'ENOENT'});
 const output=path.join(dir,'partial');
 await assert.rejects(exportHTMLCollection({manifest:{reports:[{package_path:source},{package_path:path.join(dir,'missing.json')}]},output}));
 await assert.rejects(fs.stat(output),{code:'ENOENT'});
});

test('collection supports saved reports and CLI manifests without modifying the library',async t=>{
 const dir=await temporary(t),root=path.join(dir,'library'),lib=new ReportLibrary(root);clearTimeout(lib.cleanupTimer);lib.saveThumbnail=async()=>{};
 const ref=await lib.open({report:document});const source=path.join(root,ref.report_id,'current.json'),before=await fs.readFile(source);
 const manifest=path.join(dir,'collection.json');await fs.writeFile(manifest,JSON.stringify({reports:[{report_id:ref.report_id,expected_revision:ref.revision}]}));
 const run=spawnSync(process.execPath,['plugins/specdeck/scripts/export-html.mjs','--collection',manifest,'--library',root,'--quality','lossless','--output',path.join(dir,'collection')],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);assert.equal(JSON.parse(run.stdout).quality,'lossless');
 assert.deepEqual(await fs.readFile(source),before);
 assert.ok(!(await fs.readdir(root)).some(n=>n.startsWith('.export-pin-')));
 const conflict=spawnSync(process.execPath,['plugins/specdeck/scripts/export-html.mjs','--collection',manifest,'--package',source,'--output',path.join(dir,'bad')],{encoding:'utf8'});
 assert.equal(conflict.status,1);assert.match(conflict.stderr,/cannot be combined/);clearTimeout(lib.cleanupTimer);
});

test('collection techniques use explicit metadata and omit unidentified techniques',async()=>{
 const {collectionTechniques}=await import('../plugins/specdeck/src/html-export.mjs');
 assert.deepEqual(collectionTechniques({sources:[{details:{experiment:'HSQCED'}}],datasets:[{label:'Edited HSQC',axes:{x:{label:'1H',quantity:'nmr_chemical_shift'},y:{label:'13C',quantity:'nmr_chemical_shift'}}},{axes:{x:{quantity:'ir_wavenumber'}}}]}),['HSQC','¹H','¹³C','IR']);
 assert.deepEqual(collectionTechniques({sources:[{details:{path:'/IR/HSQC.txt'}}],datasets:[{label:'unknown'}]}),[]);
});
