import test from 'node:test';
import assert from 'node:assert/strict';
import {thumbnailSpec} from '../plugins/specdeck-dev/src/report-thumbnail.mjs';
const pkg=(dataset,view)=>({molecules:new Map(),datasets:new Map([[dataset.id,dataset]]),views:[view]});
test('large traces retain narrow extrema in a bounded preview and respect direction',()=>{
 const x=Array.from({length:100000},(_,i)=>i),y=x.map(()=>0);y[12345]=10;y[80001]=-4;
 const d={id:'d',kind:'trace',fingerprint:'f',data:{x,y}};
 const v={kind:'line',label:'Trace',series:[{dataset_id:'d'}],x:{direction:'ascending'},y:{}};
 const a=thumbnailSpec(pkg(d,v)).create().svg;
 assert.ok(Buffer.byteLength(a)<16000);
 assert.match(a,/,14[ML]/);assert.match(a,/,136[ML]/);assert.doesNotMatch(a,/NaN|Infinity/);
 const reversed=thumbnailSpec(pkg(d,{...v,x:{direction:'descending'}})).create().svg;
 assert.notEqual(a,reversed);
});
test('grid previews are bounded and molecule previews take priority',()=>{
 const d={id:'d',kind:'grid',fingerprint:'grid',data:{x:[1,2,3],y:[1,2],z:[0,1,0,0,-2,0]}};
 const p=pkg(d,{kind:'heatmap',label:'Grid',series:[{dataset_id:'d'}],x:{},y:{}});
 const preview=thumbnailSpec(p).create();assert.equal(preview.kind,'spectrum');assert.match(preview.svg,/<rect/);assert.ok(preview.svg.length<64000);
 p.molecules.set('m',{label:'Example',svg:'<svg/>'});assert.equal(thumbnailSpec(p).create().kind,'molecule');
});
