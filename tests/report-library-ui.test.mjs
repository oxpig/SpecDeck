import test from 'node:test';
import assert from 'node:assert/strict';
import {createReportLibrary} from '../plugins/specdeck/web/report-library.mjs';

class Node extends EventTarget {
  constructor(document,tag='div') {super();this.ownerDocument=document;this.tagName=tag.toUpperCase();this.children=[];this.style={};this.dataset={};this.value='';this.textContent='';this.nodes=new Map();this.attributes=new Map();this.scrollTop=0;}
  append(...nodes) {for(const node of nodes){node.parentNode=this;this.children.push(node);}}
  replaceChildren(...nodes) {for(const node of this.children)node.parentNode=null;this.children=[];this.append(...nodes);}
  setAttribute(key,value) {this.attributes.set(key,value);}
  removeAttribute(key) {this.attributes.delete(key);}
  hasAttribute(key) {return this.attributes.has(key);}
  focus() {this.ownerDocument.activeElement=this;}
  select() {}
  showModal() {this.open=true;}
  close() {this.open=false;}
  get isConnected() {return this===this.ownerDocument.root || Boolean(this.parentNode?.isConnected);}
  closest(selector) {return selector==='.library-row' && this.className==='library-row'?this:this.parentNode?.closest(selector);}
  querySelectorAll(selector) {
    const all=[...this.nodes.values(),...this.children];
    return all.flatMap(node=>[...(selector==='details[open]'?node.tagName==='DETAILS'&&node.open:selector==='div'?node.tagName==='DIV':selector==='summary'?node.tagName==='SUMMARY':selector==='.library-open'?node.className==='library-open':selector==='button'?node.tagName==='BUTTON':false)?[node]:[],...node.querySelectorAll(selector)]);
  }
  querySelector(selector) {
    if(!selector.startsWith('#')&&!selector.startsWith('[data-stat-count'))return this.querySelectorAll(selector)[0]??null;
    if(!this.nodes.has(selector)){const node=new Node(this.ownerDocument);node.parentNode=this;this.nodes.set(selector,node);}
    return this.nodes.get(selector);
  }
  getBoundingClientRect() {
    const top=this.className==='library-row'?200+this.parentNode.children.indexOf(this)*100-this.ownerDocument.root.scrollTop:0;
    return {top,bottom:top+100};
  }
}
function dom(t) {
  t.mock.timers.enable({apis:['setTimeout']});
  const original={IntersectionObserver:globalThis.IntersectionObserver,ResizeObserver:globalThis.ResizeObserver};
  t.after(()=>Object.assign(globalThis,original));
  class Observer {observe() {} unobserve() {} disconnect() {}}
  globalThis.IntersectionObserver=globalThis.ResizeObserver=Observer;
  const document=new EventTarget();document.defaultView=new EventTarget();document.createElement=tag=>new Node(document,tag);
  const root=new Node(document);document.root=root;
  const get=selector=>root.querySelector(selector);
  for(const [id,value] of [['#reportFolder','all'],['#reportSort','updated']]) {
    const details=get(id);details.tagName='DETAILS';details.dataset.value=value;
    details.append(new Node(document,'summary'),new Node(document,'div'));
  }
  const issues=get('#unavailableReports');issues.tagName='DETAILS';
  issues.append(new Node(document,'summary'),new Node(document,'div'));
  return {root,get,document};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function refreshHarness(t,count=125) {
  const h=dom(t);h.requests=[];h.errors=[];h.folders=[];
  h.reports=Array.from({length:count},(_,i)=>({report_id:String(i),revision:'1',title:'Sample '+i,updated_at:'2026-10-01T12:00:00Z',contents:[],counts:{sources:1,datasets:623,observations:2,molecules:1}}));
  h.result=args=>({reports:structuredClone(h.reports.slice(args.offset||0,(args.offset||0)+args.limit)),total:h.reports.length,statistics:{reports:h.reports.length,sources:count,datasets:count*623,observations:count*2,molecules:count},folders:h.folders,trash_count:0});
  h.fetch=async args=>h.result(args);
  h.library=createReportLibrary(h.root,{list:async args=>{h.requests.push(args);return h.fetch(args);},open:async()=>{},organize:async()=>{},onError:error=>h.errors.push(error)});
  t.after(()=>h.library.dispose());
  h.tick=async()=>{t.mock.timers.tick(5000);await settle();};
  return h;
}

test('library refresh preserves unchanged rows and previews without hiding report updates', async t => {
  const {root,get}=dom(t);
  const report={report_id:'a',revision:'1',title:'Sample',updated_at:'2026-10-01T12:00:00Z',contents:['NMR','Reaction scheme'],counts:{sources:1,datasets:623,observations:2,molecules:1}};
  let result={reports:[report],total:1,statistics:{reports:1,sources:1,datasets:623,observations:2,molecules:1},folders:[],trash_count:0};
  const requests=[], opens=[], errors=[], attached=[];
  let finishAttach, failAttach;
  let finishOpen, failOpen;
  const library=createReportLibrary(root,{
    addToChat:report=>{attached.push(report);return new Promise((resolve,reject)=>{finishAttach=resolve;failAttach=reject;});},
    list:async args=>{requests.push(args);return structuredClone(result);},
    open:id=>{opens.push(id);return new Promise((resolve,reject)=>{finishOpen=resolve;failOpen=reject;});},organize:async()=>{},thumbnail:async()=>null,onError:error=>errors.push(error),
  });
  t.after(()=>library.dispose());
  await library.show();
  const container=get('#reportList'), first=container.children[0];
  const text=first.children[0].children[1];
  assert.equal(text.children[1].children[0].textContent,'1 source');
  assert.deepEqual(text.children[2].children[0].children.map(n=>n.textContent),['NMR','Reaction scheme']);
  assert.equal(get('#libraryStatistics').querySelector('[data-stat-count="sources"]').textContent,'1 sources');
  assert.match(get('#libraryStatistics').title,/Observations include those with integral measurements\./);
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


test('automatic refresh retains loaded pages, filters and the visible report when rows change',async t=>{
  const h=refreshHarness(t);await h.library.show();
  await h.get('#moreReports').onclick();await h.get('#moreReports').onclick();
  const container=h.get('#reportList');assert.equal(container.children.length,125);
  h.root.scrollTop=7050;const row=container.children[68];const top=row.getBoundingClientRect().top;
  row.children[0].focus();
  h.reports.splice(0,1);h.reports[70].title='Renamed externally';
  h.get('#reportSearch').value='Sample';h.get('#reportSort').dataset.value='title';h.get('#reportFolder').dataset.value='trash';
  await h.tick();
  assert.equal(container.children.length,124);
  assert.deepEqual(h.requests.slice(-2).map(({offset,limit})=>[offset,limit]),[[0,100],[100,25]]);
  assert.ok(h.requests.slice(-2).every(args=>args.query==='Sample'&&args.folder==='trash'&&args.sort==='title'));
  const replacement=container.children.find(node=>node.dataset.reportId===row.dataset.reportId);
  assert.equal(replacement.getBoundingClientRect().top,top);
  assert.equal(h.document.activeElement,replacement.children[0]);
  const unchanged=container.children[0];await h.tick();assert.equal(container.children[0],unchanged);
});

test('automatic refresh pauses for menus, dialogs, hidden views and teardown',async t=>{
  const h=refreshHarness(t,2);await h.library.show();
  const menu=h.get('#reportList').children[0].children[1];menu.open=true;
  await h.tick();assert.equal(h.requests.length,1);menu.open=false;
  h.get('#libraryDialog').open=true;await h.tick();assert.equal(h.requests.length,1);
  h.get('#libraryDialog').open=false;await h.tick();assert.equal(h.requests.length,2);
  h.document.hidden=true;h.document.dispatchEvent(new Event('visibilitychange'));
  await h.tick();assert.equal(h.requests.length,2);
  h.document.hidden=false;h.document.dispatchEvent(new Event('visibilitychange'));await settle();assert.equal(h.requests.length,3);
  h.document.defaultView.dispatchEvent(new Event('focus'));await settle();assert.equal(h.requests.length,4);
  h.library.hide();await h.tick();assert.equal(h.requests.length,4);
  await h.library.show();assert.equal(h.requests.length,5);
  h.library.dispose();await h.tick();h.document.defaultView.dispatchEvent(new Event('focus'));await settle();assert.equal(h.requests.length,5);
});

test('in-flight automatic refresh never overlaps or overwrites a newer query or an opened menu',async t=>{
  const h=refreshHarness(t,2);await h.library.show();
  let finish;h.fetch=()=>new Promise(resolve=>{finish=resolve;});
  await h.tick();h.document.defaultView.dispatchEvent(new Event('focus'));await settle();assert.equal(h.requests.length,2);
  const stale=h.result({limit:50});stale.reports[0].title='Stale result';
  h.fetch=async args=>h.result(args);h.get('#reportSearch').value='new';await h.library.show();
  finish(stale);await settle();assert.equal(h.get('#reportList').children[0].children[0].title,'Sample 0');
  h.fetch=()=>new Promise(resolve=>{finish=resolve;});await h.tick();
  const row=h.get('#reportList').children[0];row.children[1].open=true;
  finish(stale);await settle();assert.equal(h.get('#reportList').children[0],row);assert.equal(row.children[1].open,true);
});

test('automatic refresh recovers from temporary failures and externally removed folders',async t=>{
  const h=refreshHarness(t,2);await h.library.show();
  h.fetch=async()=>{throw new Error('temporarily disconnected');};await h.tick();assert.equal(h.errors.length,0);
  h.get('#reportFolder').dataset.value='removed-folder';h.reports[0].title='Recovered';
  h.fetch=async args=>{if(args.folder==='removed-folder')throw new Error('Unknown folder');return h.result(args);};
  t.mock.timers.tick(10000);await settle();assert.equal(h.get('#reportFolder').dataset.value,'all');assert.equal(h.get('#reportList').children[0].children[0].title,'Recovered');
});

test('partial discovery keeps available rows, warns without claiming an empty library and clears on recovery',async t=>{
  const h=refreshHarness(t,1);
  const available=h.result;
  const unavailable_reports=[{report_id:'blocked',reason:'Report busy'}];
  h.fetch=async args=>({...available(args),unavailable_reports});
  await h.library.show();
  const container=h.get('#reportList'), row=container.children[0];
  assert.equal(container.children.length,1);
  assert.equal(row.children[0].title,'Sample 0');
  assert.equal(h.get('#nativeStatus').textContent,'1 report unavailable. Counts exclude it.');
  assert.equal(h.get('#emptyLibrary').hidden,true);
  assert.equal(h.get('#libraryStatistics').querySelector('[data-stat-count="reports"]').textContent,'1 reports');
  // Identical report rows must still clear a warning when discovery recovers.
  h.fetch=async args=>available(args);
  await h.tick();
  assert.equal(container.children[0],row);
  assert.equal(h.get('#nativeStatus').textContent,'');
  assert.equal(h.get('#emptyLibrary').hidden,true);
  // If every report is unavailable, zero available counts do not establish
  // that the library is empty.
  h.fetch=async()=>({reports:[],total:0,statistics:{reports:0,sources:0,datasets:0,observations:0,molecules:0},
    folders:[],trash_count:0,unavailable_reports});
  await h.tick();
  assert.equal(container.children.length,0);
  assert.equal(h.get('#nativeStatus').textContent,'1 report unavailable. Counts exclude it.');
  assert.equal(h.get('#emptyLibrary').hidden,true);
  h.fetch=async args=>available(args);
  await h.tick();
  assert.equal(container.children.length,1);
  assert.equal(h.get('#nativeStatus').textContent,'');
  assert.equal(h.get('#emptyLibrary').hidden,true);
  assert.deepEqual(h.errors,[]);
});

test('returning from a report restores scroll, loaded pages and filters while refreshing changed rows',async t=>{
  const h=refreshHarness(t);await h.library.show();
  await h.get('#moreReports').onclick();await h.get('#moreReports').onclick();
  h.get('#reportSearch').value='Sample';h.get('#reportSort').dataset.value='title';h.get('#reportFolder').dataset.value='trash';
  const container=h.get('#reportList'), row=container.children[68];
  h.root.scrollTop=7050;const top=row.getBoundingClientRect().top;
  h.library.hide();h.root.hidden=true;h.root.scrollTop=0;
  h.library.hide(); // Switching reports while away must not replace the saved position.
  h.reports.splice(0,1);h.reports[70].title='Changed while viewing a report';
  h.root.hidden=false;await h.library.show();
  assert.equal(container.children.length,124);
  assert.deepEqual(h.requests.slice(-2).map(({offset,limit})=>[offset,limit]),[[0,100],[100,25]]);
  assert.ok(h.requests.slice(-2).every(args=>args.query==='Sample'&&args.folder==='trash'&&args.sort==='title'));
  assert.equal(container.children.find(n=>n.dataset.reportId===row.dataset.reportId).getBoundingClientRect().top,top);
  assert.equal(container.children[70].children[0].title,'Changed while viewing a report');
  const scroll=h.root.scrollTop;
  h.library.hide();h.root.scrollTop=0;await h.library.show();assert.equal(h.root.scrollTop,scroll);
  // Changing the query is a new listing, not another return to saved pages.
  h.get('#reportSearch').value='New query';await h.library.show();
  assert.equal(h.requests.at(-1).limit,50);
  assert.equal(container.children.length,50);
});


test('folder and sort menus keep selection, close other menus and support keyboard navigation',async t=>{
  const h=refreshHarness(t,2);h.folders=[{id:'labs',name:'Undergraduate labs',count:2}];
  await h.library.show();
  const folder=h.get('#reportFolder'), sort=h.get('#reportSort');
  assert.deepEqual(folder.children[1].children.map(b=>b.textContent),['All reports','Unfiled','Undergraduate labs (2)','Trash (0)']);
  folder.open=true;await h.tick();assert.equal(h.requests.length,1);
  folder.children[1].children[2].onclick();await settle();
  assert.equal(h.requests.at(-1).folder,'labs');assert.equal(folder.open,false);
  assert.equal(folder.children[0].textContent,'Undergraduate labs (2)');
  assert.equal(folder.children[1].children[2].attributes.get('aria-current'),'true');
  assert.equal(h.document.activeElement,folder.children[0]);
  folder.open=true;sort.open=true;sort.ontoggle();assert.equal(folder.open,false);
  sort.children[0].focus();
  const key=key=>sort.onkeydown({key,preventDefault(){}});
  key('ArrowDown');assert.equal(h.document.activeElement,sort.children[1].children[0]);
  key('End');assert.equal(h.document.activeElement,sort.children[1].children[2]);
  key('ArrowUp');assert.equal(h.document.activeElement,sort.children[1].children[1]);
  sort.children[1].children[1].onclick();await settle();
  assert.equal(h.requests.at(-1).sort,'oldest');assert.equal(h.requests.at(-1).folder,'labs');
  assert.equal(sort.children[0].textContent,'Oldest first');assert.equal(sort.open,false);
  const requests=h.requests.length;sort.children[1].children[1].onclick();await settle();
  assert.equal(h.requests.length,requests);
});

test('report note loads on demand, renders plain text and restores menu focus without opening the report',async t=>{
 const {root,get,document}=dom(t);let requests=0,opens=0,resolve;
 const report={report_id:'a',title:'Sample',contents:[],counts:{sources:1,observations:0,molecules:0}};
 const library=createReportLibrary(root,{list:async()=>({reports:[report],total:1,statistics:{reports:1,sources:1,observations:0,molecules:0},folders:[],trash_count:0}),
  note:async id=>{assert.equal(id,'a');requests++;return new Promise(r=>resolve=r);},open:async()=>opens++,organize:async()=>{},onError:assert.fail});
 t.after(()=>library.dispose());await library.show();assert.equal(requests,0);
 const menu=get('#reportList').children[0].children[1];
 const noteAction=menu.children[1].children[0];assert.equal(noteAction.textContent,'Report note');
 const pending=noteAction.onclick();assert.equal(get('#reportNoteDialog').open,true);assert.equal(requests,1);assert.equal(opens,0);
 resolve({title:'Fresh title',summary:'<script>literal text</script>',explanation:'Paragraph one.\n\nParagraph two.'});await pending;
 assert.equal(get('#reportNoteTitle').textContent,'Fresh title');
 assert.equal(get('#reportNoteSummary').textContent,'<script>literal text</script>');
 assert.equal(get('#reportNoteExplanation').textContent,'Paragraph one.\n\nParagraph two.');
 assert.equal(get('#reportNoteBody').hasAttribute('aria-busy'),false);
 get('#reportNoteClose').onclick();get('#reportNoteDialog').onclose();
 assert.equal(get('#reportNoteDialog').open,false);assert.equal(document.activeElement,menu.children[0]);
});

test('report note handles empty notes, retry and stale responses after closure',async t=>{
 const {root,get}=dom(t);let load=async()=>({title:'Empty'});
 const library=createReportLibrary(root,{list:async()=>({reports:[{report_id:'a',title:'Sample',contents:[],counts:{sources:0,observations:0,molecules:0}}],total:1,statistics:{reports:1,sources:0,observations:0,molecules:0},folders:[],trash_count:0}),note:()=>load(),open:assert.fail,organize:assert.fail,onError:assert.fail});
 t.after(()=>library.dispose());await library.show();
 const action=get('#reportList').children[0].children[1].children[1].children[0];
 await action.onclick();assert.equal(get('#reportNoteStatus').textContent,'No report note has been added.');
 load=async()=>{throw Error('temporarily unavailable')};await get('#reportNoteRetry').onclick();assert.equal(get('#reportNoteRetry').hidden,false);
 load=async()=>({title:'Recovered',explanation:'Only explanation'});await get('#reportNoteRetry').onclick();assert.equal(get('#reportNoteSummarySection').hidden,true);assert.equal(get('#reportNoteExplanationSection').hidden,false);
 let finish;load=()=>new Promise(resolve=>finish=resolve);const pending=get('#reportNoteRetry').onclick();library.hide();
 finish({title:'Must not reopen',summary:'Late response'});await pending;assert.equal(get('#reportNoteDialog').open,false);assert.notEqual(get('#reportNoteTitle').textContent,'Must not reopen');
});

test('upgrade notices keep compatible reports visible and do not offer a failing open action for old reports',async t=>{
 const {root,get}=dom(t),result={reports:[],total:0,statistics:{reports:0,sources:0,datasets:0,observations:0,molecules:0},folders:[],trash_count:0,
  library_notice:{code:'library_upgrade_required',message:'Folder index needs upgrading.'},unavailable_reports:[{report_id:'old',title:'Earlier analysis',code:'report_upgrade_required',reason:'Report upgrade required'}]};
 const library=createReportLibrary(root,{list:async()=>result,open:()=>{throw Error('Must not try opening old report');},organize:async()=>{},thumbnail:async()=>{},onError:e=>{throw e;}});t.after(()=>library.dispose());
 await library.show();assert.equal(get('#libraryUpgrade').hidden,false);assert.equal(get('#libraryUpgrade').children[0].textContent,'1 report was saved with an older version of SpecDeck');
 assert.equal(get('#emptyLibrary').hidden,true);assert.equal(get('#newFolder').disabled,true);
 const issues=get('#unavailableReports').querySelector('div');assert.equal(issues.querySelectorAll('button').length,0);
 result.unavailable_reports=[];delete result.library_notice;await library.show();assert.equal(get('#libraryUpgrade').hidden,true);assert.equal(get('#newFolder').disabled,false);
});


test('conversion panel starts only on click, polls, refreshes and offers recovery',async t=>{
 const {root}=dom(t);
 const {createMigrationPanel,libraryUpgradeMessage}=await import('../plugins/specdeck/web/library-upgrade.mjs');
 let state={status:'idle'},calls=[],refreshed=0;
 const panel=createMigrationPanel(root,{status:async()=>state,migrate:async action=>{calls.push(action);return state={status:'running',stage:'Checking reports',completed:0,total:3};},refresh:async()=>{refreshed++;}});
 t.after(()=>panel.dispose());
 const message=libraryUpgradeMessage({unavailable_reports:[{code:'report_upgrade_required'}]});
 panel.show(message);await settle();assert.deepEqual(calls,[]);
 const button=root.querySelectorAll('button')[0];assert.equal(button.textContent,'Convert reports');
 await button.onclick();assert.deepEqual(calls,['start']);assert.equal(root.querySelectorAll('button').length,0);
 state={status:'complete'};t.mock.timers.tick(1000);await settle();assert.equal(refreshed,1);
 state={status:'recovery_required',message:'Interrupted'};panel.show(message);await settle();
 assert.equal(root.querySelectorAll('button')[0].textContent,'Recover migration');
 await root.querySelectorAll('button')[0].onclick();assert.deepEqual(calls,['start','recover']);
 panel.hide();state={status:'complete'};t.mock.timers.tick(5000);await settle();assert.equal(refreshed,1);
});
test('conversion panel renders failures safely and never starts automatically',async t=>{
 const {root}=dom(t);
 const {createMigrationPanel,libraryUpgradeMessage}=await import('../plugins/specdeck/web/library-upgrade.mjs');
 const panel=createMigrationPanel(root,{status:async()=>({status:'idle'}),migrate:async()=>{throw Error('Backup could not be saved');},refresh:async()=>{}});t.after(()=>panel.dispose());
 panel.show(libraryUpgradeMessage({library_notice:{}}));await settle();await root.querySelectorAll('button')[0].onclick();
 assert.equal(root.children[1].textContent,'Backup could not be saved');assert.equal(root.querySelectorAll('button')[0].disabled,false);
});

test('reopened conversion panel reconciles completed status once and direct recovery completion refreshes',async t=>{
 const {root}=dom(t),{createMigrationPanel,libraryUpgradeMessage}=await import('../plugins/specdeck/web/library-upgrade.mjs');
 let refreshed=0,state={status:'complete',backup:'one'};
 const message=libraryUpgradeMessage({library_notice:{}});
 const panel=createMigrationPanel(root,{status:async()=>state,migrate:async()=>({status:'complete',backup:'two'}),refresh:async()=>{refreshed++;panel.show(message);}});t.after(()=>panel.dispose());
 panel.show(message);await settle();assert.equal(refreshed,1);panel.show(message);await settle();assert.equal(refreshed,1);
 state={status:'recovery_required',message:'Interrupted'};panel.show(message);await settle();await root.querySelectorAll('button')[0].onclick();assert.equal(refreshed,2);
});
test('reopening during a pending status request queues a new read',async t=>{
 const {root}=dom(t),{createMigrationPanel,libraryUpgradeMessage}=await import('../plugins/specdeck/web/library-upgrade.mjs');
 let resolve,calls=0;
 const panel=createMigrationPanel(root,{status:()=>{calls++;return calls===1?new Promise(r=>resolve=r):Promise.resolve({status:'running',stage:'Checking'});},migrate:async()=>{},refresh:async()=>{}});t.after(()=>panel.dispose());
 const message=libraryUpgradeMessage({library_notice:{}});panel.show(message);panel.hide();panel.show(message);
 resolve({status:'running'});await settle();assert.equal(calls,2);assert.equal(root.children[0].textContent,'Converting saved reports');
 t.mock.timers.tick(1000);await settle();assert.equal(calls,3);
});
test('temporary status errors retry without claiming migration failed or allowing another start',async t=>{
 const {root}=dom(t),{createMigrationPanel,libraryUpgradeMessage}=await import('../plugins/specdeck/web/library-upgrade.mjs');
 let calls=0,refreshed=0;
 const panel=createMigrationPanel(root,{status:async()=>{if(++calls===2)throw Error('Disconnected');return {status:calls===1?'running':'complete'};},migrate:async()=>assert.fail('must not restart'),refresh:async()=>{refreshed++;}});t.after(()=>panel.dispose());
 panel.show(libraryUpgradeMessage({library_notice:{}}));await settle();t.mock.timers.tick(1000);await settle();
 assert.equal(root.children[0].textContent,'Converting saved reports');assert.deepEqual(root.querySelectorAll('button').map(b=>b.textContent),['Check again']);
 t.mock.timers.tick(2000);await settle();assert.equal(refreshed,1);
});
test('non-migratable library errors supersede old migration job failures',async t=>{
 const {root}=dom(t),{createMigrationPanel,libraryUpgradeMessage,libraryProblem}=await import('../plugins/specdeck/web/library-upgrade.mjs');
 const panel=createMigrationPanel(root,{status:async()=>({status:'failed',message:'Old failure'}),migrate:async()=>assert.fail('no conversion'),refresh:async()=>{}});t.after(()=>panel.dispose());
 panel.show(libraryUpgradeMessage({library_notice:{}}));await settle();panel.show(libraryProblem({code:'unsupported_organization_format'}));
 assert.equal(root.children[0].textContent,'Update SpecDeck to open this library');assert.equal(root.querySelectorAll('button').length,0);
});
test('shared index conversion gates only organization-dependent report actions and restores them on refresh',async t=>{
 const h=refreshHarness(t,1);let notice={code:'library_upgrade_required'};
 h.fetch=async args=>({...h.result(args),...(notice?{library_notice:notice}:{})});await h.library.show();
 const buttons=()=>h.get('#reportList').querySelectorAll('button');
 for(const name of ['Move to folder','Move to Trash'])assert.equal(buttons().find(b=>b.textContent===name).disabled,true);
 assert.notEqual(buttons().find(b=>b.textContent==='Rename').disabled,true);
 notice=null;await h.library.show();for(const name of ['Move to folder','Move to Trash'])assert.equal(buttons().find(b=>b.textContent===name).disabled,false);
});

test('stale polling cannot overwrite a migration-start failure',async t=>{
 const {root}=dom(t),{createMigrationPanel,libraryUpgradeMessage}=await import('../plugins/specdeck/web/library-upgrade.mjs');
 let resolveStatus,rejectStart,calls=0;
 const panel=createMigrationPanel(root,{status:()=>{calls++;return new Promise(r=>resolveStatus=r);},migrate:()=>new Promise((_,reject)=>rejectStart=reject),refresh:async()=>{}});t.after(()=>panel.dispose());
 panel.show(libraryUpgradeMessage({library_notice:{}}));
 const start=root.querySelectorAll('button')[0].onclick();resolveStatus({status:'idle'});await settle();assert.equal(calls,1);
 rejectStart(Error('Backup could not be saved'));await start;await settle();
 assert.equal(root.children[1].textContent,'Backup could not be saved');assert.equal(calls,1);
});
