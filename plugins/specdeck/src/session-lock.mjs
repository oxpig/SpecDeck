import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

function locked(file) {
  return Object.assign(new Error("A viewer is opening or already owns this state directory; use its URL or another state_dir."), { code: "viewer_state_locked", path: file });
}
function invalid(file) {
  return Object.assign(new Error("Interrupted or invalid viewer lock. Confirm no viewer is opening or using this state directory before removing the indicated lock file, then reopen the saved report."), { code: "invalid_viewer_lock", path: file });
}
async function alive(file, { allowIncomplete = false } = {}) {
  const entry=await fs.lstat(file);
  if(entry.isSymbolicLink())throw invalid(file);
  const text = await fs.readFile(entry.isDirectory()?path.join(file,'owner'):file, "utf8");
  if (allowIncomplete && !text) return true; // Guard owner may still be writing.
  const pid = Number(text);
  if (!Number.isInteger(pid) || pid <= 0) throw invalid(file);
  try { process.kill(pid, 0); return true; }
  catch (error) { if (error.code === "ESRCH") return false; throw error; }
}

// The short-lived guard serializes acquisition AND stale-owner reclamation.
// Never reclaim a guard automatically: it may protect an in-progress unlink.
export async function acquireSessionLock(stateDir) {
  const lock = path.join(stateDir, "server.lock");
  const guard = path.join(stateDir, "server.lock.guard");
  const prepared = path.join(stateDir, '.lock-owner-' + crypto.randomUUID());
  let guarding=false;
  try {
    // Publish a nonempty directory containing the owner PID in one rename.
    // Renaming over another nonempty guard fails atomically. A crash cannot
    // leave a published guard without its owner; no hard-link support is needed.
    await fs.mkdir(prepared,{mode:0o700});
    await fs.writeFile(path.join(prepared,'owner'),String(process.pid),{flag:'wx',mode:0o600});
    try {await fs.rename(prepared,guard);guarding=true;}
    catch(error) {
      if(!['EEXIST','ENOTEMPTY','ENOTDIR','EISDIR','EPERM','EACCES'].includes(error.code))throw error;
      try {if(!await alive(guard,{allowIncomplete:true}))throw invalid(guard);}
      catch(e){if(e.code!=="ENOENT")throw e;if(["EPERM","EACCES"].includes(error.code))throw error;}
      throw locked(guard);
    }
    try {
      if(await alive(lock))throw locked(lock);
      await fs.unlink(lock);
    }catch(error){if(error.code!=="ENOENT")throw error;}
    const next=path.join(guard,'next');
    await fs.writeFile(next,String(process.pid),{flag:'wx',mode:0o600});
    await fs.rename(next,lock);
  } finally {
    // Retire the complete directory atomically before removing its contents.
    // Otherwise an empty directory during cleanup could admit a second owner.
    try {if(guarding)await fs.rename(guard,prepared);}
    finally {await fs.rm(prepared,{recursive:true,force:true});}
  }
  return ()=>fs.rm(lock,{force:true});
}

// Only coordinated migration recovery calls this, serialized by the job lock.
// Other clients never reclaim guards. A guard whose identified owner is dead
// cannot be replaced by another client until removal. Unknown/empty guards and
// guards belonging to other processes stay intact.
export async function recoverMigrationGuard(stateDir,pid) {
  if(!Number.isSafeInteger(pid)||pid<=0)throw new Error('Invalid migration owner');
  const guard=path.join(stateDir,'server.lock.guard');
  try {
    const entry=await fs.lstat(guard);
    if(entry.isSymbolicLink())throw invalid(guard);
    const owner=entry.isDirectory()?path.join(guard,'owner'):guard;
    if((await fs.readFile(owner,'utf8'))!==String(pid))return;
    if(await alive(guard))return;
    const retired=path.join(stateDir,'.lock-recovered-'+crypto.randomUUID());
    await fs.rename(guard,retired);
    await fs.rm(retired,{recursive:entry.isDirectory()});
  }catch(error){if(error.code!=='ENOENT')throw error;}
}
