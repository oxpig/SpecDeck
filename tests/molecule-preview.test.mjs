import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {moleculePNG} from '../plugins/specdeck/src/molecule-preview.mjs';
import {loadMolecules} from '../plugins/specdeck/src/molecules.mjs';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="220"><path d="M 10,10 L 200,200" stroke="black"/></svg>';
function checkPNG(png) {
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),1080);assert.equal(png.readUInt32BE(20),660);
}

test('preview rejects external resources, unsupported SVG, oversized input and bad dimensions, then recovers',async()=>{
  for(const bad of [undefined,'', 'x'.repeat(2*1024*1024+1),
    svg.replace('<path','<script'),svg.replace('<path','<image href="file:///etc/passwd"'),
    svg.replace('<path','<image href="https://example.com/image.png"'),
    svg.replace('<path','<use href="#p"'),svg.replace('<path','<foreignObject'),
    '<!DOCTYPE svg [<!ENTITY a SYSTEM "file:///etc/passwd">]>'+svg,
    svg.replace('stroke="black"','style="fill:url(https://example.com/style)"'),
    svg.replace('<path','<path onclick="alert(1)"'),
    svg.replace('width="360"','width="1000000000"')]) {
    await assert.rejects(moleculePNG(bad),{code:'molecule_preview_failed'});
  }
  checkPNG(await moleculePNG(svg));
});

test('complex saved SVG artwork and custom bonds survive PNG conversion unchanged',async()=>{
  const fixtures=JSON.parse(await fs.readFile(new URL('./fixtures/coordination-depictions.json',import.meta.url),'utf8'));
  const molecules=await loadMolecules({...fixtures,stereo:{smiles:'N[C@@H](C)C(=O)O'},mapped:{smiles:'[CH3:7][OH:9]'},ions:{smiles:'[Na+].[Cl-]'}});
  const {initWasm,Resvg}=await import('@resvg/resvg-wasm');
  await initWasm(await fs.readFile(new URL('../plugins/specdeck/src/resvg.wasm',import.meta.url)));
  for(const [id,molecule] of molecules) {
    const before=JSON.stringify(molecule), png=await moleculePNG(molecule.svg);
    checkPNG(png);
    // Independent, direct conversion of the exact viewer SVG: the preview path
    // must not regenerate coordinates, discard custom bonds or rewrite artwork.
    const renderer=new Resvg(molecule.svg,{font:{loadSystemFonts:false},fitTo:{mode:'width',value:1080},background:'#ffffff'});
    const image=renderer.render();
    try {assert.deepEqual(png,Buffer.from(image.asPng()),id);} finally {image.free();renderer.free();}
    assert.equal(JSON.stringify(molecule),before,id);
  }
  assert.match(molecules.get('ru-bpy3').svg,/data-depiction-style/);
});

test('preview concurrency has a bounded queue and recovers after overload',async()=>{
  const results=await Promise.allSettled(Array.from({length:20},()=>moleculePNG(svg)));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,10);
  for(const r of results) if(r.status==='fulfilled') checkPNG(r.value);else assert.match(r.reason.message,/busy/);
  const reference=await moleculePNG(svg);
  for(let i=0;i<20;i++) assert.deepEqual(await moleculePNG(svg),reference);
});

test('worker exit, thrown error and timeout release the preview slot',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-preview-worker-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  await fs.copyFile(new URL('../plugins/specdeck/src/molecule-preview.mjs',import.meta.url),path.join(root,'preview.mjs'));
  const {moleculePNG:isolated}=await import(pathToFileURL(path.join(root,'preview.mjs')));
  const worker=path.join(root,'molecule-preview-worker.mjs');
  await fs.writeFile(worker,'process.exit(1)');
  await assert.rejects(isolated(svg),/stopped/);
  await fs.writeFile(worker,'throw new Error("worker fault")');
  await assert.rejects(isolated(svg),/worker failed/);
  await fs.writeFile(worker,'setInterval(()=>{},1000)');
  await assert.rejects(isolated(svg),/timed out/);
  await fs.writeFile(worker,'import {parentPort} from "node:worker_threads"; parentPort.postMessage({png:new Uint8Array([1])});');
  assert.deepEqual(await isolated(svg),Buffer.from([1]));
});
