import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return {promise, resolve, reject};
}
const settle = () => new Promise(resolve => setImmediate(resolve));

// Run the real entry point against a controllable host and viewer. Each case
// gets an isolated module instance and DOM; no report files or network needed.
const stubs = {
  './theme.mjs': 'export const initializeTheme=()=>{}; export const updateHostTheme=()=>{}; export const getTheme=()=>({mode:"light"});',
  './host-presentation.mjs': 'export const createHostPresentation=()=>({update(){}});',
  './report-library.mjs': 'export const createReportLibrary=(root,options)=>{fixture.library=options;return {show:async()=>{},hide(){},dispose(){}};};',
  '../assets/specdeck-icon.png': 'export default "icon";',
  '@modelcontextprotocol/ext-apps': 'export class App {constructor(){return fixture.app;}} export const applyHostStyleVariables=()=>{};',
  './transport.mjs': 'export const configureTransport=()=>{};',
  './native-transport.mjs': 'export const createNativeTransport=()=>fixture.transport;',
  './app.mjs': 'export const initialLoad=fixture.initialLoad.promise; export const reloadReport=()=>fixture.reloadReport(); export const focusDestination=(value,current)=>fixture.focusDestination(value,current);',
};
const compiled = await build({
  entryPoints: ['plugins/specdeck/web/native-entry.mjs'],
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{
    name: 'test-host',
    setup(builder) {
      builder.onResolve({filter: /.*/}, args => args.path in stubs
        ? {path: args.path, namespace: 'test-host'} : undefined);
      builder.onLoad({filter: /.*/, namespace: 'test-host'}, args => ({
        contents: stubs[args.path], loader: 'js',
      }));
    },
  }],
});

async function harness(initialContext = {}) {
  const nodes = new Map();
  const element = () => ({ownerDocument:document,dataset:{},children:[],hidden:true,_text:'',
    get textContent(){return this._text+this.children.map(n=>n.textContent).join('');},
    set textContent(value){this._text=value;this.children=[];},
    append(...nodes){this.children.push(...nodes);},replaceChildren(){this.children=[];this._text='';},
    setAttribute(){},focus(){}
  });
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  const document = {getElementById: node, querySelector: node, createElement:element};
  const home = node('nativeHome'), shell = node('.app-shell');
  const fixture = {
    connections:0, initialLoad: deferred(), phase: null, loads: 0, loaded: 'old', focused:[], activations:[],
    async focusDestination(value,current) {if(current()) fixture.focused.push(value);},
    app: {
      getHostCapabilities: () => ({serverResources: {}, serverTools: {}, updateModelContext: {}}),
      getHostContext: () => initialContext, connect: async () => {if(++fixture.connections>1)throw new Error('Already connected');},
    },
    transport: {activate: async id => {fixture.activations.push(id);fixture.transport.reportId=id;fixture.transport.closed=false;}, pause: async () => {fixture.transport.closed=true;}, hostContext() {}},
    async reloadReport() {
      fixture.loads++;
      await fixture.phase.metadata.promise;
      await fixture.phase.arrays.promise;
      fixture.loaded = 'new';
    },
  };
  if (initialContext['openai/deepLink']) fixture.initialLoad.resolve();
  await runInNewContext(`(async () => {${compiled.outputFiles[0].text}\n})()`, {fixture, document, URL, URLSearchParams, setTimeout, clearTimeout});
  home.hidden = false;
  return {
    fixture, home, shell, error: node('nativeError'),
    open: id => fixture.library.open(id),
    back: () => node('reportLibraryButton').onclick(),
    prepare() {
      fixture.phase = {metadata: deferred(), arrays: deferred()};
      return fixture.phase;
    },
    async openFirst() {
      fixture.initialLoad.resolve();
      await fixture.library.open('old');
      assert.equal(shell.hidden, false);
    },
  };
}

function assertLibraryVisible(h) {
  assert.equal(h.home.hidden, false);
  assert.equal(h.shell.hidden, true);
}

test('first report waits for readiness and remains retryable after a load failure', async () => {
  const h = await harness();
  const opening = h.open('first');
  await settle();
  assertLibraryVisible(h);
  h.fixture.initialLoad.reject(new Error('Initial load failed'));
  await assert.rejects(opening, /Initial load failed/);
  assertLibraryVisible(h);
  const phase = h.prepare();
  phase.metadata.resolve(); phase.arrays.resolve();
  await h.open('first');
  assert.equal(h.fixture.loads, 1);
  assert.equal(h.home.hidden, true);
  assert.equal(h.shell.hidden, false);
});

test('switching reports retains the library until both metadata and initial arrays are ready', async () => {
  const h = await harness();
  await h.openFirst();
  await h.back();
  const phase = h.prepare();
  const opening = h.open('next');
  await settle();
  assertLibraryVisible(h);
  phase.metadata.resolve();
  await settle();
  assertLibraryVisible(h);
  assert.equal(h.fixture.loaded, 'old');
  phase.arrays.resolve();
  await opening;
  assert.equal(h.fixture.loaded, 'new');
  assert.equal(h.home.hidden, true);
  assert.equal(h.shell.hidden, false);
});

