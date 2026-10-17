import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportLibrary} from '../plugins/specdeck-dev/web/report-library.mjs';

test('library refresh preserves unchanged rows and previews without hiding report updates', async t => {
  class Node {
    constructor() {this.children=[];this.style={};this.dataset={};this.value='';this.textContent='';this.nodes=new Map();this.attributes=new Map();}
    append(...nodes) {this.children.push(...nodes);}
    replaceChildren(...nodes) {this.children=[...nodes];}
    setAttribute(key,value) {this.attributes.set(key,value);}
    removeAttribute(key) {this.attributes.delete(key);}
    focus() {this.focused=true;}
    addEventListener() {}
    querySelector(selector) {if(!this.nodes.has(selector))this.nodes.set(selector,new Node());return this.nodes.get(selector);}
  }
  const original={IntersectionObserver:globalThis.IntersectionObserver,ResizeObserver:globalThis.ResizeObserver};
  t.after(()=>Object.assign(globalThis,original));
  class Observer {observe() {} unobserve() {} disconnect() {}}
  globalThis.IntersectionObserver=globalThis.ResizeObserver=Observer;
  const root=new Node();root.ownerDocument={createElement:()=>new Node()};
  const get=selector=>root.querySelector(selector);
  get('#reportFolder').value='all';get('#reportSort').value='updated';
  const report={report_id:'a',revision:'1',title:'Sample',updated_at:'2026-10-01T12:00:00Z',contents:['NMR','Reaction scheme'],counts:{datasets:1,observations:2,molecules:1}};
  let result={reports:[report],total:1,statistics:{reports:1,datasets:1,observations:2,molecules:1},folders:[],trash_count:0};
  const requests=[], opens=[], errors=[], attached=[];
  let finishAttach, failAttach;
  let finishOpen, failOpen;
  const library=createReportLibrary(root,{
    addToChat:report=>{attached.push(report);return new Promise((resolve,reject)=>{finishAttach=resolve;failAttach=reject;});},
    list:async args=>{requests.push(args);return structuredClone(result);},
    open:id=>{opens.push(id);return new Promise((resolve,reject)=>{finishOpen=resolve;failOpen=reject;});},organize:async()=>{},thumbnail:async()=>null,onError:error=>errors.push(error),
  });
  await library.show();
  const container=get('#reportList'), first=container.children[0];
  const text=first.children[0].children[1];
  assert.equal(text.children[1].children[0].textContent,'1 dataset');
  assert.deepEqual(text.children[2].children[0].children.map(n=>n.textContent),['NMR','Reaction scheme']);
  assert.equal(get('#libraryStatistics').querySelector('[data-stat-count="datasets"]').textContent,'1 datasets');
  const menu=first.children[1], actions=menu.children[1].children;
  assert.deepEqual(actions.map(b=>b.textContent),['Add to chat','Rename','Move to folder','Move to Trash']);
  menu.open=true;
  const statusBeforeAttach=get('#nativeStatus').textContent;
  const adding=actions[0].onclick();
  assert.equal(actions[0].disabled,true);
  await actions[0].onclick();
  assert.equal(attached.length,1);
  assert.equal(opens.length,0);
  assert.equal(attached[0].report_id,report.report_id);
  finishAttach();await adding;
  assert.equal(menu.open,false);
  assert.equal(actions[0].disabled,false);
  assert.equal(get('#nativeStatus').textContent,statusBeforeAttach);
  const rejected=actions[0].onclick();failAttach(new Error('Host unavailable'));await rejected;
  assert.equal(errors.at(-1).message,'Host unavailable');
  assert.equal(actions[0].disabled,false);
  const image=first.children[0].children[0];
  image.src='already decoded preview';image.style.visibility='visible';
  await library.show();
  assert.equal(requests.length,2); // Always recheck server metadata.
  assert.equal(container.children[0],first);
  assert.equal(image.style.visibility,'visible');
  assert.equal(image.src,'already decoded preview');

  result.reports[0].revision='2';result.reports[0].title='Renamed sample';
  await library.show();
  assert.notEqual(container.children[0],first);
  assert.equal(container.children[0].children[0].title,'Renamed sample');

  result={...result,reports:[{...report,report_id:'b',title:'Second sample'}],total:2};
  await get('#moreReports').onclick();
  assert.equal(requests.at(-1).offset,1);
  assert.equal(container.children.length,2);
  const firstRow=container.children[0], firstButton=firstRow.children[0], secondButton=container.children[1].children[0];
  const opening=firstButton.onclick();
  assert.equal(firstRow.attributes.get('aria-busy'),'true');
  assert.equal(firstButton.disabled,true);
  await firstButton.onclick();await secondButton.onclick();
  assert.deepEqual(opens,['a']); // Repeated clicks do not queue another report.
  finishOpen();await opening;
  assert.equal(firstRow.attributes.has('aria-busy'),false);
  assert.equal(firstButton.disabled,false);
  const failed=firstButton.onclick();
  failOpen(new Error('Unavailable'));await failed;
  assert.equal(errors.at(-1).message,'Unavailable');
  assert.equal(firstRow.attributes.has('aria-busy'),false);
  assert.equal(firstButton.disabled,false);
  const retry=secondButton.onclick();finishOpen();await retry;
  assert.deepEqual(opens,['a','a','b']);
  result={...result,reports:[report],total:1};
  await library.show();
  assert.equal(container.children.length,1); // Refresh after pagination must not reuse a partial signature.
  assert.equal(get('#moreReports').hidden,true);

  result={...result,reports:[{...report,deleted_at:'2026-10-17T12:00:00Z'}]};
  await library.show();
  assert.deepEqual(container.children[0].children[1].children[1].children.map(b=>b.textContent),['Restore report']);
  result={...result,reports:[],total:0};
  await library.show();
  assert.equal(container.children.length,0);
  assert.equal(get('#nativeStatus').textContent,'Your library is ready.');
});
