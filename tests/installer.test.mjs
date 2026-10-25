import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {install, parseArgs, checkMarketplace, run} from '../plugins/specdeck/scripts/install.mjs';
import {desktopEntry} from '../plugins/specdeck/hosts/claude/install.mjs';
const plugin = fileURLToPath(new URL('../plugins/specdeck/',import.meta.url));
async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),'SpecDeck installer spaces '));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  await fs.writeFile(path.join(directory,'plugin.json'),JSON.stringify({name:'specdeck',version:'0.1.0'}));
  return await fs.realpath(directory);
}
function hostMock(root, {host='codex', existing=false, repository='oxpig/SpecDeck2', failure, science={status:'ready',checks:'scientific'}}={}) {
  const calls=[];let installed=existing;
  const command=async (cmd,args)=>{
    calls.push(args);
    if(failure && failure(args)) throw Error('Injected interrupted setup');
    if(args[0]==='--version') return 'host 1';
    if(args[1]==='marketplace'&&args[2]==='list') return JSON.stringify(host==='codex'?{marketplaces:existing?[{name:'specdeck',marketplaceSource:{sourceType:'git',source:`https://github.com/${repository}.git`}}]:[]}:existing?[{name:'specdeck',source:'github',repo:repository}]:[]);
    if(args[0]==='plugin'&&args[1]==='list') return JSON.stringify(host==='codex'?{installed:installed?[{pluginId:'specdeck@specdeck',enabled:true}]:[]}:installed?[{id:'specdeck@specdeck',scope:'user',enabled:true,installPath:root}]:[]);
    if(args[0]==='plugin'&&['add','install','update'].includes(args[1])) {installed=true;return JSON.stringify({installedPath:root});}
    if(args[0]===path.join(root,'scripts/science.mjs')) return JSON.stringify(science);
    if(args[0]===path.join(root,'scripts/check-installation.mjs')) return JSON.stringify({status:'ready',tools:50});
    if(args[1]==='marketplace') return '{}';
    throw Error('Unexpected mock command: '+JSON.stringify(args));
  };
  return {calls,command,resolveCLI:async()=>'/host-cli',stage:()=>{}};
}

test('installer requires explicit host and rejects unknown arguments before changes',()=>{
  for(const args of [[],['--host','claude'],['--host','codex','--force'],['--host','codex','--host','claude-cli'],['--host','codex','--cli','relative']]) assert.throws(()=>parseArgs(args));
  assert.deepEqual(parseArgs(['--host','claude-cli']),{host:'claude-cli'});
});
test('conflicting marketplaces are rejected; only the intended GitHub source is reused',()=>{
  assert.equal(checkMarketplace('codex',[]),false);
  assert.equal(checkMarketplace('codex',[{name:'specdeck',marketplaceSource:{sourceType:'git',source:'git@github.com:oxpig/SpecDeck2.git'}}]),true);
  assert.throws(()=>checkMarketplace('codex',[{name:'specdeck',marketplaceSource:{sourceType:'local',source:'/temporary'}}]),/not replaced/);
  assert.throws(()=>checkMarketplace('claude-cli',[{name:'specdeck',source:'github',repo:'other/specdeck'}]),/not replaced/);
});
test('both repository names are trusted, but lookalike and foreign sources are rejected',()=>{
  for(const repo of ['oxpig/SpecDeck','oxpig/SpecDeck2']) {
    for(const source of [repo,`https://github.com/${repo}`,`https://github.com/${repo}.git`,`git@github.com:${repo}.git`]) {
      assert.equal(checkMarketplace('codex',[{name:'specdeck',marketplaceSource:{sourceType:'git',source}}]),true);
      assert.equal(checkMarketplace('claude-cli',[{name:'specdeck',source:'git',url:source}]),true);
    }
    assert.equal(checkMarketplace('claude-desktop',[{name:'specdeck',source:'github',repo}]),true);
  }
  for(const source of ['other/SpecDeck','oxpig/SpecDeck3','https://github.com.evil/oxpig/SpecDeck','https://github.com/oxpig/SpecDeck/extra']) {
    assert.throws(()=>checkMarketplace('codex',[{name:'specdeck',marketplaceSource:{sourceType:'git',source}}]),/not replaced/);
    assert.throws(()=>checkMarketplace('claude-cli',[{name:'specdeck',source:'git',url:source}]),/not replaced/);
  }
});
test('Codex installation runs Python and real-server checks before claiming installed',async t=>{
  const root=await fixture(t), mock=hostMock(root);
  const result=await install({host:'codex'},mock);
  assert.equal(result.status,'installed');assert.equal(result.restart_required,true);
  assert.equal(result.plugin_path,await fs.realpath(root));
  assert.ok(mock.calls.some(a=>a.join(' ')==='plugin marketplace add oxpig/SpecDeck2'));
  assert.ok(mock.calls.some(a=>a[1]==='runtime'&&a[2]==='setup'));
  assert.ok(mock.calls.some(a=>a[0].endsWith('/check-installation.mjs')));
});
test('Claude terminal installation cannot skip MCP registration',async t=>{
  const root=await fixture(t),mock=hostMock(root,{host:'claude-cli'});let registered;
  const result=await install({host:'claude-cli'},{...mock,register:async options=>{registered=options;}});
  assert.equal(result.status,'installed');assert.equal(registered.pluginRoot,await fs.realpath(root));
});
test('rerun updates only SpecDeck through supported host commands',async t=>{
  for(const host of ['codex','claude-cli','claude-desktop']) for(const repository of ['oxpig/SpecDeck2','oxpig/SpecDeck']) {
    const root=await fixture(t),mock=hostMock(root,{host,repository,existing:true});
    await install({host},{...mock,register:async()=>{},registerDesktop:async()=>{}});
    assert.ok(mock.calls.some(a=>a.slice(0,3).join(' ')===`plugin marketplace ${host==='codex'?'upgrade':'update'}`&&a[3]==='specdeck'));
    assert.ok(!mock.calls.some(a=>a.includes('remove') || a.slice(0,3).join(' ')==='plugin marketplace add'));
  }
});
test('incomplete scientific verification fails before MCP registration',async t=>{
  const root=await fixture(t),mock=hostMock(root,{host:'claude-cli',science:{status:'ready',checks:'versions'}});
  await assert.rejects(install({host:'claude-cli'},{...mock,register:()=>assert.fail('must not register')}),/did not confirm readiness/);
});
test('interrupted setup propagates failure; retry completes without manual registration',async t=>{
  const root=await fixture(t),mock=hostMock(root,{host:'claude-cli',failure:args=>args[1]==='runtime'});
  await assert.rejects(install({host:'claude-cli'},{...mock,register:()=>assert.fail()}),/interrupted/);
  const retry=hostMock(root,{host:'claude-cli',existing:true});
  assert.equal((await install({host:'claude-cli'},{...retry,register:async()=>{}})).status,'installed');
});
test('failed MCP check cannot report installation complete',async t=>{
  const root=await fixture(t),mock=hostMock(root,{failure:args=>args[0].endsWith('check-installation.mjs')});
  await assert.rejects(install({host:'codex'},mock),/interrupted/);
});

