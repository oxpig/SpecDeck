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
