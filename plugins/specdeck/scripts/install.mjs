// One installation workflow; host package managers retain ownership of plugins.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath, pathToFileURL} from 'node:url';

const repository = 'oxpig/SpecDeck2';
const pluginId = 'specdeck@specdeck';
export const targets = ['codex', 'claude-desktop', 'claude-cli'];
const usage = 'Usage: install --host codex|claude-desktop|claude-cli [--cli /absolute/path/to/host-executable]';

export function parseArgs(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = {'--host':'host', '--cli':'cli'}[args[i]];
    if (!key || options[key] !== undefined || !args[i+1]) throw Error(usage);
    options[key] = args[i+1];
  }
  if (!targets.includes(options.host)) throw Error(usage);
  if (options.cli && !path.isAbsolute(options.cli)) throw Error('--cli must be an absolute executable path.');
  return options;
}

export async function run(command, args, {env = process.env, timeout = 180000, progress = false} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {env, stdio:['ignore','pipe','pipe'], windowsHide:true});
    let stdout = '', stderr = '', failure, killTimer;
    const terminate = () => {child.kill(); killTimer ??= setTimeout(() => child.kill('SIGKILL'), 2000);};
    const timer = setTimeout(() => {failure = Error('Command timed out; rerun the installer after checking connectivity.'); terminate();}, timeout);
    const collect = (chunk, which) => {
      if (failure) return;
      if (which === 'stdout') stdout += chunk; else {stderr += chunk; if (progress) process.stderr.write(chunk);}
      if (stdout.length + stderr.length > 8*1024*1024) {failure = Error('Unexpectedly large installer command output.'); terminate();}
    };
    child.stdout.on('data', chunk => collect(chunk, 'stdout'));
    child.stderr.on('data', chunk => collect(chunk, 'stderr'));
    child.on('error', error => {clearTimeout(timer); clearTimeout(killTimer); reject(error);});
    child.on('close', code => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else if (code !== 0) reject(Error(`${path.basename(command)} exited ${code}: ${(stderr || stdout).trim().slice(-2000)}`));
      else resolve(stdout);
    });
  });
}

async function executable(host, supplied) {
  const name = host === 'codex' ? 'codex' : 'claude';
  const candidates = supplied ? [supplied] : [
    ...(host === 'codex' && path.isAbsolute(process.env.CODEX_CLI_PATH || '') ? [process.env.CODEX_CLI_PATH] : []),
    ...String(process.env.PATH || '').split(path.delimiter).filter(path.isAbsolute).map(dir => path.join(dir, name + (process.platform === 'win32' ? '.exe' : ''))),
    path.join(os.homedir(), '.local', 'bin', name + (process.platform === 'win32' ? '.exe' : '')),
  ];
  for (const candidate of candidates) {
    try {await fs.access(candidate, fs.constants.X_OK); if ((await fs.stat(candidate)).isFile()) return candidate;} catch {}
  }
  throw Error(`Cannot find ${name}'s executable. Use the host's installed CLI, or pass --cli with its absolute executable path. No plugin configuration was changed.`);
}

function githubSource(value) {
  return ['oxpig/specdeck2','https://github.com/oxpig/specdeck2','https://github.com/oxpig/specdeck2.git','git@github.com:oxpig/specdeck2.git'].includes(String(value).toLowerCase());
}
export function checkMarketplace(host, entries) {
  const current = entries.find(entry => entry.name === 'specdeck');
  if (!current) return false;
  const source = host === 'codex' ? current.marketplaceSource : current;
  const correct = host === 'codex'
    ? source?.sourceType === 'git' && githubSource(source.source)
    : (source?.source === 'github' && githubSource(source.repo)) || (source?.source === 'git' && githubSource(source.url));
  if (!correct) throw Error('The specdeck marketplace already points elsewhere (possibly a development checkout). Review that registration before switching to GitHub; it was not replaced.');
  return true;
}

async function readJSON(filename) {
  try {return JSON.parse(await fs.readFile(filename, 'utf8'));} catch (error) {if(error.code === 'ENOENT') return {}; throw error;}
}

// Read configuration only to protect existing registrations; writes use Claude's CLI.
export async function registerTerminal({cli, pluginRoot, command = run, configPath = process.env.CLAUDE_CONFIG_DIR
  ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(os.homedir(), '.claude.json')}) {
  const {desktopEntry} = await import('../hosts/claude/install.mjs');
  const entry = {type:'stdio', ...desktopEntry(pluginRoot)};
  const previous = (await readJSON(configPath)).mcpServers?.specdeck;
  if (previous && isDeepStrictEqual(previous, entry)) return {changed:false};
  if (previous && previous.env?.SPECDECK_CLAUDE_MANAGED !== '1')
    throw Error('An unmanaged user MCP server named specdeck already exists. Review it before replacing its configuration.');
  // The CLI owns configuration and its backups. Roll back our own previous
  // registration if replacing it fails; never remove unrelated connections.
  if (previous) await command(cli, ['mcp','remove','--scope','user','specdeck']);
  try {
    await command(cli, ['mcp','add-json','--scope','user','specdeck',JSON.stringify(entry)]);
  } catch (error) {
    if (previous) {
      try {await command(cli, ['mcp','add-json','--scope','user','specdeck',JSON.stringify(previous)]);}
      catch (restore) {throw Error(`${error.message}\nRestoring the previous SpecDeck connection also failed: ${restore.message}`);}
    }
    throw error;
  }
  return {changed:true};
}

