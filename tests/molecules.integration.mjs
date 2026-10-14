import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadPackage, summary } from "../plugins/specdeck-dev/src/package.mjs";
import {
  loadMolecules,
  validateMolecularView,
  validateTargets,
  checkMoleculeIdentity,
} from "../plugins/specdeck-dev/src/molecules.mjs";
import { matchesTargets } from "../plugins/specdeck-dev/web/molecules.mjs";
import { startServer } from "../plugins/specdeck-dev/src/server.mjs";
const structures = {
  alcohol: { smiles: "CCO", label: "Ethanol" },
  carbonyl: { smiles: "CC=O" },
  acid: { smiles: "CC(=O)O" },
  enol: { smiles: "C=CO" },
  ion: { smiles: "[Na+].[Cl-]" },
  stereo: { smiles: "N[C@@H](C)C(=O)O" },
  mapped: { smiles: "[CH3:7][OH:9]" },
  hydrogen: { smiles: "[H]OC" },
};
let molecules;
test("SMILES drawings preserve stereochemistry, explicit H, charge, maps and atom hit coordinates", async () => {
  molecules = await loadMolecules(structures);
  assert.equal(molecules.get("alcohol").formula, "C2H6O");
  assert.equal(molecules.get("alcohol").atoms.length, 9);
  assert.equal(molecules.get("hydrogen").atoms.length, 6);
  assert.equal(molecules.get("hydrogen").atoms[0].element, "H");
  assert.equal(molecules.get("mapped").atoms[0].map_number, 7);
  assert.match(molecules.get("stereo").canonical_smiles, /@/);
  assert.equal(molecules.get("ion").atoms[0].charge, 1);
  for (const m of molecules.values()) {
    assert.match(m.svg, /^<svg/);
    for (const a of m.atoms)
      assert.ok(a.x >= 0 && a.x <= m.width && a.y >= 0 && a.y <= m.height);
  }
  await assert.rejects(loadMolecules({ bad: { smiles: "C1(" } }), /bad:/);
  await assert.rejects(
    loadMolecules({ bad: { smiles: "CCO arbitrary name" } }),
    /bad:/,
  );
});
test("collections and all scheme forms reuse molecule IDs without imposing chemistry claims", () => {
  validateMolecularView(
    { id: "one", kind: "molecules", molecule_ids: ["alcohol"] },
    molecules,
  );
  validateMolecularView(
    { id: "many", kind: "molecules", molecule_ids: ["alcohol", "acid"] },
    molecules,
  );
  for (const arrow of ["forward", "equilibrium", "reversible"])
    validateMolecularView(
      {
        id: "scheme",
        kind: "scheme",
        steps: [
          { from: ["alcohol"], to: ["carbonyl"], arrow },
          {
            from: ["carbonyl"],
            to: ["acid"],
            label: "Conditions supplied by agent",
          },
        ],
      },
      molecules,
    );
  assert.throws(
    () =>
      validateMolecularView(
        {
          id: "bad",
          kind: "scheme",
          steps: [{ from: ["missing"], to: ["acid"] }],
        },
        molecules,
      ),
    /reference/,
  );
  validateTargets(
    [{ molecule_id: "alcohol", atom_ids: ["a1", "a2"] }],
    molecules,
  );
  validateTargets([{ molecule_id: "alcohol" }], molecules);
  assert.throws(
    () =>
      validateTargets(
        [{ molecule_id: "alcohol", atom_ids: ["a99"] }],
        molecules,
      ),
    /atom_ids/,
  );
  assert.ok(
    matchesTargets(
      { targets: [{ molecule_id: "alcohol", atom_ids: ["a1", "a2"] }] },
      [{ molecule_id: "alcohol", atom_ids: ["a2"] }],
    ),
  );
  assert.ok(
    !matchesTargets(
      { targets: [{ molecule_id: "alcohol", atom_ids: ["a1"] }] },
      [{ molecule_id: "acid", atom_ids: ["a1"] }],
    ),
  );
});
test("molecule-only packages get a default overview; failed publication preserves atom identity", async (t) => {
  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), "specdeck-molecules-test-"),
  );
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "report.json");
  const doc = {
    format: "specdeck-viewer-v1",
    id: "molecular-test",
    title: "Molecules",
    molecules: structures,
  };
  await fs.writeFile(file, JSON.stringify(doc));
  const pkg = await loadPackage(file);
  assert.equal(pkg.views[0].kind, "molecules");
  assert.equal(pkg.datasets.size, 0);
  assert.equal(summary(pkg).molecules.alcohol.atoms[0].id, "a1");
  const same = await loadMolecules({
    ...structures,
    alcohol: { smiles: "CCO", label: "Renamed" },
  });
  checkMoleculeIdentity(pkg, { molecules: same });
  const changed = await loadMolecules({
    ...structures,
    alcohol: { smiles: "OCC" },
  });
  assert.throws(
    () => checkMoleculeIdentity(pkg, { molecules: changed }),
    /new molecule ID/,
  );
  const server = await startServer({
    packagePath: file,
    stateDir: path.join(dir, "state"),
  });
  t.after(() => {
    server.server.closeAllConnections();
    server.server.close();
  });
  const before = await (await fetch(server.info.url + "api/session")).json();
  const response = await fetch(server.info.url + "api/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      base_revision: before.revision,
      package: {
        ...doc,
        molecules: { ...structures, alcohol: { smiles: "OCC" } },
      },
    }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /new molecule ID/);
  assert.equal(
    (await (await fetch(server.info.url + "api/session")).json()).revision,
    before.revision,
  );
});
test("spectral reports gain optional molecules without changing axes; invalid links fail early", async (t) => {
  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), "specdeck-molecule-links-"),
  );
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "report.json");
  const doc = {
    format: "specdeck-viewer-v1",
    id: "links",
    title: "Links",
    molecules: { alcohol: structures.alcohol },
    datasets: [
      {
        id: "d",
        kind: "trace",
        source_ids: [],
        axes: {
          x: { label: "Shift", unit: "ppm", quantity: "nmr_chemical_shift" },
          y: { label: "Intensity", unit: null },
        },
        data: { x: [1, 2, 3], y: [0, 2, 0] },
      },
    ],
    views: [
      {
        id: "molecules",
        kind: "line",
        label: "Proton",
        series: [{ dataset_id: "d" }],
        molecule_ids: [],
      },
    ],
    annotations: [
      {
        id: "peak",
        title: "Test observation", text: "Example",
        anchor: { dataset_id: "d", kind: "point", coordinates: { x: [2] } },
        targets: [{ molecule_id: "alcohol", atom_ids: ["a2"] }],
      },
    ],
  };
  const read = async () => {
    await fs.writeFile(file, JSON.stringify(doc));
    return loadPackage(file);
  };
  const p = await read();
  assert.equal(p.views.length, 2);
  assert.equal(p.views[1].id, "molecules-overview");
  assert.equal(p.views[0].x.direction, "descending");
  assert.deepEqual(p.views[0].molecule_ids, []);
  doc.annotations[0].targets[0].atom_ids = ["a999"];
  await assert.rejects(read(), /atom_ids/);
  delete doc.annotations[0].targets;
  doc.views[0].molecule_ids = ["absent"];
  await assert.rejects(read(), /reference/);
});

