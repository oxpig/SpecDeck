// Opt-in, networked cold-install test. Run on each native release platform:
// node --test tests/science-runtime.integration.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const plugin = process.env.SPECDECK_TEST_PLUGIN || fileURLToPath(new URL("../plugins/specdeck/", import.meta.url));
const cli = path.join(plugin, "scripts", "science.mjs");
function call(args, env, input = "") {
  return new Promise((resolve, reject) => {
    // POSIX exercises bundled Node discovery; Windows cmd startup is covered by installation.test.mjs.
    const command = process.platform === 'win32' ? process.execPath : '/bin/sh';
    const argv = process.platform === 'win32' ? [cli, ...args] : [path.join(plugin, 'scripts/science'), ...args];
    const child = spawn(command, argv, { env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

test("cold plugin installation, real science checks, offline reuse and Python passthrough", { timeout: 300000 }, async (t) => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-science-cold-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const env = { ...process.env, CODEX_MCP_NODE_PATH: process.execPath,
    PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin', SPECDECK_SCIENCE_HOME: home, SPECDECK_SCIENCE_OFFLINE: "0",
    PYTHONHOME: path.join(home, "must-not-use"), PYTHONPATH: path.join(home, "must-not-use"),
    UV_PROJECT_ENVIRONMENT: path.join(home, "must-not-use"), VIRTUAL_ENV: path.join(home, "must-not-use"),
  };
  // First scientific use, without a setup command, is the normal skill route.
  const first = await call(["python", "-c", "import sys; print(sys.executable)"], env);
  assert.equal(first.code, 0, first.stderr);
  const interpreter = first.stdout.trim();
  assert.ok(interpreter.startsWith(home + path.sep));
  env.SPECDECK_SCIENCE_OFFLINE = "1";
  const diagnosis = await call(["runtime", "doctor"], env);
  assert.equal(diagnosis.code, 0, diagnosis.stderr);
  const info = JSON.parse(diagnosis.stdout);
  assert.equal(info.python, interpreter);
  assert.equal(info.checks, "scientific");
  assert.deepEqual(Object.keys(info.versions).sort(), ["matplotlib", "msgpack", "nmrespy", "nmrglue", "numpy", "pillow", "rdkit", "scipy", "typst"]);
  const literal = "spaces ; $(literal) ' argument";
  const output = await call(["python", "--", "-c", "import sys, os, json; print(json.dumps([sys.argv[1],sys.stdin.read(),os.getcwd()])); sys.exit(23)", literal], env, "input\n");
  assert.equal(output.code, 23, output.stderr);
  assert.deepEqual(JSON.parse(output.stdout), [literal, "input\n", process.cwd()]);
  assert.doesNotMatch(output.stderr, /preparing the isolated/);
  await assert.rejects(fs.access(path.join(home, "must-not-use")), { code: "ENOENT" });
});
