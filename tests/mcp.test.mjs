import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const plugin = fileURLToPath(
  new URL("../plugins/specdeck-dev/", import.meta.url),
);
const trace = {
  id: "proton",
  kind: "trace",
  source_ids: [],
  axes: {
    x: { label: "1H", unit: "ppm", quantity: "nmr_chemical_shift" },
    y: { label: "Intensity", unit: null },
  },
  data: { x: [3, 2, 1], y: [0, -2, 3] },
};
const view = {
  id: "proton",
  label: "Signed trace",
  kind: "line",
  series: [{ dataset_id: "proton" }],
};
const fixture = {
  format: "specdeck-viewer-v1",
  id: "protocol-test",
  title: "Protocol test",
  datasets: [trace],
  views: [view],
};
async function clientAt(root = plugin, env = {}) {
  const client = new Client({ name: "specdeck-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, "src/mcp-server.mjs")],
    cwd: os.tmpdir(),
    stderr: "pipe",
    env: { ...process.env, SPECDECK_SCIENCE_OFFLINE: "1", ...env },
  });
  let stderr = "";
  transport.stderr.on("data", (c) => (stderr += c));
  await client.connect(transport);
  return { client, stderr: () => stderr };
}
async function call(client, name, args) {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError, JSON.stringify(r));
  return r.structuredContent.result;
}
async function bad(client, name, args, pattern) {
  const r = await client.callTool({ name, arguments: args });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, pattern);
}
async function stop(url) {
  if (!url) return;
  try {
    await fetch(url + "api/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  } catch {}
}
async function waitStopped(url) {
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(url + "api/inspect");
    } catch {
      return;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("Viewer did not stop");
}

test(
  "bundled MCP installs without node_modules and supports complete report lifecycle",
  { timeout: 60000 },
  async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-mcp-"));
    const copy = path.join(dir, "plugin");
    await fs.cp(plugin, copy, { recursive: true });
    let current,
      c = (await clientAt(copy)).client;
    t.after(async () => {
      await stop(current?.url);
      await c.close();
      await fs.rm(dir, { recursive: true, force: true });
    });
    const icon = c.getServerVersion().icons[0];
    assert.equal(icon.mimeType, "image/png");
    assert.deepEqual(icon.sizes, ["128x128"]);
    assert.match(icon.src, /^data:image\/png;base64,/);
    assert.deepEqual(
      Buffer.from(icon.src.split(",")[1], "base64"),
      await fs.readFile(path.join(copy, "assets/specdeck-icon.png")),
    );
    const tools = (await c.listTools()).tools;
    assert.ok(tools.some((v) => v.name === "add_datasets"));
    assert.equal(
      tools.find((v) => v.name === "inspect_report").annotations.readOnlyHint,
      true,
    );
    assert.equal(
      tools.find((v) => v.name === "write_annotations").annotations
        .readOnlyHint,
      false,
    );
    assert.ok(!tools.some((v) => /python|exec|shell/.test(v.name)));
    const resources = await c.listResources();
    assert.ok(
      resources.resources.some((r) => r.uri === "specdeck://docs/molecules"),
    );
    assert.match(
      (await c.readResource({ uri: "specdeck://docs/molecules" })).contents[0]
        .text,
      /SMILES/,
    );
    const state = path.join(dir, "state");
    current = await call(c, "open_report", {
      report: fixture,
      state_dir: state,
    });
    assert.ok(current.url.startsWith("http://127.0.0.1:"));
    const accepted = () => ({
      viewer_url: current.url,
      expected_revision: current.revision,
    });
    let result = await call(c, "inspect_report", { viewer_url: current.url });
    assert.equal(result.views[0].x.direction, "descending");
    assert.equal(result.datasets[0].data, undefined);
    assert.deepEqual(result.datasets[0].lengths, { x: 3, y: 3 });
    assert.deepEqual(result.datasets[0].bounds, { x: [1, 3], y: [-2, 3] });
    assert.equal(result.datasets[0].axes.x.unit, "ppm");
    result = await call(c, "update_molecules", {
      ...accepted(),
      molecules: {
        ethanol: {
          smiles: "CCO",
          label: "Ethanol",
          provenance: { source: "Authored test" },
        },
      },
    });
    current.revision = result.revision;
    assert.ok(result.views.some((v) => v.kind === "molecules"));
    assert.equal(result.molecules.ethanol.svg, undefined);
    assert.equal(result.molecules.ethanol.atoms, undefined);
    const atoms = await call(c, "inspect_molecule", {
      viewer_url: current.url,
      molecule_id: "ethanol",
    });
    assert.equal(atoms.molecule.atoms[0].id, "a1");
    assert.equal(atoms.molecule.svg, undefined);
    const annotation = {
      id: "peak",
      text: "Illustrative assignment",
      anchor: { kind: "point", dataset_id: "proton", coordinates: { x: [1] } },
      targets: [{ molecule_id: "ethanol", atom_ids: ["a1"] }],
    };
    result = await call(c, "write_annotations", {
      ...accepted(),
      annotations: [annotation],
    });
    current.revision = result.revision;
    const before = current.revision;
    await bad(
      c,
      "write_annotations",
      {
        ...accepted(),
        annotations: [
          {
            ...annotation,
            targets: [{ molecule_id: "ethanol", atom_ids: ["a999"] }],
          },
        ],
      },
      /atom_ids/,
    );
    assert.equal(
      (await call(c, "inspect_report", { viewer_url: current.url })).revision,
      before,
    );
    await bad(
      c,
      "update_molecules",
      { ...accepted(), molecules: { ethanol: { smiles: "OCC" } } },
      /new molecule ID/,
    );
    // Human feedback uses the browser HTTP channel, then the agent reads it over MCP.
    const comment = await fetch(current.url + "api/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        revision: current.revision,
        text: "Please check this atom",
        anchor: { kind: "molecule", molecule_id: "ethanol", atom_ids: ["a1"] },
      }),
    });
    assert.equal(comment.status, 201);
    assert.equal(
      (await call(c, "read_comments", { viewer_url: current.url }))[0].text,
      "Please check this atom",
    );
    await bad(
      c,
      "remove_records",
      {
        ...accepted(),
        remove: { molecules: ["ethanol"], annotations: ["peak"] },
      },
      /unknown molecule|existing molecule/i,
    );
    // Binary import is relative to its fragment and includes new views atomically.
    const data = path.join(dir, "prepared");
    await fs.mkdir(data);
    const b = Buffer.alloc(24);
    [0, 4, 0].forEach((x, i) => b.writeDoubleLE(x, i * 8));
    await fs.writeFile(path.join(data, "y.f64"), b);
    const imported = {
      ...trace,
      id: "ir",
      axes: {
        x: { label: "Wavenumber", unit: "cm-1", quantity: "wavenumber" },
        y: { label: "Absorbance", unit: null },
      },
      data: {
        x: [1000, 1500, 2000],
        y: { file: "y.f64", dtype: "float64-le", length: 3 },
      },
    };
    const fragment = path.join(data, "add.json");
    await fs.writeFile(
      fragment,
      JSON.stringify({
        datasets: [imported],
        views: [
          { ...view, id: "ir", label: "IR", series: [{ dataset_id: "ir" }] },
        ],
      }),
    );
    result = await call(c, "add_datasets", {
      ...accepted(),
      data_path: fragment,
    });
    current.revision = result.revision;
    assert.equal(result.datasets.length, 2);
    const stale = current.revision;
    const updates = await Promise.all([
      c.callTool({
        name: "update_views",
        arguments: { ...accepted(), views: [{ ...view, label: "Writer A" }] },
      }),
      c.callTool({
        name: "update_views",
        arguments: { ...accepted(), views: [{ ...view, label: "Writer B" }] },
      }),
    ]);
    assert.equal(updates.filter((r) => r.isError).length, 1);
    current.revision = (
      await call(c, "inspect_report", { viewer_url: current.url })
    ).revision;
    await bad(
      c,
      "update_views",
      { ...accepted(), expected_revision: stale, views: [view] },
      /Revision conflict/,
    );
    await fs.rm(data, { recursive: true });
    // MCP disconnect leaves the human viewer alive.
    await c.close();
    assert.equal((await fetch(current.url)).status, 200);
    c = (await clientAt(copy)).client;
    assert.equal(
      (await call(c, "inspect_report", { viewer_url: current.url })).revision,
      current.revision,
    );
    const reopened = await call(c, "open_report", {
      report: fixture,
      state_dir: state,
    });
    assert.equal(reopened.reused, true);
    assert.equal(reopened.revision, current.revision);
    await call(c, "close_viewer", { viewer_url: current.url });
    await waitStopped(current.url);
    const disconnected = await c.callTool({ name: "inspect_report", arguments: { viewer_url: current.url } });
    assert.equal(disconnected.isError, true);
    const diagnostic = JSON.parse(disconnected.content[0].text);
    assert.equal(diagnostic.code, "ECONNREFUSED");
    assert.match(diagnostic.recovery, /open_report.*state_dir/);
    current = await call(c, "open_report", {
      package_path: path.join(state, "current.json"),
      state_dir: state,
    });
    assert.equal(
      (await call(c, "inspect_report", { viewer_url: current.url })).datasets
        .length,
      2,
    );
    assert.equal(
      (await call(c, "read_comments", { viewer_url: current.url })).length,
      1,
    );
    const y = new DataView(
      await (await fetch(current.url + "api/arrays/ir/y")).arrayBuffer(),
    );
    assert.equal(y.getFloat64(8, true), 4);
    // Exported report is replaceable through the protocol without losing comments.
    const doc = JSON.parse(
      await fs.readFile(path.join(state, "current.json"), "utf8"),
    );
    doc.title = "Revised";
    result = await call(c, "publish_report", { ...accepted(), report: doc });
    current.revision = result.revision;
    assert.equal(result.title, "Revised");
    result = await call(c, "remove_records", {
      ...accepted(),
      remove: { annotations: ["peak"] },
    });
    current.revision = result.revision;
    assert.equal(result.annotations.length, 0);
    await bad(
      c,
      "open_report",
      { report: { ...fixture, id: "other" }, state_dir: state },
      /different report/,
    );
  },
);

