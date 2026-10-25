import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {spawn} from 'node:child_process';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {startBrowserViewer} from '../plugins/specdeck/src/browser-viewer-server.mjs';
import {createBrowserViewer} from '../plugins/specdeck/src/browser-viewer-client.mjs';
import {createViewLinker} from '../plugins/specdeck/src/view-navigation.mjs';
import {createBrowserTransport} from '../plugins/specdeck/web/browser-transport.mjs';
import {parseDestination} from '../plugins/specdeck/web/view-links.mjs';

const report = {id:'browser-test',title:'Original title',datasets:[{
  id:'d',kind:'trace',source_ids:[],axes:{x:{label:'Time',unit:'s'},y:{label:'Signal',unit:null}},
  data:{x:[0,1,2],y:[3,null,-2]},
}],views:[{id:'v',kind:'line',title:'Trace',series:[{dataset_id:'d'}]}],
annotations:[{id:'peak',title:'Peak',summary:'Signed signal',anchor:{kind:'point',dataset_id:'d',coordinates:{x:[2]}}}]};
async function setup(t, document = report) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'sd-browser-'));
  const library = new ReportLibrary(path.join(root,'library'));
  library.scheduleCleanup = () => {};
  const saved = await library.open({report:document});
  t.after(() => fs.rm(root,{recursive:true,force:true,maxRetries:3}));
  return {root,library,saved};
}
async function fingerprint(root) {
  const entries = await fs.readdir(root,{recursive:true,withFileTypes:true});
  return Object.fromEntries(await Promise.all(entries.filter(e=>e.isFile()).map(async entry=>{
    const filename=path.join(entry.parentPath,entry.name);
    return [path.relative(root,filename),crypto.createHash('sha256').update(await fs.readFile(filename)).digest('hex')];
  })));
}
const requestURL = (base,route,values) => new URL('api/'+route+'?'+new URLSearchParams(values),base);

test('browser reads live shared reports and gaps without copying data or changing dates',async t=>{
  const {root,library,saved} = await setup(t);
  const before = await fingerprint(root);
  const original = JSON.parse(await fs.readFile(path.join(library.root,saved.report_id,'current.json'),'utf8'));
  const running = await startBrowserViewer(library);t.after(()=>running.close());
  const fetcher = (url,options) => fetch(new URL(url,running.url),options);
  const transport = createBrowserTransport(saved.report_id,fetcher);
  assert.equal((await transport.request('session')).revision,saved.revision);
  const bytes = new DataView(await (await transport.fetch('api/arrays/d/y?revision='+saved.revision)).arrayBuffer());
  assert.equal(bytes.getFloat64(0,true),3);assert(Number.isNaN(bytes.getFloat64(8,true)));assert.equal(bytes.getFloat64(16,true),-2);
  assert.deepEqual(await fingerprint(root),before);
  // A different library instance represents edits made by the other host.
  const writer = new ReportLibrary(library.root);writer.saveThumbnail=async()=>{};writer.scheduleCleanup=()=>{};
  const updated = await writer.mutate(saved.report_id,{base_revision:saved.revision,edit:{title:'Updated from another host'}});
  const next = await transport.request('session');
  assert.equal(next.title,'Updated from another host');assert.equal(next.revision,updated.revision);
  assert.strictEqual(await transport.request('session'),next);
  await assert.rejects(transport.fetch('api/arrays/d/y?revision='+saved.revision),/changed while loading/);
  const current = JSON.parse(await fs.readFile(path.join(library.root,saved.report_id,'current.json'),'utf8'));
  assert.equal(current.created_at,original.created_at);
  const fileNames=Object.keys(await fingerprint(root));
  assert(!fileNames.some(name=>/launch-|server.json|package.json/.test(name)));
});

test('large browser reads stay in bounded chunks and preserve exact values',async t=>{
  const n=200_003, document=structuredClone(report);
  document.datasets[0].data={x:Array.from({length:n},(_,i)=>i),y:Array.from({length:n},(_,i)=>i===65_536?null:i/8)};
  const {library,saved,root}=await setup(t,document);
  const before=await fingerprint(root), calls=[];
  const array=library.array.bind(library);
  library.array=(...args)=>{calls.push(args.slice(4));return array(...args);};
  library.store.readArray=()=>{throw Error('Whole-array materialization is not allowed');};
  const running=await startBrowserViewer(library);t.after(()=>running.close());
  const transport=createBrowserTransport(saved.report_id,(url,opts)=>fetch(new URL(url,running.url),opts));
  await transport.request('session');
  const bytes=new DataView(await (await transport.fetch('api/arrays/d/y?revision='+saved.revision)).arrayBuffer());
  assert.deepEqual(calls.sort((a,b)=>a[0]-b[0]),[[0,65536],[65536,65536],[131072,65536],[196608,3395]]);
  assert(Number.isNaN(bytes.getFloat64(65536*8,true)));assert.equal(bytes.getFloat64((n-1)*8,true),(n-1)/8);
  assert.deepEqual(await fingerprint(root),before);
});

