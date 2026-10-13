import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {comparisonRegion, visibleRegion, nearestTraceSelection} from '../plugins/specdeck-dev/web/spectral-selection.mjs';
import {createPlotProjection, createTracePointIndex} from '../plugins/specdeck-dev/web/geometry.mjs';
import {seriesProjection} from '../plugins/specdeck-dev/web/series-display.mjs';
import {createChatSelection} from '../plugins/specdeck-dev/web/chat-selection.mjs';
import {ReportLibrary} from '../plugins/specdeck-dev/src/report-library.mjs';
import {loadDocument} from '../plugins/specdeck-dev/src/package.mjs';
import {commentIdentity} from '../plugins/specdeck-dev/src/report-state.mjs';
import {createCommentDrafts} from '../plugins/specdeck-dev/src/comment-drafts.mjs';
const dataset=(id,x=[0,1,2])=>({id,kind:'trace',source_ids:[],axes:{x:{label:'Position',unit:'s'},y:{label:'Signal',unit:'A'}},data:{x,y:[0,2,0]},bounds:{x:[Math.min(...x),Math.max(...x)],y:[0,2]}});
const doc=()=>({format:'specdeck-viewer-v1',id:'selection',title:'Selection',datasets:[dataset('a'),dataset('b',[1,2,3])],views:[{id:'v',label:'Compare',kind:'line',series:[{dataset_id:'a'},{dataset_id:'b',display:{y_offset:5}}]}]});
const group=()=>comparisonRegion(doc().datasets,[.5,2.5]);
test('comparison ranges clip each source, ignore absent coverage and retain one grouped selection',()=>{
 const anchor=group();assert.equal(anchor.kind,'regions');
 assert.deepEqual(anchor.anchors.map(a=>a.coordinates.x),[[.5,2],[1,2.5]]);
 assert.deepEqual(comparisonRegion(doc().datasets,[2.5,.5]),anchor);
 assert.equal(comparisonRegion(doc().datasets,[5,6]),null);
 assert.equal(comparisonRegion(doc().datasets,[0,.5]).dataset_id,'a');
 assert.equal(comparisonRegion(doc().datasets,[1,1]),null);
 const chat=createChatSelection(),value={selected_anchor:anchor};chat.select(value,{collect:true});
 assert.equal(chat.values().length,1);
 chat.select({selected_anchor:{kind:'regions',anchors:[...anchor.anchors].reverse()}},{collect:true});assert.equal(chat.values().length,0);
 chat.select(value,{collect:true});chat.replace([]);assert.equal(chat.values().length,0);
 assert.deepEqual(visibleRegion(anchor,new Set(['a'])).coordinates.x,[.5,2]);
 assert.equal(visibleRegion(anchor,new Set(['other'])),null);
});
test('automatic targeting follows display offsets and zoom, uses source coordinates and stable overlap ties',()=>{
 const datasets=[dataset('a'),dataset('b')];
 for(const direction of ['ascending','descending']) for(const zoom of [[0,2],[.5,1.5]]) {
  const base=createPlotProjection({left:0,top:0,width:200,height:300},{x:zoom,y:[0,10]},{x:{direction},y:{}});
  const projections=new Map(datasets.map((d,i)=>[d.id,seriesProjection(base,{y_scale:.5,y_offset:5*i})]));
  const indexes=new Map(datasets.map(d=>[d.id,createTracePointIndex(d.data,projections.get(d.id).project)]));
  const p=projections.get('b').project;
  const found=nearestTraceSelection({x:p(1,'x')+2,y:p(2,'y')+2},datasets,d=>indexes.get(d.id),id=>projections.get(id).project);
  assert.equal(found.dataset.id,'b');assert.deepEqual(found.coordinates,{x:[1],y:[2]});
  assert.equal(nearestTraceSelection({x:-100,y:-100},datasets,d=>indexes.get(d.id),id=>projections.get(id).project),null);
  const same=d=>createTracePointIndex(d.data,base.project);
  assert.equal(nearestTraceSelection({x:base.project(1,'x'),y:base.project(2,'y')},datasets,same,()=>base.project).dataset.id,'a');
 }
});
test('one comparison comment saves, edits, reloads, guards every dataset and deletes as a unit',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-selection-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 let lib=new ReportLibrary(root);const ref=await lib.open({report:doc()}),anchor=group();
 await lib.comment(ref.report_id,{action:'create',revision:ref.revision,anchor,text:'Compare these signals'});
 lib=new ReportLibrary(root);let [comment]=await lib.comments(ref.report_id);assert.deepEqual(comment.anchor,anchor);
 await lib.comment(ref.report_id,{action:'update',comment_id:comment.id,revision:ref.revision,text:'Revised comparison'});
 [comment]=await lib.comments(ref.report_id);assert.equal(comment.text,'Revised comparison');assert.deepEqual(comment.anchor,anchor);
 for(const id of ['a','b']) {
  const changed=doc().datasets.find(d=>d.id===id);changed.data.y[1]=8;
  await assert.rejects(lib.mutate(ref.report_id,{base_revision:ref.revision,edit:{datasets:[changed]}}),/changed beneath comment/);
 }
 const client=crypto.randomUUID(),next=crypto.randomUUID(),draft={view_id:'v',anchor,text:'Unsent note',editing:comment.id};
 await lib.draft(ref.report_id,client,{sequence:1,draft});
 const pending=await lib.draft(ref.report_id,next);const recovered=await lib.draft(ref.report_id,next,undefined,{id:client,updated_at:pending[0].updated_at});assert.deepEqual(recovered.anchor,anchor);
 await lib.comment(ref.report_id,{action:'delete',comment_id:comment.id,revision:ref.revision});
 assert.deepEqual(await lib.comments(ref.report_id),[]);
});
test('browser drafts preserve grouped anchors; malformed groups cannot bypass reference validation',async()=>{
 const pkg=await loadDocument(doc()),anchor=group();let stored;
 const drafts=createCommentDrafts({records:{},persist:async value=>{stored=value},connected:()=>false,identity:a=>commentIdentity(a,pkg),validEdit:()=>true});
 await drafts.write('browser',{sequence:1,draft:{text:'Question',view_id:'v',anchor,editing:null}});
 assert.deepEqual(drafts.read('browser').anchor,anchor);assert.ok(stored);
 for(const bad of [{kind:'regions',anchors:[]},{kind:'regions',anchors:[anchor.anchors[0],anchor.anchors[0]]},{kind:'regions',anchors:[anchor.anchors[0],{...anchor.anchors[1],dataset_id:'missing'}]},{kind:'regions',anchors:[anchor.anchors[0],{...anchor.anchors[1],kind:'regions'}]}]) assert.throws(()=>commentIdentity(bad,pkg));
});