test("MCP rejects invalid representations and remote viewer URLs", async (t) => {
  const { client } = await clientAt();
  t.after(() => client.close());
  const missing = await client.callTool({ name: "open_report", arguments: { package_path: "/definitely-missing-specdeck-input/report.json" } });
  assert.equal(missing.isError, true);
  const detail = JSON.parse(missing.content[0].text);
  assert.equal(detail.code, "ENOENT");
  assert.match(detail.path, /report.json/);
  assert.match(detail.recovery, /path.*exist/);
  await bad(
    client,
    "inspect_report",
    { viewer_url: "https://example.com/" },
    /local HTTP/,
  );
  await bad(
    client,
    "validate_report",
    {
      report: {
        ...fixture,
        datasets: [{ ...trace, data: { x: [1, 2], y: [3] } }],
      },
    },
    /length/,
  );
  await bad(
    client,
    "validate_report",
    { package_path: "/tmp/absent.json", report: fixture },
    /exactly one/,
  );
  await bad(
    client,
    "update_views",
    { viewer_url: "http://127.0.0.1:1/abc/", views: [view] },
    /expected_revision|validation/i,
  );
});

test(
  "running MCP can prepare data and launch a new viewer after installed cache is deleted",
  { timeout: 60000 },
  async (t) => {
    const { brukerFixture } = await import("./fixtures/bruker.mjs");
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-cache-lifetime-"));
    const copy = path.join(dir, "installed");
    await fs.cp(plugin, copy, { recursive: true });
    const client = new Client({ name: "cache-lifetime", version: "1" });
    let opened;
    t.after(async () => {
      await stop(opened?.url);
      await client.close();
      await fs.rm(dir, { recursive: true, force: true });
    });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(copy, "src/mcp-launch.mjs")],
        env: {
          ...process.env,
          SPECDECK_MCP_HOME: path.join(dir, "durable"),
          SPECDECK_SCIENCE_OFFLINE: "1",
        },
      }),
    );
    await fs.rm(copy, { recursive: true, force: true });
    const selected = await brukerFixture(path.join(dir, "input"));
    const prepared = await call(client, "prepare_spectra", {
      sources: [
        { format: "bruker-pdata", path: selected, label: "Signed trace" },
      ],
      output_dir: dir,
    });
    assert.equal(prepared.status, "ready", JSON.stringify(prepared));
    opened = await call(client, "open_report", {
      package_path: prepared.package_path,
      state_dir: path.join(dir, "viewer"),
    });
    const inspected = await call(client, "inspect_report", {
      viewer_url: opened.url,
    });
    assert.equal(inspected.views[0].label, "Signed trace");
    const second = await call(client, "prepare_spectra", {
      sources: [{ format: "bruker-pdata", path: selected, label: "Second trace" }],
      output_dir: dir,
    });
    const added = await call(client, "add_datasets", {
      viewer_url: opened.url,
      expected_revision: inspected.revision,
      data_path: second.package_path,
    });
    assert.equal(added.datasets.length, 2);
    assert.equal(added.views[1].label, "Second trace");
    const docs = await client.readResource({ uri: "specdeck://docs/contract" });
    assert.ok(docs.content ?? docs.contents);
  },
);


