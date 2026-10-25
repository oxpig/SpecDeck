import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

export function desktopConfigPath(platform = process.platform, home = os.homedir(), env = process.env) {
  if (platform === 'darwin') return path.join(home, 'Library/Application Support/Claude/claude_desktop_config.json');
  if (platform === 'win32' && env.APPDATA) return path.join(env.APPDATA, 'Claude/claude_desktop_config.json');
  if (platform === 'linux') {
    // Electron's appData directory follows XDG_CONFIG_HOME on Linux.
    const configHome = path.isAbsolute(env.XDG_CONFIG_HOME || '') ? env.XDG_CONFIG_HOME : path.join(home, '.config');
    return path.join(configHome, 'Claude', 'claude_desktop_config.json');
  }
  throw Error('Claude Desktop setup requires macOS, Windows with APPDATA, or Linux.');
}

export function desktopEntry(pluginRoot, env = {}) {
  const launch = path.join(pluginRoot, 'hosts/claude/launch.mjs');
  const launcher = path.join(pluginRoot, 'scripts', process.platform === 'win32' ? 'launch-node.cmd' : 'launch-node');
  // Resolve Node afresh through exactly the same entry point as scientific commands.
  const command = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'cmd.exe') : '/bin/sh';
  const args = process.platform === 'win32' ? ['/d', '/s', '/c', '\"\"' + launcher + '\" \"' + launch + '\"\"'] : [launcher, launch];
  return {command, args, env:{...env, SPECDECK_CLAUDE_MANAGED:'1'}};
}

// Only our marked registration can be updated. Other servers and settings survive.
export async function installDesktop({configPath = desktopConfigPath(), pluginRoot = fileURLToPath(new URL('../../', import.meta.url)), env = {}} = {}) {
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('SpecDeck requires Node 22 or newer.');
  if (!path.isAbsolute(pluginRoot)) throw Error('Plugin path must be absolute.');
  const launch = path.join(pluginRoot, 'hosts/claude/launch.mjs');
  const launcher = path.join(pluginRoot, 'scripts', process.platform === 'win32' ? 'launch-node.cmd' : 'launch-node');
  await fs.access(launcher); await fs.access(launch);
  const entry = desktopEntry(pluginRoot, env);
  let original = null;
  try {original = await fs.readFile(configPath, 'utf8');} catch (error) {if (error.code !== 'ENOENT') throw error;}
  const config = original === null ? {} : JSON.parse(original);
  if (!config || typeof config !== 'object' || Array.isArray(config) || (config.mcpServers !== undefined && (!config.mcpServers || typeof config.mcpServers !== 'object' || Array.isArray(config.mcpServers)))) throw Error('Claude configuration must be a JSON object with an object mcpServers field.');
  const existing = config.mcpServers?.specdeck;
  if (existing && existing.env?.SPECDECK_CLAUDE_MANAGED !== '1') throw Error('An unmanaged specdeck server already exists. Review it before replacing its configuration.');
  if (JSON.stringify(existing) === JSON.stringify(entry)) return {changed:false, configPath};
  config.mcpServers = {...config.mcpServers, specdeck:entry};
  await fs.mkdir(path.dirname(configPath), {recursive:true});
  let backup;
  if (original !== null) {
    backup = configPath + '.specdeck-backup-' + randomUUID();
    await fs.writeFile(backup, original, {flag:'wx', mode:0o600});
  }
  const temporary = configPath + '.specdeck-' + randomUUID();
  try {
    const handle = await fs.open(temporary, 'wx', 0o600);
    try {await handle.writeFile(JSON.stringify(config, null, 2)+'\n'); await handle.sync();} finally {await handle.close();}
    // Catch configuration edits made while setup was running rather than overwrite them.
    const current = await fs.readFile(configPath, 'utf8').catch(error => {if(error.code === 'ENOENT') return null; throw error;});
    if (current !== original) throw Error('Claude configuration changed during setup. Quit Claude and retry.');
    await fs.rename(temporary, configPath);
  } finally {await fs.rm(temporary, {force:true});}
  return {changed:true, configPath, ...(backup ? {backup} : {})};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.length > 2) throw Error('No arguments expected. Quit Claude, then run this script from the installed plugin.');
  console.log(JSON.stringify(await installDesktop(), null, 2));
  console.log('Reopen Claude and start a new local Code session. Reports use the shared SpecDeck library.');
}