export async function install(options, {command = run, resolveCLI = executable, register = registerTerminal,
  registerDesktop = async ({pluginRoot}) => {
    const {installDesktop} = await import(pathToFileURL(path.join(pluginRoot,'hosts/claude/install.mjs')));
    return installDesktop({pluginRoot});
  }, stage = message => console.error('SpecDeck: '+message)} = {}) {
  if (!targets.includes(options.host)) throw Error(usage);
  if (options.host === 'claude-desktop' && !['darwin','win32','linux'].includes(process.platform))
    throw Error('This installer supports Claude Desktop on macOS, Windows, and Linux. Use --host claude-cli for terminal Claude Code.');
  const host = options.host, cli = await resolveCLI(host, options.cli);
  const json = async args => JSON.parse(await command(cli, args));
  stage('checking host and marketplace');
  await command(cli, ['--version']);
  const marketplaces = await json(['plugin','marketplace','list','--json']);
  const exists = checkMarketplace(host, host === 'codex' ? marketplaces.marketplaces : marketplaces);
  if (!exists) await command(cli, ['plugin','marketplace','add',repository]);
  else await command(cli, ['plugin','marketplace',host === 'codex' ? 'upgrade' : 'update','specdeck']);
  stage('installing plugin through the host');
  let pluginRoot;
  if (host === 'codex') {
    const result = await json(['plugin','add',pluginId,'--json']);
    pluginRoot = result.installedPath;
    const list = await json(['plugin','list','--json']);
    if (!list.installed.some(item => item.pluginId === pluginId && item.enabled))
      throw Error('SpecDeck is installed but not enabled in Codex. Enable it in Plugins, then rerun this installer.');
  } else {
    const before = await json(['plugin','list','--json']);
    const installed = before.some(item => item.id === pluginId && item.scope === 'user');
    await command(cli, ['plugin',installed ? 'update' : 'install',pluginId,'--scope','user']);
    const list = await json(['plugin','list','--json']);
    const entry = list.find(item => item.id === pluginId && item.scope === 'user');
    if (!entry?.enabled) throw Error('SpecDeck is not enabled in Claude. Enable it, then rerun this installer.');
    pluginRoot = entry.readFromFolder || entry.installPath;
  }
  if (typeof pluginRoot !== 'string' || !path.isAbsolute(pluginRoot)) throw Error('The host did not return an absolute installed plugin path. Update the host and retry.');
  pluginRoot = await fs.realpath(pluginRoot);
  const identity = await readJSON(path.join(pluginRoot, 'plugin.json'));
  if (identity.name !== 'specdeck') throw Error('Installed path is not the SpecDeck plugin.');
  stage('preparing and verifying scientific Python');
  const setup = JSON.parse(await command(process.execPath, [path.join(pluginRoot,'scripts/science.mjs'),'runtime','setup'], {timeout:1200000, progress:true}));
  if (setup.status !== 'ready' || setup.checks !== 'scientific') throw Error('Scientific setup did not confirm readiness. Rerun the installer after resolving its error.');
  stage('verifying the installed MCP server');
  const probe = JSON.parse(await command(process.execPath, [path.join(pluginRoot,'scripts/check-installation.mjs'),host], {timeout:90000}));
  if (probe.status !== 'ready') throw Error('Installed MCP verification did not confirm readiness.');
  if (host !== 'codex') {
    stage('registering Claude MCP connection');
    if (host === 'claude-desktop') await registerDesktop({pluginRoot});
    else await register({cli, pluginRoot, command});
  }
  return {status:'installed', host, plugin_path:pluginRoot, version:identity.version,
    scientific_runtime:'verified', mcp:'verified', restart_required:true,
    message:host === 'codex' ? 'Restart Codex or start a fresh session to load SpecDeck.'
      : host === 'claude-desktop' ? 'Restart Claude and start a fresh local Code session to load SpecDeck.'
      : 'Start a fresh Claude Code session to load SpecDeck.'};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {console.log(JSON.stringify(await install(parseArgs(process.argv.slice(2))), null, 2));}
  catch (error) {console.error(JSON.stringify({status:'failed', message:error.message})); process.exitCode = 1;}
}
