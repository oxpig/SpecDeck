import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDestination,destinationPath,validateDestination} from '../plugins/specdeck/web/view-links.mjs';
import {nativeViewLink as viewLink} from '../plugins/specdeck/hosts/codex/server.mjs';
const report_id='a'.repeat(24), base='codex://plugins/specdeck@personal/app/specdeck_home';
const destination={report_id,view_id:'pxrd',annotation_id:'peak-1',bounds:{x:[1,2],y:[-2,3]}};
const report={views:[{id:'pxrd',series:[{dataset_id:'a',display:{y_scale:2,y_offset:5}}]},{id:'other',series:[{dataset_id:'b'}]},{id:'molecule',kind:'molecule'}],annotations:[{id:'peak-1',anchor:{dataset_id:'a'}}],datasets:[{id:'a',bounds:{x:[0,3],y:[-4,4]}},{id:'b',bounds:{x:[0,3],y:[-4,4]}}]};
test('view links encode the whole destination once and roundtrip 1D/2D bounds',()=>{
 const url=new URL(viewLink(base,destination));
 assert.equal(url.searchParams.size,1);
 assert.deepEqual(parseDestination(url.searchParams.get('path')),destination);
 assert.equal(parseDestination('/'),null);
 assert.doesNotThrow(()=>validateDestination(destination,report));
});
test('links validate target relationships and displayed rather than source y bounds',()=>{
 assert.throws(()=>validateDestination({...destination,view_id:'missing'},report),/view no longer/);
 assert.throws(()=>validateDestination({...destination,annotation_id:'missing'},report),/observation no longer/);
 assert.throws(()=>validateDestination({...destination,view_id:'other'},report),/not displayed/);
 assert.throws(()=>validateDestination({...destination,annotation_id:undefined,view_id:'molecule'},report),/spectral view/);
 assert.doesNotThrow(()=>validateDestination({...destination,bounds:{y:[10,12]}},report));
 assert.throws(()=>validateDestination({...destination,bounds:{y:[14,16]}},report),/intersect/);
 const log=structuredClone(report);log.views[0].x={scale:'log'};
 assert.throws(()=>validateDestination({...destination,bounds:{x:[-1,2]}},log),/positive/);
 assert.doesNotThrow(()=>validateDestination({report_id,view_id:'molecule'},report));
});
test('invalid, ambiguous and external destinations cannot become navigation',()=>{
 for(const value of ['https://example.com','//example.com','/reports/../'+report_id,'/reports/'+report_id+'?view=a#fragment','/reports/'+report_id+'?view=a&view=b','/reports/'+report_id+'?view=a&xmin=1','/reports/'+report_id+'?view=a&xmin=&xmax=2','/reports/'+report_id+'?view=a&xmin=NaN&xmax=2','/reports/'+report_id+'?view=a&xmin=2&xmax=1','/reports/'+report_id+'?view=a&file=/private']) assert.throws(()=>parseDestination(value),value);
 for(const bounds of [{},{x:[1,1]},{x:[1,Infinity]},{z:[1,2]}]) assert.throws(()=>destinationPath({...destination,bounds}));
 assert.throws(()=>viewLink(undefined,destination),/not configured/);
 assert.throws(()=>viewLink('https://example.com',destination),/not configured/);
});
