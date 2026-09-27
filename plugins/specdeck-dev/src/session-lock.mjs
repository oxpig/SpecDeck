import fs from "node:fs/promises";
import path from "node:path";

function locked(file) {
  return Object.assign(new Error("A viewer is opening or already owns this state directory; use its URL or another state_dir."), { code: "viewer_state_locked", path: file });
}
function invalid(file) {
  return Object.assign(new Error("Interrupted or invalid viewer lock. Confirm no viewer is opening or using this state directory before removing the indicated lock file, then reopen the saved report."), { code: "invalid_viewer_lock", path: file });
}
async function alive(file, { allowIncomplete = false } = {}) {
  const text = await fs.readFile(file, "utf8");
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
  let gate;
  try { gate = await fs.open(guard, "wx", 0o600); }
  catch (error) {
    if (error.code !== "EEXIST") throw error;
    try { if (!await alive(guard, { allowIncomplete: true })) throw invalid(guard); }
    catch (e) { if (e.code !== "ENOENT") throw e; }
    throw locked(guard);
  }
  let owner;
  try {
    await gate.writeFile(String(process.pid));
    try {
      if (await alive(lock)) throw locked(lock);
      await fs.unlink(lock);
    } catch (error) { if (error.code !== "ENOENT") throw error; }
    owner = await fs.open(lock, "wx", 0o600);
    await owner.writeFile(String(process.pid));
  } catch (error) {
    if (owner) { await owner.close(); await fs.rm(lock, { force: true }); }
    throw error;
  } finally {
    await gate.close();
    await fs.unlink(guard);
  }
  return async () => {
    await owner.close();
    await fs.rm(lock, { force: true });
  };
}
