import test from 'node:test';import assert from 'node:assert/strict';
import {decodeError,errorMessage,refreshNotice,readError,showErrorNotice,isReportUpdate,clearViewNotice} from '../plugins/specdeck/web/error-notice.mjs';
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
 clearViewNotice(box);assert.equal(box.hidden,true);
 await box.children.find(e=>e.textContent==='Retry').onclick();assert.equal(box.hidden,true);
 showErrorNotice(box,changed,{retry:async()=>{}});clearViewNotice(box);assert.equal(box.hidden,true);
});
test('failure details are literal text and retry recovers without remaining disabled',async()=>{
 const box=element();let tries=0;showErrorNotice(box,new Error('<script>bad</script>'),{retry:async()=>{if(++tries===1)throw new Error('still unavailable');}});
 assert.equal(box.children[1].children[1].textContent,'<script>bad</script>');
 await box.children.at(-1).onclick();assert.equal(box.hidden,false);assert.equal(box.children.at(-1).disabled,undefined);
 await box.children.at(-1).onclick();assert.equal(box.hidden,true);assert.equal(tries,2);
});

test('incomplete reads are neutral, expose details only after repeated retries, and clear on recovery',async()=>{
 const box=element(),error=new Error('Incomplete SpecDeck resource');let tries=0;
 showErrorNotice(box,error,{retry:async()=>{if(++tries<3)throw error;}});
 assert.equal(box.dataset.noticeKind,'refresh');assert.equal(box.attributes.role,'status');
 assert.equal(box.children.length,1);assert.match(box.children[0].textContent,/couldn’t finish loading/);
 await box.children[0].onclick();assert.equal(box.children.length,1);
 await box.children[0].onclick();assert.equal(box.children[1].tag,'details');assert.equal(box.dataset.noticeKind,'refresh');
 await box.children[0].onclick();assert.equal(box.hidden,true);
});
test('only read conflicts are updates; genuine integrity and unknown failures stay errors',()=>{
 const conflict=new Error('Revision conflict; inspect the current report');
 assert.equal(isReportUpdate(conflict),false);assert.equal(isReportUpdate(readError(conflict)),true);
 for(const code of ['ECONNREFUSED','connection_closed','ETIMEDOUT'])assert.match(refreshNotice({code}),/couldn’t connect/);
 for(const error of [new Error('checksum mismatch'),new Error('Non-finite array value: d.y'),{code:'invalid_report',message:'invalid report data'},new TypeError('unexpected renderer bug')]){
   const box=element();showErrorNotice(box,error,{retry:async()=>{}});assert.equal(box.dataset.noticeKind,'error');assert.equal(box.children[1].tag,'details');
 }
});
test('late retry completion cannot hide or replace a newer notice',async()=>{
 for(const reject of [false,true]){
 const box=element();let finish;const pending=new Promise((yes,no)=>{finish=()=>reject?no(new Error('late failure')):yes();});
 showErrorNotice(box,new Error('Incomplete SpecDeck resource'),{retry:()=>pending});const click=box.children[0].onclick();
 showErrorNotice(box,new Error('checksum mismatch'));finish();await click;
 assert.equal(box.hidden,false);assert.equal(box.dataset.noticeKind,'error');assert.equal(box.children[1].children[1].textContent,'checksum mismatch');
 }
});

test('viewer retry retains the active tab and avoids loading twice after an update',async()=>{
 const {readFile}=await import('node:fs/promises');const {runInNewContext}=await import('node:vm');
 const source=await readFile(new URL('../plugins/specdeck/web/app.mjs',import.meta.url),'utf8');
 for(const changesRevision of [false,true]){
 const box=element(),state={generation:1,view:{id:'second-view'}},calls=[];
 const scope={state,refreshNotice,showErrorNotice,console,document:{getElementById:()=>null},$:id=>id==='errorBanner'?box:{textContent:''},
 refresh:async()=>{calls.push('refresh');if(changesRevision)state.generation++;},select:async id=>{calls.push(id);},reloadReport:()=>{throw Error('Must not reset report');}};
 runInNewContext(source.slice(source.indexOf('function fail(e)'),source.indexOf('const api =')),scope);
 scope.fail(new Error('Incomplete SpecDeck resource'));await box.children[0].onclick();
 assert.deepEqual(calls,changesRevision?['refresh']:['refresh','second-view']);assert.equal(box.hidden,true);
 }
});
