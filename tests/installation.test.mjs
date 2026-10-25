import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const plugin = fileURLToPath(new URL('../plugins/specdeck/', import.meta.url));
const windows = process.platform === 'win32';
function isolatedEnv(dir, overrides = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    !/^CODEX_|^SPECDECK_|^(PATH|HOME|USERPROFILE|LOCALAPPDATA|XDG_CACHE_HOME)$/i.test(k)));
  return {...env, PATH: '', HOME: dir, USERPROFILE: dir, LOCALAPPDATA: dir,
    CODEX_MCP_NODE_PATH: process.execPath, SPECDECK_SCIENCE_OFFLINE: '1',
    SPECDECK_NODE_HOME: path.join(dir, 'node-runtime'), SPECDECK_SCIENCE_HOME: path.join(dir, 'science'), SPECDECK_MCP_HOME: path.join(dir, 'mcp'),
    SPECDECK_LIBRARY_HOME: path.join(dir, 'library'), ...overrides};
}
function call(script, args, env, cwd, input = '') {
  // Test cmd directly on Windows; no Bash, WSL or ambient node command.
  const command = windows ? process.env.ComSpec : '/bin/sh';
  const argv = windows ? ['/d', '/s', '/c', '"' + [script + '.cmd', ...args].map(x => '"' + x + '"').join(' ') + '"'] : [script, ...args];
  return new Promise((resolve, reject) => {
    const child = spawn(command, argv, {env, cwd, windowsVerbatimArguments: windows, stdio: ['pipe','pipe','pipe']});
    let stdout = '', stderr = '';
    child.stdout.on('data', c => stdout += c);child.stderr.on('data', c => stderr += c);
    child.on('error', reject);child.on('close', code => resolve({code,stdout,stderr}));child.stdin.end(input);
  });
}
async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'SpecDeck install % space '));
  t.after(() => fs.rm(dir, {recursive:true,force:true}));return dir;
}

test('host Node launcher preserves arguments, stdin, cwd and exit status without Node on PATH', async t => {
  const dir = await temporary(t), script = path.join(dir, 'echo.mjs');
  await fs.writeFile(script, `let input=''; for await (const chunk of process.stdin) input+=chunk;
console.log(JSON.stringify({args:process.argv.slice(2),input,cwd:process.cwd(),node:process.execPath}));process.exit(23);`);
  const literal = "spaces ; $(literal) ' & argument";
  const result = await call(path.join(plugin,'scripts/launch-node'), [script,literal], isolatedEnv(dir),dir,'input\n');
  assert.equal(result.code,23,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {args:[literal],input:'input\n',cwd:await fs.realpath(dir),node:process.execPath});
});

test('offline launcher reports missing Node and ignores relative executable overrides', async t => {
  const dir = await temporary(t);
  const result = await call(path.join(plugin,'scripts/launch-node'), ['--version'],isolatedEnv(dir,{CODEX_MCP_NODE_PATH:'node'}),dir);
  assert.equal(result.code,127,result.stderr);assert.equal(result.stdout,'');assert.match(result.stderr,/Node 22\+/);
});

test('Codex resources and absolute PATH fallback resolve Node', async t => {
  const dir = await temporary(t), resources=path.join(dir,'resources'), binary=path.join(resources,'cua_node','bin');
  await fs.mkdir(binary,{recursive:true});
  // Keep macOS dynamic-library resolution at the original executable; Windows needs no symlink privilege.
  await (windows ? fs.link : fs.symlink)(process.execPath,path.join(binary,windows?'node.exe':'node'));
  for (const overrides of [
    {CODEX_MCP_NODE_PATH:path.join(dir,'missing'),CODEX_ELECTRON_RESOURCES_PATH:resources},
    {CODEX_MCP_NODE_PATH:'',PATH:binary},
  ]) {
    const result=await call(path.join(plugin,'scripts/launch-node'),['--version'],isolatedEnv(dir,overrides),dir);
    assert.equal(result.code,0,result.stderr);assert.equal(result.stdout.trim(),process.version);
  }
});

