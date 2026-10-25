import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {installDesktop, desktopConfigPath} from '../plugins/specdeck/hosts/claude/install.mjs';
const pluginRoot = fileURLToPath(new URL('../plugins/specdeck/', import.meta.url));
async function fixture(t) {const dir=await fs.mkdtemp(path.join(os.tmpdir(),'specdeck-claude-setup-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return path.join(dir,'claude.json');}
test('Claude setup preserves other connections and settings, backs up originals and is idempotent',async t=>{
  const configPath=await fixture(t), original=JSON.stringify({mcpServers:{other:{command:'other',env:{TOKEN:'test-only'}}},preferences:{theme:'dark'}});
  await fs.writeFile(configPath,original);
  const result=await installDesktop({configPath,profile:path.join(path.dirname(configPath),"profile"),pluginRoot});
  assert.equal(await fs.readFile(result.backup,'utf8'),original);
  const config=JSON.parse(await fs.readFile(configPath,'utf8'));
  assert.equal(config.preferences.theme,'dark');assert.equal(config.mcpServers.other.env.TOKEN,'test-only');
  assert.deepEqual(config.mcpServers.specdeck.env,{SPECDECK_CLAUDE_MANAGED:'1'});
  assert.ok(config.mcpServers.specdeck.args.some(arg=>arg.includes('connection')));
  if(process.platform!=='win32') assert.equal(config.mcpServers.specdeck.command,'/bin/sh');
  assert.equal((await installDesktop({configPath,profile:path.join(path.dirname(configPath),"profile"),pluginRoot})).changed,false);
  if(process.platform!=='win32') assert.equal((await fs.stat(configPath)).mode & 0o777,0o600);
});
test('Claude setup refuses unknown registration and malformed config without replacing either',async t=>{
 const configPath=await fixture(t);
 for(const original of ['{bad','[]','{"mcpServers":null}','{"mcpServers":{"specdeck":{"command":"unknown"}}}']){
  await fs.writeFile(configPath,original);
  await assert.rejects(installDesktop({configPath,profile:path.join(path.dirname(configPath),"profile"),pluginRoot}));assert.equal(await fs.readFile(configPath,'utf8'),original);
 }
});
test('Claude setup updates owned paths and clears test overrides without touching reports',async t=>{
 const configPath=await fixture(t);await installDesktop({configPath,profile:path.join(path.dirname(configPath),"profile"),pluginRoot,env:{SPECDECK_LIBRARY_HOME:'/test/library'}});
 const next=path.join(path.dirname(configPath),'updated plugin');await fs.mkdir(path.join(next,'hosts/claude'),{recursive:true});await fs.writeFile(path.join(next,'hosts/claude/launch.mjs'),'');await fs.cp(path.join(pluginRoot,'scripts'),path.join(next,'scripts'),{recursive:true});
 await installDesktop({configPath,profile:path.join(path.dirname(configPath),"profile"),pluginRoot:next});
 const entry=JSON.parse(await fs.readFile(configPath,'utf8')).mcpServers.specdeck;
 assert.ok(entry.args.some(arg=>arg.includes('connection')));assert.equal(entry.env.SPECDECK_LIBRARY_HOME,undefined);
});
test('Desktop paths support Linux and preserve macOS and Windows locations',()=>{
 assert.match(desktopConfigPath('darwin','/home/test',{}),/Library\/Application Support\/Claude\/claude_desktop_config.json$/);
 assert.match(desktopConfigPath('win32','unused',{APPDATA:'/appdata'}),/Claude[/\\]claude_desktop_config.json$/);
 assert.equal(desktopConfigPath('linux','/home/test',{}),path.join('/home/test','.config','Claude','claude_desktop_config.json'));
 assert.equal(desktopConfigPath('linux','/home/test',{XDG_CONFIG_HOME:'/custom config'}),path.join('/custom config','Claude','claude_desktop_config.json'));
 for (const XDG_CONFIG_HOME of ['', 'relative']) assert.equal(desktopConfigPath('linux','/home/test',{XDG_CONFIG_HOME}),path.join('/home/test','.config','Claude','claude_desktop_config.json'));
 assert.throws(()=>desktopConfigPath('freebsd','/home/test',{}),/requires/);
 assert.throws(()=>desktopConfigPath('win32','/home/test',{}),/APPDATA/);
});