test('comparison comments reject mixed units and non-range anchors', async () => {
 const pkg = await loadDocument(doc()), anchor = group();
 const reversed = {kind:'regions', anchors:[...anchor.anchors].reverse()};
 assert.deepEqual(commentIdentity(anchor, pkg), commentIdentity(reversed, pkg));
 const point = {kind:'point', dataset_id:'b', coordinates:{x:[1], y:[0]}};
 assert.throws(() => commentIdentity({kind:'regions', anchors:[anchor.anchors[0], point]}, pkg), /x-only trace regions/);
 const xy = {...anchor.anchors[1], coordinates:{x:[1,2], y:[0,2]}};
 assert.throws(() => commentIdentity({kind:'regions', anchors:[anchor.anchors[0], xy]}, pkg), /x-only trace regions/);
 pkg.datasets.get('b').axes.x.unit = 'ppm';
 assert.throws(() => commentIdentity(anchor, pkg), /x units differ/);
});


test('browser HTTP comment receipts match the native contract for create, edit and delete',async t=>{
 const {startServer}=await import('../plugins/specdeck-dev/src/server.mjs');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-comments-http-'));
 const file=path.join(root,'report.json');await fs.writeFile(file,JSON.stringify(doc()));
 const server=await startServer({packagePath:file,stateDir:path.join(root,'session')});
 t.after(async()=>{server.server.closeAllConnections();await new Promise(r=>server.server.close(r));await fs.rm(root,{recursive:true,force:true});});
 const request=async(route,method='GET',body)=>{const r=await fetch(server.info.url+'api/'+route,{method,headers:{'Content-Type':'application/json'},body:body&&JSON.stringify(body)});assert.ok(r.ok);return r.json();};
 const state=await request('session');
 const created=await request('comments','POST',{revision:state.revision,anchor:group(),text:'Compare'});
 assert.equal(created.ok,true);assert.deepEqual(created.comment.anchor,group());
 const edited=await request('comments/'+created.comment.id,'PATCH',{text:'Changed'});
 assert.equal(edited.comment.id,created.comment.id);assert.equal(edited.comment.text,'Changed');
 assert.deepEqual(edited.comment.anchor,group());
 assert.deepEqual(await request('comments/'+created.comment.id,'DELETE',{}),{ok:true,comment:null});
});
