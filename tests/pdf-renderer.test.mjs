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

test('PDF labels are escaped, deterministic, positioned and recorded without modifying data', async t => {
  const f=await fixture(t), panel=f.config.figures[0].panels[0];
  panel.y=[0,8]; panel.labels=[{x:2,text:'H-α <2>',leader:true},{x:2.02,text:'H-β',offset_mm:[5,-2],color:'grey'}];
  const before=await fs.readFile(path.join(f.dir,'export/report.json'));
  await f.run();
  const svg=await fs.readFile(path.join(f.dir,'figs/spectrum.svg'),'utf8');
  assert.match(svg,/H-α &lt;2>/); assert.match(svg,/data-pdf-labels/);
  const manifest=JSON.parse(await fs.readFile(path.join(f.dir,'figs/figures.manifest.json'))).figures[0].panels[0];
  assert.equal(manifest.labels.length,2); assert.equal(manifest.labels[0].dataset_id,'d');
  assert.equal(manifest.integrals,0);
  await f.run(); assert.equal(await fs.readFile(path.join(f.dir,'figs/spectrum.svg'),'utf8'),svg);
  assert.deepEqual(await fs.readFile(path.join(f.dir,'export/report.json')),before);
  panel.labels=[{x:2,text:'bad',offset_mm:[Infinity,0]}]; await assert.rejects(f.run,/offset_mm/);
  panel.labels=[{x:2,text:'bad',typo:true}]; await assert.rejects(f.run,/unknown field/);
});

test('inside legends retain coloured traces and can be moved outside or hidden',async t=>{
  const f=await fixture(t);
  f.report.datasets.push({...f.report.datasets[0],id:'d2'});
  f.report.views[0].series=[{dataset_id:'d',label:'First',style:{color:'#315BA8'}},{dataset_id:'d2',label:'Second',style:{color:'#E88022'}}];
  await fs.writeFile(path.join(f.dir,'export/report.json'),JSON.stringify(f.report));
  await f.run();
  let svg=await fs.readFile(path.join(f.dir,'figs/spectrum.svg'),'utf8');
  assert.match(svg,/data-pdf-legend="inside"/); assert.match(svg,/#315BA8/); assert.match(svg,/#E88022/);
  f.config.figures[0].legend='panel'; await f.run();
  svg=await fs.readFile(path.join(f.dir,'figs/spectrum.svg'),'utf8'); assert.doesNotMatch(svg,/data-pdf-legend/); assert.match(svg,/First/);
  f.config.figures[0].legend='none'; await f.run();
  svg=await fs.readFile(path.join(f.dir,'figs/spectrum.svg'),'utf8'); assert.doesNotMatch(svg,/>First</); assert.match(svg,/#315BA8/);
  f.config.figures[0].panels[0].labels=[{x:2,text:'ambiguous'}]; await assert.rejects(f.run,/dataset_id/);
  f.config.figures[0].panels[0].labels=[{x:2,text:'specific',dataset_id:'d2'}]; await f.run();
});

test('contour labels use both axes; diamonds are opt-in and panels remain independent',async t=>{
  const f=await fixture(t), d=f.report.datasets[0];
  const values=Array.from({length:25},(_,i)=>i===12?5:0), bytes=Buffer.alloc(200);
  values.forEach((v,i)=>bytes.writeDoubleLE(v,i*8)); await fs.writeFile(path.join(f.dir,'export/z.bin'),bytes);
  d.kind='grid'; d.data.y=d.data.x; d.data.z={file:'z.bin',length:25,dtype:'float64-le',sha256:createHash('sha256').update(bytes).digest('hex')};
  d.axes.y={label:'13C',unit:'ppm',quantity:'nmr_chemical_shift'}; d.axes.z={label:'Intensity',unit:null};
  f.report.views[0].kind='contour';
  f.report.annotations=[{id:'a',title:'Peak',classification:'analyte',anchor:{dataset_id:'d',kind:'point',coordinates:{x:[2],y:[2]}}}];
  await fs.writeFile(path.join(f.dir,'export/report.json'),JSON.stringify(f.report));
  const p=f.config.figures[0].panels[0]; p.y=[0,4]; p.labels=[{x:2,y:2,text:'H-2/C-4',offset_mm:[2,-2]}];
  f.config.figures[0].panels.push({...p,observations:true,labels:[{x:3,y:1,text:'H-3/C-5'}]});
  await f.run();
  const manifest=JSON.parse(await fs.readFile(path.join(f.dir,'figs/figures.manifest.json'))).figures[0].panels;
  assert.equal(manifest[0].observations,0);assert.equal(manifest[1].observations,1);
  assert.equal(manifest[0].labels[0].leader,true); assert.equal(manifest[1].labels[0].text,'H-3/C-5');
  delete p.labels[0].y; await assert.rejects(f.run,/finite x and y/);
});

test('integral curves are hidden by default and restored explicitly without losing diamonds',async t=>{
  const f=await fixture(t);
  f.report.annotations=[{id:'a',title:'Integral',classification:'analyte',anchor:{dataset_id:'d',kind:'region',coordinates:{x:[1,3]}},integral:{mode:'computed',baseline:{kind:'none'}}}];
  await fs.writeFile(path.join(f.dir,'export/report.json'),JSON.stringify(f.report));
  const read=async()=>JSON.parse(await fs.readFile(path.join(f.dir,'figs/figures.manifest.json'))).figures[0].panels[0];
  await f.run();let m=await read();assert.equal(m.integrals,0);assert.equal(m.observations,1);
  const hidden=await fs.readFile(path.join(f.dir,'figs/spectrum.svg'),'utf8');
  f.config.figures[0].panels[0].integrals=true;await f.run();m=await read();assert.equal(m.integrals,1);assert.equal(m.observations,1);
  assert.notEqual(await fs.readFile(path.join(f.dir,'figs/spectrum.svg'),'utf8'),hidden);
  f.config.figures[0].panels[0].observations=false;await f.run();m=await read();assert.equal(m.integrals,0);assert.equal(m.observations,0);
});
