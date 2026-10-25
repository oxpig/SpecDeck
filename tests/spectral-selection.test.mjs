import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {comparisonRegion, selectedRegion, regionModifier, visibleRegion} from '../plugins/specdeck/web/spectral-selection.mjs';
import {createPlotProjection} from '../plugins/specdeck/web/geometry.mjs';
import {createChatSelection} from '../plugins/specdeck/web/chat-selection.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
const dataset=(id,x=[0,1,2])=>({id,kind:'trace',source_ids:[],axes:{x:{label:'Position',unit:'s'},y:{label:'Signal',unit:'A'}},data:{x,y:[0,2,0]},bounds:{x:[Math.min(...x),Math.max(...x)],y:[0,2]}});
const doc=()=>({format:"specdeck-report", "schema_version": "2.0.0",id:'selection',title:'Selection',datasets:[dataset('a'),dataset('b',[1,2,3])].map(({bounds,...d})=>d),views:[{id:'v',title:'Compare',kind:'line',series:[{dataset_id:'a'},{dataset_id:'b',display:{y_offset:5}}]}]});
const displayDatasets=()=>[dataset('a'),dataset('b',[1,2,3])];
const group=()=>comparisonRegion(displayDatasets(),[.5,2.5]);
test('comparison ranges clip each source, ignore absent coverage and retain one grouped selection',()=>{
 const anchor=group();assert.equal(anchor.kind,'regions');
 assert.deepEqual(anchor.anchors.map(a=>a.coordinates.x),[[.5,2],[1,2.5]]);
 assert.deepEqual(comparisonRegion(displayDatasets(),[2.5,.5]),anchor);
 assert.equal(comparisonRegion(displayDatasets(),[5,6]),null);
 assert.equal(comparisonRegion(displayDatasets(),[0,.5]).dataset_id,'a');
 assert.equal(comparisonRegion(displayDatasets(),[1,1]),null);
 const chat=createChatSelection(),value={selected_anchor:anchor};chat.select(value,{collect:true});
 assert.equal(chat.values().length,1);
 chat.select({selected_anchor:{kind:'regions',anchors:[...anchor.anchors].reverse()}},{collect:true});assert.equal(chat.values().length,0);
 chat.select(value,{collect:true});chat.replace([]);assert.equal(chat.values().length,0);
 assert.deepEqual(visibleRegion(anchor,new Set(['a'])).coordinates.x,[.5,2]);
 assert.equal(visibleRegion(anchor,new Set(['other'])),null);
});

test('region conversion preserves reversed/log source coordinates and clips to real grid bounds',()=>{
 const grid={id:'grid',kind:'grid',bounds:{x:[1,100],y:[-10,50]}};
 const projection=createPlotProjection({left:0,top:0,width:200,height:300},
  {x:[0,2],y:[-10,50]},{x:{scale:'log',direction:'descending'},y:{direction:'ascending'}});
 const coordinates={x:[projection.unproject(projection.project(10,'x'),'x'),projection.unproject(projection.project(80,'x'),'x')],y:[60,-20]};
 const anchor=selectedRegion([grid],coordinates);
 assert.ok(Math.abs(anchor.coordinates.x[0]-10)<1e-10);assert.ok(Math.abs(anchor.coordinates.x[1]-80)<1e-10);
 assert.deepEqual(anchor.coordinates.y,[-10,50]);
 assert.equal(selectedRegion([grid],{x:[2,3],y:[4,4]}),null);
 assert.equal(selectedRegion([grid],{x:[2,3]}),null);
 assert.equal(selectedRegion([grid],{x:[200,300],y:[2,3]}),null);
 assert.equal(selectedRegion([grid],{x:[NaN,3],y:[2,3]}),null);
});
test('Option/Alt alone selects regions without stealing command or AltGraph combinations',()=>{
 assert.equal(regionModifier({altKey:true}),true);
 for(const event of [{},{altKey:true,ctrlKey:true},{altKey:true,metaKey:true},{altKey:true,getModifierState:key=>key==='AltGraph'}])assert.equal(regionModifier(event),false);
});
test('trace and grid selections reject malformed or non-finite intervals consistently',()=>{
 const trace=dataset('a'),grid={id:'g',kind:'grid',bounds:{x:[0,2],y:[0,2]}};
 for(const x of [undefined,[],[1],[0,1,2],[NaN,1],[-Infinity,1],[0,Infinity],[0,'1']]) {
  assert.equal(selectedRegion([trace],{x}),null);
  assert.equal(selectedRegion([grid],{x,y:[0,1]}),null);
 }
 assert.equal(selectedRegion([],{x:[0,1]}),null);
 assert.deepEqual(selectedRegion([trace,trace],{x:[0,1]}),{kind:'region',dataset_id:'a',coordinates:{x:[0,1]}});
});
test('legacy comment and draft files are ignored, preserved byte-for-byte, and cannot block publication',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-regions-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const lib=new ReportLibrary(root),ref=await lib.open({report:doc()});
 const dir=path.join(root,ref.report_id);
 for(const name of ['comments.json','drafts.json'])await fs.writeFile(path.join(dir,name),'old data, deliberately invalid');
 const restarted=new ReportLibrary(root);
 assert.equal((await restarted.state(ref.report_id)).comments,undefined);
 const changed=doc().datasets[0];changed.data.y[1]=8;
 await restarted.mutate(ref.report_id,{base_revision:ref.revision,edit:{datasets:[changed]}});
 for(const name of ['comments.json','drafts.json'])assert.equal(await fs.readFile(path.join(dir,name),'utf8'),'old data, deliberately invalid');
});
test('standalone server no longer exposes comment/draft routes or includes them in session state',async t=>{
 const {startServer}=await import('../plugins/specdeck/src/server.mjs');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-regions-http-')),file=path.join(root,'report.json');
 await fs.writeFile(file,JSON.stringify(doc()));
 const server=await startServer({packagePath:file,stateDir:path.join(root,'session')});
 t.after(async()=>{server.shutdown();server.server.closeAllConnections();await server.closed;await fs.rm(root,{recursive:true,force:true});});
 for(const route of ['comments','comments/old','draft?client=old'])for(const method of ['GET','POST','PATCH','DELETE']) {
  const response=await fetch(server.info.url+'api/'+route,{method});assert.equal(response.status,404);
 }
 assert.equal((await (await fetch(server.info.url+'api/session')).json()).comments,undefined);
 assert.ok(!(await fs.readdir(path.join(root,'session'))).some(name=>/comments|drafts/.test(name)));
});