test("tool annotations describe overwrites and a cold runtime fails promptly with actionable setup", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-cold-mcp-"));
  const home = path.join(dir, "science");
  const { client } = await clientAt(plugin, { SPECDECK_SCIENCE_HOME: home, SPECDECK_SCIENCE_OFFLINE: "0" });
  let opened;
  t.after(async () => { await stop(opened?.url); await client.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const list = (await client.listTools()).tools;
  for (const name of ["publish_report", "update_molecules", "update_views", "write_annotations", "add_datasets", "remove_records"]) {
    assert.equal(list.find((x) => x.name === name).annotations.destructiveHint, true, name);
  }
  assert.equal(list.find((x) => x.name === "validate_report").annotations.readOnlyHint, true);
  for (const tool of list) assert.equal(tool.annotations.openWorldHint, false, tool.name);
  const before = Date.now();
  const molecular = await client.callTool({ name: "validate_report", arguments: { report: { format: "specdeck-viewer-v1", id: "cold", title: "Cold", molecules: { ethanol: { smiles: "CCO" } } } } });
  assert.equal(molecular.isError, true);
  const failure = JSON.parse(molecular.content[0].text);
  assert.equal(failure.code, "runtime_unavailable");
  assert.deepEqual(failure.setup_command.args.slice(-2), ["runtime", "setup"]);
  assert.ok(path.isAbsolute(failure.setup_command.args[0]));
  assert.ok(Date.now() - before < 5000, "Cold request must not install dependencies");
  const preparation = await call(client, "prepare_spectra", { sources: [{format: "bruker-pdata", path: dir}], output_dir: dir });
  assert.equal(preparation.status, "failed");
  assert.deepEqual(preparation.results[0].setup_command, failure.setup_command);
  await assert.rejects(fs.access(home), (e) => e.code === "ENOENT");
  // The same actionable diagnostic must survive HTTP and detached-child boundaries.
  opened = await call(client, "open_report", {report: fixture, state_dir: path.join(dir,"viewer")});
  const updated = await client.callTool({name:"update_molecules",arguments:{viewer_url:opened.url,expected_revision:opened.revision,molecules:{ethanol:{smiles:"CCO"}}}});
  assert.equal(updated.isError,true);
  assert.equal(JSON.parse(updated.content[0].text).code,"runtime_unavailable");
  assert.ok(JSON.parse(updated.content[0].text).setup_command);
  assert.equal((await call(client,"inspect_report",{viewer_url:opened.url})).revision,opened.revision);
  await bad(client,"add_datasets",{viewer_url:opened.url,expected_revision:opened.revision,datasets:[trace],base_dir:"relative"},/base_dir must be absolute/);
  await bad(client,"validate_report",{package_path:path.join(dir,"unused.json"),base_dir:dir},/base_dir applies only/);
});
