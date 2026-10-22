#!/usr/bin/env node
// Development behaviour trials only: no benchmark preparation or scoring.
import fs from 'node:fs/promises';
import {writeSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash, randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const flags = new Map();
const allowed = new Set(['data','prompt','output','model','effort','timeout','speed']);
for (let i=2; i<process.argv.length; i+=2) {
  const key=process.argv[i].replace(/^--/, '');
  if (!allowed.has(key) || !process.argv[i+1] || flags.has(key)) throw Error('Usage: node scripts/run-agent-trial.mjs --data DIRECTORY --prompt FILE [--output NEW_DIRECTORY] [--model MODEL] [--effort medium] [--timeout SECONDS] [--speed standard|fast]');
  flags.set(key, process.argv[i+1]);
}
if (!flags.has('data') || !flags.has('prompt')) throw Error('--data and --prompt are required; use /data in the prompt.');
const data=await fs.realpath(flags.get('data'));
if (!(await fs.stat(data)).isDirectory()) throw Error('--data must be a directory containing only the inputs for this trial.');
const prompt=await fs.readFile(flags.get('prompt'),'utf8');
const timeout=Number(flags.get('timeout') ?? 1800);
if (!Number.isSafeInteger(timeout) || timeout<1) throw Error('Invalid timeout');
const model=flags.get('model') ?? 'gpt-6.1-sol';
const effort=flags.get('effort') ?? 'medium';
const speed=flags.get('speed') ?? 'standard';
if (!['standard','fast'].includes(speed)) throw Error('Invalid speed');
if (!['low','medium','high','xhigh','max','ultra'].includes(effort)) throw Error('Invalid effort');
const output=path.resolve(flags.get('output') ?? path.join(os.tmpdir(), 'specdeck-trials',randomUUID()));
if (output===data || output.startsWith(data+path.sep)) throw Error('Output must not be inside input data.');
await fs.mkdir(path.dirname(output),{recursive:true});
await fs.mkdir(output); // Refuse to overwrite an earlier trial.
const name='specdeck-trial-'+randomUUID();
const image='specdeck-agent-trials:local';
const scratch=await fs.mkdtemp(path.join(os.tmpdir(),'specdeck-trial-private-'));
const manifest={model,effort,speed,data,timeout_seconds:timeout,created_at:new Date().toISOString(),status:'preparing'};
const save=()=>fs.writeFile(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
let interrupted=false;
const activeChildren=new Set();
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{interrupted=true;for(const child of activeChildren) child.kill('SIGTERM');});
function command(executable,args,{stdout,stderr,limit,timestamped=false}={}) {
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{cwd:root,stdio:['ignore',timestamped ? 'pipe' : stdout ?? 'inherit',stderr ?? 'inherit']});
    activeChildren.add(child);
    let pending='';
    const emit=line=>{let record;try {record=JSON.parse(line);} catch {record={type:'runner.stdout',text:line};}
      writeSync(log.fd,JSON.stringify({...record,recorded_at:new Date().toISOString()})+'\n');};
    if(timestamped) child.stdout.on('data',chunk=>{pending+=chunk.toString();let i;while((i=pending.indexOf('\n'))>=0){emit(pending.slice(0,i));pending=pending.slice(i+1);}});
    let expired=false;
    const timer=limit && setTimeout(()=>{expired=true; child.kill('SIGTERM');},limit*1000);
    child.once('error',e=>{activeChildren.delete(child);clearTimeout(timer);reject(e);});
    child.once('close',(code,signal)=>{activeChildren.delete(child);clearTimeout(timer);if(timestamped && pending) emit(pending); expired ? reject(Error('Trial timed out')) : code===0 ? resolve() : reject(Error(`${executable} failed (${signal ?? code})`));});
  });
}
const pluginFiles=[];
async function snapshot(source,destination,relative='') {
  await fs.mkdir(destination,{recursive:true});
  for (const entry of (await fs.readdir(source,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))) {
    if (['node_modules','__pycache__','.DS_Store','.git'].includes(entry.name) || entry.name.endsWith('.pyc')) continue;
    const src=path.join(source,entry.name), dst=path.join(destination,entry.name), rel=path.join(relative,entry.name);
    if(entry.isSymbolicLink()) throw Error(`Snapshot refuses symlink: ${src}`);
    if(entry.isDirectory()) await snapshot(src,dst,rel);
    else if(entry.isFile()) {
      const bytes=await fs.readFile(src);
      await fs.writeFile(dst,bytes,{mode:(await fs.stat(src)).mode & 0o777});
      pluginFiles.push({path:rel,sha256:createHash('sha256').update(bytes).digest('hex')});
    }
  }
}
let log,errors;
try {
  await save();
  await command('docker',['info','--format','{{.ServerVersion}}']);
  const snap=path.join(output,'snapshot');
  await snapshot(path.join(root,'plugins/specdeck'),path.join(snap,'plugins/specdeck'));
  await fs.mkdir(path.join(snap,'.agents/plugins'),{recursive:true});
  await fs.copyFile(path.join(root,'.agents/plugins/marketplace.json'),path.join(snap,'.agents/plugins/marketplace.json'));
  manifest.plugin_sha256=createHash('sha256').update(JSON.stringify(pluginFiles)).digest('hex');
  await fs.writeFile(path.join(output,'plugin-files.json'),JSON.stringify(pluginFiles,null,2));
  await fs.writeFile(path.join(output,'prompt.txt'),prompt);
  await fs.mkdir(path.join(output,'workspace'));
  await fs.mkdir(path.join(output,'results'));
  // Build context contains no authentication or experimental files.
  const build=path.join(scratch,'build');
  await fs.mkdir(build);
  await fs.cp(path.join(snap,'plugins/specdeck'),path.join(build,'plugin'),{recursive:true});
  await fs.copyFile(path.join(root,'scripts/agent-trials/Dockerfile'),path.join(build,'Dockerfile'));
  await fs.copyFile(path.join(root,'scripts/agent-trials/entrypoint.sh'),path.join(output,'entrypoint.sh'));
  const imageIdFile=path.join(scratch,'image-id');
  await command('docker',['build','-t',image,'--iidfile',imageIdFile,build]);
  const builtImage=(await fs.readFile(imageIdFile,'utf8')).trim();
  if(interrupted) throw Error('Trial interrupted');
  const imageFile=await fs.open(path.join(output,'image.json'),'w');
  try {await command('docker',['image','inspect',builtImage],{stdout:imageFile.fd});} finally {await imageFile.close();}
  const imageId=JSON.parse(await fs.readFile(path.join(output,'image.json'),'utf8'))[0].Id;
  manifest.image_id=imageId;
  // Only a disposable auth copy enters the container, never the host Codex home.
  const auth=path.join(scratch,'auth.json');
  await fs.copyFile(path.join(process.env.CODEX_HOME ?? path.join(os.homedir(),'.codex'),'auth.json'),auth);
  await fs.chmod(auth,0o600);
  log=await fs.open(path.join(output,'events.jsonl'),'w');
  errors=await fs.open(path.join(output,'stderr.log'),'w');
  manifest.status='running'; manifest.started_at=new Date().toISOString(); await save();
  console.log(`Trial: ${output}`);
  const mount=(src,dst,ro=false)=>['--mount',`type=bind,src=${src},dst=${dst}${ro?',readonly':''}`];
  if ([data,output,scratch].some(p=>p.includes(','))) throw Error('Docker bind paths must not contain commas');
  await command('docker',['run','--rm','--name',name,'--init','--cap-drop=ALL','--security-opt=no-new-privileges',
    ...mount(snap,'/snapshot',true),...mount(data,'/data',true),
    ...mount(path.join(output,'workspace'),'/workspace'),...mount(path.join(output,'results'),'/results'),
    ...mount(auth,'/run/codex-auth.json',true),...mount(path.join(output,'prompt.txt'),'/run/prompt.txt',true),
    ...mount(path.join(output,'entrypoint.sh'),'/run/entrypoint.sh',true),
    '-e',`TRIAL_MODEL=${model}`,'-e',`TRIAL_EFFORT=${effort}`,'-e',`TRIAL_SPEED=${speed}`,
    '-e','SPECDECK_LIBRARY_HOME=/results/library','-e','SPECDECK_STATE_HOME=/results/state',
    '-e','SPECDECK_MCP_HOME=/results/mcp','-e','SPECDECK_SCIENCE_OFFLINE=1',
    imageId,'sh','/run/entrypoint.sh'],{stderr:errors.fd,limit:timeout,timestamped:true});
  manifest.status='completed';
} catch(error) {
  manifest.status='failed'; manifest.error=error.message; process.exitCode=1;
  console.error(error.message);
} finally {
  await command('docker',['rm','-f',name],{stdout:'ignore',stderr:'ignore'}).catch(()=>{});
  await log?.close(); await errors?.close();
  await fs.rm(scratch,{recursive:true,force:true});
  manifest.finished_at=new Date().toISOString(); await save();
  console.log(`Saved trial: ${output} (${manifest.status})`);
}
