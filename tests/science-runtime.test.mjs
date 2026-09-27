import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { ensureRuntime, scienceEnvironment, runtimeHome, verifyArchive, runtimeDefinition, runProcess } from "../plugins/specdeck-dev/src/science-runtime.mjs";

const exec = promisify(execFile);
const definition = fileURLToPath(new URL("../plugins/specdeck-dev/runtime/", import.meta.url));
const cli = fileURLToPath(new URL("../plugins/specdeck-dev/scripts/science.mjs", import.meta.url));
async function temporary(t) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-runtime-test-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  return home;
}
// Fake provisioning tests explicitly enable their injected builder, independent of
// the outer suite's offline setting. This builder performs no network access.
const fakeBuild = async ({ python }) => {
  await fs.mkdir(path.dirname(python), { recursive: true });
  await fs.writeFile(python, "fixture interpreter");
};
const fakeCheck = async () => {};

test("science environment isolates ambient Python and uv settings without losing useful host settings", () => {
  const env = scienceEnvironment("/runtime", {
    PATH: "/bin", PYTHONPATH: "/bad", PYTHONHOME: "/wrong", UV_PROJECT_ENVIRONMENT: "/user-env",
    UV_OFFLINE: "1", PIP_INDEX_URL: "https://bad.invalid", VIRTUAL_ENV: "/user-env", CONDA_PREFIX: "/conda", HTTPS_PROXY: "https://proxy.invalid",
  });
  for (const key of ["PYTHONPATH", "PYTHONHOME", "UV_PROJECT_ENVIRONMENT", "UV_OFFLINE", "PIP_INDEX_URL", "VIRTUAL_ENV", "CONDA_PREFIX"]) assert.equal(env[key], undefined);
  assert.equal(env.PATH, "/bin");
  assert.equal(env.HTTPS_PROXY, "https://proxy.invalid");
  assert.equal(env.PYTHONNOUSERSITE, "1");
  assert.equal(runtimeHome({ SPECDECK_SCIENCE_HOME: "/separate" }), path.resolve("/separate"));
});

test("checksum corruption rejects the bootstrap before extraction", () => {
  const bytes = Buffer.from("verified bytes");
  const digest = createHash("sha256").update(bytes).digest("hex");
  verifyArchive(bytes, digest);
  assert.throws(() => verifyArchive(Buffer.from("changed bytes"), digest), /checksum mismatch/);
});

test("cold offline setup does not create a partial runtime", async (t) => {
  const home = await temporary(t);
  await assert.rejects(ensureRuntime({ home, offline: true }), /offline mode/);
  assert.deepEqual(await fs.readdir(home), []);
});

test("activation follows successful checks and a failed repair preserves the active runtime", async (t) => {
  const home = await temporary(t);
  const first = await ensureRuntime({ home, offline: false, build: fakeBuild, check: fakeCheck });
  assert.equal(first.reused, false);
  const pointer = path.join(path.dirname(first.directory), "active.json");
  const accepted = await fs.readFile(pointer, "utf8");
  for (const failure of ["build", "check"]) {
    await assert.rejects(ensureRuntime({ home, offline: false, repair: true,
      build: failure === "build" ? async () => { throw new Error("build failed"); } : fakeBuild,
      check: async () => { throw new Error("check failed"); },
    }), /failed/);
    assert.equal(await fs.readFile(pointer, "utf8"), accepted);
    assert.equal((await fs.readdir(path.dirname(pointer))).filter((name) => name.startsWith("env-")).length, 1);
  }
  const reused = await ensureRuntime({ home, offline: true, build: async () => assert.fail("must not install"), check: fakeCheck });
  assert.equal(reused.directory, first.directory);
  assert.equal(reused.reused, true);
});

test("concurrent setups publish only complete candidates at their permanent paths", async (t) => {
  const home = await temporary(t);
  const completed = new Set();
  const check = async ({ directory }, _, full) => { if (full) completed.add(directory); };
  const results = await Promise.all([1, 2, 3].map(() => ensureRuntime({ home, offline: false, build: fakeBuild, check })));
  const active = await ensureRuntime({ home, offline: true, check });
  assert.ok(completed.has(active.directory));
  assert.ok(results.some((result) => result.directory === active.directory));
  for (const result of results) await fs.access(result.python);
});

test("definition changes select a new environment; plugin relocation does not", async (t) => {
  const home = await temporary(t);
  const copy = path.join(home, "plugin-copy");
  await fs.cp(definition, copy, { recursive: true });
  const original = await runtimeDefinition();
  assert.equal((await runtimeDefinition(copy)).fingerprint, original.fingerprint);
  await fs.appendFile(path.join(copy, "uv.lock"), "\n# changed lock\n");
  assert.notEqual((await runtimeDefinition(copy)).fingerprint, original.fingerprint);
  await assert.rejects(runtimeDefinition(copy, "freebsd", "x64"), /not packaged/);
});

test("doctor diagnoses a missing runtime without provisioning it", async (t) => {
  const home = await temporary(t);
  await assert.rejects(exec(process.execPath, [cli, "runtime", "doctor"], { env: { ...process.env, SPECDECK_SCIENCE_HOME: home } }), (error) => {
    assert.match(error.stderr, /not installed/);
    return error.code === 1;
  });
  assert.deepEqual(await fs.readdir(home), []);
});

test("subprocess API keeps arguments literal and reports failures", async () => {
  const value = "spaces ; $(do-not-execute) ' quoted";
  const result = await runProcess(process.execPath, ["-e", "process.stdout.write(process.argv[1])", value], { capture: true });
  assert.equal(result, value);
  await assert.rejects(runProcess(process.execPath, ["-e", "process.exit(7)"], { capture: true }), /failed \(7\)/);
});
