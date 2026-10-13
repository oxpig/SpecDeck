import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};

test('opening a report keeps the library visible through slow metadata and array loads, and failures',async t=>{
  const nodes=new Map();
  const node=id=>{
    if(!nodes.has(id))nodes.set(id,{hidden:true,textContent:'',setAttribute(){},focus(){}});
    return nodes.get(id);
  };
  const document={getElementById:node,querySelector:node};
  const home=node('nativeHome'),shell=node('.app-shell');
  const fixture={document,phase:null,loaded:'old',initialLoad:deferred(),
    app:{getHostCapabilities:()=>({serverResources:{},serverTools:{},updateModelContext:{}}),
      getHostContext:()=>({}),connect:async()=>{}},
    transport:{activate:async()=>{},pause:async()=>{},hostContext(){}},
    viewer:{reloadReport:async()=>{
      const {metadata,arrays}=fixture.phase;
      await metadata.promise;
      await arrays.promise;
      fixture.loaded='new';
    }},
  };
  globalThis.__reportOpeningTest=fixture;
  const oldDocument=globalThis.document;globalThis.document=document;
  t.after(()=>{delete globalThis.__reportOpeningTest;globalThis.document=oldDocument;});
  // Execute the real entry point with a controllable host and viewer, without
  // requiring a browser, report files or network access.
  const stubs={
    './host-presentation.mjs':'export const createHostPresentation=()=>({update(){}});',
    './report-library.mjs':'export const createReportLibrary=(root,options)=>{globalThis.__reportOpeningTest.library=options;return {show:async()=>{}};};',
    '../assets/specdeck-icon.png':'export default "icon";',
    '@modelcontextprotocol/ext-apps':'export class App {constructor(){return globalThis.__reportOpeningTest.app;}} export const applyHostStyleVariables=()=>{};',
    './transport.mjs':'export const configureTransport=()=>{};',
    './native-transport.mjs':'export const createNativeTransport=()=>globalThis.__reportOpeningTest.transport;',
    './app.mjs':'export const initialLoad=globalThis.__reportOpeningTest.initialLoad.promise; export const reloadReport=()=>globalThis.__reportOpeningTest.viewer.reloadReport();',
  };
  const result=await build({entryPoints:['plugins/specdeck-dev/web/native-entry.mjs'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{
    name:'test-host',setup(b){
      b.onResolve({filter:/.*/},args=>args.path in stubs?{path:args.path,namespace:'test-host'}:undefined);
      b.onLoad({filter:/.*/,namespace:'test-host'},args=>({contents:stubs[args.path],loader:'js'}));
    },
  }]});
  await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
  home.hidden=false;
  const initial=fixture.library.open('old');
  await new Promise(resolve=>setImmediate(resolve));
  fixture.initialLoad.reject(new Error('Initial load failed'));
  await assert.rejects(initial,/Initial load failed/);
  assert.equal(home.hidden,false);
  assert.equal(shell.hidden,true);
  fixture.phase={metadata:deferred(),arrays:deferred()};
  fixture.phase.metadata.resolve();fixture.phase.arrays.resolve();
  await fixture.library.open('old'); // A failed first open remains retryable.
  assert.equal(shell.hidden,false);
  await node('reportLibraryButton').onclick();
  assert.equal(home.hidden,false);
  assert.equal(shell.hidden,true);
  for(const failed of [false,true]){
    // Return to the library without rebuilding its rows.
    if(home.hidden)await node('reportLibraryButton').onclick();
    fixture.phase={metadata:deferred(),arrays:deferred()};
    const opening=fixture.library.open('next');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(home.hidden,false);
    assert.equal(shell.hidden,true);
    fixture.phase.metadata.resolve();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(home.hidden,false);
    assert.equal(shell.hidden,true); // Metadata alone must not reveal the old plot.
    if(failed){
      fixture.phase.arrays.reject(new Error('Array load failed'));
      await assert.rejects(opening,/Array load failed/);
      assert.equal(home.hidden,false);
      assert.equal(shell.hidden,true);
    }else{
      fixture.phase.arrays.resolve();await opening;
      assert.equal(fixture.loaded,'new');
      assert.equal(home.hidden,true);
      assert.equal(shell.hidden,false);
    }
  }
});
