import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {acquireSessionLock,recoverMigrationGuard} from '../plugins/specdeck/src/session-lock.mjs';
test('a crash at guard publication leaves an identifiable owner and permits checked migration recovery',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-lock-crash-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const script=`import fs from 'node:fs/promises';import {acquireSessionLock} from ${JSON.stringify(new URL('../plugins/specdeck/src/session-lock.mjs',import.meta.url).href)};
 const rename=fs.rename;fs.rename=async(a,b)=>{await rename(a,b);if(String(b).endsWith('server.lock.guard'))process.exit(73);};
 await acquireSessionLock(${JSON.stringify(root)});`;
 const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8'});assert.equal(child.status,73,child.stderr);
 const guard=path.join(root,'server.lock.guard');assert.equal(await fs.readFile(path.join(guard,'owner'),'utf8'),String(child.pid));
 await assert.rejects(acquireSessionLock(root),{code:'invalid_viewer_lock'});
 await recoverMigrationGuard(root,child.pid);const release=await acquireSessionLock(root);await release();
 await assert.rejects(fs.stat(guard),{code:'ENOENT'});
});
test('recovery never removes a live or unrelated guard',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-lock-live-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const guard=path.join(root,'server.lock.guard');await fs.mkdir(guard);await fs.writeFile(path.join(guard,'owner'),String(process.pid));
 await recoverMigrationGuard(root,process.pid);assert.ok((await fs.stat(guard)).isDirectory());
 await fs.writeFile(path.join(guard,'owner'),'invalid');await recoverMigrationGuard(root,process.pid);assert.equal(await fs.readFile(path.join(guard,'owner'),'utf8'),'invalid');
});

test('concurrent control-guard reclaimers cannot retire a newer live owner',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-control-race-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const module=new URL('../plugins/specdeck/src/session-lock.mjs',import.meta.url).href;
 const child=spawnSync(process.execPath,['--input-type=module','-e',
  "import fs from 'node:fs/promises';import {acquireSessionLock} from "+JSON.stringify(module)+";const rename=fs.rename;fs.rename=async(a,b)=>{await rename(a,b);if(String(b).endsWith('server.lock.guard'))process.exit(73);};await acquireSessionLock("+JSON.stringify(root)+",{recoverInterrupted:true});"],{encoding:'utf8'});
 assert.equal(child.status,73,child.stderr);
 const guard=path.join(root,'server.lock.guard'),oldToken=await fs.readFile(path.join(guard,'token'),'utf8');
 const rename=fs.rename;let unblockOld,oldEntered,unblockNew,newEntered,first=true;
 const oldReady=new Promise(r=>oldEntered=r),oldGate=new Promise(r=>unblockOld=r),newReady=new Promise(r=>newEntered=r),newGate=new Promise(r=>unblockNew=r);
 let pauseNew=false;
 fs.rename=async(a,b)=>{
  if(a===guard&&path.basename(b).startsWith('.lock-retired-')&&first){first=false;oldEntered();await oldGate;}
  const value=await rename(a,b);
  if(b===guard&&pauseNew){newEntered();await newGate;}
  return value;
 };
 try {
  const delayed=assert.rejects(acquireSessionLock(root,{recoverInterrupted:true}),{code:'viewer_state_locked'});await oldReady;
  await assert.rejects(acquireSessionLock(root,{recoverInterrupted:true}),{code:'viewer_state_locked'});
  pauseNew=true;const replacement=acquireSessionLock(root,{recoverInterrupted:true});await newReady;
  const newToken=await fs.readFile(path.join(guard,'token'),'utf8');assert.notEqual(newToken,oldToken);
  unblockOld();await delayed;assert.equal(await fs.readFile(path.join(guard,'token'),'utf8'),newToken);
  unblockNew();const release=await replacement;await release();
  assert.ok((await fs.stat(path.join(root,'.lock-retired-'+oldToken))).isDirectory());
 }finally{unblockOld?.();unblockNew?.();fs.rename=rename;}
});

test('a live replacement during dead-control inspection is contention, not an invalid lock',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-control-live-race-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const child=spawnSync(process.execPath,['-e','process.exit(0)']);
 const guard=path.join(root,'server.lock.guard'),token='11111111-1111-4111-8111-111111111111';
 await fs.mkdir(guard);await fs.writeFile(path.join(guard,'owner'),String(child.pid));await fs.writeFile(path.join(guard,'token'),token);
 const read=fs.readFile;let first=true;
 fs.readFile=async(...args)=>{
  const value=await read(...args);
  if(args[0]===path.join(guard,'owner')&&first){first=false;
   await fs.rename(guard,path.join(root,'.lock-retired-'+token));await fs.mkdir(guard);
   await fs.writeFile(path.join(guard,'owner'),String(process.pid));await fs.writeFile(path.join(guard,'token'),'22222222-2222-4222-8222-222222222222');
  }
  return value;
 };
 try{await assert.rejects(acquireSessionLock(root,{recoverInterrupted:true}),{code:'viewer_state_locked'});}
 finally{fs.readFile=read;}
 assert.equal(await fs.readFile(path.join(guard,'owner'),'utf8'),String(process.pid));
});