for (const failure of ['metadata', 'arrays']) {
  test(`${failure} failure keeps the library available and does not block a subsequent opening`, async () => {
    const h = await harness();
    await h.openFirst();
    await h.back();
    const phase = h.prepare();
    const opening = h.open('unavailable');
    await settle();
    if (failure === 'arrays') phase.metadata.resolve();
    phase[failure].reject(new Error('Report unavailable'));
    await assert.rejects(opening, /Report unavailable/);
    assertLibraryVisible(h);
    const retry = h.prepare();
    retry.metadata.resolve(); retry.arrays.resolve();
    await h.open('available');
    assert.equal(h.shell.hidden, false);
    assert.equal(h.home.hidden, true);
  });
}

test('activation failure never reveals stale report content or starts a reload', async () => {
  const h = await harness();
  await h.openFirst();
  await h.back();
  h.fixture.transport.activate = async () => { throw new Error('Viewer has closed'); };
  await assert.rejects(h.open('next'), /Viewer has closed/);
  assertLibraryVisible(h);
  assert.equal(h.fixture.loads, 0);
});

const reportId = 'a'.repeat(24), otherId = 'b'.repeat(24);
const link = (view, id=reportId) => ({'openai/deepLink':{url:'/reports/'+id+'?view='+view}});
test('initial deep link wins over the global library result and repeats reuse the active report', async () => {
 const h = await harness(link('proton'));
 assert.deepEqual(h.fixture.activations,[reportId]);
 assert.equal(h.fixture.focused.at(-1).view_id,'proton');
 h.fixture.app.ontoolresult({structuredContent:{result:{reports:[]}}});
 h.fixture.app.onhostcontextchanged(link('ir')); await settle();
 assert.equal(h.fixture.focused.at(-1).view_id,'ir');
 assert.equal(h.fixture.activations.length,1);assert.equal(h.fixture.loads,0);
 h.fixture.app.onhostcontextchanged({styles:{variables:{}}});await settle();
 assert.equal(h.fixture.focused.length,2);
 h.fixture.app.onhostcontextchanged(link('ir'));await settle();
 assert.equal(h.fixture.focused.length,3); // Deliberately clicking the same link refocuses it.
});
test('latest deep link wins during a report load and does not open multiple viewers', async () => {
 const h = await harness(link('proton'));
 const phase=h.prepare();
 h.fixture.app.onhostcontextchanged(link('first',otherId));await settle();
 h.fixture.app.onhostcontextchanged(link('second',otherId));
 h.fixture.app.onhostcontextchanged(link('third',otherId));
 phase.metadata.resolve();phase.arrays.resolve();await settle();await settle();
 assert.deepEqual(h.fixture.activations,[reportId,otherId]);
 assert.equal(h.fixture.loads,1);assert.equal(h.fixture.focused.at(-1).view_id,'third');
 assert.ok(!h.fixture.focused.some(d=>['first','second'].includes(d.view_id)));
});
test('malformed links recover, root returns to library and reopening resumes the report', async () => {
 const h = await harness(link('proton'));
 h.fixture.app.onhostcontextchanged({'openai/deepLink':{url:'https://example.com'}});await settle();
 assert.equal(h.fixture.activations.length,1);
 h.fixture.app.onhostcontextchanged({'openai/deepLink':{url:'/'}});await settle();
 assertLibraryVisible(h);
 const phase=h.prepare();phase.metadata.resolve();phase.arrays.resolve();
 h.fixture.app.onhostcontextchanged(link('ir'));await settle();await settle();
 assert.equal(h.fixture.focused.at(-1).view_id,'ir');assert.equal(h.shell.hidden,false);
});


test('a superseded link failure cannot show an error over the newer navigation', async () => {
  const h = await harness(link('proton'));
  const stale = deferred(), latest = deferred();
  h.fixture.focusDestination = async (value, current) => {
    if (value.view_id === 'stale') await stale.promise;
    if (value.view_id === 'latest') await latest.promise;
    if (current()) h.fixture.focused.push(value);
  };
  h.fixture.app.onhostcontextchanged(link('stale'));
  await settle();
  h.fixture.app.onhostcontextchanged(link('latest'));
  stale.reject(new Error('Old request failed'));
  await settle();
  assert.equal(h.error.hidden, true);
  latest.resolve();
  await settle();
  assert.equal(h.fixture.focused.at(-1).view_id, 'latest');
  assert.equal(h.error.hidden, true);
});

test('current link errors remain visible and a later valid link recovers', async () => {
  const h = await harness(link('proton'));
  h.fixture.app.onhostcontextchanged({'openai/deepLink': {url: 'https://example.com'}});
  await settle();
  assert.equal(h.error.hidden, false);
  assert.match(h.error.textContent, /Invalid SpecDeck destination/);
  h.fixture.app.onhostcontextchanged(link('ir'));
  await settle();
  assert.equal(h.error.hidden, true);
  assert.equal(h.fixture.focused.at(-1).view_id, 'ir');
});


test('file open Retry repeats the file operation without reconnecting the host',async()=>{
 const h=await harness();let calls=0;h.fixture.initialLoad.resolve();
 h.fixture.app.callServerTool=async()=>++calls===1?{isError:true,content:[{type:'text',text:'{"error":"Temporary file read failure"}'}]}:{structuredContent:{result:{report_id:reportId}}};
 h.fixture.app.ontoolresult({structuredContent:{result:{file:{name:'sample'}}}});
 await settle();assert.equal(h.error.hidden,false);assert.equal(calls,1);
 await h.error.children.find(n=>n.textContent==='Retry').onclick();
 assert.equal(calls,2);assert.equal(h.fixture.connections,1);assert.equal(h.shell.hidden,false);assert.equal(h.error.hidden,true);
});
