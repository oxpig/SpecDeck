import test from 'node:test';
import assert from 'node:assert/strict';
import {createViewerSession} from '../plugins/specdeck-dev/web/viewer-session.mjs';
function harness() {
 const streams=[],listeners=new Map(),messages=[];
 class Stream {
  constructor(url){this.url=url;this.events=new Map();streams.push(this);}
  addEventListener(name,fn){this.events.set(name,fn);}
  emit(name){this.events.get(name)?.();}
  close(){this.closed=true;}
 }
 const environment={crypto:{randomUUID:()=> 'client'},EventSource:Stream,
  window:{addEventListener:(name,fn)=>listeners.set(name,fn)}};
 const session=createViewerSession({status:value=>messages.push(value)},environment);
 return {session,streams,listeners,messages};
}
test('presence startup is idempotent; reconnect and page lifecycle never write user data',async()=>{
 const h=harness(),starting=h.session.start();assert.equal(starting,h.session.start());
 assert.equal(h.streams.length,1);assert.equal(h.streams[0].url,'api/presence?client=client');
 h.streams[0].emit('connected');await starting;
 h.streams[0].onerror();assert.match(h.messages.at(-1),/Reconnecting/);
 h.streams[0].emit('connected');assert.equal(h.messages.at(-1),'');
 h.listeners.get('pagehide')();assert.equal(h.streams[0].closed,true);
 h.listeners.get('pageshow')();h.listeners.get('pageshow')();assert.equal(h.streams.length,2);
 h.streams[1].emit('shutdown');assert.equal(h.session.closed,true);
 h.listeners.get('pageshow')();assert.equal(h.streams.length,2);
});
test('shutdown before presence connects rejects readiness and does not reconnect',async()=>{
 const h=harness(),starting=h.session.start();h.streams[0].emit('shutdown');
 await assert.rejects(starting,/closed before connecting/);
 assert.equal(h.streams[0].closed,true);h.listeners.get('pageshow')();assert.equal(h.streams.length,1);
});
