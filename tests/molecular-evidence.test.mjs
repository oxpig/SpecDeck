import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  loadDocument,
  materializedDocument,
  summary,
} from "../plugins/specdeck-dev/src/package.mjs";
import { ReportLibrary } from "../plugins/specdeck-dev/src/report-library.mjs";
import { projectConformer } from "../plugins/specdeck-dev/web/conformer.mjs";
const exec = promisify(execFile);
const fixture = {
  format: "specdeck-viewer-v1",
  id: "identity-proof",
  title: "Molecular evidence",
  molecules: { product: { smiles: "C[C@H](O)CC", label: "Product" } },
  datasets: [
    {
      id: "proton",
      kind: "trace",
      source_ids: [],
      axes: {
        x: { label: "Shift", unit: "ppm" },
        y: { label: "Intensity", unit: null },
      },
      data: { x: [1, 2, 3], y: [0, 2, 0] },
    },
  ],
  views: [
    {
      id: "proton",
      label: "Proton",
      kind: "line",
      series: [{ dataset_id: "proton" }],
    },
  ],
};
const annotation = (id, r) => ({
  id,
  text: id,
  anchor: { dataset_id: "proton", kind: "point", coordinates: { x: [2] } },
  resonances: [{ resonance_id: r, axis: "x" }],
});

test("scientific graph and stereo round trips, hydrogen identity and conformer export", async () => {
  const { stdout, stderr } = await exec(process.execPath, [
    "plugins/specdeck-dev/scripts/science.mjs",
    "python",
    "tests/molecular-graph.py",
  ]);
  assert.match(stderr + stdout, /OK/);
});

test("persisted molecule identities, file export and coordinate updates preserve evidence", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-evidence-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let lib = new ReportLibrary(path.join(dir, "library"));
  let opened = await lib.open({ report: fixture });
  const report_id = opened.report_id;
  const mutate = async (edit) => {
    const receipt = await lib.mutate(report_id, {
      base_revision: opened.revision,
      edit,
    });
    opened.revision = receipt.revision;
    return receipt;
  };
  const m = (await lib.molecule(report_id, "product")).molecule;
  const ch2 = m.atoms.find((a) => a.element === "C" && a.hydrogens === 2);
  const hs = m.atoms.filter(
    (a) => a.element === "H" && a.bonded_to.includes(ch2.id),
  );
  const group = { label: "Methylene protons", atom_ids: hs.map((a) => a.id) };
  await mutate({ molecules: { product: { groups: { methylene: group } } } });
  await mutate({
    resonances: [
      { id: "r1", nucleus: "1H" },
      { id: "r2", nucleus: "1H" },
    ],
    assignment_alternatives: [
      {
        id: "pair",
        alternatives: [
          [
            {
              resonance_id: "r1",
              target: { molecule_id: "product", atom_ids: [hs[0].id] },
            },
            {
              resonance_id: "r2",
              target: { molecule_id: "product", atom_ids: [hs[1].id] },
            },
          ],
          [
            {
              resonance_id: "r1",
              target: { molecule_id: "product", atom_ids: [hs[1].id] },
            },
            {
              resonance_id: "r2",
              target: { molecule_id: "product", atom_ids: [hs[0].id] },
            },
          ],
        ],
      },
    ],
    annotations: [annotation("p1", "r1"), annotation("p2", "r2")],
  });
  let state = await lib.state(report_id);
  assert.equal(state.annotations[0].targets.length, 2);
  assert.equal(state.annotations[0].evidence[0].mode, "paired ambiguity");
  const export_path = path.join(dir, "molecule.json");
  const exported = await lib.molecule(report_id, "product", {
    export_path,
    expected_revision: opened.revision,
  });
  assert.equal(exported.molecule, undefined);
  assert.equal(exported.atom_count, m.atoms.length);
  await assert.rejects(
    lib.molecule(report_id, "product", { export_path }),
    /EEXIST/,
  );
  const script = path.join(dir, "geometry.py"),
    output = path.join(dir, "coordinates.json");
  await fs.writeFile(
    script,
    `import sys\nsys.path.insert(0,${JSON.stringify(path.resolve("plugins/specdeck-dev/scripts"))})\nfrom molecule_io import load_molecule,write_geometry\nfrom rdkit.Chem import AllChem\nr,m=load_molecule(${JSON.stringify(export_path)})\nassert AllChem.EmbedMolecule(m,randomSeed=9)==0\nAllChem.MMFFOptimizeMolecule(m)\nwrite_geometry(r,m,${JSON.stringify(output)},method='ETKDG / MMFF94')\n`,
  );
  await exec(process.execPath, [
    "plugins/specdeck-dev/scripts/science.mjs",
    "python",
    script,
  ]);
  const payload = JSON.parse(await fs.readFile(output, "utf8"));
  const receipt = await mutate(payload);
  assert.match(receipt.warnings[0], /correspondence/);
  state = await lib.state(report_id);
  assert.deepEqual(state.molecules.product.graph, m.graph);
  assert.deepEqual(state.assignment_alternatives[0].id, "pair");
  assert.deepEqual(state.molecules.product.groups.methylene, group);
  // A fresh library reads the same graph, coordinates and evidence from disk.
  lib = new ReportLibrary(path.join(dir, "library"));
  assert.deepEqual(
    (await lib.state(report_id)).molecules.product.graph,
    m.graph,
  );
  const before = opened.revision;
  const swapped = structuredClone(payload),
    coords = swapped.molecules.product.geometry.coordinates;
  [coords[hs[0].id], coords[hs[1].id]] = [coords[hs[1].id], coords[hs[0].id]];
  await assert.rejects(mutate(swapped), /hydrogen correspondence/);
  assert.equal((await lib.inspect(report_id)).revision, before);
  await assert.rejects(
    mutate({
      resonances: [
        {
          id: "r1",
          assignment: {
            mode: "exact",
            targets: [{ molecule_id: "product", atom_ids: [hs[0].id] }],
          },
        },
      ],
    }),
    /both a direct assignment/,
  );
  await assert.rejects(
    lib.mutate(report_id, { base_revision: "stale", edit: payload }),
    /Revision conflict/,
  );
});

