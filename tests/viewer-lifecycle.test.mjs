import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { createViewerLifecycle } from '../plugins/specdeck/src/viewer-lifecycle.mjs';
import { startServer } from '../plugins/specdeck/src/server.mjs';

function clock(options = {}) {
  let time = 0, stopped = 0;
  const life = createViewerLifecycle({ stop: () => stopped++, now: () => time,
    heartbeatMs: 10, disconnectMs: 50, unopenedMs: 100, resumeMs: 50, ...options });
  function advance(n) { for (let i = 0; i < n; i += 10) { time += 10; life.tick(); } }
  function page(id = randomUUID()) {
    const res = new EventEmitter();
    res.writableLength = 0;
    res.writeHead = () => {};
    res.write = () => {};
    res.end = res.destroy = () => res.emit('close');
    life.attach(id, res);
    return res;
  }
  return { life, advance, page, jump: n => { time += n; life.tick(); }, stopped: () => stopped };
}
test('loaded pages do not expire; last disconnection owns cleanup', () => {
  const c = clock(), a = c.page(), b = c.page();
  c.advance(10000);
  assert.equal(c.stopped(), 0);
  a.end(); c.advance(100);
  assert.equal(c.stopped(), 0);
  b.end(); c.advance(40);
  assert.equal(c.stopped(), 0);
  c.advance(10);
  assert.equal(c.stopped(), 1);
});
test('MCP ownership keeps unopened and disconnected viewers alive; release starts the disconnect grace',()=>{
  for(const opened of [false,true]) {
    const c=clock({ownerConnected:true});
    if(opened)c.page().end();
    c.advance(10000);assert.equal(c.stopped(),0);
    c.life.releaseOwner();c.advance(40);assert.equal(c.stopped(),0);
    c.life.releaseOwner(); // Releasing twice must not renew the deadline.
    c.advance(10);assert.equal(c.stopped(),1);
  }
});
test('owner release preserves pages, reconnects, in-flight work and sleep protection',()=>{
  const c=clock({ownerConnected:true}),page=c.page();
  c.life.releaseOwner();c.advance(10000);assert.equal(c.stopped(),0);
  page.end();c.advance(40);
  const next=c.page();c.advance(100);assert.equal(c.stopped(),0);
  next.end();const finish=c.life.begin();c.advance(10000);assert.equal(c.stopped(),0);
  finish();c.advance(40);c.jump(86400000);assert.equal(c.stopped(),0);
  c.advance(40);assert.equal(c.stopped(),0);c.advance(10);assert.equal(c.stopped(),1);
});
test('explicit shutdown overrides ownership but still drains active work',()=>{
  const c=clock({ownerConnected:true}),finish=c.life.begin();
  c.page();c.life.shutdown();assert.equal(c.stopped(),0);
  finish();assert.equal(c.stopped(),1);
});
test('refresh/reconnection cancels cleanup and replacement connections keep ownership', () => {
  const c = clock(), first = c.page('same');
  first.end(); c.advance(40);
  const second = c.page('same');
  c.advance(100);
  const third = c.page('same');
  second.end(); c.advance(100);
  assert.equal(c.stopped(), 0);
  third.end(); c.advance(50);
  assert.equal(c.stopped(), 1);
});
test('never-opened viewers expire, but operations protect them and renew grace', () => {
  const c = clock();
  c.advance(90);
  const finish = c.life.begin();
  c.advance(1000);
  assert.equal(c.stopped(), 0);
  finish(); finish(); c.advance(90);
  assert.equal(c.stopped(), 0);
  c.advance(10); assert.equal(c.stopped(), 1);
});
test('sleep and backward clock changes allow time to reconnect', () => {
  for (const gap of [86400000, -1000]) {
    const c = clock(), page = c.page();
    page.end(); c.advance(40); c.jump(gap);
    assert.equal(c.stopped(), 0);
    c.advance(40);
    assert.equal(c.stopped(), 0);
    c.page(); c.advance(100);
    assert.equal(c.stopped(), 0);
  }
});
test('explicit shutdown closes pages but waits for in-flight operations', () => {
  const c = clock(), page = c.page(), finish = c.life.begin();
  let ended = false; page.on('close', () => { ended = true; });
  c.life.shutdown();
  assert.equal(ended, true);
  assert.equal(c.stopped(), 0);
  finish(); assert.equal(c.stopped(), 1);
  c.life.shutdown(); assert.equal(c.stopped(), 1);
});

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'specdeck-presence-'));
  const doc = { format: "specdeck-report", "schema_version": "1.0.0", id: 'presence', title: 'Presence test',
    sources: [], datasets: [{ id: 'trace', kind: 'trace', source_ids: [],
      axes: { x: { label: 'x', unit: null }, y: { label: 'y', unit: null } },
      data: { x: [1, 2, 3], y: [0, 4, 0] } }],
    views: [{ id: 'v', title: 'Test trace', kind: 'line', series: [{ dataset_id: 'trace' }] }], annotations: [] };
  const packagePath = path.join(dir, 'report.json'), stateDir = path.join(dir, 'state');
  await fs.writeFile(packagePath, JSON.stringify(doc));
  const servers = [];
  t.after(async () => {
    for (const s of servers) { s.shutdown(); s.server.closeAllConnections(); await s.closed; }
    await fs.rm(dir, { recursive: true, force: true });
  });
  async function start(options = {}) {
    const s = await startServer({ packagePath, stateDir, lifecycleOptions: {
      disconnectMs: 100, unopenedMs: 5000, heartbeatMs: 20, resumeMs: 100, ...options } });
    servers.push(s); return s;
  }
  return { start, stateDir, doc };
}
async function attach(s, client = randomUUID()) {
  return new Promise((resolve, reject) => {
    const req = http.get(s.info.url + 'api/presence?client=' + client, res => {
      assert.equal(res.statusCode, 200);
      res.once('data', () => resolve({ client, close: () => req.destroy() }));
      res.resume();
    });
    req.on('error', reject);
  });
}
async function json(s, route, body) {
  const res = await fetch(s.info.url + 'api/' + route, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(res.status, 200);
  return res.json();
}
async function closed(s) {
  let timer;
  try { await Promise.race([s.closed, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Viewer failed to stop')), 3000); })]); }
  finally { clearTimeout(timer); }
}
test('HTTP streams keep multiple tabs alive; close last, release lock, recover saved report', async t => {
  const f = await fixture(t), s = await f.start(), a = await attach(s), b = await attach(s);
  a.close(); await delay(250);
  assert.equal(s.server.listening, true);
  b.close(); await closed(s);
  await assert.rejects(fs.access(path.join(f.stateDir, 'server.lock')), { code: 'ENOENT' });
  assert.equal(JSON.parse(await fs.readFile(path.join(f.stateDir, 'current.json'))).id, 'presence');
  const reopened = await f.start(), c = await attach(reopened);
  c.close(); await closed(reopened);
});
test('authenticated operations drain before shutdown even with no viewer', async t => {
  const f = await fixture(t), s = await f.start({ unopenedMs: 100 });
  const payload = JSON.stringify({ base_revision: s.info.revision, edit: {title: 'Accepted during shutdown'} });
  const req = http.request(s.info.url + 'api/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
  const result = new Promise((resolve, reject) => {
    req.on('response', res => { let body = ''; res.on('data', b => { body += b; }); res.on('end', () => resolve({ code: res.statusCode, body: JSON.parse(body) })); });
    req.on('error', reject);
  });
  req.write(payload.slice(0, 10));
  await delay(250);
  assert.equal(s.server.listening, true);
  s.shutdown();
  req.end(payload.slice(10));
  assert.equal((await result).code, 200);
  await closed(s);
  const report = JSON.parse(await fs.readFile(path.join(f.stateDir, 'current.json')));
  assert.equal(report.title, 'Accepted during shutdown');
});
test('unopened server closes automatically and an explicit stop also ends attached streams', async t => {
  const f = await fixture(t), s = await f.start({ unopenedMs: 100 });
  await closed(s);
  const next = await f.start(), client = await attach(next);
  assert.deepEqual(await json(next, 'stop', {}), { ok: true });
  await closed(next); client.close();
});
test('presence endpoints retain host/token/origin boundaries', async t => {
  const f = await fixture(t), s = await f.start();
  const response = await fetch(s.info.url + 'api/presence?client=' + randomUUID(), { headers: { Origin: 'https://example.org' } });
  assert.equal(response.status, 400);
  assert.equal((await fetch(s.info.url + 'api/draft?client=' + randomUUID())).status, 404);
  assert.equal((await fetch(new URL('/wrong/api/presence', s.info.url))).status, 404);
});