test('Codex primary runtime cache resolves Node without environment forwarding or Node on PATH', async t => {
  const dir=await temporary(t), binary=path.join(dir,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin');
  await fs.mkdir(binary,{recursive:true});
  await (windows ? fs.link : fs.symlink)(process.execPath,path.join(binary,windows?'node.exe':'node'));
  const env=isolatedEnv(dir);delete env.CODEX_MCP_NODE_PATH;
  const result=await call(path.join(plugin,'scripts/launch-node'),['--version'],env,dir);
  assert.equal(result.code,0,result.stderr);assert.equal(result.stdout.trim(),process.version);
});

test('installed plugin starts through the configured launcher and preserves saved reports across restart', async t => {
  const dir=await temporary(t), installed=path.join(dir,'installed');
  await fs.cp(plugin,installed,{recursive:true});
  await assert.rejects(fs.access(path.join(dir,'node_modules')),{code:'ENOENT'});
  const config=JSON.parse(await fs.readFile(path.join(installed,'mcp.json'),'utf8')).mcpServers.specdeck;
  const env=isolatedEnv(dir);let client;
  t.after(async()=>{await client?.close();});
  async function connect(){
    const c=new Client({name:'installation-test',version:'1'});
    const transport=new StdioClientTransport({command:path.resolve(installed,config.command),
      args:config.args.map(a=>a.replace('${PLUGIN_ROOT}',installed)),cwd:installed,env,stderr:'pipe'});
    let errors='';transport.stderr.on('data',c=>errors+=c);
    try {await c.connect(transport);}catch(e){throw Error(e.message+'\n'+errors);}
    return c;
  }
  async function tool(name,args){const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;}
  client=await connect();
  const tools=await client.listTools();assert.ok(tools.tools.some(t=>t.name==='prepare_spectra'));
  const opened=await tool('open_report',{report:{format:"specdeck-report", "schema_version": "2.0.0",id:'install-test',title:'Installation test',
    datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Intensity',unit:null}},data:{x:[3,2,1],y:[0,-2,3]}}],
    views:[{id:'trace',title:'Signed trace',kind:'line',series:[{dataset_id:'trace'}]}]}});
  const before=await tool('inspect_report',{report_id:opened.report_id,section:'datasets'});
  await client.close();client=await connect();
  const reopened=await tool('open_report',{report_id:opened.report_id});
  assert.equal(reopened.report_id,opened.report_id);assert.equal(reopened.revision,opened.revision);
  assert.deepEqual(await tool('inspect_report',{report_id:opened.report_id,section:'datasets'}),before);
  // Runtime recovery must point at the executable the launcher actually selected.
  const runtime=await client.callTool({name:'write_molecules',arguments:{report_id:opened.report_id,
    expected_revision:opened.revision,molecules:{ethanol:{smiles:'CCO'}}}});
  assert.equal(runtime.isError,true);
  const error=JSON.parse(runtime.content[0].text);
  assert.equal(error.code,'runtime_unavailable');assert.equal(error.setup_command.command,process.execPath);
  assert.ok(error.setup_command.args[0].startsWith(await fs.realpath(path.join(dir,'mcp'))));
});


test('a fresh shell with no Node on PATH reuses the saved executable', async t => {
  const dir=await temporary(t), launcher=path.join(plugin,'scripts/launch-node');
  const first=await call(launcher,['-p','process.execPath'],isolatedEnv(dir),dir);
  assert.equal(first.code,0,first.stderr);
  const fresh=isolatedEnv(dir,{CODEX_MCP_NODE_PATH:'',PATH:''});
  const second=await call(launcher,['-p','process.execPath'],fresh,dir);
  assert.equal(second.code,0,second.stderr);assert.equal(second.stdout,first.stdout);
});

test('stale saved selection recovers and concurrent first launches agree', async t => {
  const dir=await temporary(t), env=isolatedEnv(dir), launcher=path.join(plugin,'scripts/launch-node');
  await fs.mkdir(env.SPECDECK_NODE_HOME);
  await fs.writeFile(path.join(env.SPECDECK_NODE_HOME,'selected-node'),path.join(dir,'removed-node')+'\n');
  const results=await Promise.all(Array.from({length:5},()=>call(launcher,['-p','process.execPath'],env,dir)));
  for(const result of results) {assert.equal(result.code,0,result.stderr);assert.equal(result.stdout.trim(),process.execPath);}
  assert.equal((await fs.readdir(env.SPECDECK_NODE_HOME)).length,1);
});

test('unverified downloads cannot become an executable or selected runtime', {skip:windows}, async t => {
  const dir=await temporary(t), shim=path.join(dir,'bin'), home=path.join(dir,'node-runtime');
  await fs.mkdir(shim);
  await fs.writeFile(path.join(shim,'curl'), '#!/bin/sh\nwhile [ "$#" -gt 0 ]; do if [ "$1" = -o ]; then shift; printf bad-download > "$1"; exit 0; fi; shift; done\nexit 1\n', {mode:0o700});
  const result=await call(path.join(plugin,'scripts/setup-node'),[home],isolatedEnv(dir,{PATH:shim,SPECDECK_SCIENCE_OFFLINE:'0'}),dir);
  assert.notEqual(result.code,0);assert.match(result.stderr,/checksum mismatch/);
  assert.deepEqual(await fs.readdir(home),[]);
});

test('a changed private Node pin supersedes the old saved path', async t => {
  const dir=await temporary(t), env=isolatedEnv(dir), old=path.join(env.SPECDECK_NODE_HOME,'node-v22.0.0-'+process.platform+'-'+process.arch);
  await fs.mkdir(old,{recursive:true});
  const oldNode=path.join(old,windows?'node.exe':'node');
  await (windows ? fs.link : fs.symlink)(process.execPath,oldNode);
  await fs.writeFile(path.join(env.SPECDECK_NODE_HOME,'selected-node'),oldNode+'\n');
  // Explicit selection through the real executable must reject the obsolete private pin.
  const result=await call(path.join(plugin,'scripts/launch-node'),['-p','process.execPath'],env,dir);
  assert.equal(result.code,0,result.stderr);
  assert.equal((await fs.readFile(path.join(env.SPECDECK_NODE_HOME,'selected-node'),'utf8')).trim(),process.execPath);
});

test('Claude registration launches MCP with the same saved Node in a fresh environment', {skip:windows}, async t => {
  const {installDesktop}=await import('../plugins/specdeck/hosts/claude/install.mjs');
  const dir=await temporary(t), env=isolatedEnv(dir), configPath=path.join(dir,'claude.json');
  const first=await call(path.join(plugin,'scripts/launch-node'),['-p','process.execPath'],env,dir);
  assert.equal(first.code,0,first.stderr);
  await installDesktop({pluginRoot:plugin,configPath,profile:path.join(dir,"profile"),env:{SPECDECK_NODE_HOME:env.SPECDECK_NODE_HOME}});
  const profile=path.join(dir,'profile');
  await fs.writeFile(path.join(profile,'plugins/installed_plugins.json'),JSON.stringify({plugins:{'specdeck@specdeck':[{scope:'user',installPath:plugin}]}}));
  const config=JSON.parse(await fs.readFile(configPath,'utf8')).mcpServers.specdeck;
  const client=new Client({name:'fresh-claude-node',version:'1'});
  t.after(()=>client.close());
  const transport=new StdioClientTransport({...config,env:{...env,CODEX_MCP_NODE_PATH:'',PATH:'',...config.env},stderr:'pipe'});
  await client.connect(transport);
  const created=await client.callTool({name:'open_report',arguments:{report:{id:'fresh-claude',title:'Fresh environment',
    datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Intensity',unit:null}},data:{x:[3,2,1],y:[0,-2,3]}}],
    views:[{id:'trace',title:'Signed trace',kind:'line',series:[{dataset_id:'trace'}]}]}}});
  assert.ok(!created.isError,JSON.stringify(created));
  const report=created.structuredContent.result;
  const opened=await client.callTool({name:'write_molecules',arguments:{report_id:report.report_id,expected_revision:report.revision,molecules:{ethanol:{smiles:'CCO'}}}});
  // No Python provisioned here: recovery must name the identical Node executable.
  assert.equal(opened.isError,true);
  const failure=JSON.parse(opened.content[0].text);
  assert.equal(failure.code,'runtime_unavailable',JSON.stringify(failure));
  assert.equal(failure.setup_command.command,first.stdout.trim());
});