test('browser HTTP rejects invalid tokens, origins, traversal, mutations and unbounded reads',async t=>{
  const {library,saved}=await setup(t);const running=await startBrowserViewer(library);t.after(()=>running.close());
  assert.equal((await fetch(new URL('/',running.url))).status,404);
  assert.equal((await fetch(running.url,{headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await fetch(running.url,{headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
  assert.equal((await fetch(running.url,{method:'POST',body:'{}'})).status,405);
  const wrongHost=await new Promise((resolve,reject)=>{http.get(running.url,{headers:{Host:'evil.example'}},res=>{res.resume();resolve(res.statusCode);}).on('error',reject);});
  assert.equal(wrongHost,403);
  assert.equal((await fetch(new URL('%2e%2e/current.json',running.url))).status,404);
  assert.equal((await fetch(new URL('api/state?report_id=../../private',running.url))).status,400);
  const params={report_id:saved.report_id,dataset_id:'d',axis:'y',revision:saved.revision,offset:0,count:65537};
  assert.equal((await fetch(requestURL(running.url,'array',params))).status,400);
  assert.equal((await fetch(requestURL(running.url,'array',{...params,count:1,offset:-1}))).status,400);
  assert.equal((await fetch(requestURL(running.url,'array',{...params,count:1,filename:'/etc/passwd'}))).status,400);
  const response=await fetch(running.url);
  assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal(response.headers.get('referrer-policy'),'no-referrer');
  assert.equal((await fetch(new URL('browser.mjs',running.url))).status,200);
});

test('host routing preserves Codex URLs, validates before launch and reuses the shared browser process',async t=>{
  const {library,saved,root}=await setup(t);
  const browser=createBrowserViewer(library.root);t.after(()=>browser.close());
  const destination={report_id:saved.report_id,view_id:'v',annotation_id:'peak',bounds:{x:[1,2]}};
  const base='codex://plugins/specdeck@specdeck/app/specdeck_home';
  const codex=createViewLinker(library,{env:{SPECDECK_APP_LINK_BASE:base},browser:{open(){throw Error('Codex must not start a browser');}}});
  const native=await codex(destination);assert(native.url.startsWith(base+'?path='));
  assert.deepEqual(parseDestination(new URL(native.url).searchParams.get('path')),destination);
  const invalid=createViewLinker(library,{env:{},browser:{open(){throw Error('Invalid targets must not start a browser');}}});
  await assert.rejects(invalid({...destination,view_id:'missing'}),/view no longer exists/);
  const before=await fingerprint(root);
  const claude=createViewLinker(library,{env:{SPECDECK_HOST:'claude',SPECDECK_APP_LINK_BASE:base},browser});
  const [a,b]=await Promise.all([claude(destination),claude({...destination,annotation_id:undefined})]);
  assert.equal(new URL(a.url).origin,new URL(b.url).origin);
  assert.deepEqual(parseDestination(new URL(a.url).searchParams.get('path')),destination);
  assert.equal((await fetch(a.url)).status,200);
  const state=await (await fetch(requestURL(new URL('.',a.url),'state',{report_id:saved.report_id}))).json();
  assert.equal(state.revision,saved.revision);
  assert.deepEqual(await fingerprint(root),before);
  browser.close();
  const reopened=await claude(destination);
  assert.notEqual(new URL(reopened.url).origin,new URL(a.url).origin);
  assert.equal((await fetch(reopened.url)).status,200);
});

test('browser transport propagates cancellation and rejects partial array responses',async()=>{
  let chunks=0;
  const transport=createBrowserTransport('a'.repeat(24),async url=>{
    if(url.startsWith('api/state'))return Response.json({version:'v',datasets:[{id:'d',lengths:{y:10}}]});
    chunks++;return new Response(new Uint8Array(8));
  });
  await transport.request('session');
  const controller=new AbortController();controller.abort();
  await assert.rejects(transport.fetch('api/arrays/d/y?revision=v',{signal:controller.signal}),{name:'AbortError'});
  assert.equal(chunks,0);
  await assert.rejects(transport.fetch('api/arrays/d/y?revision=v'),/Incomplete array chunk/);
});

test('browser returns retained image bytes and paged table values after the source is removed',async t=>{
  const source=await fs.mkdtemp(path.join(os.tmpdir(),'sd-browser-source-'));
  t.after(()=>fs.rm(source,{recursive:true,force:true}));
  const file=path.join(source,'image.svg');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/></svg>';
  await fs.writeFile(file,svg);
  const doc=structuredClone(report);
  doc.assets=[{id:'image',file}];
  doc.datasets.push({id:'table',kind:'table',source_ids:[],columns:[{id:'value',label:'Value',type:'number'}],
    data:{rows:Array.from({length:100},(_,i)=>({id:'r'+i,values:{value:i/4}}))}});
  doc.views.push({id:'image',title:'Image',kind:'image',asset_id:'image',alt:'Retained source'},
    {id:'table',title:'Table',kind:'table',dataset_id:'table'});
  const {root,library,saved}=await setup(t,doc);
  const asset=await library.asset(saved.report_id,'image',saved.revision);
  await fs.unlink(file);
  const before=await fingerprint(root);
  const running=await startBrowserViewer(library);t.after(()=>running.close());
  const transport=createBrowserTransport(saved.report_id,(url,opts)=>fetch(new URL(url,running.url),opts));
  assert.deepEqual(await transport.asset('image',saved.revision),asset);
  const first=await transport.table('table',saved.revision);
  assert.equal(first.rows.length,100);assert.equal(first.next_offset,null);
  const last=await transport.table('table',saved.revision,99);
  assert.deepEqual(last.rows,[{id:'r99',values:{value:24.75}}]);assert.equal(last.next_offset,null);
  assert.deepEqual(await fingerprint(root),before);
});

test('an unused browser server retires automatically',async t=>{
  const {library}=await setup(t);
  const running=await startBrowserViewer(library,{unopenedMs:10,heartbeatMs:5});t.after(()=>running.close());
  await new Promise(resolve=>setTimeout(resolve,50));
  await assert.rejects(fetch(running.url));
});

test('browser owner release keeps connected pages alive and closes the listening socket afterward',async t=>{
  const {library}=await setup(t);
  const running=await startBrowserViewer(library,{ownerConnected:true,disconnectMs:80,unopenedMs:10,heartbeatMs:10});
  t.after(()=>running.close());
  await new Promise(r=>setTimeout(r,150));
  assert.equal((await fetch(running.url)).status,200);
  const page=await new Promise((resolve,reject)=>{
    const req=http.get(new URL('api/presence?client='+crypto.randomUUID(),running.url),res=>{
      res.once('data',()=>resolve(req));res.resume();
    });req.on('error',reject);
  });
  t.after(()=>page.destroy());
  running.releaseOwner();await new Promise(r=>setTimeout(r,150));
  assert.equal((await fetch(running.url)).status,200);
  page.destroy();
  let expired=false;
  const deadline=setTimeout(()=>{expired=true;running.close();},3000);
  try {await running.closed;assert.equal(expired,false);}
  finally {clearTimeout(deadline);}
  await assert.rejects(fetch(running.url));
});

test('crashed viewers restart and retained IPC does not keep their parent alive',async t=>{
  const {library}=await setup(t);
  // Observe the real fork in the disposable owner without exposing process IDs
  // in the production client API or changing its startup/cleanup behavior.
  const owner=spawn(process.execPath,['--input-type=module','-e',`
    import cp from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    process.execArgv=[]; // Do not pass this eval fixture's --input-type to a file.
    const fork=cp.fork,children=[];
    cp.fork=(...args)=>{const child=fork(...args);children.push(child);console.log(JSON.stringify({pid:child.pid}));return child;};
    syncBuiltinESMExports();
    const {createBrowserViewer}=await import(${JSON.stringify(new URL('../plugins/specdeck/src/browser-viewer-client.mjs',import.meta.url).href)});
    const browser=createBrowserViewer(${JSON.stringify(library.root)});
    for(let i=0;i<5;i++){
      await browser.open();
      const child=children.at(-1);
      child.ref(); // Keep this standalone fixture alive while awaiting exit.
      await new Promise(resolve=>{child.once('exit',resolve);child.kill('SIGKILL');});
    }
    console.log(JSON.stringify({url:await browser.open()}));
  `],{stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',viewer;
  owner.stdout.on('data',chunk=>{stdout+=chunk;});
  owner.stderr.on('data',chunk=>{stderr+=chunk;});
  const exit=new Promise(resolve=>owner.once('exit',(code,signal)=>resolve({code,signal})));
  const timer=setTimeout(()=>owner.kill('SIGKILL'),10000);
  t.after(async()=>{
    clearTimeout(timer);owner.kill();
    viewer??=stdout.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)).filter(value=>value.pid).at(-1)?.pid;
    if(viewer){
      try{process.kill(viewer,'SIGTERM');}catch(error){if(error.code!=='ESRCH')throw error;}
      const deadline=Date.now()+3000;
      while(true){
        try{process.kill(viewer,0);}catch(error){if(error.code==='ESRCH')break;throw error;}
        assert.ok(Date.now()<deadline,'viewer process did not exit after termination');
        await new Promise(resolve=>setTimeout(resolve,20));
      }
    }
  });
  assert.deepEqual(await exit,{code:0,signal:null},stderr);
  clearTimeout(timer);
  const messages=stdout.trim().split('\n').map(line=>JSON.parse(line));
  const children=messages.filter(value=>value.pid);
  assert.equal(children.length,6);
  for(const child of children.slice(0,-1))assert.throws(()=>process.kill(child.pid,0),{code:'ESRCH'});
  viewer=children.at(-1).pid;
  const url=messages.find(value=>value.url).url;
  assert.equal((await fetch(url)).status,200,'parent exit preserves the viewer during its grace period');
});

test('browser table revision conflicts produce a refreshable read error',async()=>{
 const transport=createBrowserTransport('report',async()=>({ok:false,json:async()=>({error:'Revision conflict; inspect the current report'})}));
 await assert.rejects(transport.table('table','old'),e=>e.code==='report_updated');
});
