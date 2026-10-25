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
} from "../plugins/specdeck/src/package.mjs";
import { ReportLibrary } from "../plugins/specdeck/src/report-library.mjs";
import { projectConformer } from "../plugins/specdeck/web/conformer.mjs";
const exec = promisify(execFile);
const fixture = {
  format: "specdeck-report", "schema_version": "2.0.0",
  id: "identity-proof",
  title: "Molecular evidence",
  molecules: { product: { smiles: "C[C@H](O)CC", title: "Product" } },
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
      title: "Proton",
      kind: "line",
      series: [{ dataset_id: "proton" }],
    },
  ],
};
const annotation = (id, r) => ({
  id,
  title: "Test observation", summary: id,
  anchor: { dataset_id: "proton", kind: "point", coordinates: { x: [2] } },
  entities: [{ entity_id: r, axis: "x" }],
});

test("scientific graph and stereo round trips, hydrogen identity and conformer export", async () => {
  const { stdout, stderr } = await exec(process.execPath, [
    "plugins/specdeck/scripts/science.mjs",
    "python",
    "tests/molecular-graph.py",
  ]);
  assert.match(stderr + stdout, /OK/);
});

test("custom depictions preserve stereochemistry and coordination bond direction", async () => {
  const { stdout, stderr } = await exec(process.execPath, [
    "plugins/specdeck/scripts/science.mjs",
    "python",
    "tests/molecule-depiction.py",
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
  await mutate({updates:[{target:{section:'molecules',id:'product'},set:{groups:{methylene:group}}}]});
  await mutate({
    entities: [
      { id: "r1", details:{properties:{nucleus:"1H"}} },
      { id: "r2", details:{properties:{nucleus:"1H"}} },
    ],
    assignment_alternatives: [
      {
        id: "pair",
        alternatives: [
          [
            {
              entity_id: "r1",
              target: { molecule_id: "product", atom_ids: [hs[0].id] },
            },
            {
              entity_id: "r2",
              target: { molecule_id: "product", atom_ids: [hs[1].id] },
            },
          ],
          [
            {
              entity_id: "r1",
              target: { molecule_id: "product", atom_ids: [hs[1].id] },
            },
            {
              entity_id: "r2",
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
  assert.deepEqual(state.annotations[0].targets.map(t => t.mode), ["exact", "exact"]);
  assert.deepEqual(state.annotations[0].targets.map(t => t.alternative_index), [0, 1]);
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
    `import sys\nsys.path.insert(0,${JSON.stringify(path.resolve("plugins/specdeck/scripts"))})\nfrom molecule_io import load_molecule,write_geometry\nfrom rdkit.Chem import AllChem\nr,m=load_molecule(${JSON.stringify(export_path)})\nassert AllChem.EmbedMolecule(m,randomSeed=9)==0\nAllChem.MMFFOptimizeMolecule(m)\nwrite_geometry(r,m,${JSON.stringify(output)},method='ETKDG / MMFF94')\n`,
  );
  await exec(process.execPath, [
    "plugins/specdeck/scripts/science.mjs",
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
  const savedBefore = await fs.readFile(path.join(dir, 'library', report_id, 'current.json'), 'utf8');
  // A valid revised graph must request a new ID, even if the old graph has a
  // hydrogen reference and the replacement omits geometry.
  await assert.rejects(mutate({molecules:{product:{smiles:'C[C@H](N)CC',groups:{methylene:group}}}}), e => {
    assert.equal(e.code, 'molecule_identity_changed');
    assert.match(e.message, /new molecule ID/);
    assert.match(e.recovery, /update references explicitly/);
    return true;
  });
  assert.equal(await fs.readFile(path.join(dir, 'library', report_id, 'current.json'), 'utf8'), savedBefore);
  assert.equal((await lib.inspect(report_id)).revision, before);
  const swapped = structuredClone(payload),
    coords = swapped.updates[0].set.geometry.coordinates;
  [coords[hs[0].id], coords[hs[1].id]] = [coords[hs[1].id], coords[hs[0].id]];
  await assert.rejects(mutate(swapped), /hydrogen correspondence/);
  assert.equal((await lib.inspect(report_id)).revision, before);
  await assert.rejects(
    mutate({
      entities: [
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
  doc.entities = [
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
  doc.entities[0].assignment.mode = "exact";
  await assert.rejects(loadDocument(doc), /one atom/);
  doc.entities[0].assignment.mode = "ambiguous";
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

test("alternative assignments retain complete methyl groups and reject invalid possibilities", async () => {
  const initial = await loadDocument({...fixture, molecules:{product:{smiles:'CN(C)C=O'}}});
  const molecule = initial.molecules.get('product');
  const methyls = molecule.atoms.filter(a => a.element === 'C' && a.hydrogens === 3);
  const groups = methyls.map(c => molecule.atoms.filter(a => a.element === 'H' && a.bonded_to.includes(c.id)).map(a => a.id));
  const doc = materializedDocument(initial);
  doc.molecules.product.groups = {a:{atom_ids:groups[0]}, b:{atom_ids:groups[1]}};
  doc.entities = [{id:'r1'}, {id:'r2'}];
  const pair = (entity_id, group_id) => ({entity_id, target:{molecule_id:'product',group_id}});
  doc.assignment_alternatives = [{id:'pair',alternatives:[
    [pair('r1','a'),pair('r2','b')], [pair('r1','b'),pair('r2','a')],
  ]}];
  doc.annotations = [annotation('p1','r1'),annotation('p2','r2')];
  const state = summary(await loadDocument(doc));
  assert.deepEqual(state.annotations[0].targets.map(t => t.atom_ids), groups);
  assert.deepEqual(state.annotations[0].targets.map(t => t.mode), ['collective','collective']);
  assert.deepEqual(state.annotations[0].targets.map(t => t.alternative_index), [0,1]);
  assert.deepEqual(state.assignment_alternatives, doc.assignment_alternatives);
  const reject = async (change, message) => {
    const broken = structuredClone(doc); change(broken);
    await assert.rejects(loadDocument(broken), message);
  };
  await reject(d => {d.assignment_alternatives[0].alternatives[0][1].target.group_id='a';}, /overlapping/);
  await reject(d => {d.assignment_alternatives[0].alternatives[1]=[
    {entity_id:'r2',target:{molecule_id:'product',atom_ids:[...groups[1]].reverse()}},
    {entity_id:'r1',target:{molecule_id:'product',atom_ids:[...groups[0]].reverse()}},
  ];}, /Repeated assignment/);
  await reject(d => {d.assignment_alternatives[0].alternatives[0][0].target.group_id='missing';}, /unknown group/);
  await reject(d => {d.assignment_alternatives[0].alternatives[0][0].target={molecule_id:'product',atom_ids:[]};}, /atom_ids/);
  await reject(d => {d.entities[0].assignment={mode:'collective',targets:[{molecule_id:'product',group_id:'a'}]};}, /both a direct assignment/);
  // Explicit atom sets have the same semantics as named groups, and survive materialization.
  doc.assignment_alternatives[0].alternatives[0][0].target={molecule_id:'product',atom_ids:groups[0]};
  const reloaded = summary(await loadDocument(materializedDocument(await loadDocument(doc))));
  assert.deepEqual(reloaded.annotations[0].targets.map(t => t.atom_ids), groups);
});


test('saved hydrogen-reference objects ignore key order but reject changed, missing and added correspondence', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-reference-order-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const lib=new ReportLibrary(dir);
  // A persisted reference remains after its conformer is removed.
  const reference={a2:1,a3:-1,a4:1};
  const opened=await lib.open({report:{...fixture,molecules:{product:{smiles:'CCCCO',hydrogen_reference:reference}}}});
  const filename=path.join(dir,opened.report_id,'current.json');
  const before=await fs.readFile(filename,'utf8');
  const reversed=JSON.parse(before);reversed.molecules.product.hydrogen_reference={a4:1,a3:-1,a2:1};
  const receipt=await lib.mutate(opened.report_id,{base_revision:opened.revision,package:reversed},false);
  assert.equal(receipt.revision,opened.revision);
  assert.equal(await fs.readFile(filename,'utf8'),before);
  for(const bad of [{a2:-1,a3:-1,a4:1},{a2:1,a3:-1},{...reference,a99:1}]){
    const candidate=JSON.parse(before);candidate.title='Must not save';candidate.molecules.product.hydrogen_reference=bad;
    await assert.rejects(lib.mutate(opened.report_id,{base_revision:opened.revision,package:candidate},false),e=>e.code==='invalid_geometry');
    assert.equal(await fs.readFile(filename,'utf8'),before);
  }
  assert.deepEqual((await new ReportLibrary(dir).molecule(opened.report_id,'product')).molecule.hydrogen_reference,reference);
});
