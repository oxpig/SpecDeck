import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { startServer } from "../plugins/specdeck-dev/src/server.mjs";
const run = promisify(execFile);
const plugin = fileURLToPath(
  new URL("../plugins/specdeck-dev/", import.meta.url),
);
const cli = path.join(plugin, "scripts/specdeck.mjs");
async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-lifecycle-"));
  const doc = {
    format: "specdeck-viewer-v1",
    id: "first",
    title: "First",
    sources: [],
    datasets: [
      {
        id: "trace",
        kind: "trace",
        source_ids: [],
        axes: { x: { label: "x", unit: null }, y: { label: "y", unit: null } },
        data: { x: [1, 2, 3], y: [1, -2, 1] },
      },
    ],
    views: [
      {
        id: "trace",
        label: "Trace",
        kind: "line",
        series: [{ dataset_id: "trace" }],
      },
    ],
    annotations: [],
  };
  const packagePath = path.join(dir, "report.json"),
    stateDir = path.join(dir, "state");
  await fs.writeFile(packagePath, JSON.stringify(doc));
  let running;
  t.after(async () => {
    if (running) {
      running.server.closeAllConnections();
      running.server.close();
      await running.closed;
    }
    await fs.rm(dir, { recursive: true, force: true });
  });
  return { dir, doc, packagePath, stateDir, setRunning: (r) => (running = r) };
}
test("running viewer retains its frontend after plugin cache replacement", async (t) => {
  const f = await setup(t),
    copy = path.join(f.dir, "plugin");
  await fs.cp(plugin, copy, { recursive: true });
  const { startServer: copiedStart } = await import(
    pathToFileURL(path.join(copy, "src/server.mjs"))
  );
  const running = await copiedStart(f);
  f.setRunning(running);
  const routes = ["", "app.mjs", "geometry.mjs", "data-loader.mjs", "integration.mjs", "styles.css", "viewer.css"];
  const before = await Promise.all(
    routes.map(async (route) => {
      const r = await fetch(running.info.url + route);
      assert.equal(r.status, 200);
      const text = await r.text();
      assert.ok(text.length > 0);
      return text;
    }),
  );
  await fs.rm(copy, { recursive: true, force: true });
  for (const [i, route] of routes.entries()) {
    const r = await fetch(running.info.url + route);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), before[i]);
  }
  assert.equal((await fetch(running.info.url + "not-an-asset")).status, 404);
});
test("CLI reuses only the same report and returns its current revision", async (t) => {
  const f = await setup(t),
    running = await startServer(f);
  f.setRunning(running);
  const changed = structuredClone(f.doc);
  changed.views[0].label = "Published";
  const r = await fetch(running.info.url + "api/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      base_revision: running.info.revision,
      package: changed,
    }),
  });
  assert.equal(r.status, 200);
  const published = await r.json();
  assert.notEqual(published.revision, running.info.revision);
  const args = [
    cli,
    "launch",
    "--package",
    f.packagePath,
    "--state",
    f.stateDir,
  ];
  const result = JSON.parse((await run(process.execPath, args)).stdout);
  assert.equal(result.reused, true);
  assert.equal(result.revision, published.revision);
  assert.equal(result.url, running.info.url);
  const other = { ...f.doc, id: "second" };
  await fs.writeFile(f.packagePath, JSON.stringify(other));
  await assert.rejects(run(process.execPath, args), (e) => {
    assert.match(e.stderr, /different report/);
    return true;
  });
  assert.equal(
    (await (await fetch(running.info.url + "api/session")).json()).id,
    "first",
  );
});
test("startup metadata failure releases socket and lock and cleans temporary files", async (t) => {
  const f = await setup(t);
  await fs.mkdir(path.join(f.stateDir, "server.json"), { recursive: true });
  await assert.rejects(startServer(f));
  assert.deepEqual(await fs.readdir(f.stateDir), ["server.json"]);
  await fs.rm(path.join(f.stateDir, "server.json"), { recursive: true });
  const running = await startServer(f);
  f.setRunning(running);
  assert.equal((await fetch(running.info.url)).status, 200);
  running.server.close();
  await running.closed;
  await assert.rejects(
    fs.stat(path.join(f.stateDir, "server.lock")),
    (e) => e.code === "ENOENT",
  );
});

test("failed CLI child startup exits and releases its state lock", async (t) => {
  const f = await setup(t),
    running = await startServer(f);
  f.setRunning(running);
  const otherState = path.join(f.dir, "occupied-port");
  await assert.rejects(
    run(
      process.execPath,
      [
        cli,
        "launch",
        "--package",
        f.packagePath,
        "--state",
        otherState,
        "--port",
        new URL(running.info.url).port,
      ],
      { timeout: 5000 },
    ),
    (e) => {
      assert.match(e.stderr, /Viewer exited/);
      return true;
    },
  );
  await assert.rejects(
    fs.stat(path.join(otherState, "server.lock")),
    (e) => e.code === "ENOENT",
  );
  assert.equal((await fetch(running.info.url)).status, 200);
});