test('subprocess failures and timeouts produce errors instead of false success',async()=>{
  await assert.rejects(run(process.execPath,['-e','console.error("expected failure");process.exit(3)']),/expected failure/);
  await assert.rejects(run(process.execPath,['-e','setInterval(()=>{},1000)'],{timeout:50}),/timed out/);
});
test('shipped verification bundle works without dependencies beside the install',async t=>{
  const root=await fixture(t);await fs.cp(plugin,path.join(root,'installed'),{recursive:true});
  const result=JSON.parse(await run(process.execPath,[path.join(root,'installed/scripts/check-installation.mjs'),'claude-cli']));
  assert.equal(result.status,'ready');assert.ok(result.tools>10);
  await assert.rejects(fs.access(path.join(root,'node_modules')));
});

test('Claude Desktop installs and reruns with Desktop registration only',async t=>{
  for(const existing of [false,true]) {
    const root=await fixture(t),mock=hostMock(root,{host:'claude-desktop',existing});let registered;
    const result=await install({host:'claude-desktop'},{...mock,
      register:()=>assert.fail('Desktop must not create a terminal connection'),
      registerDesktop:async options=>{registered=options;assert.ok(mock.calls.some(a=>a[0].endsWith('/check-installation.mjs')));}});
    assert.equal(result.status,'installed');assert.equal(registered.pluginRoot,root);
    assert.match(result.message,/Restart Claude/);
    assert.ok(mock.calls.some(a=>a[0].endsWith('/check-installation.mjs')&&a[1]==='claude-desktop'));
  }
});
test('Desktop registration failure cannot claim installed and can be retried',async t=>{
  const root=await fixture(t),mock=hostMock(root,{host:'claude-desktop'});
  await assert.rejects(install({host:'claude-desktop'},{...mock,registerDesktop:async()=>{throw Error('configuration conflict');}}),/configuration conflict/);
  assert.equal((await install({host:'claude-desktop'},{...hostMock(root,{host:'claude-desktop',existing:true}),registerDesktop:async()=>{}})).status,'installed');
});

test('failure reports the completed steps and exact retry command',async t=>{
 const root=await fixture(t),mock=hostMock(root,{failure:args=>args[1]==='runtime'});
 await assert.rejects(install({host:'codex'},mock),e=>{
  assert.equal(e.failed_step,'preparing and verifying scientific Python');
  assert.deepEqual(e.completed,['checking host and marketplace','installing plugin through the host']);
  assert.equal(e.retry.command,process.execPath);assert.equal(e.retry.args.at(-1),'codex');return true;
 });
});
test('disabled plugin is never enabled or updated by setup',async t=>{
 for(const host of ['codex','claude-cli']) {
  const root=await fixture(t),mock=hostMock(root,{host,existing:true}),original=mock.command;
  mock.command=async(c,a)=>{const v=await original(c,a);return a.join(' ')==='plugin list --json'?v.replaceAll('"enabled":true','"enabled":false'):v;};
  await assert.rejects(install({host},mock),/disabled/);
  assert.ok(!mock.calls.some(a=>['add','update','upgrade','remove','install'].includes(a[2])||['add','update','install'].includes(a[1])));
 }
});

test('packaged command runner preserves literal arguments and reports failures',async()=>{
  const {run}=await import('../plugins/specdeck/scripts/install-command.mjs');
  const args=['spaces and \"quotes\"','& | % ! ^ ( )','trailing\\'];
  assert.deepEqual(JSON.parse(await run(process.execPath,['-e','console.log(JSON.stringify(process.argv.slice(1)))',...args])),args);
  await assert.rejects(run(process.execPath,['-e','process.stderr.write("deliberate failure");process.exit(4)']),/exited 4: deliberate failure/);
});
