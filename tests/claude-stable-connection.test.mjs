import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {installDesktop} from '../plugins/specdeck/hosts/claude/install.mjs';
import {registerTerminal} from '../plugins/specdeck/hosts/claude/register-terminal.mjs';
import {resolveInstalled} from '../plugins/specdeck/hosts/claude/resolve-installed.mjs';
const plugin=fileURLToPath(new URL('../plugins/specdeck/',import.meta.url));
async function fixture(t) {
  const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),"SpecDeck bridge ' spaces ")));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const profile=path.join(dir,'profile');await fs.mkdir(path.join(profile,'plugins'),{recursive:true});
  const registry=path.join(profile,'plugins/installed_plugins.json');
  const set=async entries=>fs.writeFile(registry,JSON.stringify({plugins:{'specdeck@specdeck':entries}}));
  return {dir,profile,registry,set};
}
test('unchanged Desktop and terminal connections follow an update after the old plugin is deleted',async t=>{
  const {dir,profile,set}=await fixture(t),old=path.join(dir,'old'),next=path.join(dir,'new');
  await fs.cp(plugin,old,{recursive:true});await fs.cp(plugin,next,{recursive:true});
  await set([{scope:'user',installPath:old}]);
  const configPath=path.join(dir,'desktop.json');
  const env={...process.env,SPECDECK_NODE_HOME:path.join(dir,'node'),SPECDECK_LIBRARY_HOME:path.join(dir,'library'),SPECDECK_MCP_HOME:path.join(dir,'mcp'),SPECDECK_SCIENCE_OFFLINE:'1'};
  await installDesktop({configPath,pluginRoot:old,profile,env:{SPECDECK_NODE_HOME:env.SPECDECK_NODE_HOME}});
  const desktop=JSON.parse(await fs.readFile(configPath,'utf8')).mcpServers.specdeck;
  let terminal;
  await registerTerminal({pluginRoot:old,profile,configPath:path.join(dir,'terminal.json'),command:async(_,args)=>{terminal=JSON.parse(args.at(-1));}});
  // Runtime environment is deliberately isolated even when registering outside a host.
  const state=path.join(profile,'plugins/data/specdeck-specdeck/connection/profile.json');
  await fs.writeFile(state,JSON.stringify({profile,nodeHome:env.SPECDECK_NODE_HOME}));
  let client;
  t.after(()=>client?.close());
  async function connect(entry){client=new Client({name:'stable-update',version:'1'});const transport=new StdioClientTransport({...entry,env:{...env,...entry.env},stderr:'pipe'});let stderr='';transport.stderr.on('data',c=>stderr+=c);try{await client.connect(transport);}catch(e){throw Error(e.message+' '+stderr);}}
  async function call(name,args){const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;}
  await connect(desktop);
  const report=await call('open_report',{report:{id:'bridge-update',title:'Preserve data',datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'x',unit:null},y:{label:'y',unit:null}},data:{x:[1,2,3],y:[-2,null,4]}}],views:[{id:'v',kind:'line',title:'Trace',series:[{dataset_id:'d'}]}]}});
  const before=await call('inspect_report',{report_id:report.report_id,section:'datasets'});
  await client.close();
  await set([{scope:'user',installPath:next}]);await fs.rm(old,{recursive:true});
  assert.equal(await resolveInstalled(profile),next);
  for(const entry of [desktop,terminal]) {
    await connect(entry);const reopened=await call('open_report',{report_id:report.report_id});
    assert.equal(reopened.revision,report.revision);
    assert.deepEqual(await call('inspect_report',{report_id:report.report_id,section:'datasets'}),before);
    await client.close();
  }
  assert.deepEqual(JSON.parse(await fs.readFile(configPath,'utf8')).mcpServers.specdeck,desktop);
});
test('resolver refuses absent, ambiguous, disabled, malformed and foreign installations',async t=>{
  const {profile,set,registry}=await fixture(t);
  for(const entries of [[],[{scope:'project',installPath:plugin}],[{scope:'user',installPath:'relative'}],[{scope:'user',installPath:plugin},{scope:'user',installPath:plugin}]]) {
    await set(entries);await assert.rejects(resolveInstalled(profile));
  }
  await set([{scope:'user',installPath:plugin}]);assert.equal(await resolveInstalled(profile),plugin);
  await fs.writeFile(path.join(profile,'settings.json'),JSON.stringify({enabledPlugins:{'specdeck@specdeck':false}}));
  await assert.rejects(resolveInstalled(profile),/disabled/);
  await fs.writeFile(registry,'{bad');await assert.rejects(resolveInstalled(profile));
});
test('Desktop registration merges concurrent unrelated preferences but refuses competing SpecDeck changes',async t=>{
  const {dir,profile}=await fixture(t),configPath=path.join(dir,'desktop.json');
  await fs.writeFile(configPath,JSON.stringify({preferences:{theme:'light'}}));
  const result=await installDesktop({configPath,pluginRoot:plugin,profile,beforePublish:async attempt=>{
    if(!attempt)await fs.writeFile(configPath,JSON.stringify({preferences:{theme:'dark'},mcpServers:{other:{command:'preserved'}}}));
  }});
  assert.equal(result.changed,true);
  const actual=JSON.parse(await fs.readFile(configPath,'utf8'));
  assert.equal(actual.preferences.theme,'dark');assert.equal(actual.mcpServers.other.command,'preserved');
  await fs.writeFile(configPath,'{}');
  await assert.rejects(installDesktop({configPath,pluginRoot:plugin,profile,beforePublish:async()=>{
    await fs.writeFile(configPath,JSON.stringify({mcpServers:{specdeck:{command:'other'}}}));
  }}),/unmanaged|changed/);
  assert.equal(JSON.parse(await fs.readFile(configPath,'utf8')).mcpServers.specdeck.command,'other');
});

test('explicit local marketplaces follow Claude in-place loading and still require an enabled installation',async t=>{
  const {dir,profile,set}=await fixture(t),market=path.join(dir,'source');
  await fs.mkdir(path.join(market,'.claude-plugin'),{recursive:true});
  await fs.symlink(plugin,path.join(market,'plugin'),'dir');
  await fs.writeFile(path.join(market,'.claude-plugin/marketplace.json'),JSON.stringify({plugins:[{name:'specdeck',source:'./plugin'}]}));
  await fs.writeFile(path.join(profile,'plugins/known_marketplaces.json'),JSON.stringify({specdeck:{source:{source:'directory',path:market}}}));
  await set([{scope:'user',installPath:path.join(dir,'removed-cache')}]);
  assert.equal(await resolveInstalled(profile),path.join(market,'plugin'));
  await set([]);await assert.rejects(resolveInstalled(profile));
});
