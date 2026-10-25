import test from "node:test";
import {installDesktop} from '../plugins/specdeck/hosts/claude/install.mjs';
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { applicationDataRoot } from "../plugins/specdeck/src/paths.mjs";
import { runtimeHome } from "../plugins/specdeck/src/science-runtime.mjs";
const exec = promisify(execFile);
const repo = fileURLToPath(new URL("../", import.meta.url));

test("all platform defaults and science storage share the application-data convention", () => {
  const home = path.resolve("test-home");
  for (const platform of ["darwin", "win32", "linux"]) {
    const base = platform === "darwin" ? ["Library", "Application Support"] : platform === "win32" ? ["AppData", "Local"] : [".local", "share"];
    assert.equal(applicationDataRoot({}, platform, home), path.join(home, ...base, "SpecDeck2"));
    assert.equal(path.dirname(runtimeHome({}, platform)), applicationDataRoot({}, platform));
  }
  for (const [platform, key] of [["win32", "LOCALAPPDATA"], ["linux", "XDG_DATA_HOME"]]) {
    const env = { [key]: path.resolve("custom-data") };
    assert.equal(applicationDataRoot(env, platform), path.join(env[key], "SpecDeck2"));
  }
});

test("self-contained MCP build works from a checkout with spaces and percent characters", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck build % "));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.copyFile(path.join(repo, "LICENSE"), path.join(dir, "LICENSE"));
  await fs.cp(path.join(repo, "scripts"), path.join(dir, "scripts"), { recursive: true });
  await fs.cp(path.join(repo, "plugins"), path.join(dir, "plugins"), { recursive: true });
  await fs.symlink(path.join(repo, "node_modules"), path.join(dir, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  const result = await exec(process.execPath, [path.join(dir, "scripts/build-mcp.mjs")], { cwd: os.tmpdir() });
  assert.match(result.stdout, /Built self-contained MCP server/);
  await exec(process.execPath, [path.join(dir, "scripts/build-mcp.mjs"), "--check"]);
  const output = path.join(dir, "plugins/specdeck");
  const licensePath = path.join(output, 'LICENSE');
  assert.equal(await fs.readFile(licensePath, 'utf8'), await fs.readFile(path.join(repo, 'LICENSE'), 'utf8'));
  await fs.appendFile(licensePath, '\nStale license fixture\n');
  await assert.rejects(exec(process.execPath, [path.join(dir, 'scripts/build-mcp.mjs'), '--check']), /LICENSE is stale/);
  await exec(process.execPath, [path.join(dir, 'scripts/build-mcp.mjs')]);
  const manifestPath = path.join(output, 'plugin.json');
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  manifest.version = '0.2.0';
  manifest.extensions['com.openai'].interface.shortDescription = 'Updated metadata';
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(exec(process.execPath, [path.join(dir, 'scripts/build-mcp.mjs'), '--check']), /release-version.mjs is stale/);
  await exec(process.execPath, [path.join(dir, 'scripts/build-mcp.mjs')]);
  const generated = JSON.parse(await fs.readFile(path.join(output, '.codex-plugin/plugin.json'), 'utf8'));
  assert.equal(generated.version, manifest.version);
  const release = await import(pathToFileURL(path.join(output,'src/release-version.mjs')));
  assert.equal(release.RELEASE_VERSION, manifest.version);
  assert.match(await fs.readFile(path.join(output,'src/mcp-server.mjs'),'utf8'), /0\.2\.0/);
  assert.match(await fs.readFile(path.join(output,'web/native.html'),'utf8'), /0\.2\.0/);
  assert.deepEqual(generated.interface, manifest.extensions['com.openai'].interface);
  await exec(process.execPath, [path.join(dir, 'scripts/build-mcp.mjs'), '--check']);
  await fs.appendFile(path.join(output, "src/mcp-server.mjs"), "\n// stale fixture\n");
  await assert.rejects(exec(process.execPath, [path.join(dir, "scripts/build-mcp.mjs"), "--check"]), /is stale/);
  assert.ok((await fs.stat(path.join(output, "src/mcp-server.mjs"))).size > 0);
  assert.match(await fs.readFile(path.join(output, "THIRD_PARTY_NOTICES.txt"), "utf8"), /@modelcontextprotocol\/server/);
});


test("portable plugin and Codex presentation metadata stay consistent", async () => {
  const base = path.join(repo,"plugins/specdeck");
  const portable = JSON.parse(await fs.readFile(path.join(base,"plugin.json"),"utf8"));
  const overlay = JSON.parse(await fs.readFile(path.join(base,".codex-plugin/plugin.json"),"utf8"));
  assert.equal(portable.version,overlay.version);
  assert.equal(portable.name,overlay.name);
  assert.equal(portable.name,"specdeck");
  assert.equal(portable.extensions["com.openai"].interface.displayName,"SpecDeck");
  assert.deepEqual(portable.extensions["com.openai"].interface,overlay.interface);
  const config=JSON.parse(await fs.readFile(path.join(base,"mcp.json"),"utf8"));
  assert.equal(config.mcpServers.specdeck.type,"stdio");
  assert.equal(config.mcpServers.specdeck.env.SPECDECK_APP_LINK_BASE,"codex://plugins/specdeck@specdeck/app/specdeck_home");
  // Codex rejects this legacy field in portable mcp.json, even though a direct SDK client ignores it.
  assert.equal(Object.hasOwn(config.mcpServers.specdeck, "env_vars"), false);
  assert.equal(config.mcpServers.specdeck.command,"./scripts/launch-node");
  await fs.access(path.resolve(base, config.mcpServers.specdeck.command));
  await fs.access(path.resolve(base, config.mcpServers.specdeck.command + ".cmd"));
  const onboarding = portable.extensions["com.openai"].onboardingSkill;
  assert.equal(overlay.extensions["com.openai"].onboardingSkill, onboarding);
  await fs.access(path.resolve(base, onboarding));
  const marketplace = JSON.parse(await fs.readFile(path.join(repo, ".agents/plugins/marketplace.json"), "utf8"));
  assert.equal(marketplace.plugins[0].name, portable.name);
  assert.equal(path.resolve(repo, marketplace.plugins[0].source.path), base);
  const entry=config.mcpServers.specdeck.args[0].replace("${PLUGIN_ROOT}",base);
  await fs.access(entry);
  for(const key of ["composerIcon","logo"]) await fs.access(path.resolve(base,overlay.interface[key]));
});


test('Claude installers resolve the same shipped entrypoint and keep portable metadata', async t => {
  const base=path.join(repo,'plugins/specdeck');
  const identity=JSON.parse(await fs.readFile(path.join(base,'plugin.json'),'utf8'));
  const plugin=JSON.parse(await fs.readFile(path.join(base,'.claude-plugin/plugin.json'),'utf8'));
  const desktop=JSON.parse(await fs.readFile(path.join(base,'manifest.json'),'utf8'));
  const marketplace=JSON.parse(await fs.readFile(path.join(repo,'.claude-plugin/marketplace.json'),'utf8'));
  assert.equal(plugin.version,undefined);assert.equal(desktop.version,identity.version);
  assert.equal(path.resolve(repo,marketplace.plugins[0].source),base);
  assert.equal(plugin.mcpServers,undefined); // Desktop owns the one native connection.
  await fs.access(path.resolve(base,plugin.hooks));
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'specdeck-packaging-'));
  t.after(()=>fs.rm(temp,{recursive:true,force:true}));
  const configPath=path.join(temp,'claude.json');
  await installDesktop({configPath,profile:path.join(path.dirname(configPath),"profile"),pluginRoot:base});
  const configured=JSON.parse(await fs.readFile(configPath,'utf8')).mcpServers.specdeck;
  const codeEntry=path.join(base,'hosts/claude/launch.mjs');
  assert.ok(configured.args.some(arg=>arg.includes('plugins/data/specdeck-specdeck/connection')));
  const desktopEntry=desktop.server.mcp_config.args[0].replace('${__dirname}',base);
  assert.equal(codeEntry,desktopEntry);await fs.access(codeEntry);
  assert.ok(configured.args.some(arg=>arg.endsWith('launch') || arg.includes('launch.cmd')));
  assert.equal(desktop.server.type,'node');
  assert.equal('extensions' in plugin,false);
});
