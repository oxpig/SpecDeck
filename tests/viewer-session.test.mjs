import test from 'node:test';
import assert from 'node:assert/strict';
import { createViewerSession } from '../plugins/specdeck-dev/web/viewer-session.mjs';
const turn = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve; const promise = new Promise(r => {resolve=r}); return {promise,resolve}; }
function harness(request) {
  const streams=[], listeners=new Map(), beacons=[], messages=[], errors=[], restored=[];
  class Stream {
    constructor() { this.events=new Map(); streams.push(this); }
    addEventListener(name, fn) {this.events.set(name,fn);}
    emit(name) {this.events.get(name)?.();}
    close() {this.closed=true;}
  }
  const env={crypto:{randomUUID:()=> 'test-client'},EventSource:Stream,
    window:{addEventListener:(name,fn)=>listeners.set(name,fn)},
    navigator:{sendBeacon:(...args)=>beacons.push(args)}};
  const session=createViewerSession({request,snapshot:()=>({text:'draft'}),restore:v=>restored.push(v),status:v=>messages.push(v),error:e=>errors.push(e)},env);
  return {session,streams,listeners,beacons,messages,errors,restored};
}
test('startup is idempotent and a draft queued before connecting is written once', async()=>{
  const calls=[],h=harness(async(route,options)=>{if(options)calls.push(JSON.parse(options.body));return null;});
  const starting=h.session.start();assert.equal(h.session.start(),starting);
  const saving=h.session.save({text:'early'});
  h.streams[0].emit('connected');await starting;await saving;
  assert.equal(h.streams.length,1);assert.equal(calls.length,1);assert.equal(calls[0].draft.text,'early');
  h.streams[0].emit('connected');await turn();assert.equal(calls.length,1);
});
test('failed latest draft retries on reconnect and recovery status clears', async()=>{
  let fail=false;const calls=[];
  const h=harness(async(route,options)=>{if(options){calls.push(JSON.parse(options.body));if(fail)throw Error('offline');}return null;});
  const starting=h.session.start();h.streams[0].emit('connected');await starting;
  fail=true;await assert.rejects(h.session.save({text:'retain me'}),/offline/);
  fail=false;h.streams[0].onerror();h.streams[0].emit('connected');await turn();
  assert.equal(calls.length,2);assert.equal(calls[1].draft.text,'retain me');assert.equal(h.messages.at(-1),'Draft saved');
});
test('a late draft recovery cannot overwrite new typing', async()=>{
  const old=deferred(),h=harness(async(route,options)=>options?null:old.promise);
  const starting=h.session.start();h.streams[0].emit('connected');await turn();
  await h.session.save({text:'new typing'});old.resolve({text:'old text'});await starting;
  assert.deepEqual(h.restored,[]);
});
test('pagehide sends the latest pending draft and pageshow reconnects once', async()=>{
  const write=deferred(),h=harness(async(route,options)=>options?write.promise:null);
  const starting=h.session.start();h.streams[0].emit('connected');await starting;
  const saving=h.session.save({text:'pending'});h.listeners.get('pagehide')();
  assert.equal(h.streams[0].closed,true);assert.equal(h.beacons.length,1);
  assert.equal(JSON.parse(await h.beacons[0][1].text()).draft.text,'pending');
  h.listeners.get('pageshow')();h.listeners.get('pageshow')();assert.equal(h.streams.length,2);
  h.streams[1].emit('connected');write.resolve(null);await saving;
  h.streams[1].emit('shutdown');assert.equal(h.session.closed,true);
  h.listeners.get('pageshow')();assert.equal(h.streams.length,2);
});
