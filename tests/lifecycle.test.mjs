import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { startServer } from "../plugins/specdeck/src/server.mjs";
const plugin = fileURLToPath(
  new URL("../plugins/specdeck/", import.meta.url),
);
import { openReport } from "../plugins/specdeck/src/viewer-client.mjs";
async function setup(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-lifecycle-"));
  const doc = {
    format: "specdeck-report", "schema_version": "2.0.0",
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
        title: "Trace",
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
  const routes = [
    "",
    "error-notice.mjs", "app.mjs", "table-view.mjs", "table-model.mjs",
    "image-view.mjs",
    "series-display.mjs",
    "spectral-selection.mjs",
    "view-links.mjs",
    "view-ranges.mjs",
    "observation-display.mjs",
    "plot-style.mjs",
    "view-groups.mjs",
    "view-group-model.mjs",
    "transport.mjs",
    "chat-selection.mjs", "selection-evidence.mjs",
    "viewer-session.mjs",
    "geometry.mjs",
    "data-loader.mjs",
    "integration.mjs",
    "molecules.mjs", "molecule-notes.mjs", "molecule-drawing.mjs",
    "scheme-model.mjs",
    "scheme-geometry.mjs",
    "scheme-contract.mjs",
    "scheme-measure.mjs",
    "scheme-placement.mjs",
    "scheme-labels.mjs",
    "scheme-routing.mjs",
    "scheme-diagnostics.mjs",
    "scheme-layout.mjs",

    "scheme-svg.mjs",
    "scheme-view.mjs",
    "conformer.mjs",
    "molecule-highlight.mjs",
    "molecule-stage.mjs",
    "paged-panel.mjs",
    "styles.css", "theme.css", "theme.mjs",
    "viewer.css",
    "molecules.css",
  ];
  const before = await Promise.all(
    routes.map(async (route) => {
      const r = await fetch(running.info.url + route);
      assert.equal(r.status, 200);
      const text = await r.text();
      assert.ok(text.length > 0);
      return text;
    }),
  );
  // Resolve imports as a browser does: moving a shared module must not escape
  // the token-scoped asset root or leave an unserved dependency behind.
  for (const [i, route] of routes.entries()) {
    if (!route.endsWith('.mjs')) continue;
    for (const match of before[i].matchAll(/(?:from\s*|import\s*\()(["'])(\.[^"']+)\1/g)) {
      const dependency = new URL(match[2], running.info.url + route);
      assert.ok(dependency.href.startsWith(running.info.url), dependency.href);
      assert.ok(routes.includes(dependency.href.slice(running.info.url.length)), `Missing asset retention check: ${dependency.href}`);
    }
  }
  await fs.rm(copy, { recursive: true, force: true });
  for (const [i, route] of routes.entries()) {
    const r = await fetch(running.info.url + route);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), before[i]);
  }
  assert.equal((await fetch(running.info.url + "not-an-asset")).status, 404);
});
test("Session launcher reuses only the same report and returns its current revision", async (t) => {
  const f = await setup(t),
    running = await startServer(f);
  f.setRunning(running);
  const changed = structuredClone(f.doc);
  changed.views[0].title = "Published";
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
  const args = { package_path: f.packagePath, state_dir: f.stateDir };
  const result = await openReport(args);
  assert.equal(result.reused, true);
  assert.equal(result.revision, published.revision);
  assert.equal(result.url, running.info.url);
  const other = { ...f.doc, id: "second" };
  await fs.writeFile(f.packagePath, JSON.stringify(other));
  await assert.rejects(openReport(args), (e) => {
    assert.match(e.message, /different report/);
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

test("failed viewer child startup exits and releases its state lock", async (t) => {
  const f = await setup(t),
    running = await startServer(f);
  f.setRunning(running);
  const otherState = path.join(f.dir, "occupied-port");
  await assert.rejects(
    openReport({
      package_path: f.packagePath,
      state_dir: otherState,
      port: Number(new URL(running.info.url).port),
    }),
    (e) => {
      assert.match(e.message, /Viewer startup failed:.*EADDRINUSE/);
      assert.equal(e.code, "EADDRINUSE");
      assert.equal(e.syscall, "listen");
      return true;
    },
  );
  await assert.rejects(
    fs.stat(path.join(otherState, "server.lock")),
    (e) => e.code === "ENOENT",
  );
  assert.equal((await fetch(running.info.url)).status, 200);
});

test("launcher cleans its temporary input when log creation fails", async (t) => {
  const f = await setup(t);
  await fs.mkdir(path.join(f.stateDir, "server.log"), { recursive: true });
  await assert.rejects(
    openReport({ package_path: f.packagePath, state_dir: f.stateDir }),
  );
  assert.deepEqual(await fs.readdir(f.stateDir), ["server.log"]);
});


test("invalid owner records are actionable and never interpreted as process groups", async (t) => {
  const f = await setup(t);
  await fs.mkdir(f.stateDir);
  const lock = path.join(f.stateDir, "server.lock");
  for (const owner of ["", "0", "-1", "not-a-pid"]) {
    await fs.writeFile(lock, owner);
    await assert.rejects(startServer(f), (e) => e.code === "invalid_viewer_lock" && e.path === lock);
    assert.equal(await fs.readFile(lock, "utf8"), owner);
  }
});

test("report snapshots and access tokens are private on POSIX", { skip: process.platform === "win32" }, async (t) => {
  const f = await setup(t), running = await startServer(f);
  f.setRunning(running);
  for (const file of ["current.json", "server.json", "server.lock"]) {
    assert.equal((await fs.stat(path.join(f.stateDir, file))).mode & 0o777, 0o600);
  }
  assert.equal((await fs.stat(f.stateDir)).mode & 0o777, 0o700);
});

test("simultaneous report opens converge on one healthy viewer", async (t) => {
  const f = await setup(t);
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => openReport({ package_path: f.packagePath, state_dir: f.stateDir })));
  const opened = results.filter((r) => r.status === "fulfilled").map((r) => r.value);
  t.after(async () => {
    for (const url of new Set(opened.map((r) => r.url))) {
      await fetch(url + "api/stop", { method: "POST", body: "{}" });
    }
    for (let i = 0; i < 100; i++) {
      try { await fs.access(path.join(f.stateDir, "server.lock")); }
      catch (e) { if (e.code === "ENOENT") break; throw e; }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  });
  assert.equal(opened.length, 6, results.map((r) => r.reason?.message).join("; "));
  assert.equal(new Set(opened.map((r) => r.url)).size, 1);
  assert.equal(opened.filter((r) => !r.reused).length, 1);
  assert.equal((await fetch(opened[0].url)).status, 200);
});


test("simultaneous stale-lock recovery admits only one writer", async (t) => {
  const f = await setup(t);
  await fs.mkdir(f.stateDir);
  // Obtain a genuine exited PID without relying on a guessed unused number.
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await new Promise((resolve, reject) => { child.once("exit", resolve); child.once("error", reject); });
  await fs.writeFile(path.join(f.stateDir, "server.lock"), String(child.pid));
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => startServer(f)));
  const running = results.filter((r) => r.status === "fulfilled");
  for (const r of running) t.after(async () => { r.value.server.close(); await r.value.closed; });
  assert.equal(running.length, 1);
  assert.ok(results.filter((r) => r.status === "rejected").every((r) => r.reason.code === "viewer_state_locked"));
  assert.equal((await fetch(running[0].value.info.url)).status, 200);
  await assert.rejects(fs.access(path.join(f.stateDir, "server.lock.guard")), (e) => e.code === "ENOENT");
});

test("interrupted recovery guards are diagnosed without deleting ownership records", async (t) => {
  const f = await setup(t);
  await fs.mkdir(f.stateDir);
  const guard = path.join(f.stateDir, "server.lock.guard");
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await new Promise((resolve, reject) => { child.once("exit", resolve); child.once("error", reject); });
  await fs.writeFile(guard, String(child.pid));
  await assert.rejects(startServer(f), (e) => e.code === "invalid_viewer_lock" && e.path === guard);
  assert.equal(await fs.readFile(guard, "utf8"), String(child.pid));
});

test("viewer enforces local origin, host and capability boundaries", async (t) => {
  const f = await setup(t), running = await startServer(f);
  f.setRunning(running);
  const page = await fetch(running.info.url);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const base = new URL(running.info.url);
  assert.equal((await fetch(base.origin + "/wrong-token/api/session")).status, 404);
  const denied = await fetch(running.info.url + "api/publish", {
    method: "POST",
    headers: { Origin: "https://example.org", "Content-Type": "application/json" },
    body: JSON.stringify({ base_revision: running.info.revision, package: { ...f.doc, title: "Forbidden" } }),
  });
  assert.equal(denied.status, 400);
  assert.match((await denied.json()).error, /Cross-origin/);
  const http = await import("node:http");
  const hostile = await new Promise((resolve, reject) => {
    http.get(running.info.url + "api/session", { headers: { Host: "example.org" } }, (res) => {
      res.resume();
      res.on("end", () => resolve(res.statusCode));
    }).on("error", reject);
  });
  assert.equal(hostile, 400);
  const session = await (await fetch(running.info.url + "api/session")).json();
  assert.equal(session.revision, running.info.revision);
  assert.equal(session.title, f.doc.title);
});
