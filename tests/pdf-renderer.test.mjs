import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const exec = promisify(execFile);
const renderer = fileURLToPath(new URL('../plugins/specdeck/skills/create-scientific-report/scripts/figures/figure.mjs', import.meta.url));
async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'specdeck-print spaces-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  await fs.mkdir(path.join(dir, 'export'));
  const data = {};
  for (const [axis, values] of Object.entries({x: [0, 1, 2, 3, 4], y: [0, 1, 4, 1, 0]})) {
    const bytes = Buffer.alloc(values.length * 8);
    values.forEach((v, i) => bytes.writeDoubleLE(v, i * 8));
    await fs.writeFile(path.join(dir, 'export', axis + '.bin'), bytes);
    data[axis] = {file: axis + '.bin', dtype: 'float64-le', length: values.length, sha256: createHash('sha256').update(bytes).digest('hex')};
  }
  const report = {id: 'test', annotations: [], datasets: [{id: 'd', kind: 'trace', data,
    axes: {x: {label: '1H', unit: 'ppm', quantity: 'nmr_chemical_shift'}, y: {label: 'Intensity', unit: null}}}],
    views: [{id: 'v', kind: 'line', title: 'Proton <test>', series: [{dataset_id: 'd'}]}]};
  await fs.writeFile(path.join(dir, 'export/report.json'), JSON.stringify(report));
  const config = {export: 'export', figures: [{name: 'spectrum', size: 'column', height: 50, panels: [{view: 'v', x: [0, 4]}]}]};
  const run = async () => {await fs.writeFile(path.join(dir, 'figures.json'), JSON.stringify(config)); return exec(process.execPath, [renderer, path.join(dir, 'figures.json')], {timeout: 30000});};
  return {dir, report, config, run};
}
test('native print exporter preserves NMR direction, physical sizing and escaped titles', async t => {
  const f = await fixture(t);
  await f.run();
  const svg = await fs.readFile(path.join(f.dir, 'figs/spectrum.svg'), 'utf8');
  const width = Number(svg.match(/width="([\d.]+)pt"/)[1]);
  assert.ok(Math.abs(width * 25.4 / 72 - 90.5) < .01);
  assert.match(svg, /Proton &lt;test>/);
  f.config.figures[0].panels[0].x = [4, 0];
  await f.run();
  assert.equal(await fs.readFile(path.join(f.dir, 'figs/spectrum.svg'), 'utf8'), svg);
  f.config.figures[0].size = 'full';
  await f.run();
  const full = await fs.readFile(path.join(f.dir, 'figs/spectrum.svg'), 'utf8');
  assert.ok(Math.abs(Number(full.match(/width="([\d.]+)pt"/)[1]) * 25.4 / 72 - 187) < .01);
});
test('corrupt numerical data is rejected', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.dir, 'export/y.bin'), Buffer.alloc(40));
  await assert.rejects(f.run, /checksum/);
});
test('dataset paths cannot escape an export, even through symlinks', async t => {
  const f = await fixture(t);
  await fs.copyFile(path.join(f.dir, 'export/x.bin'), path.join(f.dir, 'outside.bin'));
  f.report.datasets[0].data.x.file = '../outside.bin';
  await fs.writeFile(path.join(f.dir, 'export/report.json'), JSON.stringify(f.report));
  await assert.rejects(f.run, /Dataset path leaves/);
  if (process.platform !== 'win32') {
    await fs.symlink('../outside.bin', path.join(f.dir, 'export/link.bin'));
    f.report.datasets[0].data.x.file = 'link.bin';
    await fs.writeFile(path.join(f.dir, 'export/report.json'), JSON.stringify(f.report));
    await assert.rejects(f.run, /Dataset path leaves/);
  }
});
test('invalid figure names and unknown views fail without writing outside output', async t => {
  const f = await fixture(t);
  f.config.figures[0].name = '../escape';
  await assert.rejects(f.run, /Invalid or duplicate figure name/);
  await assert.rejects(fs.access(path.join(f.dir, 'escape.svg')));
  f.config.figures[0].name = 'spectrum';
  f.config.figures[0].panels[0].view = 'missing';
  await assert.rejects(f.run, /No view "missing"/);
});
