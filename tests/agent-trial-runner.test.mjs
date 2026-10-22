import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
const runner=new URL('../scripts/run-agent-trial.mjs',import.meta.url).pathname;
async function run(args,env){return new Promise(resolve=>{const p=spawn(process.execPath,[runner,...args],{env});let output='';p.stdout.on('data',d=>output+=d);p.stderr.on('data',d=>output+=d);p.on('close',code=>resolve({code,output}));});}
async function fixture(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'specdeck-runner-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));for(const name of ['bin','data','auth']) await fs.mkdir(path.join(dir,name));await fs.writeFile(path.join(dir,'auth/auth.json'),'test-credential');await fs.writeFile(path.join(dir,'prompt.txt'),'Use SpecDeck to analyse /data.');return dir;}
test('runner snapshots current skills, isolates mounts and preserves events and reports',async t=>{
  const dir=await fixture(t);const log=path.join(dir,'docker.jsonl');
  await fs.writeFile(path.join(dir,'bin/docker'),`#!${process.execPath}\nconst fs=require('fs');const a=process.argv.slice(2);fs.appendFileSync(process.env.DOCKER_LOG,JSON.stringify(a)+'\\n');if(a[0]==='build') fs.writeFileSync(a[a.indexOf('--iidfile')+1],'sha256:test-image');if(a[0]==='image') console.log(JSON.stringify([{Id:'sha256:test-image'}]));if(a[0]==='run'){const m=a.find(s=>s.includes('dst=/results'));const out=m.match(/src=([^,]+)/)[1];fs.mkdirSync(out+'/library/example',{recursive:true});fs.writeFileSync(out+'/library/example/current.json','{}');console.log(JSON.stringify({type:'turn.completed'}));}\n`,{mode:0o755});
  const output=path.join(dir,'trial');const r=await run(['--data',path.join(dir,'data'),'--prompt',path.join(dir,'prompt.txt'),'--output',output,'--speed','fast'],{...process.env,PATH:path.join(dir,'bin')+':'+process.env.PATH,CODEX_HOME:path.join(dir,'auth'),DOCKER_LOG:log});
  assert.equal(r.code,0,r.output);
  const manifest=JSON.parse(await fs.readFile(path.join(output,'manifest.json')));assert.equal(manifest.status,'completed');assert.equal(manifest.model,'gpt-6.1-sol');assert.equal(manifest.effort,'medium');assert.equal(manifest.speed,'fast');assert.equal(manifest.image_id,'sha256:test-image');
  assert.match(await fs.readFile(path.join(output,'snapshot/plugins/specdeck/skills/experimental-analysis/SKILL.md'),'utf8'),/name: experimental-analysis/);
  const calls=(await fs.readFile(log,'utf8')).trim().split('\n').map(JSON.parse);const args=calls.find(a=>a[0]==='run');
  assert(args.includes(`type=bind,src=${await fs.realpath(path.join(dir,'data'))},dst=/data,readonly`));assert(args.includes('sha256:test-image'));assert(args.includes('TRIAL_SPEED=fast'));assert(!args.some(a=>a.includes('docker.sock')));
  const authMount=args.find(a=>a.includes('dst=/run/codex-auth.json'));await assert.rejects(fs.access(authMount.match(/src=([^,]+)/)[1]));
  const event=JSON.parse((await fs.readFile(path.join(output,'events.jsonl'),'utf8')).trim());assert.equal(event.type,'turn.completed');assert(!Number.isNaN(Date.parse(event.recorded_at)));
  await fs.access(path.join(output,'results/library/example/current.json'));
  const again=await run(['--data',path.join(dir,'data'),'--prompt',path.join(dir,'prompt.txt'),'--output',output],process.env);assert.notEqual(again.code,0);
});
test('timeout removes the container and retains a failed trial receipt',async t=>{
  const dir=await fixture(t);const log=path.join(dir,'docker.jsonl');await fs.writeFile(path.join(dir,'bin/docker'),`#!${process.execPath}\nconst fs=require('fs');const a=process.argv.slice(2);fs.appendFileSync(process.env.DOCKER_LOG,JSON.stringify(a)+'\\n');if(a[0]==='build') fs.writeFileSync(a[a.indexOf('--iidfile')+1],'sha256:test-image');if(a[0]==='image') console.log('[{"Id":"sha256:test"}]');if(a[0]==='run') setInterval(()=>{},1000);\n`,{mode:0o755});
  const output=path.join(dir,'trial');const r=await run(['--data',path.join(dir,'data'),'--prompt',path.join(dir,'prompt.txt'),'--output',output,'--timeout','1'],{...process.env,PATH:path.join(dir,'bin')+':'+process.env.PATH,CODEX_HOME:path.join(dir,'auth'),DOCKER_LOG:log});assert.equal(r.code,1);const m=JSON.parse(await fs.readFile(path.join(output,'manifest.json')));assert.equal(m.error,'Trial timed out');assert.equal(m.status,'failed');const calls=(await fs.readFile(log,'utf8')).trim().split('\n').map(JSON.parse);assert(calls.some(a=>a[0]==='rm'&&a[1]==='-f'));
});
