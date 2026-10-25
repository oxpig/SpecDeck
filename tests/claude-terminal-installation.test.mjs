import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {registerTerminal, parseArgs, run} from '../plugins/specdeck/hosts/claude/register-terminal.mjs';
import {desktopEntry} from '../plugins/specdeck/hosts/claude/install.mjs';
import {stableEntry} from '../plugins/specdeck/hosts/claude/stable-entry.mjs';
const plugin = fileURLToPath(new URL('../plugins/specdeck/',import.meta.url));
async function fixture(t) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'SpecDeck registration spaces '));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;
}
test('terminal registration is idempotent and protects unmanaged connections',async t=>{
  const root=plugin,configPath=path.join(await fixture(t),'config.json'),entry={type:'stdio',...await stableEntry({profile:path.join(path.dirname(configPath),'profile')})};
  await fs.writeFile(configPath,JSON.stringify({mcpServers:{specdeck:entry,other:{command:'untouched'}}}));
  assert.equal((await registerTerminal({profile:path.join(path.dirname(configPath),"profile"),cli:'/cli',pluginRoot:root,configPath,command:()=>assert.fail()})).changed,false);
  await fs.writeFile(configPath,JSON.stringify({mcpServers:{specdeck:{command:'unmanaged'}}}));
  await assert.rejects(registerTerminal({profile:path.join(path.dirname(configPath),"profile"),cli:'/cli',pluginRoot:root,configPath,command:()=>assert.fail()}),/unmanaged/);
});
test('failed terminal re-registration restores its previous owned connection',async t=>{
  const root=plugin,configPath=path.join(await fixture(t),'config.json');
  const previous={type:'stdio',...desktopEntry('/old-installed-path')};
  await fs.writeFile(configPath,JSON.stringify({mcpServers:{specdeck:previous}}));
  const calls=[];
  await assert.rejects(registerTerminal({profile:path.join(path.dirname(configPath),"profile"),cli:'/cli',pluginRoot:root,configPath,command:async(_,args)=>{
    calls.push(args);if(calls.length===2)throw Error('registration failed');
  }}),/registration failed/);
  assert.equal(calls.length,3);assert.deepEqual(JSON.parse(calls[2].at(-1)),previous);
});

test('registration arguments reject unknown flags and relative CLI paths',()=>{
 assert.deepEqual(parseArgs([]),{});
 assert.deepEqual(parseArgs(['--cli',process.execPath]),{cli:process.execPath});
 for(const args of [['--host','claude-cli'],['--cli','relative'],['--cli'],['--force'],['--cli',process.execPath,'extra']])assert.throws(()=>parseArgs(args));
});
test('fresh terminal registration and retry use only the user MCP commands',async t=>{
 const configPath=path.join(await fixture(t),'config.json');let calls=[];
 const command=async(cli,args)=>{calls.push({cli,args});};
 assert.equal((await registerTerminal({profile:path.join(path.dirname(configPath),"profile"),pluginRoot:plugin,configPath,command})).changed,true);
 assert.equal(calls.length,1);assert.deepEqual(calls[0].args.slice(0,5),['mcp','add-json','--scope','user','specdeck']);
 await assert.rejects(registerTerminal({profile:path.join(path.dirname(configPath),"profile"),pluginRoot:plugin,configPath,command:async()=>{throw Error('interrupted');}}),/interrupted/);
 assert.equal((await registerTerminal({profile:path.join(path.dirname(configPath),"profile"),pluginRoot:plugin,configPath,command})).changed,true);
});
test('owned terminal update removes only specdeck and reports failed rollback',async t=>{
 const configPath=path.join(await fixture(t),'config.json');
 await fs.writeFile(configPath,JSON.stringify({mcpServers:{specdeck:{...desktopEntry('/old-plugin'),type:'stdio'},other:{command:'other'}}}));
 const before=await fs.readFile(configPath,'utf8'),calls=[];
 await registerTerminal({profile:path.join(path.dirname(configPath),"profile"),pluginRoot:plugin,configPath,command:async(_cli,args)=>calls.push(args)});
 assert.deepEqual(calls[0],['mcp','remove','--scope','user','specdeck']);assert.equal(calls.length,2);
 assert.equal(await fs.readFile(configPath,'utf8'),before); // Only the Claude CLI may write this config.
 await assert.rejects(registerTerminal({profile:path.join(path.dirname(configPath),"profile"),pluginRoot:plugin,configPath,command:async(_cli,args)=>{if(args[1]==='add-json')throw Error('failed');}}),/Restoring the previous SpecDeck connection also failed/);
});
test('malformed config or absent plugin fails before calling Claude',async t=>{
 const dir=await fixture(t),configPath=path.join(dir,'config.json');await fs.writeFile(configPath,'{bad');
 await assert.rejects(registerTerminal({profile:path.join(path.dirname(configPath),"profile"),pluginRoot:plugin,configPath,command:()=>assert.fail()}));
 await assert.rejects(registerTerminal({profile:path.join(path.dirname(configPath),"profile"),pluginRoot:dir,configPath,command:()=>assert.fail()}));
});
test('subprocess arguments are literal and failures are concise',async()=>{
 const literal='spaces ; $(literal) &';
 assert.equal((await run(process.execPath,['-e','process.stdout.write(process.argv[1])',literal])),literal);
 await assert.rejects(run(process.execPath,['-e','console.error("expected failure");process.exit(3)']),/expected failure/);
});
test('packaged standalone MCP verification works without adjacent node_modules',async t=>{
 const dir=await fixture(t),installed=path.join(dir,'installed');await fs.cp(plugin,installed,{recursive:true});
 const result=JSON.parse(await run(process.execPath,[path.join(installed,'scripts/check-installation.mjs'),'claude-cli']));
 assert.equal(result.status,'ready');assert.ok(result.tools>10);await assert.rejects(fs.access(path.join(dir,'node_modules')));
});