test("groups are selections; assignments retain exact, collective and ambiguous meanings", async () => {
  let p = await loadDocument(fixture),
    m = p.molecules.get("product");
  const methyl = m.atoms.find((a) => a.element === "C" && a.hydrogens === 3),
    h = m.atoms
      .filter((a) => a.element === "H" && a.bonded_to.includes(methyl.id))
      .map((a) => a.id);
  const doc = materializedDocument(p);
  doc.molecules.product.groups = { methyl: { atom_ids: h } };
  doc.resonances = [
    {
      id: "methyl",
      assignment: {
        mode: "collective",
        targets: [{ molecule_id: "product", group_id: "methyl" }],
      },
    },
  ];
  doc.annotations = [annotation("m", "methyl")];
  p = await loadDocument(doc);
  assert.deepEqual(summary(p).annotations[0].targets[0].atom_ids, h);
  assert.equal(summary(p).annotations[0].evidence[0].mode, "collective");
  doc.resonances[0].assignment.mode = "exact";
  await assert.rejects(loadDocument(doc), /one atom/);
  doc.resonances[0].assignment.mode = "ambiguous";
  assert.equal(
    summary(await loadDocument(doc)).annotations[0].evidence[0].mode,
    "ambiguous",
  );
  delete doc.molecules.product.groups;
  await assert.rejects(loadDocument(doc), /unknown group/);
});

test("3D projection preserves distances under rotation and moves attached hydrogens independently", () => {
  const c = { a: [0, 0, 0], b: [1, 0, 0], h: [0, 1, 1] };
  const p = projectConformer(c, 0, 0),
    r = projectConformer(c, Math.PI / 2, 0);
  assert.ok(p.b.x > p.a.x);
  assert.ok(Math.abs(r.b.x - r.a.x) < 1e-8);
  assert.ok(p.h.y !== p.a.y);
});
