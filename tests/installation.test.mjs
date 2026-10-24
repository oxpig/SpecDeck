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
    SPECDECK_SCIENCE_HOME: path.join(dir, 'science'), SPECDECK_MCP_HOME: path.join(dir, 'mcp'),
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

test('launcher reports missing Node and ignores relative executable overrides', async t => {
  const dir = await temporary(t);
  const result = await call(path.join(plugin,'scripts/launch-node'), ['--version'],isolatedEnv(dir,{CODEX_MCP_NODE_PATH:'node'}),dir);
  assert.equal(result.code,127,result.stderr);assert.equal(result.stdout,'');assert.match(result.stderr,/Node 20\+/);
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
  const opened=await tool('open_report',{report:{format:"specdeck-report", "schema_version": "1.0.0",id:'install-test',title:'Installation test',
    datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Intensity',unit:null}},data:{x:[3,2,1],y:[0,-2,3]}}],
    views:[{id:'trace',title:'Signed trace',kind:'line',series:[{dataset_id:'trace'}]}]}});
  const before=await tool('inspect_report',{report_id:opened.report_id,section:'datasets'});
  await client.close();client=await connect();
  const reopened=await tool('open_report',{report_id:opened.report_id});
  assert.equal(reopened.report_id,opened.report_id);assert.equal(reopened.revision,opened.revision);
  assert.deepEqual(await tool('inspect_report',{report_id:opened.report_id,section:'datasets'}),before);
  // Runtime recovery must point at the executable the launcher actually selected.
  const runtime=await client.callTool({name:'update_molecules',arguments:{report_id:opened.report_id,
    expected_revision:opened.revision,molecules:{ethanol:{smiles:'CCO'}}}});
  assert.equal(runtime.isError,true);
  const error=JSON.parse(runtime.content[0].text);
  assert.equal(error.code,'runtime_unavailable');assert.equal(error.setup_command.command,process.execPath);
  assert.ok(error.setup_command.args[0].startsWith(await fs.realpath(path.join(dir,'mcp'))));
});
