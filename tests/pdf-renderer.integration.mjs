// Opt-in: uses the managed scientific runtime, including Typst and RDKit.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const exec = promisify(execFile);
const plugin = fileURLToPath(new URL('../plugins/specdeck/', import.meta.url));
const cli = path.join(plugin, 'scripts/pdf.mjs');
const call = args => exec(process.execPath, [cli, ...args], {timeout: 200000});
async function workspace(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'specdeck-pdf spaces-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}
test('approved starter compiles to PDF and PNG; bad source preserves existing output', {timeout: 200000}, async t => {
  const dir = await workspace(t), src = path.join(dir, 'report.typ');
  await fs.copyFile(path.join(plugin, 'skills/create-scientific-report/assets/starter/report.typ'), src);
  await call(['build', src, '--update-reference']);
  let pdf = await fs.readFile(path.join(dir, 'report.pdf')); const png = await fs.readFile(path.join(dir, 'pages/page-1.png'));
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  await call(['build', src, '--check']);
  pdf = await fs.readFile(path.join(dir, 'report.pdf')); // latest successful build includes its creation timestamp
  await fs.writeFile(src, '#this-does-not-exist()');
  await assert.rejects(call(['build', src]), /unknown variable/);
  assert.deepEqual(await fs.readFile(path.join(dir, 'report.pdf')), pdf);
  assert.deepEqual(await fs.readFile(path.join(dir, 'pages/page-1.png')), png);
  assert.equal((await fs.readdir(dir)).some(n => n.startsWith('.specdeck-')), false);
});
test('preview safely quotes filenames; build retains unrelated files in pages/', {timeout: 200000}, async t => {
  const dir = await workspace(t), svg = path.join(dir, 'quoted " figure.svg');
  await fs.writeFile(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="20pt" height="10pt"><rect width="20" height="10" fill="teal"/></svg>');
  await call(['build', svg]);
  assert.equal((await fs.readFile(svg.replace('.svg', '.png'))).subarray(1, 4).toString(), 'PNG');
  const src = path.join(dir, 'report.typ');
  await fs.writeFile(src, 'Hello');
  await fs.mkdir(path.join(dir, 'pages'));
  await fs.writeFile(path.join(dir, 'pages/notes.txt'), 'keep');
  await assert.rejects(call(['build', src]), /contains files other than generated/);
  assert.equal(await fs.readFile(path.join(dir, 'pages/notes.txt'), 'utf8'), 'keep');
});
test('molecule export uses saved custom coordinates and stereo from shared depiction code', {timeout: 200000}, async t => {
  const dir = await workspace(t);
  const script = `import json,sys\nfrom pathlib import Path\nsys.path.insert(0,sys.argv[1])\nfrom draw_molecules import depict\nfrom molecule_model import graph_from_smiles,from_graph\nfrom rdkit import Chem\nfrom rdkit.Chem import rdDepictor\nm=Chem.RemoveHs(from_graph(graph_from_smiles('N[C@@H](C)C(=O)O')))\nrdDepictor.Compute2DCoords(m)\nc=m.GetConformer()\nrecord={'smiles':'N[C@@H](C)C(=O)O','depiction':{'coordinates':{a.GetProp('_SpecDeckID'):[-c.GetAtomPosition(a.GetIdx()).x,c.GetAtomPosition(a.GetIdx()).y] for a in m.GetAtoms()}}}\nPath(sys.argv[2]+'/report.json').write_text(json.dumps({'molecules':{'custom':record}}))\nPath(sys.argv[2]+'/viewer.svg').write_text(depict(record)['svg'])\n`;
  await fs.writeFile(path.join(dir, 'fixture.py'), script);
  await exec(process.execPath, [path.join(plugin,'scripts/science.mjs'), 'python', path.join(dir,'fixture.py'), path.join(plugin,'src'), dir], {timeout: 200000});
  await call(['molecules', dir, 'custom', '--out', path.join(dir, 'figs')]);
  const original = await fs.readFile(path.join(dir,'viewer.svg'),'utf8'), printed = await fs.readFile(path.join(dir,'figs/custom.svg'),'utf8');
  const paths = s => s.match(/<path\b[^>]*>/g);
  assert.deepEqual(paths(printed), paths(original));
  assert.match(printed, /width='[\d.]+pt'/);
  await assert.rejects(call(['molecules', dir, '../custom', '--out', path.join(dir,'figs')]), /Invalid molecule ID/);
});

test('PDF-only molecule highlights validate selections and preserve saved drawings', {timeout: 200000}, async () => {
  await exec(process.execPath, [path.join(plugin, 'scripts/science.mjs'), 'python', fileURLToPath(new URL('./test_pdf_highlights.py', import.meta.url))], {timeout: 200000});
});

test('PDF-only atom numbering preserves geometry and validates print offsets', {timeout: 200000}, async () => {
  await exec(process.execPath, [path.join(plugin, 'scripts/science.mjs'), 'python', fileURLToPath(new URL('./test_pdf_numbering.py', import.meta.url))], {timeout: 200000});
});