test("molecular comments validate targets, survive edits and restart, and protect referenced structures", async (t) => {
  const dir = await fs.mkdtemp(
    path.join(os.tmpdir(), "specdeck-molecular-comments-"),
  );
  const file = path.join(dir, "report.json"),
    stateDir = path.join(dir, "state");
  const doc = {
    format: "specdeck-viewer-v1",
    id: "comments",
    title: "Comments",
    molecules: {
      alcohol: {
        ...structures.alcohol,
        provenance: { source: "reference molecule" },
      },
    },
  };
  await fs.writeFile(file, JSON.stringify(doc));
  let running = await startServer({ packagePath: file, stateDir });
  t.after(async () => {
    running.server.closeAllConnections();
    running.server.close();
    await running.closed;
    await fs.rm(dir, { recursive: true, force: true });
  });
  const request = async (route, method = "GET", body) => {
    const response = await fetch(running.info.url + "api/" + route, {
      method,
      ...(body
        ? {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    return { status: response.status, data: await response.json() };
  };
  let session = (await request("session")).data;
  assert.deepEqual(session.molecules.alcohol.provenance, {
    source: "reference molecule",
  });
  let result = await request("comments", "POST", {
    revision: session.revision,
    text: "Check this atom",
    anchor: { kind: "molecule", molecule_id: "alcohol", atom_ids: ["a1"] },
  });
  assert.equal(result.status, 201);
  const comment = result.data.comment;
  assert.ok(comment.molecule_fingerprint);
  assert.equal(comment.dataset_fingerprint, undefined);
  result = await request("comments", "POST", {
    revision: session.revision,
    text: "Invalid atom",
    anchor: { kind: "molecule", molecule_id: "alcohol", atom_ids: ["a99"] },
  });
  assert.equal(result.status, 400);
  result = await request("comments", "POST", {
    revision: session.revision,
    text: "Whole structure",
    anchor: { kind: "molecule", molecule_id: "alcohol" },
  });
  assert.equal(result.status, 201);
  result = await request("comments/" + comment.id, "PATCH", {
    text: "Edited atom comment",
  });
  assert.equal(result.status, 200);
  result = await request("publish", "POST", {
    base_revision: session.revision,
    package: { ...doc, molecules: { replacement: { smiles: "CCO" } } },
  });
  assert.equal(result.status, 400);
  assert.equal((await request("session")).data.revision, session.revision);
  result = await request("publish", "POST", {
    base_revision: session.revision,
    package: { ...doc, molecules: { alcohol: { smiles: "OCC" } } },
  });
  assert.equal(result.status, 400);
  result = await request("publish", "POST", {
    base_revision: session.revision,
    package: {
      ...doc,
      molecules: {
        alcohol: { ...doc.molecules.alcohol, label: "Renamed ethanol" },
      },
    },
  });
  assert.equal(result.status, 200);
  running.server.closeAllConnections();
  running.server.close();
  await running.closed;
  running = await startServer({ packagePath: file, stateDir });
  assert.equal(
    (await request("comments")).data.find((c) => c.id === comment.id).text,
    "Edited atom comment",
  );
  assert.equal(
    (await request("session")).data.molecules.alcohol.label,
    "Renamed ethanol",
  );
  result = await request("comments/" + comment.id, "DELETE", {});
  assert.equal(result.status, 200);
  assert.ok(!(await request("comments")).data.some((c) => c.id === comment.id));
});
