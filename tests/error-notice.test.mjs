import test from 'node:test';import assert from 'node:assert/strict';
import {decodeError,errorMessage,showErrorNotice,isReportUpdate,clearUpdateNotice} from '../plugins/specdeck/web/error-notice.mjs';
function element(){const doc={createElement:tag=>({tag,ownerDocument:doc,children:[],dataset:{},attributes:{},setAttribute(k,v){this.attributes[k]=v;},hidden:false,append(...x){this.children.push(...x);},replaceChildren(){this.children=[];}})};return doc.createElement('div');}
test('tool and resource error envelopes preserve specific diagnostics without mislabelling unknown errors',()=>{
 const e=decodeError(new Error('MCP error -32603: '+JSON.stringify({error:'views[0].title is required',code:'invalid_report'})));
 assert.equal(e.code,'invalid_report');assert.equal(errorMessage(e),'This report contains invalid data.');
 assert.equal(errorMessage(new TypeError('x.normalize is undefined')),'SpecDeck could not complete this action.');
 assert.equal(errorMessage({code:'ECONNREFUSED'}),'SpecDeck could not connect.');
});
test('report updates show one neutral refresh control; repeated updates and real failures remain recoverable',async()=>{
 const changed=new Error('Report changed while loading data; refresh the view');
 const wrapped=new Error('MCP error -32603: '+JSON.stringify({error:changed.message,code:'operation_failed'}));
 assert.equal(isReportUpdate(wrapped),true);
 assert.equal(isReportUpdate(new Error('Revision conflict; inspect the current report')),false);
 const box=element();let tries=0;
 showErrorNotice(box,wrapped,{retry:async()=>{if(++tries===1)throw wrapped;if(tries===2)throw new Error('Missing array');},back:()=>{throw Error('Not used');}});
 assert.equal(box.dataset.noticeKind,'update');assert.equal(box.attributes.role,'status');
 assert.equal(box.children.length,1);assert.equal(box.children[0].tag,'button');
 assert.equal(box.children[0].textContent,'Report updated — click to refresh.');
 await box.children[0].onclick();assert.equal(box.dataset.noticeKind,'update');assert.equal(box.hidden,false);
 await box.children[0].onclick();assert.equal(box.dataset.noticeKind,'error');assert.equal(box.attributes.role,'alert');
 assert.equal(box.children[1].tag,'details');
 clearUpdateNotice(box);assert.equal(box.hidden,false);
 await box.children.find(e=>e.textContent==='Retry').onclick();assert.equal(box.hidden,true);
 showErrorNotice(box,changed,{retry:async()=>{}});clearUpdateNotice(box);assert.equal(box.hidden,true);
});
test('failure details are literal text and retry recovers without remaining disabled',async()=>{
 const box=element();let tries=0;showErrorNotice(box,new Error('<script>bad</script>'),{retry:async()=>{if(++tries===1)throw new Error('still unavailable');}});
 assert.equal(box.children[1].children[1].textContent,'<script>bad</script>');
 await box.children.at(-1).onclick();assert.equal(box.hidden,false);assert.equal(box.children.at(-1).disabled,undefined);
 await box.children.at(-1).onclick();assert.equal(box.hidden,true);assert.equal(tries,2);
});
