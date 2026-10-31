import test from "node:test";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const plugin = fileURLToPath(
  new URL("../plugins/specdeck/", import.meta.url),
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
  title: "Signed trace",
  kind: "line",
  series: [{ dataset_id: "proton" }],
};
const fixture = {
  format: "specdeck-report", "schema_version": "2.0.0",
  id: "protocol-test",
  title: "Protocol test",
  datasets: [trace],
  views: [view],
};
for (const host of ['codex','claude']) test('inspect_dataset exposes exact reads and compact scratch files in '+host,async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-dataset-mcp-'));
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host});
  t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  const definition=(await client.listTools()).tools.find(tool=>tool.name==='inspect_dataset');
  assert.ok(definition);assert.equal(definition.annotations.readOnlyHint,false);
  assert.equal(definition.annotations.destructiveHint,false);assert.equal(definition.annotations.idempotentHint,false);
  const opened=await call(client,'open_report',{report:fixture});
  const query={report_id:opened.report_id,dataset_id:'proton',expected_revision:opened.revision};
  const inline=await call(client,'inspect_dataset',{...query,bounds:{x:[1,2]}});
  assert.deepEqual(inline.data,{x:[2,1],y:[-2,3]});assert.equal(inline.revision,opened.revision);
  assert.equal(inline.report_id,opened.report_id);
  const output_dir=path.join(root,'values'),out=await call(client,'inspect_dataset',{...query,output_dir});
  assert.equal(out.data,undefined);assert.ok(JSON.stringify(out).length<2048);
  const m=JSON.parse(await fs.readFile(out.manifest_path,'utf8'));
  assert.equal(m.data.y.dtype,'float64-le');assert.equal(m.data.y.length,3);
  const bytes=await fs.readFile(path.join(output_dir,m.data.y.file));assert.equal(bytes.readDoubleLE(8),-2);
  const stale=await client.callTool({name:'inspect_dataset',arguments:{...query,expected_revision:'stale'}});
  assert.equal(stale.isError,true);
  const conflict=JSON.parse(stale.content[0].text);
  assert.equal(conflict.code,'revision_conflict');assert.equal(conflict.expected_revision,'stale');
  assert.equal(conflict.current_revision,opened.revision);assert.match(conflict.recovery,/Inspect.*retry/);
  await bad(client,'inspect_dataset',{...query,bounds:{x:[2,1]}},/increasing/);
  await bad(client,'inspect_dataset',{...query,bounds:{y:[1,2]}},/invalid_selection/);
  for(const destination of [output_dir,path.join(output_dir,m.data.y.file)]){
    const exists=await client.callTool({name:'inspect_dataset',arguments:{...query,output_dir:destination}});
    assert.equal(exists.isError,true);const details=JSON.parse(exists.content[0].text);
    assert.equal(details.code,'output_exists');assert.equal(details.path,destination);
    assert.equal(details.error,'The output directory already exists.');
    assert.equal(details.recovery,'Choose a new directory; existing files were not changed.');
  }
  assert.deepEqual(await fs.readFile(path.join(output_dir,m.data.y.file)),bytes);
  assert.deepEqual(JSON.parse(await fs.readFile(out.manifest_path,'utf8')),m);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,opened.revision);
  const large={...fixture,datasets:[{...trace,data:{x:Array.from({length:2001},(_,i)=>i),y:Array(2001).fill(1)}}]};
  const updated=await call(client,'replace_report',{report_id:opened.report_id,expected_revision:opened.revision,report:large});
  await bad(client,'inspect_dataset',{...query,expected_revision:updated.revision},/dataset_too_large/);
  const overview=await call(client,'inspect_report',{report_id:opened.report_id});assert.equal(overview.revision,updated.revision);
});
for (const host of ['codex','claude']) test('inspect_dataset budgets the complete UTF-8 MCP response in '+host,async t=>{
  const limit=128*1024, size=value=>Buffer.byteLength(JSON.stringify(value),'utf8');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-dataset-budget-'));
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host});
  t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  const label='Shift µ "quoted" \\';
  const reportFor=label=>({...fixture,datasets:[{...trace,axes:{...trace.axes,x:{...trace.axes.x,label}}}]});
  let saved=await call(client,'open_report',{report:reportFor(label)});
  const replace=async report=>{saved={...saved,...await call(client,'replace_report',{
    report_id:saved.report_id,expected_revision:saved.revision,report,
  })};};
  const query=()=>({report_id:saved.report_id,dataset_id:trace.id,expected_revision:saved.revision});
  const inspect=()=>client.callTool({name:'inspect_dataset',arguments:query()});
  const baseline=await inspect();assert.ok(!baseline.isError);
  assert.deepEqual(JSON.parse(baseline.content[0].text),baseline.structuredContent.result);
  // Each ASCII padding character appears twice. Unicode and escaping in the
  // original label ensure this tests serialized bytes, not character count.
  const padding=Math.floor((limit-size(baseline))/2);
  const nearLimit=label+'x'.repeat(padding);
  await replace(reportFor(nearLimit));
  const accepted=await inspect();assert.ok(!accepted.isError,JSON.stringify({baseline:size(baseline),padding,accepted}));
  assert.ok(size(accepted)<=limit && size(accepted)>=limit-1);
  assert.deepEqual(accepted.structuredContent.result.data,trace.data);
  await replace(reportFor(nearLimit+'x'));
  const rejected=await inspect();assert.equal(rejected.isError,true);
  assert.equal(JSON.parse(rejected.content[0].text).code,'dataset_too_large');
  assert.match(JSON.parse(rejected.content[0].text).recovery,/output_dir.*narrower bounds/);
  assert.equal(rejected.structuredContent,undefined);assert.ok(size(rejected)<1024);
  assert.equal((await call(client,'inspect_report',{report_id:saved.report_id})).revision,saved.revision);
  // The observed regression: one copy fits, but text + structured data do not.
  const values=Array.from({length:2000},(_,i)=>1.2345678901234567e-100*(i+1));
  await replace({...fixture,datasets:[{...trace,data:{x:values,y:values}}]});
  const dense=await inspect();assert.equal(dense.isError,true);
  assert.equal(JSON.parse(dense.content[0].text).code,'dataset_too_large');
  const subset=await client.callTool({name:'inspect_dataset',arguments:{...query(),bounds:{x:[values[0],values[9]]}}});
  assert.ok(!subset.isError);assert.ok(size(subset)<=limit);
  assert.deepEqual(subset.structuredContent.result.data,{x:values.slice(0,10),y:values.slice(0,10)});
  const exported=await call(client,'inspect_dataset',{...query(),output_dir:path.join(root,'values')});
  const manifest=JSON.parse(await fs.readFile(exported.manifest_path,'utf8'));
  for(const axis of ['x','y']){
    const bytes=await fs.readFile(path.join(exported.output_dir,manifest.data[axis].file));
    assert.equal(bytes.length,values.length*8);
    assert.deepEqual(Array.from({length:values.length},(_,i)=>bytes.readDoubleLE(i*8)),values);
  }
});
async function clientAt(root = plugin, env = {}, entry = "mcp-server.mjs") {
  const ephemeral = !env.SPECDECK_LIBRARY_HOME;
  const libraryHome = env.SPECDECK_LIBRARY_HOME || await fs.mkdtemp(path.join(os.tmpdir(), 'sd-library-'));
  const client = new Client({ name: "specdeck-test", version: "1" });
  const close = client.close.bind(client);
  client.close = async () => {await close(); if(ephemeral) await fs.rm(libraryHome,{recursive:true,force:true});};
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, "src", entry)],
    cwd: os.tmpdir(),
    stderr: "pipe",
    env: { ...process.env, SPECDECK_SCIENCE_OFFLINE: "1", SPECDECK_LIBRARY_HOME:libraryHome, ...env },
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
const moleculeEdits = molecules => ({updates:Object.entries(molecules).map(([id,set]) => ({target:{section:'molecules',id},set}))});
for(const host of ['codex','claude']) test('inspect_molecule returns the saved PNG only on request in '+host,async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-preview-mcp-'));
  const home=path.join(root,'library');
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host,SPECDECK_LIBRARY_HOME:home});
  t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  const definition=(await client.listTools()).tools.find(tool=>tool.name==='inspect_molecule');
  assert.equal(definition.inputSchema.properties.preview.type,'boolean');
  assert.equal(definition.inputSchema.properties.preview.default,false);
  assert.ok(!definition.inputSchema.required.includes('preview'));
  const opened=await call(client,'open_report',{report:{...fixture,molecules:{m:{smiles:'CCO'}}}});
  const args={report_id:opened.report_id,molecule_id:'m',expected_revision:opened.revision};
  const inspect=extra=>client.callTool({name:'inspect_molecule',arguments:{...args,...extra}});
  const plain=await inspect({}), explicit=await inspect({preview:false});
  assert.deepEqual(explicit,plain);assert.deepEqual(plain.content.map(c=>c.type),['text']);
  const current=path.join(home,opened.report_id,'current.json'),before=await fs.readFile(current);
  const filesBefore=await fs.readdir(path.dirname(current),{recursive:true});
  function png(response){
    assert.ok(!response.isError,JSON.stringify(response));
    assert.deepEqual(response.content.map(c=>c.type),['text','image']);
    assert.equal(response.content[1].mimeType,'image/png');
    const bytes=Buffer.from(response.content[1].data,'base64');
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16),1080);assert.equal(bytes.readUInt32BE(20),660);
    assert.doesNotMatch(JSON.stringify(response.structuredContent),/previewPNG|iVBOR/);
    return bytes;
  }
  const preview=await inspect({preview:true}),original=png(preview);
  assert.deepEqual(preview.structuredContent,plain.structuredContent);
  assert.deepEqual(preview.content[0],plain.content[0]);
  assert.deepEqual(await fs.readFile(current),before);
  assert.deepEqual(await fs.readdir(path.dirname(current),{recursive:true}),filesBefore);
  const export_path=path.join(root,'molecule.json'),exported=await inspect({preview:true,export_path});
  assert.deepEqual(png(exported),original);
  assert.deepEqual(JSON.parse(await fs.readFile(export_path,'utf8')),plain.structuredContent.result);
  await bad(client,'inspect_molecule',{...args,preview:'true'},/boolean/);
  await bad(client,'inspect_molecule',{...args,preview:true,molecule_id:'missing'},/unknown_molecule/);
  await bad(client,'inspect_molecule',{...args,preview:true,expected_revision:'stale'},/Revision conflict/);
  const updated=await call(client,'update_records',{report_id:opened.report_id,expected_revision:opened.revision,
    updates:[{target:{section:'molecules',id:'m'},set:{depiction:{coordinates:{a1:[0,0],a2:[1,1],a3:[2,0]},bonds:[{from:'a1',to:'a2',style:'wedge'}]}}}]});
  args.expected_revision=updated.revision;
  const custom=await inspect({preview:true});assert.notDeepEqual(png(custom),original);
  assert.deepEqual(custom.structuredContent.result.molecule.graph,plain.structuredContent.result.molecule.graph);
  assert.equal(custom.structuredContent.result.revision,updated.revision);
  for(const response of await Promise.all(Array.from({length:5},()=>inspect({preview:true})))) assert.deepEqual(png(response),png(custom));
});
async function bad(client, name, args, pattern) {
  const r = await client.callTool({ name, arguments: args });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, pattern);
}

test('packaged molecule previews work without node_modules and failed previews do not affect normal inspection',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-preview-package-')),copy=path.join(root,'plugin');
  await fs.cp(plugin,copy,{recursive:true});
  const {client}=await clientAt(copy,{SPECDECK_HOST:'claude'});
  t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  await assert.rejects(fs.access(path.join(copy,'node_modules')));
  const opened=await call(client,'open_report',{report:{...fixture,molecules:{m:{smiles:'CCO'}}}});
  const args={report_id:opened.report_id,molecule_id:'m'};
  const plain=await call(client,'inspect_molecule',args);
  const wasm=path.join(copy,'src/resvg.wasm');
  await fs.rename(wasm,wasm+'.hidden');
  assert.deepEqual(await call(client,'inspect_molecule',args),plain);
  const output=path.join(root,'export.json');
  await bad(client,'inspect_molecule',{...args,preview:true,export_path:output},/molecule_preview_failed/);
  await assert.rejects(fs.access(output));
  assert.deepEqual(await call(client,'inspect_molecule',args),plain);
  await fs.rename(wasm+'.hidden',wasm);
  const preview=await client.callTool({name:'inspect_molecule',arguments:{...args,preview:true}});
  assert.ok(!preview.isError,JSON.stringify(preview));assert.equal(preview.content[1].type,'image');
  assert.deepEqual(preview.structuredContent.result,plain);
});

test('semantic diagnostics identify records and fields across inline/file inputs without applying failed edits', async t => {
  const {client} = await clientAt();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-semantic-errors-'));
  t.after(async () => {await client.close(); await fs.rm(dir, {recursive:true,force:true});});
  const annotations = Array.from({length:120}, (_, i) => ({id:`peak-${i}`,title:'Signal',summary:'Measured feature',
    anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}}}));
  const report = {...fixture,molecules:{ethanol:{smiles:'CCO'}},annotations};
  const opened = await call(client, 'open_report', {report});
  const scope = {report_id:opened.report_id,expected_revision:opened.revision};
  const original = await call(client, 'inspect_report', {report_id:opened.report_id});
  const last = annotations.at(-1);
  const cases = [
    ['write_annotations', {annotations:[{...last,anchor:{...last.anchor,dataset_id:'protn'}}]},
      /Annotation peak-119\.anchor: unknown dataset_id "protn"/],
    ['write_annotations', {annotations:[{...last,anchor:{asset_id:'missing-image',kind:'point',coordinates:{x:[0.5],y:[0.5]}}}]},
      /Annotation peak-119\.anchor: unknown asset_id "missing-image"/],
    ['write_annotations', {annotations:[{...last,anchor:{...last.anchor,coordinates:{x:[12]}}}]},
      /Annotation peak-119\.anchor: coordinates\.x \[12\] lies outside dataset bounds \[1,3\] for "proton"/],
    ['write_views', {views:[{...view,series:[{dataset_id:'proton'},{dataset_id:'protn'}]}]},
      /View proton, series\[1\]: unknown dataset_id "protn"/],
    ['write_views', {views:[{...view,kind:'contour'}]},
      /View proton, series\[0\]: contour requires grid data; "proton" is a trace/],
    ['write_annotations', {annotations:[{...last,targets:[{molecule_id:'ethanol',atom_ids:['a999']}]}]},
      /Annotation peak-119\.targets: ethanol: target atom_ids reference unknown atom a999/, 'unknown_atom'],
    ['write_entities', {entities:[{id:'r1',assignment:{mode:'exact',targets:[{molecule_id:'missing'}]}}]},
      /Entity r1\.assignment\.targets: .*unknown molecule: missing/, 'unknown_molecule'],
    ['write_entities', {entities:[{id:'r1',assignment:{mode:'ambiguous',targets:[{molecule_id:'ethanol'}]}}]},
      /Entity r1: Whole-molecule assignment requires exact mode/, 'invalid_evidence'],
    ['write_entities', {entities:[{id:'r1'}],annotations:[{...last,entities:[{entity_id:'r1',axis:'z'}]}]},
      /Observation peak-119: unknown entity axis "z" for entity "r1"/, 'invalid_evidence'],
  ];
  const reject = async (name, args, pattern, code) => {
    const response = await client.callTool({name,arguments:args});
    assert.equal(response.isError,true);
    const error = JSON.parse(response.content[0].text);
    assert.match(error.error,pattern);
    assert.equal(error.code,code);
    assert.ok(response.content[0].text.length < 600, response.content[0].text);
    return error;
  };
  for (const [tool, edit, pattern, code='operation_failed'] of cases) {
    const invalid = {...report,...edit,
      annotations:edit.annotations ? [...annotations.slice(0,-1),...edit.annotations] : annotations};
    const reportPath = path.join(dir,'report.json'), editPath = path.join(dir,'edit.json');
    await fs.writeFile(reportPath,JSON.stringify(invalid));
    // Put the failed annotation last in a batch of otherwise valid replacements.
    const payload = {...edit,...(edit.annotations ? {annotations:invalid.annotations} : {})};
    await fs.writeFile(editPath,JSON.stringify(payload));
    const inline = await reject('validate_report',{report:invalid},pattern,code);
    assert.deepEqual(await reject('validate_report',{package_path:reportPath},pattern,code),inline);
    assert.deepEqual(await reject(tool,{...scope,...payload},pattern,code),inline);
    assert.deepEqual(await reject(tool,{...scope,data_path:editPath},pattern,code),inline);
    assert.deepEqual(await call(client,'inspect_report',{report_id:opened.report_id}),original);
  }
  const retained = await call(client,'inspect_report',{report_id:opened.report_id,section:'annotations',ids:[last.id]});
  assert.deepEqual(retained.records[0].anchor,last.anchor);
  // Existing endpoint tolerance and reversed regions remain valid through both routes.
  const valid = {...report,annotations:[{...last,anchor:{...last.anchor,kind:'region',coordinates:{x:[3+Number.EPSILON*3,1]}}}]};
  const validPath = path.join(dir,'valid.json');
  await fs.writeFile(validPath,JSON.stringify(valid));
  await call(client,'validate_report',{report:valid});
  await call(client,'validate_report',{package_path:validPath});
  await call(client,'write_annotations',{...scope,annotations:valid.annotations});
});

test('image views publish through existing MCP tools and preserve annotation/entity inspection', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'specdeck-image-mcp-'));
  const {client} = await clientAt();
  t.after(async () => {await client.close(); await fs.rm(dir,{recursive:true,force:true});});
  const file = path.join(dir,'image.svg');
  await fs.writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="white"/></svg>');
  const opened = await call(client,'open_report',{report:fixture});
  const scope = {report_id:opened.report_id,expected_revision:opened.revision};
  const imageView = {id:'image',kind:'image',title:'Source image',asset_id:'image',alt:'A source image'};
  let result = await call(client,'write_views',{...scope,assets:[{id:'image',file,details:{provenance:{path:'/source.pdf',page:1}}}],views:[imageView]});
  scope.expected_revision = result.revision;
  const annotation = {id:'image-finding',title:'Visible finding',summary:'Read from the image',
    anchor:{asset_id:'image',kind:'point',coordinates:{x:[0.25],y:[0.75]}}};
  result = await call(client,'write_annotations',{...scope,annotations:[annotation]});
  scope.expected_revision = result.revision;
  await bad(client,'write_annotations',{...scope,annotations:[{...annotation,anchor:{...annotation.anchor,dataset_id:'proton'}}]},/Invalid|Unrecognized|exactly one/i);
  result = await call(client,'write_entities',{...scope,entities:[{id:'feature',kind:'image feature'}],annotations:[{...annotation,entities:[{entity_id:'feature'}]}]});
  scope.expected_revision = result.revision;
  const read = await call(client,'inspect_report',{report_id:scope.report_id,section:'annotations',entity_ids:['feature']});
  assert.equal(read.records[0].image_label,'Source image');
  const overview = await call(client,'inspect_report',{report_id:scope.report_id});
  assert.equal(overview.records.find(v => v.id === 'image').observation_count,1);
  const assets = await call(client,'inspect_report',{report_id:scope.report_id,section:'assets'});
  assert.equal(assets.records[0].width,400);
  assert.equal(assets.records[0].data,undefined);
  await fs.rm(file);
  assert.equal((await call(client,'inspect_report',{report_id:scope.report_id,section:'views'})).records.find(v => v.id === 'image').asset_id,'image');
  await bad(client,'remove_records',{...scope,remove:{assets:['image']}},/asset_id/);
});

test(
  "bundled MCP installs without node_modules and supports complete report lifecycle",
  { timeout: 60000 },
  async (t) => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "specdeck-mcp-"));
    const copy = path.join(dir, "plugin");
    await fs.cp(plugin, copy, { recursive: true });
    let current,
      c = (await clientAt(copy, {SPECDECK_LIBRARY_HOME:path.join(dir,"library")})).client;
    t.after(async () => {

      await c.close();
      await fs.rm(dir, { recursive: true, force: true });
    });
    const icon = c.getServerVersion().icons[0];
    assert.equal(icon.mimeType, "image/png");
    assert.deepEqual(icon.sizes, ["128x128"]);
    assert.match(icon.src, /^data:image\/png;base64,/);
    assert.deepEqual(
      Buffer.from(icon.src.split(",")[1], "base64"),
      await fs.readFile(path.join(copy, "assets/specdeck-activity-icon.png")),
    );
    const tools = (await c.listTools()).tools;
    assert.ok(tools.some((v) => v.name === "write_datasets"));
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
    assert.ok(!tools.some(v => ["read_comments", "viewer_comment", "viewer_draft"].includes(v.name)));
    const resources = await c.listResources();
    assert.ok(
      resources.resources.some((r) => r.uri === "specdeck://docs/molecules"),
    );
    assert.match(
      (await c.readResource({ uri: "specdeck://docs/molecules" })).contents[0]
        .text,
      /SMILES/,
    );
    assert.equal(
      (await c.readResource({ uri: "specdeck://docs/lcms" })).contents[0].text,
      await fs.readFile(path.join(copy, "skills/experimental-analysis/references/lcms.md"), "utf8"),
    );
    let state;
    current = await call(c, "open_report", {
      report: fixture,

    });
    assert.match(current.report_id,/^[a-f0-9]{24}$/);
    state=path.join(dir,"library",current.report_id);
    const accepted = () => ({
      report_id: current.report_id,
      expected_revision: current.revision,
    });
    let result = await call(c, "inspect_report", { report_id: current.report_id });
    assert.equal(result.records[0].title, "Signed trace");
    const views = await call(c, "inspect_report", { report_id: current.report_id, section: "views" });
    assert.equal(views.records[0].x.direction, "descending");
    const datasets = await call(c, "inspect_report", { report_id: current.report_id, section: "datasets" });
    assert.equal(datasets.records[0].data, undefined);
    assert.deepEqual(datasets.records[0].lengths, { x: 3, y: 3 });
    assert.deepEqual(datasets.records[0].bounds, { x: [1, 3], y: [-2, 3] });
    assert.equal(datasets.records[0].axes.x.unit, "ppm");
    result = await call(c, "write_molecules", {
      ...accepted(),
      molecules: {
        ethanol: {
          smiles: "CCO",
          title: "Ethanol",
          details: {provenance: { source: "Authored test" }},
        },
      },
    });
    current.revision = result.revision;
    assert.equal(result.counts.views, 1);
    assert.equal(result.changes.views, undefined);
    const molecules = await call(c, "inspect_report", { report_id: current.report_id, section: "molecules", ids: ["ethanol"] });
    assert.equal(molecules.records[0].svg, undefined);
    assert.equal(molecules.records[0].atoms, undefined);
    const atoms = await call(c, "inspect_molecule", {
      report_id: current.report_id,
      molecule_id: "ethanol",
    });
    assert.equal(atoms.molecule.atoms[0].id, "a1");
    assert.equal(atoms.molecule.svg, undefined);
    const annotation = {
      id: "peak",
      title: "Test observation", summary: "Illustrative assignment",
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
      (await call(c, "inspect_report", { report_id: current.report_id })).revision,
      before,
    );
    await bad(
      c,
      "write_molecules",
      { ...accepted(), molecules: { ethanol: { smiles: "OCC" } } },
      /new molecule ID/,
    );
    await bad(
      c,
      "remove_records",
      {
        ...accepted(),
        remove: { molecules: ["ethanol"] },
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
          { ...view, id: "ir", title: "IR", series: [{ dataset_id: "ir" }] },
        ],
      }),
    );
    result = await call(c, "write_datasets", {
      ...accepted(),
      data_path: fragment,
    });
    current.revision = result.revision;
    assert.equal(result.counts.datasets, 2);
    const stale = current.revision;
    const updates = await Promise.all([
      c.callTool({
        name: "write_views",
        arguments: { ...accepted(), views: [{ ...view, title: "Writer A" }] },
      }),
      c.callTool({
        name: "write_views",
        arguments: { ...accepted(), views: [{ ...view, title: "Writer B" }] },
      }),
    ]);
    assert.equal(updates.filter((r) => r.isError).length, 1);
    current.revision = (
      await call(c, "inspect_report", { report_id: current.report_id })
    ).revision;
    await bad(
      c,
      "write_views",
      { ...accepted(), expected_revision: stale, views: [view] },
      /Revision conflict/,
    );
    await fs.rm(data, { recursive: true });
    // MCP disconnect leaves the human viewer alive.
    await c.close();

    c = (await clientAt(copy, {SPECDECK_LIBRARY_HOME:path.join(dir,"library")})).client;
    assert.equal(
      (await call(c, "inspect_report", { report_id: current.report_id })).revision,
      current.revision,
    );
    const reopened = await call(c, "open_report", {
      report: fixture,

    });
    assert.equal(reopened.reused, true);
    assert.equal(reopened.revision, current.revision);
    current = await call(c, 'open_report', {report_id:current.report_id});
    assert.equal(
      (await call(c, "inspect_report", { report_id: current.report_id })).counts.datasets,
      2,
    );
    const array = await c.readResource({uri:`specdeck://reports/${current.report_id}/arrays/ir/y/${current.revision}/0/3`});
    assert.equal(Buffer.from(array.contents[0].blob,'base64').readDoubleLE(8),4);
    // Exported report is replaceable through the protocol without losing accepted data.
    const doc = JSON.parse(
      await fs.readFile(path.join(state, "current.json"), "utf8"),
    );
    doc.title = "Revised";
    result = await call(c, "replace_report", { ...accepted(), report: doc });
    current.revision = result.revision;
    assert.equal((await call(c, "inspect_report", { report_id: current.report_id })).title, "Revised");
    result = await call(c, "remove_records", {
      ...accepted(),
      remove: { annotations: ["peak"] },
    });
    current.revision = result.revision;
    assert.equal(result.counts.annotations, 0);
    await bad(
      c,
      "open_report",
      { report: fixture, report_id: current.report_id },
      /OR new report/,
    );
  },
);

test("validation receipts stay compact for inline and file reports without skipping checks", async (t) => {
  const { client } = await clientAt();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-validation-"));
  t.after(async () => {
    await client.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  const report = {
    ...fixture,
    sources: [{ id: "source", details: {description: "SOURCE_DETAIL".repeat(1000)} }],
    datasets: [{ ...trace, source_ids: ["source"],
      data: { x: Array.from({length: 1000}, (_, i) => i), y: Array(1000).fill(2) } }],
    entities: [{ id: "feature", kind: "spectral-feature", label: "Observed feature" }],
    annotations: Array.from({length: 200}, (_, i) => ({
      id: "peak-" + i,
      title: "Test observation", summary: "ANNOTATION_DETAIL".repeat(100),
      anchor: { dataset_id: "proton", kind: "point", coordinates: {x: [i]} },
      entities: [{ entity_id: "feature", axis: "x" }],
    })).concat({
      id: "area", title: "Test observation", summary: "Measured area",
      anchor: { dataset_id: "proton", kind: "region", coordinates: {x: [1, 3]} },
      integral: {mode: "computed", baseline: {kind: "none"}},
    }),
  };
  const package_path = path.join(dir, "report.json");
  await fs.writeFile(package_path, JSON.stringify(report));
  let first;
  for (const args of [{ report }, { package_path }]) {
    const response = await client.callTool({name: "validate_report", arguments: args});
    assert.ok(!response.isError, JSON.stringify(response));
    const receipt = response.structuredContent.result;
    assert.deepEqual(Object.keys(receipt).sort(), ["counts", "id", "revision", "title", "valid", "warnings"]);
    assert.equal(receipt.valid, true);
    assert.equal(receipt.id, report.id);
    assert.equal(receipt.title, report.title);
    assert.match(receipt.revision, /^[a-f0-9]{64}$/);
    assert.deepEqual(receipt.counts, {assets: 0, sources: 1, datasets: 1, views: 1, molecules: 0,
      annotations: 201, entities: 1, assignment_alternatives: 0, integrals: 1});
    assert.deepEqual(JSON.parse(response.content[0].text), receipt);
    assert.ok(JSON.stringify(response).length < 2000, "Full MCP response must stay compact");
    assert.doesNotMatch(JSON.stringify(response), /ANNOTATION_DETAIL|SOURCE_DETAIL/);
    // Inline schema parsing and file input may serialize keys differently for hashing.
    if (first) assert.deepEqual({...receipt, revision: null}, {...first, revision: null});
    first = receipt;
  }
  // A bad record at the end of a large batch must still fail validation.
  report.annotations.at(-1).anchor.dataset_id = "missing";
  await bad(client, "validate_report", {report}, /dataset/i);
  await fs.writeFile(package_path, JSON.stringify(report));
  await bad(client, "validate_report", {package_path}, /dataset/i);
});

test("MCP accepts rounded annotation endpoints but rejects genuine overshoots atomically", async (t) => {
  const { client } = await clientAt();
  t.after(() => client.close());
  const opened = await call(client, "open_report", {report: {
    ...fixture,
    datasets: [{...trace, data: {x: [1, 50, 99.99999999999999], y: [0, 2, 3]}}],
  }});
  const annotation = {id: "range", title: "Test observation", summary: "Nominal concentration range",
    anchor: {dataset_id: "proton", kind: "region", coordinates: {x: [1, 100]}}};
  const accepted = await call(client, "write_entities", {
    report_id: opened.report_id, expected_revision: opened.revision, annotations: [annotation],
  });
  const inspect = () => call(client, "inspect_report", {
    report_id: opened.report_id, expected_revision: accepted.revision, section: "annotations",
  });
  const before = await inspect();
  assert.deepEqual(before.records[0].anchor.coordinates.x, [1, 100]);
  await bad(client, "write_entities", {
    report_id: opened.report_id, expected_revision: accepted.revision,
    annotations: [{...annotation, anchor: {...annotation.anchor, coordinates: {x: [1, 100.001]}}}],
  }, /outside dataset bounds/);
  assert.deepEqual(await inspect(), before);
});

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
    { report_id: "https://example.com/" },
    /report_id|validation/i,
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
    "write_views",
    { report_id: "http://127.0.0.1:1/abc/", views: [view] },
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

      await client.close();
      await fs.rm(dir, { recursive: true, force: true });
    });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(copy, "src/mcp-launch.mjs")],
        env: {
          ...process.env,
          SPECDECK_LIBRARY_HOME:path.join(dir,"library"),
          SPECDECK_MCP_HOME: path.join(dir, "durable"),
          SPECDECK_SCIENCE_OFFLINE: "1",
        },
      }),
    );
    await fs.rm(copy, { recursive: true, force: true });
    const selected = await brukerFixture(path.join(dir, "input"));
    const prepared = await call(client, "prepare_spectra", {
      sources: [
        { format: "bruker-pdata", path: selected, title: "Signed trace" },
      ],
      output_dir: dir,
    });
    assert.equal(prepared.status, "ready", JSON.stringify(prepared));
    opened = await call(client, "open_report", {
      package_path: prepared.package_path,

    });
    const inspected = await call(client, "inspect_report", {
      report_id: opened.report_id,
    });
    assert.equal(inspected.records[0].title, "Signed trace");
    const second = await call(client, "prepare_spectra", {
      sources: [{ format: "bruker-pdata", path: selected, title: "Second trace" }],
      output_dir: dir,
    });
    const added = await call(client, "write_datasets", {
      report_id: opened.report_id,
      expected_revision: inspected.revision,
      data_path: second.package_path,
    });
    assert.equal(added.counts.datasets, 2);
    assert.equal((await call(client, "inspect_report", { report_id: opened.report_id })).records[1].title, "Second trace");
    const docs = await client.readResource({ uri: "specdeck://docs/contract" });
    assert.ok(docs.content ?? docs.contents);
  },
);


test("tool annotations describe overwrites and a cold runtime fails promptly with actionable setup", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-cold-mcp-"));
  const home = path.join(dir, "science");
  const { client } = await clientAt(plugin, { SPECDECK_SCIENCE_HOME: home, SPECDECK_SCIENCE_OFFLINE: "0" });
  let opened;
  t.after(async () => {  await client.close(); await fs.rm(dir, { recursive: true, force: true }); });
  const list = (await client.listTools()).tools;
  for (const name of ["replace_report", "write_molecules", "write_views", "write_annotations", "write_datasets", "remove_records"]) {
    assert.equal(list.find((x) => x.name === name).annotations.destructiveHint, true, name);
  }
  assert.equal(list.find((x) => x.name === "validate_report").annotations.readOnlyHint, true);
  for (const tool of list) assert.equal(tool.annotations.openWorldHint, false, tool.name);
  const before = Date.now();
  const molecular = await client.callTool({ name: "validate_report", arguments: { report: { format: "specdeck-report", "schema_version": "2.0.0", id: "cold", title: "Cold", molecules: { ethanol: { smiles: "CCO" } }, views: [{id:"structures",kind:"molecules",title:"Ethanol",molecule_ids:["ethanol"]}] } } });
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
  opened = await call(client, "open_report", {report: fixture});
  const updated = await client.callTool({name:"write_molecules",arguments:{report_id:opened.report_id,expected_revision:opened.revision,molecules:{ethanol:{smiles:"CCO"}}}});
  assert.equal(updated.isError,true);
  assert.equal(JSON.parse(updated.content[0].text).code,"runtime_unavailable");
  assert.ok(JSON.parse(updated.content[0].text).setup_command);
  assert.equal((await call(client,"inspect_report",{report_id:opened.report_id})).revision,opened.revision);
  await bad(client,"write_datasets",{report_id:opened.report_id,expected_revision:opened.revision,datasets:[trace],base_dir:"relative"},/base_dir must be absolute/);
  await bad(client,"validate_report",{package_path:path.join(dir,"unused.json"),base_dir:dir},/base_dir applies only/);
});

test("file updates match inline updates; receipts and inspection stay bounded and revision-safe", { timeout: 60000 }, async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sd-file-updates-"));
  const { client } = await clientAt(plugin, {SPECDECK_LIBRARY_HOME:path.join(dir,"library")});
  const opened = [];
  t.after(async () => {

    await client.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  for (const name of ['inline','file']) {
    const file=path.join(dir,name+'.json');await fs.writeFile(file,JSON.stringify(fixture));
    opened.push(await call(client,'open_report',{package_path:file}));
  }
  const annotations = Array.from({ length: 102 }, (_, i) => ({
    id: "peak-" + i, title: "Test observation", summary: "Detailed evidence ".repeat(100),
    anchor: { kind: "point", dataset_id: "proton", coordinates: { x: [1 + i / 102] } },
  }));
  const cases = [
    ["write_molecules", { molecules: { ethanol: { smiles: "CCO", title: "Ethanol" } } }],
    ["write_views", { views: [{ ...view, title: "¹H NMR" }] }],
    ["write_annotations", { annotations }],
  ];
  const args = (i) => ({ report_id: opened[i].report_id, expected_revision: opened[i].revision });
  for (const [tool, payload] of cases) {
    const data_path = path.join(dir, tool + ".json");
    await fs.writeFile(data_path, JSON.stringify(payload));
    const inline = await call(client, tool, { ...args(0), ...payload });
    const fromFile = await call(client, tool, { ...args(1), data_path });
    assert.deepEqual({...fromFile,revision:inline.revision},inline);
    opened[0].revision=inline.revision;opened[1].revision=fromFile.revision;
    assert.ok(JSON.stringify(inline).length < 3000, "compact receipt independent of annotation text");
    assert.equal(inline.annotations, undefined);
    if (tool === "write_annotations") {
      assert.equal(inline.changes.annotations.upserted_count, 102);
      assert.equal(inline.changes.annotations.upserted_ids.length, 100);
      assert.equal(inline.changes.annotations.ids_truncated, true);
    }
  }
  const savedReports=await Promise.all(opened.map(async report=>JSON.parse(await fs.readFile(path.join(dir,'library',report.report_id,'current.json'),'utf8'))));
  for(const saved of savedReports){assert.ok(saved.created_at);assert.ok(saved.updated_at);}
  const withoutDates=({created_at,updated_at,...content})=>content;
  assert.deepEqual(...savedReports.map(withoutDates));
  const inspect = (options = {}) => call(client, "inspect_report", { report_id: opened[1].report_id, ...options });
  const overview = await inspect();
  assert.equal(overview.counts.annotations, 102);
  assert.ok(JSON.stringify(overview).length < 1000);
  assert.deepEqual(overview.records.map((v) => v.title), ["¹H NMR"]);
  const first = await inspect({ section: "annotations" });
  assert.equal(first.records.length, 20);
  assert.equal(first.total, 102);
  assert.equal(first.next_offset, 20);
  const ids = first.records.map((r) => r.id);
  let offset = first.next_offset;
  while (offset !== null) {
    const page = await inspect({ section: "annotations", expected_revision: first.revision, offset });
    ids.push(...page.records.map((r) => r.id));
    offset = page.next_offset;
  }
  assert.deepEqual(ids, annotations.map((r) => r.id));
  assert.deepEqual((await inspect({ section: "annotations", ids: ["peak-100"] })).records, [annotations[100]]);
  await bad(client, "inspect_report", { report_id: opened[1].report_id, section: "annotations", ids: ["missing"] }, /Unknown ID/);
  await bad(client, "inspect_report", { report_id: opened[1].report_id, limit: 101 }, /100/);
  await bad(client, "inspect_report", { report_id: opened[1].report_id, offset: -1 }, /0/);
  // The UI resource retains complete rendering data without model response bloat.
  const rendered = JSON.parse((await client.readResource({uri:`specdeck://reports/${opened[1].report_id}/state`})).contents[0].text);
  assert.equal(rendered.annotations.length, 102);
  assert.match(rendered.molecules.ethanol.svg, /<svg/);

  const stateFile = path.join(dir,"library",opened[1].report_id,"current.json");
  const before = await fs.readFile(stateFile, "utf8");
  const file = path.join(dir, "invalid.json");
  const failures = [
    ["write_annotations", "{", {}, /JSON|property|position/i],
    ["write_annotations", JSON.stringify({ annotations: [] }), {}, /small|1/i],
    ["write_annotations", JSON.stringify({ annotations: [{ ...annotations[0], summary: "" }] }), {}, /small|1/i],
    ["write_annotations", JSON.stringify({ annotations: [annotations[0]], surprise: true }), {}, /Unrecognized|surprise/],
    ["write_annotations", JSON.stringify({ annotations: [annotations[0]] }), { annotations: [annotations[0]] }, /OR inline/],
    ["write_annotations", JSON.stringify({ annotations: [{ ...annotations[0], anchor: { ...annotations[0].anchor, dataset_id: "missing" } }] }), {}, /dataset/],
    ["write_views", JSON.stringify({ views: [{ ...view, title: "Changed" }] }), { expected_revision: "stale" }, /Revision conflict/],
    ["write_molecules", JSON.stringify({ molecules: { ethanol: { smiles: "CCC" } }, views: [{ ...view, title: "Must not apply" }] }), {}, /new molecule ID/],
  ];
  for (const [tool, contents, extra, pattern] of failures) {
    await fs.writeFile(file, contents);
    await bad(client, tool, { ...args(1), data_path: file, ...extra }, pattern);
    assert.equal(await fs.readFile(stateFile, "utf8"), before, "failed input must not persist any change");
    assert.equal((await inspect()).revision, opened[1].revision);
  }
  await bad(client, "write_annotations", { ...args(1), data_path: "relative.json" }, /absolute/);
  await bad(client, "write_annotations", { ...args(1), data_path: path.join(dir, "missing.json") }, /ENOENT/);
  await bad(client, "write_annotations", args(1), /annotations/);
  // A changed report invalidates guarded continuation, without rewriting the accepted annotations.
  const next = await call(client, "write_views", { ...args(1), views: [{ ...view, title: "New view name" }] });
  opened[1].revision = next.revision;
  await bad(client, "inspect_report", { report_id: opened[1].report_id, section: "annotations", offset: 20, expected_revision: first.revision }, /Revision conflict/);
  assert.equal((await inspect({ section: "annotations", ids: ["peak-100"] })).records[0].summary, annotations[100].summary);
});

test('native entrypoints expose icons and a self-contained versioned MCP App', async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const tools = (await client.listTools()).tools;
  const render = tools.find(tool => tool.name === 'open_report');
  const uri = render._meta.ui.resourceUri;
  assert.match(uri, /^ui:\/\/specdeck\/viewer-[a-f0-9]{16}\.html$/);
  for (const [name, type] of [['specdeck_home', 'global'], ['specdeck_panel', 'thread']]) {
    const tool = tools.find(tool => tool.name === name);
    assert.deepEqual(tool._meta['openai/ui'].entrypoints, [{type}]);
    assert.deepEqual(tool._meta.ui.visibility, type === 'global' ? ['app','model'] : ['app']);
    assert.equal(tool._meta.ui.resourceUri, uri);
    assert.ok(tool.outputSchema.properties.result.anyOf.some(s=>s.properties?.status));
    assert.equal(tool.icons[0].mimeType, 'image/svg+xml');
    const svg = decodeURIComponent(tool.icons[0].src.split(',')[1]);
    assert.match(svg, /fill="#0F766E"/);
    assert.doesNotMatch(svg, /<rect/);
    assert.deepEqual(await call(client, name, {}), {status:'loading'});
  }
  const resource = (await client.readResource({uri})).contents[0];
  assert.equal(resource.mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(resource._meta.ui.csp, {connectDomains: [], resourceDomains: []});
  assert.ok(!resource.text.includes('class="native-header"'));
  assert.ok(!resource.text.includes('id="askAgent"'));
  assert.ok(!resource.text.includes('src="./app.mjs"'));
  assert.equal(tools.find(tool => tool.name === 'write_annotations')._meta?.ui, undefined);
});

test('library MCP returns compact partial results and recovers without changing reports', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-discovery-mcp-'));
  const {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:root});
  t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  const good=await call(client,'open_report',{report:fixture});
  const blocked=await call(client,'open_report',{report:{...fixture,id:'blocked-report'}});
  const filename=path.join(root,blocked.report_id,'current.json');
  const original=await fs.readFile(filename);
  const guard=path.join(root,blocked.report_id,'server.lock.guard');
  await fs.writeFile(guard,'invalid-owner');
  for(const name of ['list_reports','search_reports']) {
    const result=await call(client,name,{});
    assert.equal(result.total,1);
    assert.equal(result.reports[0].report_id,good.report_id);
    assert.deepEqual(result.unavailable_reports,[{report_id:blocked.report_id,reason:'Report lock unavailable',code:'invalid_viewer_lock'}]);
  }
  const molecules=await call(client,'list_molecules',{});
  assert.equal(molecules.total,0);
  assert.equal(molecules.unavailable_reports[0].report_id,blocked.report_id);
  assert.equal((await call(client,'list_molecules',{report_id:good.report_id})).unavailable_reports,undefined);
  await bad(client,'inspect_report',{report_id:blocked.report_id},/invalid_viewer_lock/);
  await fs.unlink(guard);
  const recovered=await call(client,'list_reports',{});
  assert.equal(recovered.total,2);assert.equal(recovered.unavailable_reports,undefined);
  assert.deepEqual(await fs.readFile(filename),original);
});

test('native file entrypoint advertises exact extensions and preserves host metadata errors',async t=>{
 const {client}=await clientAt();t.after(()=>client.close());
 const file={name:'example.swx',resourceUri:'host-resource://example'};
 const entry=(await client.listTools()).tools.find(t=>t.name==='specdeck_file');
 assert.deepEqual(entry._meta['openai/ui'].entrypoints,[{type:'file',extensions:['.swx','.swrx']}]);
 assert.deepEqual((await call(client,'specdeck_file',{file})).file,file);
 const result=await client.callTool({name:'viewer_open_file',arguments:{file}});
 assert.equal(result.isError,true);assert.equal(JSON.parse(result.content[0].text).code,'file_access_unavailable');
 const mismatched=await client.callTool({name:'viewer_open_file',arguments:{file},_meta:{'openai/resource':{path:'/tmp/example.zip'}}});
 assert.equal(JSON.parse(mismatched.content[0].text).code,'unsupported_format');
});

test('molecule contracts expose view variants, preserve atomicity and report undisplayed additions', async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const tools = (await client.listTools()).tools;
  const variants = tools.find(t => t.name === 'write_views').inputSchema.properties.views.items.oneOf;
  assert.ok(variants.find(v => v.properties.kind.const === 'molecules').required.includes('molecule_ids'));
  assert.ok(variants.find(v => v.properties.kind.const === 'scheme').properties.items);
  assert.ok(variants.find(v => v.properties.kind.const === 'scheme').properties.steps);
  const inspectMolecule = tools.find(t => t.name === 'inspect_molecule');
  assert.equal(inspectMolecule.annotations.readOnlyHint, false);
  assert.equal(inspectMolecule.annotations.destructiveHint, false);
  assert.equal(inspectMolecule.annotations.idempotentHint, false);
  const atomSchema = inspectMolecule.outputSchema.properties.result.properties.molecule.properties.atoms.items;
  assert.ok(atomSchema.required.includes('map_number'));
  assert.ok(atomSchema.required.includes('hydrogens'));
  const initial = await call(client, 'open_report', {report: {
    ...fixture, id:'molecule-contracts',
    molecules:{ethanol:{smiles:'CCO',title:'Ethanol',details:{provenance:{source:'test'}}}},
    views:[{...view,molecule_ids:[]},{id:'structures',title:'Structures',kind:'molecules',molecule_ids:['ethanol']}],
  }});
  let revision = initial.revision;
  const args = () => ({report_id:initial.report_id,expected_revision:revision});
  const update = async payload => {
    const receipt = await call(client,'write_molecules',{...args(),...payload});
    revision=receipt.revision;
    return receipt;
  };
  let receipt = await update({molecules:{acid:{smiles:'CC(=O)O'}}});
  assert.equal(receipt.warnings.length,1);
  assert.match(receipt.warnings[0], /acid/);
  // Renaming an already-hidden record is not a repeated unsolicited warning.
  receipt = await update({molecules:{acid:{smiles:'CC(=O)O',title:'Acetic acid'}}});
  assert.deepEqual(receipt.warnings,[]);
  // Explicit scheme placement counts as displayed and remains agent controlled.
  receipt = await update({molecules:{enol:{smiles:'C=CO'}},views:[{
    id:'scheme',title:'Equilibrium',kind:'scheme',steps:[{from:['acid'],to:['enol'],arrow:'equilibrium'}],
  }]});
  assert.deepEqual(receipt.warnings,[]);
  // An unrestricted spectrum-side selector offers newly added molecules.
  receipt = await update({molecules:{water:{smiles:'O'}},views:[view]});
  assert.deepEqual(receipt.warnings,[]);
  // Molecule prose survives metadata patches and inspection, without touching structure.
  const beforeText = await call(client,'inspect_molecule',{report_id:initial.report_id,molecule_id:'ethanol'});
  const fields = tools.find(t=>t.name==='write_molecules').inputSchema.properties.molecules.additionalProperties.properties;
  assert.match(fields.title.description,/Short molecule/);
  assert.ok(fields.explanation && fields.details);
  for (const set of [{explanation:'Identity supported',details:{method:'Full reasoning\nAdditional provenance',provenance:{source:'test'}}},{title:'Short label'}])
    revision=(await call(client,'update_records',{...args(),...moleculeEdits({ethanol:set})})).revision;
  const afterText = await call(client,'inspect_molecule',{report_id:initial.report_id,molecule_id:'ethanol'});
  assert.equal(afterText.molecule.explanation,'Identity supported');
  assert.equal(afterText.molecule.details.method,'Full reasoning\nAdditional provenance');
  assert.deepEqual(afterText.molecule.graph,beforeText.molecule.graph);
  assert.deepEqual(afterText.molecule.details.provenance,{source:'test'});
  const inspected=await call(client,'inspect_report',{report_id:initial.report_id,section:'molecules',ids:['ethanol']});
  assert.deepEqual(inspected.records[0].details,afterText.molecule.details);
  const invalid=await client.callTool({name:'write_molecules',arguments:{...args(),molecules:{ethanol:{explanation:{bad:true}}}}});
  assert.ok(invalid.isError);
  await bad(client,'write_molecules',{...args(),molecules:{ethanol:{details:null}}},/details/);
  const cleared = await call(client,'update_records',{...args(),updates:[{target:{section:'molecules',id:'ethanol'},unset:['details']}]});
  revision = cleared.revision;
  assert.equal((await call(client,'inspect_molecule',{report_id:initial.report_id,molecule_id:'ethanol'})).molecule.details,undefined);
  // Complete replacement removes omitted metadata, without changing atom IDs.
  await update({molecules:{ethanol:{smiles:'CCO',title:'Renamed'}}});
  const molecule = await call(client,'inspect_molecule',{report_id:initial.report_id,molecule_id:'ethanol'});
  assert.equal(molecule.molecule.provenance,undefined);
  assert.equal(molecule.molecule.atoms[0].id,'a1');
  const failures = [
    ['inspect_molecule',{molecule_id:'absent'},'unknown_molecule','absent'],
    ['write_molecules',{molecules:{bad:{smiles:'C1('}}},'invalid_smiles','bad'],
    ['write_molecules',{molecules:{ethanol:{smiles:'OCC'}}},'molecule_identity_changed','ethanol'],
    ['write_views',{views:[{id:'missing',title:'Missing',kind:'molecules',molecule_ids:['absent']}]},'unknown_molecule','absent'],
    ['write_annotations',{annotations:[{id:'wrong',title: "Test observation", summary:'Invalid atom',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}},targets:[{molecule_id:'ethanol',atom_ids:['a999']}]}]},'unknown_atom','ethanol'],
  ];
  for (const [name,payload,code,molecule_id] of failures) {
    const result = await client.callTool({name,arguments:{...args(),...payload}});
    assert.equal(result.isError,true);
    const error=JSON.parse(result.content[0].text);
    assert.equal(error.code,code);
    assert.equal(error.molecule_id,molecule_id);
    assert.ok(error.recovery);
    assert.equal((await call(client,'inspect_report',{report_id:initial.report_id})).revision,revision);
  }
  // Both inline and file input enforce scheme requirements before mutation.
  await bad(client,'write_views',{...args(),views:[{id:'broken',title:'Broken',kind:'scheme'}]},/steps|Invalid input/i);
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-molecule-schema-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const data_path=path.join(dir,'update.json');
  await fs.writeFile(data_path,JSON.stringify({molecules:{salt:{smiles:'[Na+].[Cl-]'}},views:[{id:'bad-scheme',title:'Bad scheme',kind:'scheme'}]}));
  await bad(client,'write_molecules',{...args(),data_path},/steps|Invalid input/i);
  assert.equal((await call(client,'inspect_report',{report_id:initial.report_id})).revision,revision);
});

test('MCP exposes persisted CX stereo, groups, file export and atomic entity evidence', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-stereo-mcp-'));
  const {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:path.join(dir,'library')});
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  let current=await call(client,'open_report',{report:{...fixture,id:'stereo-evidence',molecules:{product:{smiles:'CC[C@H](O)[C@H](C)O |o1:2,4|'}}}});
  const args=()=>({report_id:current.report_id,expected_revision:current.revision});
  const update=async(name,payload)=>{const r=await call(client,name,{...args(),...payload});current.revision=r.revision;return r;};
  const {molecule:m}=await call(client,'inspect_molecule',{report_id:current.report_id,molecule_id:'product'});
  assert.equal(m.graph.stereo_groups[0].type,'or');
  const c=m.atoms.find(a=>a.hydrogens===3),ids=m.atoms.filter(a=>a.element==='H'&&a.bonded_to.includes(c.id)).map(a=>a.id);
  await update('update_records',moleculeEdits({product:{groups:{methyl:{atom_ids:ids}}}}));
  await update('write_entities',{entities:[{id:'r1',assignment:{mode:'collective',targets:[{molecule_id:'product',group_id:'methyl'}]}}],annotations:[{
    id:'multiplet',title: "Test observation", summary:'Synthetic test methyl',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}},entities:[{entity_id:'r1',axis:'x'}],
  }]});
  const inspected=await call(client,'inspect_report',{report_id:current.report_id,section:'entities'});
  assert.equal(inspected.records[0].assignment.mode,'collective');
  const state=JSON.parse((await client.readResource({uri:`specdeck://reports/${current.report_id}/state`})).contents[0].text);
  assert.deepEqual(state.annotations[0].targets[0].atom_ids,ids);
  const output=path.join(dir,'molecule.json');
  const exported=await call(client,'inspect_molecule',{...args(),molecule_id:'product',export_path:output});
  assert.equal(exported.molecule,undefined);assert.equal(JSON.parse(await fs.readFile(output,'utf8')).molecule.graph.atoms.length,m.atoms.length);
  await bad(client,'remove_records',{...args(),remove:{entities:['r1']}},/unknown entity/);
  await bad(client,'write_molecules',{...args(),molecules:{product:{smiles:m.smiles,graph:m.graph}}},/Structural input/);
  const doc=await client.readResource({uri:'specdeck://docs/evidence'});assert.match(doc.contents[0].text,/Alternative assignments/);
  await update('remove_records',{remove:{entities:['r1'],annotations:['multiplet']}});
});

test('unlinked observations accept empty entity lists through import and incremental MCP writes', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-unlinked-'));
  const {client} = await clientAt(plugin, {SPECDECK_LIBRARY_HOME: path.join(dir, 'library')});
  t.after(async () => {await client.close(); await fs.rm(dir, {recursive: true, force: true});});
  const observation = {
    id: 'signal', title: "Test observation", summary: 'Reviewed signal; assignment unresolved',
    anchor: {dataset_id: 'proton', kind: 'point', coordinates: {x: [2]}},
    entities: [],
  };
  const report = {...fixture, id: 'unlinked', annotations: [observation]};
  await call(client, 'validate_report', {report});
  let current = await call(client, 'open_report', {report});
  const args = () => ({report_id: current.report_id, expected_revision: current.revision});
  const state = async () => JSON.parse((await client.readResource({uri: `specdeck://reports/${current.report_id}/state`})).contents[0].text);
  let rendered = await state();
  assert.equal(rendered.annotations[0].evidence, undefined);
  assert.equal(rendered.annotations[0].targets, undefined);
  current = {...current, ...await call(client, 'write_annotations', {...args(), annotations: [observation]})};
  const file = path.join(dir, 'evidence.json');
  await fs.writeFile(file, JSON.stringify({
    entities: [{id: 'r1', details:{properties:{nucleus:'1H'}}}],
    annotations: [observation, {...observation, id: 'background'}],
  }));
  current = {...current, ...await call(client, 'write_entities', {...args(), data_path: file})};
  const linked = {...observation, entities: [{entity_id: 'r1', axis: 'x'}]};
  current = {...current, ...await call(client, 'write_annotations', {...args(), annotations: [linked]})};
  rendered = await state();
  assert.equal(rendered.annotations.length, 2);
  assert.equal(rendered.annotations.find(a => a.id === 'signal').evidence[0].entity_id, 'r1');
  assert.equal(rendered.annotations.find(a => a.id === 'background').evidence, undefined);
  // Classification is revisable and survives both inline and file writes without losing evidence.
  for (const classification of ['unclassified', 'analyte', 'non-analyte']) {
    await fs.writeFile(file, JSON.stringify({annotations: [{...linked, classification}]}));
    const payload = classification === 'analyte' ? {annotations: [{...linked, classification}]} : {data_path:file};
    current = {...current, ...await call(client, 'write_annotations', {...args(), ...payload})};
    rendered = await state();
    const signal = rendered.annotations.find(a=>a.id==='signal');
    assert.equal(signal.classification,classification);
    assert.equal(signal.evidence[0].entity_id,'r1');
  }
  const beforeInvalid=current.revision;
  await bad(client,'write_annotations',{...args(),annotations:[{...linked,classification:'solvent'}]},/classification|Invalid/i);
  await fs.writeFile(file,JSON.stringify({annotations:[{...linked,classification:'solvent'}]}));
  await bad(client,'write_annotations',{...args(),data_path:file},/classification|Invalid/i);
  assert.equal((await call(client,'inspect_report',{report_id:current.report_id})).revision,beforeInvalid);
  // An early linked claim can be corrected and unlinked under its original ID.
  const corrected = {
    id: 'signal', title: "Test observation", summary: 'Revised position; earlier entity association withdrawn',
    anchor: {...observation.anchor, coordinates: {x: [2.1]}},
    classification: 'non-analyte',
  };
  current = {...current, ...await call(client, 'write_annotations', {...args(), annotations: [corrected]})};
  const inspected = await call(client, 'inspect_report', {report_id: current.report_id, section: 'annotations', ids: ['signal']});
  assert.deepEqual(inspected.records[0], corrected);
  rendered = await state();
  assert.equal(rendered.annotations.length, 2);
  assert.equal(rendered.annotations.find(a => a.id === 'signal').evidence, undefined);
  current = {...current, ...await call(client, 'remove_records', {...args(), remove: {annotations: ['signal']}})};
  assert.deepEqual((await state()).annotations.map(a => a.id), ['background']);
  // Empty does not mean malformed links are accepted, or partial updates saved.
  await bad(client, 'write_annotations', {...args(), annotations: [
    {...observation, summary: 'This edit must not persist'},
    {...observation, id: 'bad', entities: [{entity_id: 'missing', axis: 'x'}]},
  ]}, /unknown entity/);
  assert.equal((await call(client, 'inspect_report', {report_id: current.report_id})).revision, current.revision);
  await bad(client, 'validate_report', {report: {...report, annotations: [{...observation, entities: null}]}}, /array/);
});

test('inspection counts integral-bearing observations in totals across datasets and views', {timeout: 60000}, async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const anchor = (dataset_id, x = [2]) => ({dataset_id, kind: x.length === 1 ? 'point' : 'region', coordinates: {x}});
  const point = {id: 'peak', anchor: anchor('proton'), title: "Test observation", summary: 'Signal'};
  const integral = {id: 'area', anchor: anchor('proton', [1, 3]), title: "Test observation", summary: 'Measured region',
    integral: {mode: 'computed', baseline: {kind: 'none'}}};
  const grid = {id: 'grid', kind: 'grid', source_ids: [], axes: {...trace.axes, z: {label: 'Intensity', unit: null}},
    data: {x: [1, 2], y: [1, 2], z: [0, 1, -1, 0]}};
  let current = await call(client, 'open_report', {report: {
    ...fixture,
    datasets: [trace, {...trace, id: 'empty'}, {...trace, id: 'unshown'}, grid],
    molecules: {carbon: {smiles: 'C'}, water: {smiles: 'O'}},
    views: [view,
      {...view, id: 'empty', series: [{dataset_id: 'empty'}]},
      {...view, id: 'overlay', series: [{dataset_id: 'proton'}, {dataset_id: 'empty'}, {dataset_id: 'proton'}]},
      {...view, id: 'repeat'},
      {id: 'grid', title: '2D', kind: 'contour', series: [{dataset_id: 'grid'}]},
      {id: 'molecules', title: 'Molecules', kind: 'molecules', molecule_ids: ['carbon', 'water']},
      {id: 'scheme', title: 'Scheme', kind: 'scheme', steps: [{from: ['carbon'], to: ['water']}]},
    ],
    annotations: [point, integral,
      {id: 'grid-peak', title: "Test observation", summary: 'Cross peak', anchor: {...anchor('grid'), coordinates: {x: [2], y: [1]}}},
      {id: 'unshown-peak', title: "Test observation", summary: 'Not in a view', anchor: anchor('unshown')},
    ],
  }});
  const args = () => ({report_id: current.report_id, expected_revision: current.revision});
  const inspect = (options = {}) => call(client, 'inspect_report', {...args(), ...options});
  const pair = r => [r.observation_count, r.integral_count];
  const byId = r => Object.fromEntries(r.records.map(v => [v.id, pair(v)]));
  const before = await client.readResource({uri: `specdeck://reports/${current.report_id}/state`});
  const overview = await inspect();
  assert.deepEqual(byId(overview), {
    proton: [2, 1], empty: [0, 0], overlay: [2, 1], repeat: [2, 1], grid: [1, 0],
    molecules: [undefined, undefined], scheme: [undefined, undefined],
  });
  assert.equal(overview.counts.annotations, 4); // Existing total includes integral records.
  assert.equal(overview.counts.integrals, 1);
  const datasets = await inspect({section: 'datasets'});
  assert.deepEqual(byId(datasets), {proton: [2, 1], empty: [0, 0], unshown: [1, 0], grid: [1, 0]});
  assert.ok(datasets.records.every(r => r.data === undefined));
  assert.deepEqual(await client.readResource({uri: `specdeck://reports/${current.report_id}/state`}), before,
    'inspection must not mutate report state');
  const page = await inspect({ids: ['proton', 'empty', 'overlay'], offset: 1, limit: 1});
  assert.equal(page.total, 3);
  assert.equal(page.next_offset, 2);
  assert.deepEqual(byId(page), {empty: [0, 0]});
  assert.deepEqual(byId(await inspect({section: 'datasets', ids: ['unshown']})), {unshown: [1, 0]});
  const stale = current.revision;
  current = {...current, ...await call(client, 'write_annotations', {...args(), annotations: [
    {...point, anchor: anchor('empty')}, // Move a record, do not duplicate it.
    {...integral, integral: undefined}, // Remove the measurement, retaining the observation.
  ]})};
  assert.deepEqual(byId(await inspect({section: 'datasets'})), {
    proton: [1, 0], empty: [1, 0], unshown: [1, 0], grid: [1, 0],
  });
  assert.deepEqual(pair((await inspect({ids: ['overlay']})).records[0]), [2, 0]);
  await bad(client, 'inspect_report', {report_id: current.report_id, expected_revision: stale}, /Revision conflict/);
  current = {...current, ...await call(client, 'remove_records', {...args(), remove: {annotations: ['area', 'peak']}})};
  assert.deepEqual(pair((await inspect({ids: ['overlay']})).records[0]), [0, 0]);
});


test('rename and publish receipts support follow-up writes; unchanged edits preserve storage and revision', async t => {
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-receipt-refinements-'));
  const {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home});
  t.after(async()=>{await client.close();await fs.rm(home,{recursive:true,force:true});});
  const opened=await call(client,'open_report',{report:fixture});
  const filename=path.join(home,opened.report_id,'current.json');
  const infofile=path.join(home,opened.report_id,'info.json');
  const original=await fs.readFile(filename,'utf8'), info=await fs.readFile(infofile,'utf8');
  assert.equal(Object.hasOwn(JSON.parse(original),'assets'),false);
  assert.equal(Object.hasOwn(JSON.parse(original),'assignment_alternatives'),false);
  const fixed=new Date('2000-01-01');await fs.utimes(filename,fixed,fixed);
  const stamp=(await fs.stat(filename)).mtimeMs;
  const reportAck={upserted_ids:[fixture.id],removed_ids:[],upserted_count:1,removed_count:0,ids_truncated:false};
  let revision=opened.revision;
  for(let i=0;i<2;i++){
    const r=await call(client,'manage_library',{action:'rename_report',report_id:opened.report_id,expected_revision:revision,name:fixture.title});
    assert.equal(r.revision,revision);assert.equal(r.id,fixture.id);
    assert.deepEqual(r.changes.report,reportAck);assert.deepEqual(r.warnings,[]);
    assert.equal(await fs.readFile(filename,'utf8'),original);
    assert.equal(await fs.readFile(infofile,'utf8'),info);
    assert.equal((await fs.stat(filename)).mtimeMs,stamp);
  }
  // Other collection edits must not insert untouched empty collections either.
  const sameView=await call(client,'write_views',{report_id:opened.report_id,expected_revision:revision,views:fixture.views});
  assert.equal(sameView.revision,revision);assert.equal(await fs.readFile(filename,'utf8'),original);
  const renamed=await call(client,'manage_library',{action:'rename_report',report_id:opened.report_id,expected_revision:revision,name:'Renamed'});
  assert.notEqual(renamed.revision,revision);assert.deepEqual(renamed.changes.report,reportAck);
  assert.equal(renamed.counts.datasets,1);revision=renamed.revision;
  const updated=await call(client,'update_records',{report_id:opened.report_id,expected_revision:revision,updates:[{target:{section:'report'},set:{details:{summary:'Follow-up uses rename revision'}}}]});
  revision=updated.revision;
  for(const file of [false,true]){
    const doc=JSON.parse(await fs.readFile(filename,'utf8'));
    doc.title=file?'File publication':'Inline publication';doc.details={summary:'Metadata publication',file};
    const input=file?{package_path:path.join(home,'publish.json')}:{report:doc};
    if(file)await fs.writeFile(input.package_path,JSON.stringify(doc));
    const published=await call(client,'replace_report',{report_id:opened.report_id,expected_revision:revision,...input});
    assert.deepEqual(published.changes.report,reportAck);
    assert.equal(published.counts.datasets,1);assert.ok(JSON.stringify(published).length<2000);
    const saved=JSON.parse(await fs.readFile(filename,'utf8'));
    assert.equal(saved.title,doc.title);assert.deepEqual(saved.details,doc.details);
    assert.deepEqual(saved.datasets,JSON.parse(original).datasets);
    const retry=await call(client,'replace_report',{report_id:opened.report_id,expected_revision:published.revision,...input});
    assert.equal(retry.revision,published.revision);assert.deepEqual(retry.changes.report,reportAck);
    revision=published.revision;
  }
  await bad(client,'manage_library',{action:'rename_report',report_id:opened.report_id,expected_revision:opened.revision,name:'Stale'},/Revision conflict/);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,revision);
});

for (const host of ['codex', 'claude']) test('published tool inputs expose their arguments in '+host, async t => {
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host});t.after(()=>client.close());
  const {tools}=await client.listTools();
  const noArguments=new Set(['viewer_migration_status','specdeck_home','specdeck_panel']);
  for(const tool of tools){
    assert.equal(tool.inputSchema.type,'object',tool.name);
    assert.equal(tool.inputSchema.oneOf,undefined,tool.name);
    assert.equal(tool.inputSchema.anyOf,undefined,tool.name);
    assert.equal(Object.keys(tool.inputSchema.properties??{}).length>0,!noArguments.has(tool.name),tool.name);
  }
  for (const tool of tools) assert.equal(tool.inputSchema.additionalProperties,false,tool.name+' must reject unknown arguments');
  assert.equal(tools.find(tool=>tool.name==='prepare_spectra').inputSchema.properties.sources.items.additionalProperties,false);
  for (const name of ['specdeck_file','viewer_open_file']) assert.equal(tools.find(tool=>tool.name===name).inputSchema.properties.file.additionalProperties,false);
  const schema=tools.find(tool=>tool.name==='manage_library').inputSchema;
  assert.deepEqual(Object.keys(schema.properties).sort(),['action','expected_revision','folder_id','name','report_id','report_ids']);
  assert.deepEqual(schema.required,['action']);
  assert.deepEqual(schema.properties.action.enum,['rename_report','move_reports','trash_reports','restore_reports','delete_reports','create_folder','rename_folder','delete_folder']);
  for(const key of ['report_id','report_ids','folder_id','name','expected_revision']) assert.ok(schema.properties[key].description,key);
  assert.equal(schema.properties.report_ids.minItems,1);assert.equal(schema.properties.report_ids.maxItems,100);
  assert.equal(schema.properties.name.minLength,1);assert.equal(schema.properties.name.maxLength,200);
});

for (const host of ['codex', 'claude']) test('tool boundaries reject typos before side effects in '+host, async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-input-boundaries-'));
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host,SPECDECK_LIBRARY_HOME:path.join(root,'library')});
  t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  const details={custom:{arbitrary_key:[1,null,{another_key:true}]}};
  const opened=await call(client,'open_report',{report:{...fixture,details,views:[...fixture.views,
    {id:'scheme',kind:'scheme',title:'Scheme',items:[{id:'note',kind:'text',text:'Test'}]}]}});
  const before=await call(client,'list_reports',{});
  const status=await call(client,'viewer_migration_status',{});
  const fileInput={name:'test.swx',resourceUri:'host-resource://test'};
  const preparedDir=path.join(root,'must-not-be-created');
  const preparation={sources:[{format:'bruker-pdata',path:path.join(root,'missing-source')}],output_dir:preparedDir};
  const cases=[
    ['render_view',{report_id:opened.report_id,view_id:'scheme',diagnostics_ony:true},/diagnostics_ony/],
    ['manage_library',{action:'create_folder',name:'Must not exist',namme:'Typo'},/namme/],
    ['manage_library',{action:'trash_reports',report_ids:[opened.report_id],report_idz:[]},/report_idz/],
    ['prepare_spectra',{...preparation,unknown_key:true},/unknown_key/],
    ['prepare_spectra',{...preparation,sources:[{...preparation.sources[0],titel:'Typo'}]},/sources\[0\].*titel/],
    ['specdeck_home',{unexpected:true},/unexpected/],
    ['specdeck_panel',{unexpected:true},/unexpected/],
    ['viewer_migration_status',{unexpected:true},/unexpected/],
    ['viewer_migration',{action:'start',unexpected:true},/unexpected/],
    ['specdeck_file',{file:fileInput,unexpected:true},/unexpected/],
    ['viewer_open_file',{file:fileInput,unexpected:true},/unexpected/],
    ['specdeck_file',{file:{...fileInput,unexpected:true}},/file.*unexpected/],
    ['viewer_open_file',{file:{...fileInput,unexpected:true}},/file.*unexpected/],
  ];
  for(const [name,args,message] of cases) await bad(client,name,args,message);
  assert.deepEqual(await call(client,'list_reports',{}),before);
  assert.deepEqual(await call(client,'viewer_migration_status',{}),status);
  await assert.rejects(fs.stat(preparedDir),{code:'ENOENT'});
  const inspected=await call(client,'inspect_report',{report_id:opened.report_id,section:'report'});
  assert.equal(inspected.revision,opened.revision);assert.deepEqual(inspected.records[0].details,details);
  for(const name of ['specdeck_home','specdeck_panel'])assert.deepEqual(await call(client,name,{}),{status:'loading'});
  assert.deepEqual((await call(client,'specdeck_file',{file:fileInput})).file,fileInput);
  const preview=await client.callTool({name:'render_view',arguments:{report_id:opened.report_id,view_id:'scheme',diagnostics_only:true}});
  assert.ok(!preview.isError,JSON.stringify(preview));assert.ok(!preview.content.some(c=>c.type==='resource'));
  const full=await client.callTool({name:'render_view',arguments:{report_id:opened.report_id,view_id:'scheme'}});
  assert.ok(!full.isError,JSON.stringify(full));assert.ok(full.content.some(c=>c.type==='resource'));
});

for (const host of ['codex', 'claude']) test('all eight library actions retain validation and deletion safeguards in '+host, async t => {
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host});t.after(()=>client.close());
  const organize=args=>call(client,'manage_library',args);
  const list=()=>call(client,'list_reports',{});
  const first=await call(client,'open_report',{report:fixture});
  const second=await call(client,'open_report',{report:{...fixture,id:'retained-report',title:'Retained'}});
  const folder=await organize({action:'create_folder',name:'  Project  '});
  assert.equal((await list()).folders[0].name,'Project');
  const valid={
    rename_report:{report_id:first.report_id,expected_revision:first.revision,name:'Renamed'},
    move_reports:{report_ids:[first.report_id],folder_id:folder.folder_id},
    trash_reports:{report_ids:[first.report_id]},restore_reports:{report_ids:[first.report_id]},
    delete_reports:{report_ids:[first.report_id]},create_folder:{name:'Another'},
    rename_folder:{folder_id:folder.folder_id,name:'Renamed folder'},delete_folder:{folder_id:folder.folder_id},
  };
  const before=await list();
  for(const [action,fields] of Object.entries(valid)) for(const key of Object.keys(fields)){
    const args={action,...fields};delete args[key];
    await bad(client,'manage_library',args,new RegExp(key));
  }
  for(const args of [
    {action:'rename_folder',folder_id:null,name:'Invalid'},
    {action:'delete_folder',folder_id:null},
    {action:'move_reports',report_ids:[first.report_id],folder_id:'invalid'},
    {action:'rename_report',...valid.rename_report,report_id:'invalid'},
    {action:'create_folder',name:'  '},{action:'create_folder',name:'x'.repeat(201)},
    {action:'trash_reports',report_ids:[]},{action:'trash_reports',report_ids:Array(101).fill(first.report_id)},
    {action:'restore_reports',report_ids:['invalid']},{action:'delete_reports',report_ids:['invalid']},
    {action:'unknown'},
  ]) await bad(client,'manage_library',args,/invalid|small|big|expected|option/i);
  await bad(client,'manage_library',{action:'rename_report',...valid.rename_report,expected_revision:'stale'},/Revision conflict/);
  await bad(client,'manage_library',{action:'delete_reports',report_ids:[first.report_id]},/Trash before permanent deletion/);
  assert.deepEqual(await list(),before);

  await organize({action:'rename_report',...valid.rename_report});
  assert.equal((await list()).reports.find(r=>r.report_id===first.report_id).title,'Renamed');
  await organize({action:'rename_folder',...valid.rename_folder});
  assert.equal((await list()).folders[0].name,'Renamed folder');
  const ids=[first.report_id,second.report_id];
  assert.deepEqual(await organize({action:'move_reports',report_ids:[...ids,first.report_id],folder_id:folder.folder_id}),{ok:true,changed:2,unchanged:0});
  assert.deepEqual(await organize({action:'move_reports',report_ids:ids,folder_id:folder.folder_id}),{ok:true,changed:0,unchanged:2});
  assert.deepEqual(await organize({action:'move_reports',report_ids:[second.report_id],folder_id:null}),{ok:true,changed:1,unchanged:0});
  await organize({action:'trash_reports',report_ids:[first.report_id]});
  assert.equal((await call(client,'list_reports',{folder:'trash'})).total,1);
  await organize({action:'restore_reports',report_ids:[first.report_id]});
  assert.equal((await call(client,'list_reports',{folder:folder.folder_id})).total,1);
  await organize({action:'move_reports',report_ids:[second.report_id],folder_id:folder.folder_id});
  await organize({action:'trash_reports',report_ids:[first.report_id]});
  await bad(client,'manage_library',{action:'delete_reports',report_ids:ids},/Trash before permanent deletion/);
  assert.equal((await call(client,'list_reports',{folder:'trash'})).total,1);
  assert.deepEqual(await organize({action:'delete_reports',report_ids:[first.report_id]}),{ok:true,changed:1,unchanged:0});
  assert.equal((await call(client,'list_reports',{folder:'trash'})).total,0);
  await organize({action:'delete_folder',folder_id:folder.folder_id});
  assert.equal((await list()).folders.length,0);
  const remaining=await call(client,'list_reports',{folder:'unfiled'});
  assert.equal(remaining.total,1);assert.equal(remaining.reports[0].report_id,second.report_id);
  assert.equal((await call(client,'inspect_report',{report_id:second.report_id})).revision,second.revision);
  const data=await call(client,'inspect_dataset',{report_id:second.report_id,dataset_id:'proton'});
  assert.deepEqual(data.data,trace.data);
});

test('agents and native library controls organize reports through MCP and keep deletion recoverable', async t => {
  const {client}=await clientAt();
  t.after(()=>client.close());
  const tool=(await client.listTools()).tools.find(tool=>tool.name==='manage_library');
  assert.deepEqual(tool._meta.ui.visibility,['app','model']);
  const report=await call(client,'open_report',{report:fixture});
  const other=await call(client,'open_report',{report:{...fixture,id:'untouched-report',title:'Untouched'}});
  const datasets=await call(client,'inspect_report',{report_id:report.report_id,section:'datasets'});
  const untouched=(await call(client,'list_reports',{})).reports.find(row=>row.report_id===other.report_id);
  const folder=await call(client,'manage_library',{action:'create_folder',name:'Project'});
  await call(client,'manage_library',{action:'move_reports',report_ids:[report.report_id],folder_id:folder.folder_id});
  assert.equal((await call(client,'list_reports',{folder:folder.folder_id})).total,1);
  await call(client,'manage_library',{action:'rename_report',report_id:report.report_id,expected_revision:report.revision,name:'Updated title'});
  assert.equal((await call(client,'list_reports',{})).reports.find(row=>row.report_id===report.report_id).title,'Updated title');
  await bad(client,'manage_library',{action:'rename_report',report_id:report.report_id,expected_revision:report.revision,name:'Stale title'},/Revision conflict/);
  await call(client,'manage_library',{action:'rename_folder',folder_id:folder.folder_id,name:'Renamed project'});
  assert.equal((await call(client,'list_reports',{})).folders[0].name,'Renamed project');
  await call(client,'manage_library',{action:'trash_reports',report_ids:[report.report_id]});
  assert.equal((await call(client,'list_reports',{})).total,1);
  assert.equal((await call(client,'list_reports',{folder:'trash'})).total,1);
  await call(client,'manage_library',{action:'restore_reports',report_ids:[report.report_id]});
  assert.equal((await call(client,'list_reports',{folder:folder.folder_id})).total,1);
  await call(client,'manage_library',{action:'delete_folder',folder_id:folder.folder_id});
  assert.equal((await call(client,'list_reports',{folder:'unfiled'})).total,2);
  await bad(client,'manage_library',{action:'trash_reports',report_ids:['000000000000000000000000']},/Unknown report/);
  const after=await call(client,'inspect_report',{report_id:report.report_id,section:'datasets'});
  assert.deepEqual(after.records,datasets.records);
  assert.deepEqual((await call(client,'list_reports',{})).reports.find(row=>row.report_id===other.report_id),untouched);
});

test('packaged library browsing and thumbnails work without an installed science runtime', async t => {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-saved-preview-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const env={SPECDECK_LIBRARY_HOME:path.join(root,'library')};
  const first=await clientAt(plugin,env);
  let ref;
  try {ref=await call(first.client,'open_report',{report:{...fixture,molecules:{water:{smiles:'O',title:'Water'}}}});}
  finally {await first.client.close();}
  const {client}=await clientAt(plugin,{...env,SPECDECK_SCIENCE_HOME:path.join(root,'absent-runtime')});
  t.after(()=>client.close());
  assert.equal((await call(client,'list_reports',{})).reports[0].has_thumbnail,true);
  const result=await client.readResource({uri:'specdeck://reports/'+ref.report_id+'/thumbnail'});
  const preview=JSON.parse(result.contents[0].text);
  assert.equal(preview.title,'Water');
  assert.match(preview.svg,/<svg/);
});

test('shared entities support file transport, compact receipts and filtered cross-spectrum reads',async t=>{
 const {client}=await clientAt(); const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-entity-mcp-'));
 t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
 const names=(await client.listTools()).tools.map(t=>t.name); assert.ok(names.includes('write_entities')); assert.ok(!names.includes('write_resonances'));
 let current=await call(client,'open_report',{report:fixture});
 const payload={entities:[{id:'unknown',kind:'unexpected feature',details:{properties:{condition:'test'}}}],annotations:[{id:'signal',title: "Test observation", summary:'Unassigned signal',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}},entities:[{entity_id:'unknown'}]}]};
 payload.annotations.push({id:'unrelated',title: "Test observation", summary:'Other signal',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[1]}}});
 const file=path.join(dir,'evidence.json'); await fs.writeFile(file,JSON.stringify(payload));
 const receipt=await call(client,'write_entities',{report_id:current.report_id,expected_revision:current.revision,data_path:file});
 assert.equal(receipt.counts.entities,1); assert.deepEqual(receipt.changes.entities.upserted_ids,['unknown']); assert.equal(receipt.annotations,undefined);
 const page=await call(client,'inspect_report',{report_id:current.report_id,section:'annotations',entity_ids:['unknown'],limit:1});
 assert.equal(page.total,1); assert.equal(page.records[0].id,'signal'); assert.equal(page.records[0].dataset_label,'Signed trace');
 await bad(client,'inspect_report',{report_id:current.report_id,section:'annotations',entity_ids:['missing']},/existing entities/);
 await bad(client,'write_entities',{report_id:current.report_id,expected_revision:current.revision,...payload},/Revision conflict/);
 await bad(client,'remove_records',{report_id:current.report_id,expected_revision:receipt.revision,remove:{entities:['unknown']}},/unknown entity/);
 const removed=await call(client,'remove_records',{report_id:current.report_id,expected_revision:receipt.revision,remove:{entities:['unknown'],annotations:['signal']}});
 assert.equal(removed.counts.entities,0); assert.deepEqual(removed.changes.entities.removed_ids,['unknown']);
});

test('invalid evidence in a complete report file leaves the saved revision unchanged', async t => {
  const {client} = await clientAt();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-invalid-entity-'));
  t.after(async () => {
    await client.close();
    await fs.rm(dir, {recursive:true, force:true});
  });
  const current = await call(client, 'open_report', {report:fixture});
  const package_path = path.join(dir, 'report.json');
  await fs.writeFile(package_path, JSON.stringify({
    ...fixture, entities:[{id:'broken', assignment:false}],
  }));
  const response = await client.callTool({name:'replace_report', arguments:{
    report_id:current.report_id, expected_revision:current.revision, package_path,
  }});
  assert.equal(response.isError, true);
  const error = JSON.parse(response.content[0].text);
  // Malformed fields are now rejected by the shared schema before integrity checks.
  assert.equal(error.code, 'operation_failed');
  assert.match(error.error, /entities\[0\]\.assignment: Invalid input: expected object/);
  assert.equal((await call(client, 'inspect_report', {report_id:current.report_id})).revision, current.revision);
});

test('MCP accepts paired atom groups from file and rejects overlap without mutation', async t => {
  const {client} = await clientAt();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-group-pair-'));
  t.after(async () => {await client.close(); await fs.rm(dir,{recursive:true,force:true});});
  const opened = await call(client,'open_report',{report:{...fixture,molecules:{dmf:{smiles:'CN(C)C=O'}}}});
  const {molecule} = await call(client,'inspect_molecule',{report_id:opened.report_id,molecule_id:'dmf'});
  const methyls = molecule.atoms.filter(a => a.element==='C' && a.hydrogens===3);
  const groups = Object.fromEntries(methyls.map((c,i) => ['methyl-'+i,{atom_ids:molecule.atoms.filter(a => a.element==='H' && a.bonded_to.includes(c.id)).map(a=>a.id)}]));
  const updated = await call(client,'update_records',{report_id:opened.report_id,expected_revision:opened.revision,...moleculeEdits({dmf:{groups}})});
  const pair = (entity_id,group_id) => ({entity_id,target:{molecule_id:'dmf',group_id}});
  const payload={entities:[{id:'a'},{id:'b'}],assignment_alternatives:[{id:'pair',alternatives:[
    [pair('a','methyl-0'),pair('b','methyl-1')],[pair('a','methyl-1'),pair('b','methyl-0')],
  ]}]};
  const data_path=path.join(dir,'pair.json');await fs.writeFile(data_path,JSON.stringify(payload));
  const saved=await call(client,'write_entities',{report_id:opened.report_id,expected_revision:updated.revision,data_path});
  const read=await call(client,'inspect_report',{report_id:opened.report_id,section:'assignment_alternatives'});
  assert.deepEqual(read.records,payload.assignment_alternatives);
  payload.assignment_alternatives[0].alternatives[0][1].target.group_id='methyl-0';
  await fs.writeFile(data_path,JSON.stringify(payload));
  await bad(client,'write_entities',{report_id:opened.report_id,expected_revision:saved.revision,data_path},/overlapping atom sets/);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,saved.revision);
});


test('view grouping roundtrips through MCP without changing evidence and validates file inputs', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-groups-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const {client}=await clientAt();t.after(()=>client.close());
  const annotation={id:'signal',classification:'analyte',title: "Test observation", summary:'Observed signal',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}},entities:[{entity_id:'resonance'}]};
  const report={...fixture,id:'grouped-test',entities:[{id:'resonance',kind:'nmr-resonance',details:{properties:{nucleus:'1H'}}}],annotations:[annotation],views:[{...view,group_path:['Sample A','NMR']}]};
  const opened=await call(client,'open_report',{report});
  const args={report_id:opened.report_id};
  const overview=await call(client,'inspect_report',args);
  assert.deepEqual(overview.records[0].group_path,['Sample A','NMR']);
  const before=await call(client,'inspect_report',{...args,section:'annotations'});
  const beforeEntities=await call(client,'inspect_report',{...args,section:'entities'});
  const changed=await call(client,'write_views',{...args,expected_revision:opened.revision,views:[{...view,group_path:['Reaction monitoring','5 min']}]});
  const after=await call(client,'inspect_report',{...args,section:'annotations'});
  assert.deepEqual(after.records,before.records);
  assert.deepEqual((await call(client,'inspect_report',{...args,section:'entities'})).records,beforeEntities.records);
  const json=path.join(dir,'views.json');await fs.writeFile(json,JSON.stringify({views:[{...view,group_path:[' ']}]}));
  await bad(client,'write_views',{...args,expected_revision:changed.revision,data_path:json},/group_path|nonblank|trimmed/);
  await bad(client,'open_report',{report:{...report,id:'bad-group-path',views:[{...view,group_path:'NMR'}]}},/Invalid input|group_path|array/);
  const input=path.join(dir,'report.json');await fs.writeFile(input,JSON.stringify({...report,id:'bad-file-path',views:[{...view,group_path:[null]}]}));
  await bad(client,'open_report',{package_path:input},/group_path/);
});


test('plot styles survive inline/file MCP creation, updates and reopening; invalid edits are atomic',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-style-mcp-'));
 const {client}=await clientAt();t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
 const styled={...view,palette:'specdeck',series:[{dataset_id:'proton',label:'Measured',style:{color:'#123456',line_style:'dash-dot',line_width:1.5}}]};
 const report={...fixture,views:[styled]};
 const package_path=path.join(dir,'report.json');await fs.writeFile(package_path,JSON.stringify(report));
 for(const input of [{report},{package_path}]){
  let opened=await call(client,'open_report',input);
  const inspect=async()=>await call(client,'inspect_report',{report_id:opened.report_id,section:'views'});
  assert.deepEqual((await inspect()).records[0].series,styled.series);
  for(const file of [false,true]){
   const changed={...styled,palette:'monochrome',series:[{dataset_id:'proton',style:{color:'#abcdef',line_style:'dotted'}}]};
   const data_path=path.join(dir,'update.json');await fs.writeFile(data_path,JSON.stringify({views:[changed]}));
   opened={...opened,...await call(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,...(file?{data_path}:{views:[changed]})})};
   assert.deepEqual((await inspect()).records[0].series,changed.series);
   const invalid={...changed,series:[{dataset_id:'proton',style:{color:'not-a-colour'}}]};
   await fs.writeFile(data_path,JSON.stringify({views:[invalid]}));
   await bad(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,...(file?{data_path}:{views:[invalid]})},/color|Invalid/);
   assert.equal((await inspect()).revision,opened.revision);
  }
  const reopened=await call(client,'open_report',{report_id:opened.report_id});assert.equal(reopened.revision,opened.revision);
  assert.equal((await inspect()).records[0].series[0].style.color,'#abcdef');
 }
});


test('heatmap and contour styles survive both MCP input paths and reject inapplicable settings',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-grid-style-'));
 const {client}=await clientAt();t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
 const grid={id:'grid',kind:'grid',source_ids:[],axes:{...trace.axes,z:{label:'Intensity',unit:'a.u.'}},data:{x:[0,1],y:[0,1],z:[-1,0,1,2]}};
 const views=[{id:'contour',title:'Contour',kind:'contour',series:[{dataset_id:'grid'}],contour_style:{positive:{color:'#112233'},negative:{color:'#445566',line_style:'dashed',line_width:1.2}}},{id:'heatmap',title:'Heatmap',kind:'heatmap',series:[{dataset_id:'grid'}],color_scale:['#112233','#ffffff','#445566']}];
 const report={...fixture,datasets:[grid],views};
 const package_path=path.join(dir,'report.json');await fs.writeFile(package_path,JSON.stringify(report));
 for(const input of [{report},{package_path}]){
  let opened=await call(client,'open_report',input);
  const records=(await call(client,'inspect_report',{report_id:opened.report_id,section:'views'})).records;
  assert.deepEqual(records[0].contour_style,views[0].contour_style);
  assert.deepEqual(records[1].color_scale,views[1].color_scale);
  for(const file of [false,true]){
   const updated={...views[1],color_scale:'purple-green'},data_path=path.join(dir,'update.json');
   await fs.writeFile(data_path,JSON.stringify({views:[updated]}));
   opened={...opened,...await call(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,...(file?{data_path}:{views:[updated]})})};
   const invalid={...views[0],color_scale:'teal'};
   await fs.writeFile(data_path,JSON.stringify({views:[invalid]}));
   await bad(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,...(file?{data_path}:{views:[invalid]})},/requires a heatmap/);
   const after=await call(client,'inspect_report',{report_id:opened.report_id,section:'views'});
   assert.equal(after.revision,opened.revision);assert.equal(after.records[1].color_scale,'purple-green');
  }
 }
});


test('series display round-trips through inline and file MCP edits without moving evidence',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-stack-mcp-'));
 const {client}=await clientAt();t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
 const annotation={id:'peak',title:"Test observation",summary:'Original signal',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[1],y:[3]}},entities:[{entity_id:'signal',axis:'x'}]};
 let opened=await call(client,'open_report',{report:{...fixture,entities:[{id:'signal',kind:'signal'}],annotations:[annotation]}});
 const inspect=section=>call(client,'inspect_report',{report_id:opened.report_id,section});
 const before=await inspect('annotations');
 for(const file of [false,true]) {
  const updated={...view,series:[{dataset_id:'proton',display:{y_scale:.5,y_offset:10}}]},data_path=path.join(dir,'views.json');
  await fs.writeFile(data_path,JSON.stringify({views:[updated]}));
  opened={...opened,...await call(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,...(file?{data_path}:{views:[updated]})})};
  assert.deepEqual((await inspect('views')).records[0].series,updated.series);
  assert.deepEqual((await inspect('annotations')).records,before.records);
  const invalid={...updated,y:{scale:'log'}};await fs.writeFile(data_path,JSON.stringify({views:[invalid]}));
  await bad(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,...(file?{data_path}:{views:[invalid]})},/linear/);
  assert.equal((await inspect('views')).revision,opened.revision);
 }
 assert.equal((await call(client,'open_report',{report_id:opened.report_id})).revision,opened.revision);
});

test('evidence links preserve Codex navigation and validate targets without changing reports', async t => {
 const {client:c}=await clientAt(plugin,{SPECDECK_APP_LINK_BASE:'codex://plugins/specdeck@personal/app/specdeck_home'});t.after(()=>c.close());
 const tools=(await c.listTools()).tools, tool=tools.find(t=>t.name==='get_view_link');
 assert.equal(tool.annotations.readOnlyHint,false);assert.equal(tool._meta?.ui?.resourceUri,undefined);
 assert.equal(tool.annotations.destructiveHint,false);assert.equal(tool.annotations.openWorldHint,false);
 assert.match(tool.description,/native app link/);
 for (const axis of ['x', 'y']) {
  const schema=tool.inputSchema.properties.bounds.properties[axis];
  assert.equal(schema.type,'array');
  assert.deepEqual(schema.items,{type:'number'});
  assert.equal(schema.minItems,2);assert.equal(schema.maxItems,2);
 }

 const ref=await call(c,'open_report',{report:{...fixture,annotations:[{id:'p',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}},title:"Test observation",summary:'A signal'}]}});
 const result=await call(c,'get_view_link',{report_id:ref.report_id,view_id:'proton',annotation_id:'p',bounds:{x:[1.5,2.5]}});
 const url=new URL(result.url);assert.equal(url.protocol,'codex:');assert.match(url.searchParams.get('path'),/view=proton&annotation=p&xmin=1.5&xmax=2.5/);
 assert.equal(result.revision,ref.revision);
 assert.equal((await call(c,'inspect_report',{report_id:ref.report_id})).revision,ref.revision);
 await bad(c,'get_view_link',{report_id:ref.report_id,view_id:'missing'},/view no longer exists/);
 await bad(c,'get_view_link',{report_id:ref.report_id,view_id:'proton',bounds:{x:[2,1]}},/increasing/);
 const both=await call(c,'get_view_link',{report_id:ref.report_id,view_id:'proton',bounds:{x:[1,3],y:[-2,3]}});
 assert.match(new URL(both.url).searchParams.get('path'),/xmin=1&xmax=3&ymin=-2&ymax=3/);
 for (const axis of ['x','y']) {
  for (const invalid of [['1','2'],[1],[1,2,3],[true,2],[null,2],[NaN,2],[1,Infinity]]) {
   await bad(c,'get_view_link',{report_id:ref.report_id,view_id:'proton',bounds:{[axis]:invalid}},/Invalid input|bounds/i);
  }
 }
 assert.equal((await call(c,'inspect_report',{report_id:ref.report_id})).revision,ref.revision);

});


test('evidence links use the shared browser viewer without a configured Codex URL', async t => {
 const {client:c}=await clientAt(plugin,{SPECDECK_APP_LINK_BASE:''});t.after(()=>c.close());
 const ref=await call(c,'open_report',{report:fixture});
 const link=await call(c,'get_view_link',{report_id:ref.report_id,view_id:'proton'});
 assert.match(link.url,/^http:\/\/127\.0\.0\.1:/);
 assert.equal((await fetch(link.url)).status,200);
 const base=new URL('.',link.url);
 const state=await (await fetch(new URL('api/state?report_id='+ref.report_id,base))).json();
 assert.equal(state.revision,ref.revision);assert.equal(state.report_id,ref.report_id);
 assert.equal((await call(c,'inspect_report',{report_id:ref.report_id})).revision,ref.revision);
});


test('geometry coordinates advertise numeric triples and preserve strict MCP validation', async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const tools = (await client.listTools()).tools;
  const geometrySchema = tools.find(t => t.name === 'write_molecules').inputSchema
    .properties.molecules.additionalProperties.properties.geometry;
  const objectSchema = geometrySchema.anyOf.find(s => s.type === 'object');
  const xyz = objectSchema.properties.coordinates.additionalProperties;
  assert.equal(xyz.type, 'array');
  assert.deepEqual(xyz.items, {type: 'number'});
  assert.equal(xyz.minItems, 3);
  assert.equal(xyz.maxItems, 3);

  const opened = await call(client, 'open_report', {report: {
    ...fixture, molecules: {water: {smiles: 'O', title: 'Water'}},
  }});
  const report_id = opened.report_id;
  const {molecule: before} = await call(client, 'inspect_molecule', {report_id, molecule_id: 'water'});
  const positions = [[0, 0, 0], [0.9572, 0, 0], [-0.239, 0.927, 0]];
  assert.equal(before.atoms.length, positions.length);
  const coordinates = Object.fromEntries(before.atoms.map((atom, i) => [atom.id, positions[i]]));
  const geometry = {unit: 'angstrom', method: 'Synthetic water test geometry', coordinates};
  const receipt = await call(client, 'update_records', {
    report_id, expected_revision: opened.revision, ...moleculeEdits({water:{geometry}}),
  });
  const {molecule: after} = await call(client, 'inspect_molecule', {report_id, molecule_id: 'water'});
  assert.deepEqual(after.geometry, geometry);
  assert.deepEqual(after.graph, before.graph);
  assert.deepEqual(after.atoms.map(a => a.id), before.atoms.map(a => a.id));
  assert.equal(after.title, 'Water');

  // Non-finite JS values become null on the JSON wire; none may be accepted.
  for (const invalid of [['0', '0', '0'], [0, 0], [0, 0, 0, 0], [true, 0, 0], [null, 0, 0], [NaN, 0, 0], [Infinity, 0, 0]]) {
    await bad(client, 'update_records', {
      report_id, expected_revision: receipt.revision,
      ...moleculeEdits({water:{geometry:{...geometry,coordinates:{...coordinates,[before.atoms[0].id]:invalid}}}}),
    }, /coordinates|Invalid input/i);
  }
  assert.equal((await call(client, 'inspect_report', {report_id})).revision, receipt.revision);
  const {molecule: unchanged} = await call(client, 'inspect_molecule', {report_id, molecule_id: 'water'});
  assert.deepEqual(unchanged.geometry, geometry);
});

test('list_reports exposes source counts, library contents and searches groups and molecules', async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const ref = await call(client,'open_report',{report:{...fixture,
    sources:[{id:'original',details:{path:'/original.csv'}}],
    datasets:[{...trace,source_ids:['original']}],
    molecules:{water:{smiles:'O',title:'Water reference'}},
    views:[{...view,group_path:['Measurements','S5']},
      {id:'structures',kind:'molecules',title:'Candidate structures',molecule_ids:['water']}],
  }});
  for (const query of ['S5','Measurements','Signed trace','Water reference','Candidate structures']) {
    const result = await call(client,'list_reports',{query});
    assert.equal(result.total,1);
    assert.equal(result.reports[0].report_id,ref.report_id);
    assert.deepEqual(result.reports[0].contents,['Measurements','Candidate structures']);
    assert.deepEqual(result.reports[0].counts,{sources:1,datasets:1,observations:0,molecules:1});
    assert.equal(result.statistics.sources,1);
    assert.equal(result.statistics.datasets,1);
    assert.equal('spectra' in result.statistics,false);
    assert.equal('search_text' in result.reports[0],false);
    assert.equal('experiments' in result.reports[0],false);
  }
});

test('write_views reorders and regroups atomically without changing evidence or data', async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const opened = await call(client, 'open_report', {report: {...fixture,
    views: [view, {...view, id: 'second', title: 'Second'}],
    entities: [{id: 'signal', kind: 'nmr_resonance'}],
    annotations: [{id: 'peak', title:"Test observation",summary: 'Observed peak',
      anchor: {dataset_id: 'proton', kind: 'point', coordinates: {x: [2]}},
      entities: [{entity_id: 'signal', axis: 'x'}]}],
  }});
  const report_id = opened.report_id;
  let revision = opened.revision;
  const inspect = section => call(client, 'inspect_report', {report_id, section});
  const unchanged = {};
  for (const section of ['datasets', 'annotations', 'entities']) unchanged[section] = (await inspect(section)).records;
  const update = async fields => {
    const receipt = await call(client, 'write_views', {report_id, expected_revision: revision, ...fields});
    revision = receipt.revision;
    return receipt;
  };
  const order = async () => (await inspect('views')).records.map(v => v.id);
  const originalViews = (await inspect('views')).records;
  const receipt = await update({view_order: ['second', 'proton']});
  assert.deepEqual(await order(), ['second', 'proton']);
  assert.deepEqual(receipt.changes.views.upserted_ids, ['second', 'proton']);
  assert.deepEqual((await inspect('views')).records, originalViews.slice().reverse());
  const third = {...view, id: 'third', title: 'Third', group_path: ['NMR']};
  await update({views: [third, {...view, group_path: ['NMR']}], view_order: ['third', 'proton', 'second']});
  assert.deepEqual(await order(), ['third', 'proton', 'second']);
  assert.deepEqual((await inspect('views')).records[1].group_path, ['NMR']);
  const file = path.join(await fs.mkdtemp(path.join(os.tmpdir(), 'sd-view-order-')), 'update.json');
  t.after(() => fs.rm(path.dirname(file), {recursive: true, force: true}));
  await fs.writeFile(file, JSON.stringify({view_order: ['proton', 'second', 'third']}));
  await update({data_path: file});
  assert.deepEqual(await order(), ['proton', 'second', 'third']);
  for (const view_order of [['proton'], ['proton', 'second', 'second'], ['proton', 'second', 'missing'], []]) {
    const fields = {views: [{...view, title: 'Must not be saved'}], view_order};
    for (const fromFile of [false, true]) {
      await fs.writeFile(file, JSON.stringify(fields));
      await bad(client, 'write_views', {report_id, expected_revision: revision,
        ...(fromFile ? {data_path: file} : fields)}, /view_order|Invalid input/i);
      assert.equal((await inspect('views')).revision, revision);
      assert.equal((await inspect('views')).records[0].title, view.title);
    }
  }
  await bad(client, 'write_views', {report_id, expected_revision: opened.revision, view_order: ['third','second','proton']}, /revision|conflict/i);
  await bad(client, 'write_views', {report_id, expected_revision: revision}, /views or view_order/);
  await bad(client, 'write_views', {report_id, expected_revision: revision, data_path: file, view_order: ['proton','second','third']}, /OR inline/);
  // Omitting ordering preserves positions and appends only new records.
  await update({views: [{...view, title: 'Renamed'}, {...view, id: 'fourth', title: 'Fourth'}]});
  assert.deepEqual(await order(), ['proton', 'second', 'third', 'fourth']);
  for (const section of Object.keys(unchanged)) assert.deepEqual((await inspect(section)).records, unchanged[section]);
  assert.equal((await call(client, 'open_report', {report_id})).revision, revision);
});

test('explicit view lifecycle is stable across molecular edits, ordering, removal and reopening', async t => {
  const libraryHome = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-explicit-views-'));
  const {client} = await clientAt(plugin, {SPECDECK_LIBRARY_HOME: libraryHome});
  t.after(async () => {await client.close(); await fs.rm(libraryHome, {recursive:true,force:true});});
  const structures = {id:'structures',kind:'molecules',title:'Components',molecule_ids:['water']};
  const opened = await call(client, 'open_report', {report:{...fixture,molecules:{water:{smiles:'O'}},views:[view,structures]}});
  const scope = {report_id:opened.report_id,expected_revision:opened.revision};
  const edit = async (name, fields) => {
    const result = await call(client,name,{...scope,...fields}); scope.expected_revision=result.revision; return result;
  };
  const views = async () => (await call(client,'inspect_report',{report_id:scope.report_id,section:'views'})).records;
  const original = await views();
  await edit('write_molecules',{molecules:{ethanol:{smiles:'CCO'}}});
  assert.deepEqual(await views(),original);
  const scheme = {id:'scheme',kind:'scheme',title:'Comparison',steps:[{from:['water'],to:['ethanol']}]};
  await edit('write_views',{views:[scheme]});
  assert.deepEqual((await views()).map(v=>v.id),['proton','structures','scheme']);
  for(const target of [structures,scheme]) {
    await edit('update_records',{updates:[{target:{section:'views',id:target.id},set:{context:'Saved view background',details:{summary:'Supporting metadata'}}}]});
    const saved=(await views()).find(v=>v.id===target.id);
    assert.equal(saved.context,'Saved view background');assert.deepEqual(saved.details,{summary:'Supporting metadata'});
  }
  const beforeOrder=await views();
  await edit('write_views',{view_order:['scheme','structures','proton']});
  assert.deepEqual(await views(),beforeOrder.slice().reverse());
  // Reordering never creates records, including when a spectrum uses the name molecules.
  await edit('write_views',{views:[{...view,id:'molecules',title:'Another spectrum'}],view_order:['molecules','scheme','structures','proton']});
  await edit('remove_records',{remove:{views:['scheme','structures']}});
  const remaining=await views();
  assert.deepEqual(remaining.map(v=>v.id),['molecules','proton']);
  await edit('update_records',moleculeEdits({water:{title:'Water'}}));
  assert.deepEqual(await views(),remaining);
  await bad(client,'write_views',{...scope,view_order:['molecules-overview','molecules','proton']},/view_order/);
  await bad(client,'remove_records',{...scope,remove:{views:['molecules','proton']}},/view|Invalid input/i);
  assert.equal((await call(client,'inspect_report',{report_id:scope.report_id})).revision,scope.expected_revision);
  assert.deepEqual(await views(),remaining);
  // A fresh server reopens the same saved authored tabs, without a runtime-only fallback.
  const fresh=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:libraryHome});
  try {
    assert.equal((await call(fresh.client,'open_report',{report_id:scope.report_id})).revision,scope.expected_revision);
    assert.deepEqual((await call(fresh.client,'inspect_report',{report_id:scope.report_id,section:'views'})).records,remaining);
  } finally {await fresh.client.close();}
});

test('full reports require explicit views for inline and file inputs; invalid publication is atomic', async t => {
  const {client}=await clientAt();t.after(()=>client.close());
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-required-view-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const filename=path.join(dir,'report.json');
  const moleculeReport={format:fixture.format,schema_version:fixture.schema_version,id:'explicit-molecule',title:'Molecules',molecules:{water:{smiles:'O'}},
    views:[{id:'structures',kind:'molecules',title:'Water',molecule_ids:['water']}]};
  const opened=await call(client,'open_report',{report:moleculeReport});
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id,section:'views'})).records[0].id,'structures');
  for(const views of [undefined,[]]) for(const fromFile of [false,true]) {
    const report={...moleculeReport,views};
    await fs.writeFile(filename,JSON.stringify(report));
    const input=fromFile?{package_path:filename}:{report};
    for(const name of ['validate_report','open_report']) await bad(client,name,input,/views|explicit view|Invalid input/i);
    await bad(client,'replace_report',{...input,report_id:opened.report_id,expected_revision:opened.revision},/views|explicit view|Invalid input/i);
    assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,opened.revision);
  }
  await fs.writeFile(filename,JSON.stringify({...moleculeReport,id:'file-molecule'}));
  const fromFile=await call(client,'open_report',{package_path:filename});
  assert.equal((await call(client,'inspect_report',{report_id:fromFile.report_id,section:'views'})).records[0].id,'structures');
});

test('unknown report IDs return recovery guidance through read and update tools', async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const report_id = '0'.repeat(24);
  for (const [name, extra] of [
    ['open_report', {}],
    ['inspect_report', {}],
    ['get_view_link', {view_id: 'proton'}],
    ['write_views', {expected_revision: 'missing', view_order: ['proton']}],
  ]) {
    const response = await client.callTool({name, arguments: {report_id, ...extra}});
    assert.equal(response.isError, true);
    const detail = JSON.parse(response.content[0].text);
    assert.equal(detail.code, 'report_not_found');
    assert.equal(detail.error, `Report not found: ${report_id}`);
    assert.match(detail.recovery, /list_reports/);
    assert.equal(detail.path, undefined);
  }
  assert.equal((await call(client, 'list_reports', {})).total, 0);
  const ref = await call(client, 'open_report', {report: fixture});
  assert.equal((await call(client, 'inspect_report', {report_id: ref.report_id})).revision, ref.revision);
});

test('saved view ranges roundtrip through MCP and reject invalid edits atomically',async(t)=>{
 const {client}=await clientAt();t.after(()=>client.close());
 const tools=(await client.listTools()).tools;
 assert.match(JSON.stringify(tools.find(t=>t.name==='write_views').inputSchema),/Initial and reset display range/);
 const opened=await call(client,'open_report',{report:fixture});
 const region={...view,id:'region',title:'Region',x:{range:[1.2,2.5],direction:'descending'}};
 const saved=await call(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,views:[region]});
 const inspected=await call(client,'inspect_report',{report_id:opened.report_id,section:'views'});
 assert.deepEqual(inspected.records.find(v=>v.id==='region').x.range,[1.2,2.5]);
 for(const range of [[2,1],[1,1],[9,10],['1',2]]){
  await bad(client,'write_views',{report_id:opened.report_id,expected_revision:saved.revision,views:[{...region,x:{range}}]},/range|Invalid input/i);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,saved.revision);
 }
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-range-edit-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const file=path.join(dir,'views.json');await fs.writeFile(file,JSON.stringify({views:[{...region,x:{range:[2,3]}}]}));
 const updated=await call(client,'write_views',{report_id:opened.report_id,expected_revision:saved.revision,data_path:file});
 assert.deepEqual((await call(client,'inspect_report',{report_id:opened.report_id,section:'views'})).records.find(v=>v.id==='region').x.range,[2,3]);
 const cleared=await call(client,'write_views',{report_id:opened.report_id,expected_revision:updated.revision,views:[{...region,x:{direction:'descending'}}]});
 assert.ok(cleared.revision!==updated.revision);
 assert.equal((await call(client,'inspect_report',{report_id:opened.report_id,section:'views'})).records.find(v=>v.id==='region').x.range,undefined);
});

test('observation presentation preserves rich records and evidence across all authoring paths', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-observation-presentation-'));
  const env = {SPECDECK_LIBRARY_HOME:path.join(dir,'library')};
  let {client} = await clientAt(plugin,env);
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const a = {id:'signal', title:'Unresolved signal', summary:'2 ppm; assignment pending.',
    explanation:'Interpretation with uncertainty.\n' + 'Additional context. '.repeat(50),
    details:{method:'Full scientific description.\n\n' + 'Measurement and uncertainty. '.repeat(100),measurements:{method:'external fit',values:[1.2,3.4],extra:{unit:'Hz'}},alternatives:['exchange','overlap']},
    anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}},
    entities:[{entity_id:'signal',axis:'x'}]};
  let current = await call(client,'open_report',{report:{...fixture,entities:[{id:'signal'}],annotations:[a]}});
  const args=()=>({report_id:current.report_id,expected_revision:current.revision});
  const read=()=>call(client,'inspect_report',{...args(),section:'annotations'});
  assert.deepEqual((await read()).records,[a]);
  for (const tool of ['write_annotations','write_entities']) for(const file of [false,true]) {
    a.title='Broad signal'; a.summary='A longer human-facing paragraph. '.repeat(25);
    const payload={annotations:[a]},data_path=path.join(dir,'update.json');
    await fs.writeFile(data_path,JSON.stringify(payload));
    current={...current,...await call(client,tool,{...args(),...(file?{data_path}:payload)})};
    assert.deepEqual((await read()).records,[a]);
  }
  const before=current.revision;
  for(const field of ['title','summary','explanation'])for(const value of [null,42,'','  ']) {
    const payload={annotations:[{...a,[field]:value}]};
    const data_path=path.join(dir,'invalid.json');await fs.writeFile(data_path,JSON.stringify(payload));
    await bad(client,'write_annotations',{...args(),...payload},/Invalid|small|nonblank/i);
    await bad(client,'write_annotations',{...args(),data_path},/Invalid|small|nonblank/i);
    const report={...fixture,entities:[{id:'signal'}],annotations:payload.annotations};
    const package_path=path.join(dir,'invalid-report.json');await fs.writeFile(package_path,JSON.stringify(report));
    await bad(client,'validate_report',{package_path},/title|summary|explanation|details|blank/i);
  }
  for(const field of ['title','summary']) {
    const missing={...a};delete missing[field];
    await bad(client,'write_annotations',{...args(),annotations:[missing]},/Invalid|required/i);
  }
  assert.equal((await read()).revision,before);
  assert.deepEqual((await read()).records,[a]);
  const state=JSON.parse((await client.readResource({uri:`specdeck://reports/${current.report_id}/state`})).contents[0].text);
  assert.deepEqual(state.annotations[0].details,a.details);
  assert.equal(state.annotations[0].explanation,a.explanation);
  assert.equal(state.annotations[0].evidence[0].entity_id,'signal');
  await client.close();({client}=await clientAt(plugin,env));
  assert.deepEqual((await read()).records,[a]);
  const simple={id:'early',title:'Unresolved feature',summary:'A weak feature is visible.',anchor:a.anchor};
  current={...current,...await call(client,'write_annotations',{...args(),annotations:[simple]})};
  assert.deepEqual((await read()).records.find(x=>x.id==='early'),simple);
});

test('scheme MCP imports assets atomically and previews retained artwork with revision guards', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-scheme-mcp-'));
  const {client}=await clientAt();t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const tools=(await client.listTools()).tools;
  assert.equal(tools.find(t=>t.name==='render_view').annotations.readOnlyHint,true);
  const opened=await call(client,'open_report',{report:{format:"specdeck-report", "schema_version": "2.0.0",id:'scheme-audit-protocol',title:'Scheme test',views:[{id:'s',kind:'scheme',title:'Reaction',items:[{id:'a',kind:'text',text:'A'},{id:'b',kind:'text',text:'B'}],connections:[{id:'ab',from:{item:'a'},to:{item:'b'}}]}]}});
  const file=path.join(dir,'art.svg');await fs.writeFile(file,'<svg viewBox="0 0 100 80"><circle cx="40" cy="40" r="20" fill="teal"/></svg>');
  const view={id:'s',kind:'scheme',title:'Artwork',items:[{id:'art-item',kind:'image',asset_id:'art',alt:'A circle'}]};
  const assetsOnly = {assets:[{id:'art',file}]};
  const args = {report_id:opened.report_id,expected_revision:opened.revision};
  await bad(client,'write_views',{...args,...assetsOnly},/Supply views or view_order/);
  const data_path = path.join(dir,'assets-only.json');
  await fs.writeFile(data_path,JSON.stringify(assetsOnly));
  await bad(client,'write_views',{...args,data_path},/Supply views or view_order/);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,opened.revision);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id,section:'assets'})).records.length,0);
  const edited=await call(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,assets:[{id:'art',file}],views:[view]});
  await fs.unlink(file);
  const assetPage=await call(client,'inspect_report',{report_id:opened.report_id,section:'assets'});assert.equal(assetPage.records[0].data,undefined);assert.equal(assetPage.records[0].file,undefined);
  const preview=await client.callTool({name:'render_view',arguments:{report_id:opened.report_id,view_id:'s',expected_revision:edited.revision}});
  assert.ok(!preview.isError,JSON.stringify(preview));assert.equal(preview.structuredContent.revision,edited.revision);assert.match(preview.content.find(c=>c.type==='resource').resource.text,/data:image\/svg\+xml;base64/);
  await bad(client,'render_view',{report_id:opened.report_id,view_id:'s',expected_revision:opened.revision},/Revision conflict/);
  await bad(client,'remove_records',{report_id:opened.report_id,expected_revision:edited.revision,remove:{assets:['art']}},/Unknown image asset/);
  const current=await call(client,'inspect_report',{report_id:opened.report_id});assert.equal(current.revision,edited.revision);
  await bad(client,'write_views',{report_id:opened.report_id,expected_revision:edited.revision,views:[{...view,items:[{id:'bad',kind:'molecule',molecule_id:'missing',representation:'3d'}]}]},/Unknown scheme molecule/);
});

test('scheme explanations round-trip and validate equally through inline and file inputs', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-explanation-'));
  const {client}=await clientAt();t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const scheme={id:'s',kind:'scheme',title:'Tab title',items:[{id:'a',kind:'text',text:'Visible diagram text'}],explanation:'First paragraph.\n\nSecond paragraph.'};
  const report={format:"specdeck-report", "schema_version": "2.0.0",id:'explanation-contract',title:'Explanations',views:[scheme]};
  const opened=await call(client,'open_report',{report});
  const records=await call(client,'inspect_report',{report_id:opened.report_id,section:'views'});
  assert.equal(records.records[0].explanation,scheme.explanation);
  assert.equal(records.records[0].title,scheme.title);
  const package_path=path.join(dir,'report.json');
  for(const explanation of [undefined,'','x'.repeat(20000),'Literal <b>text</b>']){
    const candidate={...report,views:[{...scheme,explanation}]};
    await call(client,'validate_report',{report:candidate});
    await fs.writeFile(package_path,JSON.stringify(candidate));
    await call(client,'validate_report',{package_path});
  }
  for(const explanation of ['x'.repeat(20001),3,null]){
    const candidate={...report,views:[{...scheme,explanation}]};
    await bad(client,'validate_report',{report:candidate},/explanation|20000|Invalid|invalid/);
    await fs.writeFile(package_path,JSON.stringify(candidate));
    await bad(client,'validate_report',{package_path},/explanation/);
  }
  const changed={...scheme,explanation:'Updated interpretation'};
  await call(client,'write_views',{report_id:opened.report_id,expected_revision:opened.revision,views:[changed]});
  const updated=await call(client,'inspect_report',{report_id:opened.report_id,section:'views'});
  assert.equal(updated.records[0].explanation,changed.explanation);
});

test('reaction diagnostics-only matches preview metadata and preserves default output and guards', async t => {
  const {client}=await clientAt();t.after(()=>client.close());
  const scheme={id:'crossing',kind:'scheme',title:'Authored crossing',layout:{kind:'manual'},
    items:[['a',0,0],['b',300,200],['c',0,200],['d',300,0]].map(([id,x,y])=>({id,kind:'text',text:id,size:[50,30],position:[x,y]})),
    connections:[{id:'ab',from:{item:'a'},to:{item:'b'},via:[[175,115]]},{id:'cd',from:{item:'c'},to:{item:'d'},via:[[175,115]]}]};
  const opened=await call(client,'open_report',{report:{...fixture,id:'diagnostics-modes',views:[view,scheme]}});
  const args={report_id:opened.report_id,view_id:scheme.id,expected_revision:opened.revision};
  const before=await call(client,'inspect_report',{report_id:opened.report_id,section:'views'});
  const full=await client.callTool({name:'render_view',arguments:args});
  const explicitFull=await client.callTool({name:'render_view',arguments:{...args,diagnostics_only:false}});
  const diagnostic=await client.callTool({name:'render_view',arguments:{...args,diagnostics_only:true}});
  for(const result of [full,explicitFull,diagnostic])assert.ok(!result.isError,JSON.stringify(result));
  assert.deepEqual(full,explicitFull,'omitting the option must preserve the complete preview');
  assert.deepEqual(diagnostic.structuredContent,full.structuredContent);
  assert.ok(full.structuredContent.warnings.some(w=>w.includes('Routes cross')),'compare real warnings, not only empty lists');
  assert.equal(full.content.length,2);assert.equal(full.content[1].resource.mimeType,'image/svg+xml');
  assert.match(full.content[1].resource.text,/<svg/);
  assert.equal(diagnostic.content.length,1);assert.equal(diagnostic.content[0].type,'text');
  assert.deepEqual(JSON.parse(diagnostic.content[0].text),full.structuredContent);
  assert.deepEqual(await call(client,'inspect_report',{report_id:opened.report_id,section:'views'}),before);
  for(const diagnostics_only of [false,true]){
    await bad(client,'render_view',{...args,diagnostics_only,expected_revision:'stale'},/Revision conflict/);
    await bad(client,'render_view',{...args,diagnostics_only,view_id:'missing'},/unknown view ID/);
    await bad(client,'render_view',{...args,diagnostics_only,view_id:view.id},/supports scheme views only/);
  }
  await bad(client,'render_view',{...args,diagnostics_only:'true'},/boolean|diagnostics_only/);
});

test('authored scheme layouts validate consistently across MCP and package inputs', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-scheme-layout-contract-'));
  const {client} = await clientAt();
  t.after(async () => { await client.close(); await fs.rm(dir, {recursive:true, force:true}); });
  const scheme = {id:'s', kind:'scheme', title:'Scheme', items:['a','b','c'].map((id, i) =>
    ({id, kind:'text', text:id, position:[i * 200, 0]}))};
  const report = {format:"specdeck-report", "schema_version": "2.0.0", id:'scheme-layout-contract', title:'Scheme', views:[scheme]};
  const package_path = path.join(dir, 'report.json');
  for (const layout of [undefined, {kind:'flow'}, {kind:'cycle', order:['a','b','c']}, {kind:'manual'}]) {
    const candidate = {...report, views:[{...scheme, layout}]};
    await call(client, 'validate_report', {report:candidate});
    await fs.writeFile(package_path, JSON.stringify(candidate));
    await call(client, 'validate_report', {package_path});
  }
  const opened = await call(client, 'open_report', {report});
  const invalid = {...scheme, layout:{kind:'rows'}};
  await bad(client, 'validate_report', {report:{...report, views:[invalid]}}, /layout|Invalid/i);
  await fs.writeFile(package_path, JSON.stringify({...report, views:[invalid]}));
  await bad(client, 'validate_report', {package_path}, /layout/i);
  await bad(client, 'open_report', {package_path}, /layout/i);
  const args = {report_id:opened.report_id, expected_revision:opened.revision};
  await bad(client, 'write_views', {...args, views:[invalid]}, /layout|Invalid/i);
  const data_path = path.join(dir, 'update.json');
  await fs.writeFile(data_path, JSON.stringify({views:[invalid]}));
  await bad(client, 'write_views', {...args, data_path}, /layout|Invalid/i);
  assert.equal((await call(client, 'inspect_report', {report_id:opened.report_id})).revision, opened.revision);
});

test('validation batches stay atomic with matching compact inline and file diagnostics', async t => {
  const {client} = await clientAt();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'sd-error-batch-'));
  t.after(async () => {await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const opened = await call(client,'open_report',{report:fixture});
  const args = {report_id:opened.report_id,expected_revision:opened.revision};
  // Preserve the 24 failing locations from the Astra batch with invalid root nulls.
  const indices = [1,3,5,7,9,11,13,15,17,19,20,21,22,23,24,27,29,30,31,35,36,37,38,42];
  const annotations = Array.from({length:43},(_,i)=>({
    id:'peak-'+i,title:'Signal',summary:'Measured signal',
    anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}},
    ...(indices.includes(i)?{details:null}:{}),
  }));
  const data_path = path.join(dir,'batch.json');
  const state = async () => (await client.readResource({uri:`specdeck://reports/${opened.report_id}/state`})).contents[0].text;
  const before = await state();
  async function reject(payload,fromFile) {
    await fs.writeFile(data_path,JSON.stringify(payload));
    const result = await client.callTool({name:'write_entities',arguments:{...args,...(fromFile?{data_path}:payload)}});
    assert.equal(result.isError,true);
    assert.equal(await state(),before);
    return result.content[0].text;
  }
  const fileError = JSON.parse(await reject({annotations},true));
  assert.equal(fileError.code,'operation_failed');
  for(const i of indices) assert.ok(fileError.error.includes(`annotations[${i}].details`));
  assert.equal(fileError.error.match(/details must be a non-null JSON value/g).length,1);
  assert.ok(JSON.stringify(fileError).length < 1200);
  const inlineError = await reject({annotations},false);
  assert.match(inlineError,/Input validation error/);
  const prefix = 'Input validation error: Invalid arguments for tool write_entities: ';
  assert.equal(inlineError, prefix + fileError.error);
  assert.ok(inlineError.length < 1200);
  const mixed = structuredClone(annotations);mixed[0].summary=42;
  const mixedError = JSON.parse(await reject({annotations:mixed},true)).error;
  assert.match(mixedError,/annotations\[0\]\.summary: Invalid input: expected string, received number/);
  for(const i of indices) assert.ok(mixedError.includes(`annotations[${i}].details`));
  assert.equal(await reject({annotations:mixed},false),prefix + mixedError);
  const large=Array.from({length:250},(_,i)=>({...annotations[1],id:'large-'+i}));
  const largeFile=JSON.parse(await reject({annotations:large},true)).error;
  const largeInline=await reject({annotations:large},false);
  assert.equal(largeInline,prefix + largeFile);
  for(let i=0;i<large.length;i++) assert.ok(largeFile.includes(`annotations[${i}].details`));
  assert.equal(largeFile.match(/details must be a non-null JSON value/g).length,1);
  assert.ok(largeInline.length < 7500);
  for(const annotation of annotations) delete annotation.details;
  await fs.writeFile(data_path,JSON.stringify({annotations}));
  const accepted = await call(client,'write_entities',{...args,data_path});
  assert.notEqual(accepted.revision,opened.revision);
  const saved = await call(client,'inspect_report',{report_id:opened.report_id,section:'annotations',limit:100});
  assert.deepEqual(saved.records,annotations);
  const inlineAccepted = await call(client,'write_entities',{...args,expected_revision:accepted.revision,annotations});
  assert.equal(inlineAccepted.counts.annotations,43);
});

test('nested validation diagnostics preserve alternatives and rejected batches stay atomic', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(),'sd-nested-errors-'));
  const {client} = await clientAt();
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const opened = await call(client,'open_report',{report:fixture});
  const args = {report_id:opened.report_id,expected_revision:opened.revision};
  const state = async () => (await client.readResource({uri:`specdeck://reports/${opened.report_id}/state`})).contents[0].text;
  const before = await state();
  const anchor = {dataset_id:'proton',kind:'region',coordinates:{x:[1,3]}};
  const payload = {annotations:[
    {id:'integral',title:'Integral test',summary:'Test only',anchor,integral:{mode:'provided',area:'two',area_unit:null,method:'synthetic',normalization:{mode:'reference',value:0,unit:'test'}}},
    {id:'sentinel',title:'Valid record',summary:'Should not apply before repair',anchor},
  ]};
  const data_path = path.join(dir,'nested.json');
  await fs.writeFile(data_path,JSON.stringify(payload));
  const file = await client.callTool({name:'write_annotations',arguments:{...args,data_path}});
  assert.equal(file.isError,true);
  const message = JSON.parse(file.content[0].text).error;
  assert.match(message,/annotations\[0\]\.integral: Invalid input\n  Alternative 1:/);
  for(const field of ['area','normalization.reference_id','normalization.value','normalization.description']) {
    assert.ok(message.includes('annotations[0].integral.'+field),field);
  }
  assert.match(message,/Alternative 2:/);
  assert.ok(file.content[0].text.length < 5630);
  assert.equal(await state(),before);
  const inline = await client.callTool({name:'write_annotations',arguments:{...args,...payload}});
  assert.equal(inline.isError,true);
  assert.equal(inline.content[0].text,'Input validation error: Invalid arguments for tool write_annotations: ' + message);
  assert.equal(await state(),before);
  const invalidMode = structuredClone(payload);invalidMode.annotations[0].integral.mode='unknown';
  await fs.writeFile(data_path,JSON.stringify(invalidMode));
  await bad(client,'write_annotations',{...args,data_path},/computed[\s\S]*provided/);
  assert.equal(await state(),before);
  const integral = payload.annotations[0].integral;
  integral.area=2;integral.normalization={mode:'reference',reference_id:'reference',value:1,unit:'test',description:'Known reference'};
  payload.annotations.push({id:'reference',title:'Reference',summary:'Test only',anchor,integral:{mode:'provided',area:1,area_unit:null,method:'synthetic'}});
  await fs.writeFile(data_path,JSON.stringify(payload));
  const saved = await call(client,'write_annotations',{...args,data_path});
  assert.equal(saved.counts.annotations,3);
  const repeated = await call(client,'write_annotations',{...args,expected_revision:saved.revision,...payload});
  assert.equal(repeated.counts.annotations,3);
});

test('MCP bulk library operations validate batches and return compact counts', async t => {
  const {client}=await clientAt();
  t.after(()=>client.close());
  const tool=(await client.listTools()).tools.find(tool=>tool.name==='manage_library');
  assert.ok(tool.outputSchema);
  const first=await call(client,'open_report',{report:fixture});
  const second=await call(client,'open_report',{report:{...fixture,id:'bulk-second'}});
  const report_ids=[first.report_id,second.report_id];
  const folder=await call(client,'manage_library',{action:'create_folder',name:'Bulk'});
  const organize=args=>call(client,'manage_library',args);
  const missing='000000000000000000000000';
  for(const args of [
    {action:'trash_reports',report_ids:[]},
    {action:'trash_reports',report_ids:Array(101).fill(first.report_id)},
    {action:'trash_reports',report_ids:[first.report_id,'invalid']},
    {action:'trash_reports',report_ids:[first.report_id,missing]},
    {action:'move_reports',report_ids,folder_id:'00000000-0000-4000-8000-000000000000'},
  ]) await bad(client,'manage_library',args,/report|folder|100|small/i);
  assert.equal((await call(client,'list_reports',{})).total,2);
  assert.deepEqual(await organize({action:'move_reports',report_ids:[...report_ids,first.report_id],folder_id:folder.folder_id}),{ok:true,changed:2,unchanged:0});
  assert.equal((await call(client,'list_reports',{folder:folder.folder_id})).total,2);
  assert.deepEqual(await organize({action:'trash_reports',report_ids}),{ok:true,changed:2,unchanged:0});
  assert.deepEqual(await organize({action:'trash_reports',report_ids}),{ok:true,changed:0,unchanged:2});
  await bad(client,'manage_library',{action:'move_reports',report_ids,folder_id:null},/Restore/);
  assert.deepEqual(await organize({action:'restore_reports',report_ids}),{ok:true,changed:2,unchanged:0});
  assert.deepEqual(await organize({action:'move_reports',report_ids,folder_id:null}),{ok:true,changed:2,unchanged:0});
  assert.equal((await call(client,'list_reports',{folder:'unfiled'})).total,2);
});

test('search_reports exposes compact ranked metadata, filters and actionable IDs through MCP',async t=>{
  const {client}=await clientAt();t.after(()=>client.close());
  const tool=(await client.listTools()).tools.find(tool=>tool.name==='search_reports');
  assert.equal(tool.annotations.readOnlyHint,true);assert.equal(tool.annotations.openWorldHint,false);
  assert.ok(tool.outputSchema);assert.equal(tool._meta?.ui?.resourceUri,undefined);
  const lab=await call(client,'open_report',{report:{...fixture,title:'Bipyridyl complexes',sources:[{id:'s',details:{path:'/not-present/Labs/Inorganic/Experiment 5/Co.txt'}}]}});
  const demo=await call(client,'open_report',{report:{...fixture,id:'aspirin-search',title:'Aspirin fragmentation demo'}});
  const result=await call(client,'search_reports',{query:'Labs Inorganic'});
  assert.equal(result.total,1);assert.equal(result.reports[0].report_id,lab.report_id);
  assert.equal(result.reports[0].matches[0].field,'source');
  assert.equal('contents' in result.reports[0],false);
  assert.equal((await call(client,'search_reports',{query:'aspirin fragmentation'})).reports[0].report_id,demo.report_id);
  assert.equal((await call(client,'inspect_report',{report_id:result.reports[0].report_id})).title,'Bipyridyl complexes');
  assert.equal((await call(client,'search_reports',{datasets_max:0})).total,0);
  const page=await call(client,'search_reports',{limit:1});assert.equal(page.next_offset,1);
  assert.equal((await call(client,'search_reports',{limit:1,offset:page.next_offset})).next_offset,null);
  for(const args of [{limit:101},{datasets_max:-1},{updated_since:'yesterday'},{datasets_min:5,datasets_max:2},{folder:'missing'},{updated_since:'2026-10-18T00:00:00Z',updated_until:'2026-10-17T00:00:00Z'}]) {
    const response=await client.callTool({name:'search_reports',arguments:args});assert.equal(response.isError,true);
    assert.ok(response.content[0].text.length<2000);
  }
});

test('molecular search and catalogue export work through bundled MCP with explicit query semantics',async t=>{
  const {client}=await clientAt();t.after(()=>client.close());
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-molecule-export-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));
  const opened=await call(client,'open_report',{report:{...fixture,molecules:{alcohol:{smiles:'CCO'},homologue:{smiles:'CCCO'}}}});
  const tools=await client.listTools();
  assert.equal(tools.tools.find(t=>t.name==='search_molecules').annotations.readOnlyHint,true);
  assert.equal(tools.tools.find(t=>t.name==='list_molecules').annotations.readOnlyHint,false,'export creates a file');
  const exact=await call(client,'search_molecules',{query:{smiles:'OCC'},mode:'exact'});
  assert.equal(exact.total,1);assert.equal(exact.records[0].molecule_id,'alcohol');assert.equal(exact.total_reports,1);
  const similar=await call(client,'search_molecules',{query:{report_id:opened.report_id,molecule_id:'alcohol'},mode:'similarity'});
  assert.equal(similar.records[0].score,1);assert.equal(similar.total,2);
  const list=await call(client,'list_molecules',{report_id:opened.report_id,limit:1});assert.equal(list.total,2);assert.equal(list.next_offset,1);
  const output=path.join(home,'structures.json');
  const exported=await call(client,'list_molecules',{report_id:opened.report_id,export_path:output});assert.equal(exported.total,2);assert.equal('records' in exported,false);
  assert.equal(JSON.parse(await fs.readFile(output)).records.length,2);
  await bad(client,'list_molecules',{export_path:output},/EEXIST/);
  await bad(client,'search_molecules',{query:{smiles:'CCO'},mode:'exact',min_similarity:.8},/only valid/);
  await bad(client,'search_molecules',{query:{smiles:'CCO',molecule_id:'alcohol'},mode:'exact'},/molecule_id|Unrecognized/);
  await bad(client,'search_molecules',{query:{smiles:'bad smiles'},mode:'exact'},/Invalid/);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,opened.revision);
});


test('field selection supports partial-read then complete-read edits without metadata loss', async t => {
  const {client}=await clientAt();
  t.after(()=>client.close());
  const annotation={id:'peak',title:'Finding',summary:'Measurement',explanation:'Old interpretation',details:{method:'Original method and limitations',provenance:{source:'original acquisition',reviewed:true}},classification:'analyte',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}}};
  const opened=await call(client,'open_report',{report:{...fixture,annotations:[annotation]}});
  const scope={report_id:opened.report_id};
  const tools=(await client.listTools()).tools;
  assert.ok(tools.find(t=>t.name==='inspect_report').inputSchema.properties.fields);
  const partial=await call(client,'inspect_report',{...scope,section:'annotations',fields:['title','summary','anchor']});
  assert.deepEqual(partial.fields,['id','title','summary','anchor']);
  assert.deepEqual(Object.keys(partial.records[0]),partial.fields);
  assert.deepEqual(partial.unavailable_fields,[]);
  for(const fields of [[],['title','title'],['anchor.coordinates'],[1],Array.from({length:33},(_,i)=>'field'+i)]) {
    await bad(client,'inspect_report',{...scope,section:'annotations',fields},/fields/);
  }
  const missing=await call(client,'inspect_report',{...scope,section:'annotations',fields:['titel']});
  assert.deepEqual(missing.unavailable_fields,['titel']);
  const full=await call(client,'inspect_report',{...scope,section:'annotations',ids:['peak'],expected_revision:partial.revision});
  const edited={...full.records[0],explanation:'Revised interpretation'};
  const receipt=await call(client,'write_annotations',{...scope,expected_revision:full.revision,annotations:[edited]});
  const after=await call(client,'inspect_report',{...scope,section:'annotations',ids:['peak'],expected_revision:receipt.revision});
  assert.deepEqual(after.records,[edited]);
  assert.deepEqual(after.records[0].details.provenance,annotation.details.provenance);
  await bad(client,'inspect_report',{...scope,fields:['id'],expected_revision:partial.revision},/Revision conflict/);
  const dataset=await call(client,'inspect_report',{...scope,section:'datasets',fields:['data','axes']});
  assert.deepEqual(dataset.unavailable_fields,['data']);
  assert.equal(dataset.records[0].data,undefined);
});

test('annotation search filters are exposed over MCP with matching, pagination and explicit errors', async t => {
  const {client}=await clientAt();
  t.after(()=>client.close());
  const annotations=[
    {id:'unrelated',title:'Background',summary:'Blank',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[1]}}},
    {id:'peak',title:'Aromatic signal',summary:'At 2 ppm',details:'Unresolved assignment',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}}},
    {id:'area',title:'Aromatic region',summary:'Integrated area',explanation:'Unresolved overlap',anchor:{dataset_id:'proton',kind:'region',coordinates:{x:[1,3]}},integral:{baseline:{kind:'none'}}}
  ];
  const opened=await call(client,'open_report',{report:{...fixture,annotations}});
  const scope={report_id:opened.report_id,section:'annotations'};
  const tool=(await client.listTools()).tools.find(t=>t.name==='inspect_report');
  for(const key of ['dataset_id','view_id','query'])assert.ok(tool.inputSchema.properties[key]);
  const before=await call(client,'inspect_report',scope);
  const filters={dataset_id:'proton',view_id:'proton',query:' UNRESOLVED aromat ',fields:['title'],limit:1};
  const first=await call(client,'inspect_report',{...scope,...filters});
  assert.deepEqual(first.records,[{id:'peak',title:'Aromatic signal'}]);
  assert.equal(first.total,2);
  assert.equal(first.next_offset,1);
  assert.deepEqual(first.counts,before.counts);
  const next=await call(client,'inspect_report',{...scope,...filters,offset:first.next_offset,expected_revision:first.revision});
  assert.deepEqual(next.records,[{id:'area',title:'Aromatic region'}]);
  assert.equal(next.next_offset,null);
  assert.equal((await call(client,'inspect_report',{...scope,query:'.*'})).total,0);
  for(const args of [{query:''},{query:'  '},{query:42},{dataset_id:'missing'},{view_id:'missing'},
    {section:'views',query:'aromatic'},{section:'datasets',dataset_id:'proton'},{section:'integrals',view_id:'proton'}]){
    await bad(client,'inspect_report',{...scope,...args},/query|dataset_id|view_id/);
  }
  assert.deepEqual(await call(client,'inspect_report',scope),before);
});

test('view dataset lookup returns actual view IDs through MCP and preserves error semantics', async t => {
  const {client}=await clientAt(plugin,{SPECDECK_APP_LINK_BASE:'codex://plugins/specdeck@personal/app/specdeck_home'});
  t.after(()=>client.close());
  const opened=await call(client,'open_report',{report:{...fixture,
    datasets:[{...trace,id:'h1'},{...trace,id:'unused'}],
    views:[{...view,id:'proton',series:[{dataset_id:'h1'}]},
      {...view,id:'zoom',series:[{dataset_id:'h1'}]}]}});
  const scope={report_id:opened.report_id,section:'views'};
  const tool=(await client.listTools()).tools.find(t=>t.name==='inspect_report');
  assert.match(tool.inputSchema.properties.dataset_id.description,/For views:/);
  const result=await call(client,'inspect_report',{...scope,dataset_id:'h1',fields:['title','series']});
  assert.deepEqual(result.records.map(v=>v.id),['proton','zoom']);
  for(const record of result.records){
    await call(client,'get_view_link',{report_id:opened.report_id,view_id:record.id});
  }
  assert.equal((await call(client,'inspect_report',{...scope,dataset_id:'unused'})).total,0);
  for(const args of [{dataset_id:'missing'},{dataset_id:''},{dataset_id:null},{dataset_id:42},
    {section:'overview',dataset_id:'h1'},{dataset_id:'unused',query:'anything'}]){
    await bad(client,'inspect_report',{...scope,...args},/dataset_id|query/);
  }
  assert.equal((await call(client,'inspect_report',scope)).revision,opened.revision);
});

test('report validation rejects the same structural errors through inline and file inputs without mutation', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-contract-parity-'));
  const {client} = await clientAt();
  t.after(async () => {await client.close(); await fs.rm(dir, {recursive:true,force:true});});
  const opened = await call(client, 'open_report', {report:fixture});
  const filename = path.join(dir, 'report.json');
  const cases = [
    [doc => {doc.views[0].series[0].label = 42;}, /label/],
    [doc => {doc.views[0].series[0].note = 'undeclared';}, /note/],
    [doc => {doc.views[0].series[0].lable = 'misspelled';}, /lable/],
    [doc => {doc.datasets[0].axes.extra = {label:'extra',unit:null};}, /extra/],
    [doc => {doc.datasets[0].data.z = [1,2,3];}, /proton: trace data\.z is not supported; traces use only data\.x and data\.y/],
    [doc => {doc.views = [{id:'image',kind:'image',title:'Image',alt:'Image',asset_id:'image',details:null}];}, /details/],
    [doc => {doc.views[0].series[0].dataset_id = 'missing';}, /dataset/],
  ];
  for (const [change, pattern] of cases) {
    const doc = structuredClone(fixture); change(doc);
    await fs.writeFile(filename, JSON.stringify(doc));
    for (const input of [{report:doc}, {package_path:filename}]) {
      await bad(client, 'validate_report', input, pattern);
      await bad(client, 'open_report', input, pattern);
      await bad(client, 'replace_report', {...input,report_id:opened.report_id,expected_revision:opened.revision}, pattern);
      const current = await call(client, 'inspect_report', {report_id:opened.report_id});
      assert.equal(current.revision, opened.revision);
    }
  }
});

test('whole-report input preserves supported metadata and resolves inline/file array paths identically', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-contract-arrays-'));
  const {client} = await clientAt();
  t.after(async () => {await client.close(); await fs.rm(dir,{recursive:true,force:true});});
  const bytes=Buffer.alloc(24); [0,-2,3].forEach((v,i)=>bytes.writeDoubleLE(v,i*8));
  await fs.writeFile(path.join(dir,'y.bin'),bytes);
  const doc=structuredClone(fixture);
  doc.details='Report metadata stays intact';
  doc.datasets[0].details={processing:{method:'External processing',uncertainty:'Recorded'},axes:{x:{description:'Axis metadata'}}};
  doc.datasets[0].data.y={file:'y.bin',dtype:'float64-le',length:3};
  doc.views[0].details='Existing open view metadata';
  doc.annotations=[{id:'peak',title:'Peak',summary:'Maximum',details:{method:'Observation methods',measurements:{fit:'retained'}},anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[1]}}}];
  const filename=path.join(dir,'report.json');await fs.writeFile(filename,JSON.stringify(doc));
  const results=[];
  for(const input of [{report:doc,base_dir:dir},{package_path:filename}]) {
    const valid=await call(client,'validate_report',input);
    const ref=await call(client,'open_report',input);
    assert.equal(valid.valid,true);
    const sections={};
    for(const section of ['datasets','views','annotations']) sections[section]=(await call(client,'inspect_report',{report_id:ref.report_id,section})).records;
    assert.equal(sections.datasets[0].details.processing.method,'External processing');
    assert.deepEqual(sections.views[0].details,doc.views[0].details);
    assert.equal(sections.annotations[0].details.method,'Observation methods');
    assert.deepEqual(sections.annotations[0].details.measurements,{fit:'retained'});
    results.push(sections);
  }
  assert.deepEqual(results[0],results[1]);
});

test('write_datasets validates fragments and prepared packages consistently and preserves atomicity', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-contract-datasets-'));
  const {client}=await clientAt();
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  let ref=await call(client,'open_report',{report:fixture});
  const filename=path.join(dir,'data.json');
  for(const change of [v=>{v.series[0].label=42;},v=>{v.series[0].note='undeclared';}]) {
    const v=structuredClone(view);change(v);
    const payload={datasets:[trace],views:[v]};
    await fs.writeFile(filename,JSON.stringify(payload));
    for(const input of [payload,{data_path:filename}]) {
      await bad(client,'write_datasets',{report_id:ref.report_id,expected_revision:ref.revision,...input},/label|note/);
      assert.equal((await call(client,'inspect_report',{report_id:ref.report_id})).revision,ref.revision);
    }
  }
  for(const payload of [{datasets:[]},{datasets:[trace],typo:'not a fragment field'}]) {
    await fs.writeFile(filename,JSON.stringify(payload));
    for (const input of [payload,{data_path:filename}])
      await bad(client,'write_datasets',{report_id:ref.report_id,expected_revision:ref.revision,...input},/datasets|typo/);
  }
  // prepare_spectra returns a complete report, which is a supported data_path input.
  for(const payload of [{datasets:[{...trace,details:{processing:{method:'Recorded'}}}],views:[view]},
    {...fixture,datasets:[{...trace,details:{processing:{method:'Recorded'}}}]}]) {
    await fs.writeFile(filename,JSON.stringify(payload));
    ref={...ref,...await call(client,'write_datasets',{report_id:ref.report_id,expected_revision:ref.revision,data_path:filename})};
    const records=(await call(client,'inspect_report',{report_id:ref.report_id,section:'datasets'})).records;
    assert.equal(records[0].details.processing.method,'Recorded');
  }
});

test('saved reports reopen and reimport retained images, molecular graphs and evidence without source files', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-contract-reopen-'));
  const home=path.join(dir,'library');
  let {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home});
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const imageFile=path.join(dir,'image.svg');
  const arrayFile=path.join(dir,'y.bin');
  const bytes=Buffer.alloc(24);[0,-2,3].forEach((v,i)=>bytes.writeDoubleLE(v,i*8));
  await fs.writeFile(arrayFile,bytes);
  await fs.writeFile(imageFile,'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="40" height="60" fill="white"/></svg>');
  const doc={...structuredClone(fixture),details:'Keep root metadata',molecules:{ethanol:{smiles:'CCO',title:'Ethanol',details:'Molecule reasoning'}},
    assets:[{id:'image',file:imageFile,details:{provenance:{path:'/original.pdf',page:1,note:'Crop'}}}],
    views:[view,{id:'image',kind:'image',title:'Image',alt:'Evidence image',asset_id:'image'}],
    entities:[{id:'identity',assignment:{mode:'exact',targets:[{molecule_id:'ethanol'}]}}],
    annotations:[{id:'peak',title:'Peak',summary:'Measurement',details:'Evidence reasoning',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[1]}},entities:[{entity_id:'identity'}]}]};
  doc.datasets[0].data.y={file:'y.bin',dtype:'float64-le',length:3};
  const opened=await call(client,'open_report',{report:doc,base_dir:dir});
  const before=await call(client,'inspect_molecule',{report_id:opened.report_id,molecule_id:'ethanol'});
  const filename=path.join(home,opened.report_id,'current.json');
  const saved=JSON.parse(await fs.readFile(filename,'utf8'));
  assert.deepEqual(saved.details,doc.details);
  assert.match(saved.assets[0].blob,/^sha256:/);assert.equal(saved.assets[0].data,undefined);
  assert.ok(saved.molecules.ethanol.graph);
  await fs.rm(imageFile);
  await fs.rm(arrayFile);
  await client.close();
  ({client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home}));
  const reopened=await call(client,'open_report',{report_id:opened.report_id});
  assert.equal(reopened.revision,opened.revision);
  assert.deepEqual(await call(client,'inspect_molecule',{report_id:opened.report_id,molecule_id:'ethanol'}),before);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id,section:'annotations'})).records[0].details,'Evidence reasoning');
  // Stored form is also a supported complete-report import through either route.
  for(const input of [{report:saved},{package_path:filename}]) {
    await call(client,'validate_report',input);
    const receipt=await call(client,'replace_report',{report_id:opened.report_id,expected_revision:opened.revision,...input});
    assert.equal(receipt.revision,opened.revision);
  }
  assert.deepEqual(JSON.parse(await fs.readFile(filename,'utf8')),saved);
});


test('trace z is rejected atomically while inline and file-backed grids retain z', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-trace-z-'));
  const home=path.join(dir,'library');
  const {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home});
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  let ref=await call(client,'open_report',{report:fixture});
  const grid={id:'grid',kind:'grid',source_ids:[],
    axes:{x:{label:'X',unit:null},y:{label:'Y',unit:null},z:{label:'Intensity',unit:null}},
    data:{x:[2,1],y:[0,1],z:[1,-2,3,4]}};
  const gridView={id:'grid',kind:'heatmap',title:'Grid',series:[{dataset_id:'grid'}]};
  const zFile=path.join(dir,'z.bin');
  const bytes=Buffer.alloc(32);grid.data.z.forEach((v,i)=>bytes.writeDoubleLE(v,i*8));
  await fs.writeFile(zFile,bytes);
  const descriptor={file:'z.bin',dtype:'float64-le',length:4};
  const filename=path.join(dir,'datasets.json');
  for(const z of [[1,2,3],[],descriptor]) {
    const payload={datasets:[grid,{...trace,data:{...trace.data,z}}],views:[gridView]};
    await fs.writeFile(filename,JSON.stringify(payload));
    for(const input of [{...payload,base_dir:dir},{data_path:filename}]) {
      await bad(client,'write_datasets',{report_id:ref.report_id,expected_revision:ref.revision,...input},
        /proton: trace data\.z is not supported; traces use only data\.x and data\.y/);
      assert.equal((await call(client,'inspect_report',{report_id:ref.report_id})).revision,ref.revision);
      const saved=JSON.parse(await fs.readFile(path.join(home,ref.report_id,'current.json'),'utf8'));
      assert.equal(saved.datasets.length,1);
      assert.equal(saved.views.length,1);
    }
  }
  let fingerprint;
  for(const data of [grid.data,{...grid.data,z:descriptor}]) {
    const doc={...fixture,datasets:[trace,{...grid,data}],views:[view,gridView]};
    const reportFile=path.join(dir,'grid.json');await fs.writeFile(reportFile,JSON.stringify(doc));
    for(const input of [{report:doc,base_dir:dir},{package_path:reportFile}]) {
      assert.equal((await call(client,'validate_report',input)).valid,true);
    }
    await fs.writeFile(filename,JSON.stringify({datasets:[{...grid,data}],views:[gridView]}));
    ref={...ref,...await call(client,'write_datasets',{report_id:ref.report_id,expected_revision:ref.revision,data_path:filename})};
    const saved=JSON.parse(await fs.readFile(path.join(home,ref.report_id,'current.json'),'utf8'));
    const retained=saved.datasets.find(d=>d.id==='grid').data;
    for(const axis of ['x','y','z']){assert.match(retained[axis].blob,/^sha256:/);const bytes=await fs.readFile(path.join(home,'objects',retained[axis].blob.slice(7)));assert.deepEqual(Array.from({length:retained[axis].length},(_,i)=>bytes.readDoubleLE(i*8)),grid.data[axis]);}
    const records=(await call(client,'inspect_report',{report_id:ref.report_id,section:'datasets'})).records;
    const current=records.find(d=>d.id==='grid').fingerprint;
    if(fingerprint) assert.equal(current,fingerprint);
    fingerprint=current;
  }
  await bad(client,'validate_report',{report:{...fixture,datasets:[{...grid,data:{...grid.data,z:[1,2,3]}}],views:[gridView]}},/z must be row-major/);
});


test('unknown structural keys and array union errors give matching useful inline/file diagnostics', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-diagnostic-parity-'));
  const {client}=await clientAt();
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const filename=path.join(dir,'report.json');
  for(const mutate of [
    doc=>{doc.views[0].series[0].note='not a structural field';},
    doc=>{doc.datasets[0].data.y=['bad',1,2];},
  ]) {
    const doc=structuredClone(fixture);mutate(doc);
    await fs.writeFile(filename,JSON.stringify(doc));
    const inline=await client.callTool({name:'validate_report',arguments:{report:doc}});
    const file=await client.callTool({name:'validate_report',arguments:{package_path:filename}});
    assert.equal(inline.isError,true);assert.equal(file.isError,true);
    const message=JSON.parse(file.content[0].text).error;
    const inlineMessage=inline.content[0].text.replace('Input validation error: Invalid arguments for tool validate_report: ','').replaceAll('report.','');
    assert.equal(inlineMessage,message);
    if(doc.views[0].series[0].note) {
      assert.equal(message,'views[0].series[0]: Unrecognized key: "note"');
      assert.ok(file.content[0].text.length<150);
    } else {
      assert.match(message,/datasets\[0\]\.data\.y\[0\]: Invalid input: expected number, received string/);
      assert.match(message,/Alternative 1:/);assert.match(message,/Alternative 2:/);
      assert.ok(inline.content[0].text.length<500);
    }
  }
});

test('mixed 250-record failures group complete alternatives across inline and file inputs without losing locations', async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-mixed-compact-'));
  const {client}=await clientAt();
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const opened=await call(client,'open_report',{report:fixture});
  const args={report_id:opened.report_id,expected_revision:opened.revision};
  // Reproduce the Sol stress-test pattern: ordinary errors interrupted by an
  // identical anchor union failure in every fifth record.
  const annotations=Array.from({length:250},(_,i)=>{
    const record={id:'a'+i,title:'Fixture',summary:'Synthetic validation',details:null,explanation:17,
      anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}}};
    switch(i%5) {
      case 0:record.title=42;break;
      case 1:record.summary=[];break;
      case 2:record.classification='bad';break;
      case 3:record.marker={placement:'wrong'};break;
      case 4:record.anchor.coordinates.x=['bad'];break;
    }
    return record;
  });
  const data_path=path.join(dir,'batch.json');
  await fs.writeFile(data_path,JSON.stringify({annotations}));
  const before=(await client.readResource({uri:`specdeck://reports/${opened.report_id}/state`})).contents[0].text;
  const inline=await client.callTool({name:'write_annotations',arguments:{...args,annotations}});
  const file=await client.callTool({name:'write_annotations',arguments:{...args,data_path}});
  assert.equal(inline.isError,true);assert.equal(file.isError,true);
  const message=JSON.parse(file.content[0].text).error;
  assert.equal(inline.content[0].text,'Input validation error: Invalid arguments for tool write_annotations: '+message);
  assert.ok(message.length<23000); // Original mixed diagnostic was 61,259 characters.
  assert.equal((message.match(/details must be a non-null JSON value/g)||[]).length,1);
  assert.equal((message.match(/Alternative \d:/g)||[]).length,3);
  const locations=[];
  for(let i=0;i<250;i++) {
    for(const field of ['details','explanation',['title','summary','classification','marker.placement','anchor'][i%5]])
      assert.ok(message.includes(`annotations[${i}].${field}`),`${i}.${field}`);
    if(i%5===4) locations.push(`annotations[${i}].anchor`);
  }
  assert.ok(message.includes(locations.join(', ')+': Invalid input\n  Paths below are relative to each listed location.'));
  assert.match(message,/Alternative 1:\n    coordinates\.x\[0\]: Invalid input: expected number, received string/);
  for(const field of ['asset_id','coordinates.x[0]','coordinates.y','(root): Unrecognized key: "dataset_id"'])
    assert.ok(message.slice(message.indexOf('Alternative 2:')).includes(field));
  assert.equal((await client.readResource({uri:`specdeck://reports/${opened.report_id}/state`})).contents[0].text,before);
  const repaired=annotations.map(record=>({id:record.id,title:'Fixture',summary:'Synthetic validation',
    anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}}}));
  await fs.writeFile(data_path,JSON.stringify({annotations:repaired}));
  const accepted=await call(client,'write_annotations',{...args,data_path});
  assert.equal(accepted.counts.annotations,250);
});

test('details are optional and consistent across all primary record schemas', async () => {
  const {report, dataset, molecule, annotation, entity, assignmentAlternative, view: viewSchema, assetInput, record} =
    await import('../plugins/specdeck/src/report-schema.mjs');
  const {reportAsset} = await import('../plugins/specdeck/src/asset-schema.mjs');
  const cases = [
    [report, fixture], [dataset, trace], [record, {id:'source'}],
    [molecule, {smiles:'O'}], [entity, {id:'identity'}],
    [annotation, {id:'peak',title:'Peak',summary:'Evidence',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[1]}}}],
    [assignmentAlternative, {id:'pair',alternatives:[[{entity_id:'a',target:{molecule_id:'water',atom_ids:['H1']}}],[{entity_id:'a',target:{molecule_id:'water',atom_ids:['H2']}}]]}],
    [assetInput, {id:'asset',file:'/image.svg'}],
    [reportAsset, {id:'asset',data:'YWJj'}],
    ...['line','sticks','contour','heatmap'].map(kind => [viewSchema,{...view,kind}]),
    [viewSchema,{id:'image',kind:'image',title:'Image',alt:'Source image',asset_id:'image'}],
    [viewSchema,{id:'molecules',kind:'molecules',title:'Molecules',molecule_ids:['water']}],
    [viewSchema,{id:'scheme',kind:'scheme',title:'Scheme',items:[{id:'water',kind:'molecule',molecule_id:'water'}]}],
  ];
  for(const [schema, record] of cases){
    assert.ok(schema.safeParse(record).success);
    const text='  Methods retained.\nLimitations recorded.  ';
    assert.equal(schema.parse({...record,details:text}).details,text);
    for(const details of ['', ' \n ', 42, false, {}, [], {method:['fitting',{limit:null}],confidence:0.7}])
      assert.deepEqual(schema.parse({...record,details}).details,details);
    for(const details of [null, NaN, Infinity, {bad:undefined}, {bad:()=>{}}, [Symbol('invalid')]])
      assert.equal(schema.safeParse({...record,details}).success,false);
  }
});

test('MCP details updates preserve records and survive reopen; invalid updates are atomic', {timeout:60000}, async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-details-'));
  const home=path.join(dir,'library');
  let {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home});
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const imageFile=path.join(dir,'image.svg');
  await fs.writeFile(imageFile,'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30" fill="white"/></svg>');
  const doc={...structuredClone(fixture),details:{summary:'Report metadata',limitations:[null,'Overlap']},
    sources:[{id:'source',details:{context:'Acquisition context',path:'/original/data'}}],
    molecules:{water:{smiles:'O',details:'Molecule context'}},
    assets:[{id:'image',file:imageFile,details:{context:'Image provenance context',provenance:{path:'/original.pdf',page:1,note:'Crop'}}}],
    views:[{...view,details:'View context'},{id:'image',kind:'image',title:'Image',asset_id:'image',alt:'Original image',details:'Image view context'},
      {id:'scheme',kind:'scheme',title:'Scheme',items:[{id:'water',kind:'molecule',molecule_id:'water'}],details:'Scheme context'},
      {id:'molecules',kind:'molecules',title:'Molecules',molecule_ids:['water'],details:'Collection context'}],
    annotations:[{id:'peak',title:'Peak',summary:'Evidence',explanation:'Visible interpretation',details:'Peak context',anchor:{asset_id:'image',kind:'point',coordinates:{x:[0.5],y:[0.5]}}},
      {id:'area',title:'Area',summary:'Integrated signal',details:'Integral context',anchor:{dataset_id:'proton',kind:'region',coordinates:{x:[1,3]}},integral:{mode:'computed',baseline:{kind:'none'}}}],
  };
  doc.datasets[0].source_ids=['source'];doc.datasets[0].details='Dataset context';
  let ref=await call(client,'open_report',{report:doc});
  const {molecule: water}=await call(client,'inspect_molecule',{report_id:ref.report_id,molecule_id:'water'});
  const hs=water.atoms.filter(a=>a.element==='H');
  const alt={id:'pair',details:'Pair context',alternatives:hs.map(h=>[{entity_id:'identity',target:{molecule_id:'water',atom_ids:[h.id]}}])};
  const entity={id:'identity',details:{context:'Entity context',properties:{nucleus:'1H'}}};
  ref={...ref,...await call(client,'write_entities',{report_id:ref.report_id,expected_revision:ref.revision,entities:[entity],assignment_alternatives:[alt]})};
  const filename=path.join(home,ref.report_id,'current.json');
  const readDisk=async()=>JSON.parse(await fs.readFile(filename,'utf8'));
  let expected=await readDisk();
  assert.deepEqual(expected.assets[0].details,doc.assets[0].details);
  const targets=[{section:'report'},...['sources','datasets','views','assets','annotations','entities','assignment_alternatives'].flatMap(section=>expected[section].map(r=>({section,id:r.id}))),{section:'molecules',id:'water'}];
  const targetRecord=(doc,target)=>target.section==='report'?doc:target.section==='molecules'?doc.molecules[target.id]:doc[target.section].find(r=>r.id===target.id);
  for(const target of targets){
    for(const details of ['  Updated context.\nEvidence remains unchanged.  ',{method:['fitting',{limit:null}],confidence:0.7}, ['replacement',false], 0, false, '', {}, [], null, {persisted:target.section}]){
      // A partial read supplies the revision; no complete record is resubmitted.
      const partial=await call(client,'inspect_report',{report_id:ref.report_id,section:target.section,...(target.id?{ids:[target.id]}:{}),fields:['details']});
      const result=await call(client,'update_records',{report_id:ref.report_id,expected_revision:partial.revision,updates:[{target,...(details===null?{unset:['details']}:{set:{details}})}]});
      assert.deepEqual(Object.keys(result).sort(),['changes','counts','id','revision','warnings']);
      ref.revision=result.revision;
      const record=targetRecord(expected,target);
      if(details===null)delete record.details;else record.details=details;
      const actual=await readDisk();
      assert.ok(Date.parse(actual.updated_at)>=Date.parse(expected.updated_at));
      expected.updated_at=actual.updated_at;
      assert.deepEqual(actual,expected);
      const read=await call(client,'inspect_report',{report_id:ref.report_id,section:target.section,...(target.id?{ids:[target.id]}:{}),fields:['details']});
      assert.deepEqual(read.records[0].details,details??undefined);
      assert.ok(Object.keys(read.records[0]).every(k=>['id','details'].includes(k)));
      if(target.section==='annotations' && details?.confidence===0.7){
        const found=await call(client,'inspect_report',{report_id:ref.report_id,section:'annotations',ids:[target.id],query:'method fitting confidence 0.7',fields:['title']});
        assert.deepEqual(found.records.map(r=>r.id),[target.id]);
        assert.ok(found.records.every(r=>!Object.hasOwn(r,'details')));
      }
    }
  }
  // Leave a durable note, then check stale revisions and schema failures preserve bytes.
  const oldRevision=ref.revision;
  ref.revision=(await call(client,'update_records',{report_id:ref.report_id,expected_revision:ref.revision,updates:[{target:{section:'report'},set:{details:'Persistent handover'}}]})).revision;
  expected.details='Persistent handover';
  const persisted=await readDisk();
  assert.ok(Date.parse(persisted.updated_at)>=Date.parse(expected.updated_at));
  expected.updated_at=persisted.updated_at;
  assert.deepEqual(persisted,expected);
  const before=await fs.readFile(filename,'utf8');
  const args={report_id:ref.report_id,expected_revision:ref.revision,target:{section:'report'},details:'New'};
  for(const patch of [
    {expected_revision:oldRevision}, {target:{section:'report',id:'unexpected'}},
    {target:{section:'datasets'}}, {target:{section:'overview'}}, {target:{section:'integrals',id:'area'}},
    ...['sources','datasets','views','assets','annotations','entities','assignment_alternatives','molecules'].map(section=>({target:{section,id:'missing'}})),
    {details:undefined},
  ]){
    const {target,details,...scope}={...args,...patch};
    await bad(client,'update_records',{...scope,updates:[{target,set:{details}}]},/revision|unknown|required|invalid|unrecognized|nonblank|at least/i);
    assert.equal(await fs.readFile(filename,'utf8'),before);
  }
  await bad(client,'update_records',{report_id:'0'.repeat(24),expected_revision:ref.revision,updates:[{target:{section:'report'},set:{title:'Missing'}}]},/not found/i);
  await bad(client,'inspect_report',{report_id:ref.report_id,section:'report',dataset_id:'proton'},/only supported/);
  assert.equal(JSON.stringify(await call(client,'inspect_report',{report_id:ref.report_id})).includes('Persistent handover'),false);
  assert.equal(JSON.stringify(await call(client,'search_reports',{query:'Protocol'})).includes('Persistent handover'),false);
  // Import validation uses the same optional-details contract for inline and file routes.
  const invalidFile=path.join(dir,'invalid.json');
  for(const location of [d=>d,d=>d.datasets[0],d=>d.views[1],d=>d.assets[0]]){
    const invalid=structuredClone(expected);location(invalid).details=null;
    await fs.writeFile(invalidFile,JSON.stringify(invalid));
    await bad(client,'validate_report',{report:invalid},/details/);
    await bad(client,'validate_report',{package_path:invalidFile},/details/);
  }
  // Valid JSON survives both complete-report admission routes.
  const acceptedFile=path.join(dir,'accepted.json');
  await fs.writeFile(acceptedFile,JSON.stringify(expected));
  for(const input of [{report:expected},{package_path:acceptedFile}])await call(client,'validate_report',input);
  // JSON numeric overflow is parsed as Infinity and must be rejected even nested.
  await fs.writeFile(invalidFile,JSON.stringify(expected).replace('"Persistent handover"','{"overflow":1e999}'));
  await bad(client,'validate_report',{package_path:invalidFile},/details/);
  await fs.rm(imageFile);
  await client.close();({client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home}));
  const reopened=await call(client,'open_report',{report_id:ref.report_id});
  assert.equal(reopened.revision,ref.revision);
  assert.deepEqual(await readDisk(),expected);
  assert.equal((await call(client,'inspect_report',{report_id:ref.report_id,section:'report'})).records[0].details,'Persistent handover');
  for(const input of [{report:expected},{package_path:filename}])await call(client,'validate_report',input);
  const afterMolecule=await call(client,'inspect_molecule',{report_id:ref.report_id,molecule_id:'water'});
  water.details={persisted:'molecules'};assert.deepEqual(afterMolecule.molecule,water);
});

test('mixed regex ID failures stay compact across inline/file validation and atomic updates',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-regex-errors-'));
  const {client}=await clientAt();
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const annotations=Array.from({length:120},(_,i)=>({id:'peak-'+i,title:'Signal',summary:'Synthetic evidence',
    anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}}}));
  const report={...fixture,annotations};
  const opened=await call(client,'open_report',{report});
  const scope={report_id:opened.report_id,expected_revision:opened.revision};
  const invalid={...view,observation_ids:Array.from({length:120},(_,i)=>i%3===0?' ':i%3===1?i:'missing-'+i)};
  const invalidReport={...report,views:[invalid]};
  const filename=path.join(dir,'report.json');
  await fs.writeFile(filename,JSON.stringify(invalidReport));
  const inline=await client.callTool({name:'validate_report',arguments:{report:invalidReport}});
  const file=await client.callTool({name:'validate_report',arguments:{package_path:filename}});
  assert.equal(inline.isError,true);assert.equal(file.isError,true);
  const message=JSON.parse(file.content[0].text).error;
  assert.equal(inline.content[0].text.replace('Input validation error: Invalid arguments for tool validate_report: ','').replaceAll('report.',''),message);
  assert.ok(message.length<4000,'Previously more than 12,000 characters');
  assert.equal(message.split('\n').length,2);
  assert.equal((message.match(/invalid ID/g)||[]).length,1);
  assert.equal((message.match(/expected string, received number/g)||[]).length,1);
  for(let i=0;i<120;i++)if(i%3!==2)assert.ok(message.includes(`views[0].observation_ids[${i}]`));
  const state=async()=>(await client.readResource({uri:`specdeck://reports/${opened.report_id}/state`})).contents[0].text;
  const before=await state();
  for(const [name,payload] of [
    ['write_views',{views:[invalid]}],
    ['update_records',{updates:[{target:{section:'views',id:'proton'},set:{observation_ids:invalid.observation_ids}}]}],
  ]){
    const data_path=path.join(dir,'edit.json');await fs.writeFile(data_path,JSON.stringify(payload));
    for(const args of [payload,{data_path}]){
      const response=await client.callTool({name,arguments:{...scope,...args}});
      assert.equal(response.isError,true);
      assert.ok(response.content[0].text.length<5000);
      assert.equal(await state(),before);
    }
  }
  const data_path=path.join(dir,'repaired.json');
  await fs.writeFile(data_path,JSON.stringify({views:[{...view,observation_ids:['peak-0','peak-1']}]}));
  const saved=await call(client,'write_views',{...scope,data_path});
  const inspected=await call(client,'inspect_report',{report_id:opened.report_id,section:'views',ids:['proton'],expected_revision:saved.revision});
  assert.deepEqual(inspected.records[0].observation_ids,['peak-0','peak-1']);
});

test('selection observation IDs retrieve full details without expanding the compact context', async t => {
  const {selectionEvidence}=await import('../plugins/specdeck/web/selection-evidence.mjs');
  const {client}=await clientAt();t.after(()=>client.close());
  const details={summary:'Tentative impurity',analysis:'Full reasoning '.repeat(1000),extra:{measurements:[1,2,3]}};
  const doc={...fixture,annotations:[{id:'selected',title:'Signal',summary:'Measured line',classification:'non-analyte',anchor:{kind:'region',dataset_id:'proton',coordinates:{x:[1,2]}},context:details.summary,details}]};
  const opened=await call(client,'open_report',{report:doc});
  const evidence=selectionEvidence(doc,{selected_anchor:{kind:'region',dataset_id:'proton',coordinates:{x:[1.5,1.8]}}});
  assert.deepEqual(evidence.observations[0].context,details.summary);
  const read=await call(client,'inspect_report',{report_id:opened.report_id,section:'annotations',ids:[evidence.observations[0].id],fields:['id','details']});
  assert.deepEqual(read.records,[{id:'selected',details}]);
});

test('custom depictions pass through MCP schemas, edits, inspection and scheme export without changing evidence identity', async t => {
  const {client}=await clientAt();t.after(()=>client.close());
  const opened=await call(client,'open_report',{report:{...fixture,molecules:{m:{smiles:'CCO'}}}});
  const report_id=opened.report_id;let revision=opened.revision;
  const {molecule:original}=await call(client,'inspect_molecule',{report_id,molecule_id:'m'});
  const depiction={coordinates:{a1:[0,0],a2:[1,1],a3:[2,0]},bonds:[{from:'a1',to:'a2',style:'wedge'}]};
  ({revision}=await call(client,'update_records',{report_id,expected_revision:revision,updates:[{target:{section:'molecules',id:'m'},set:{depiction}}]}));
  const {molecule:custom}=await call(client,'inspect_molecule',{report_id,molecule_id:'m'});
  assert.deepEqual(custom.graph,original.graph);assert.deepEqual(custom.depiction,depiction);
  const overview=await call(client,'inspect_report',{report_id,section:'molecules'});
  assert.equal(overview.records[0].depiction,undefined);
  const scheme={id:'s',kind:'scheme',title:'Rotamers',items:[{id:'a',kind:'molecule',molecule_id:'m'},{id:'b',kind:'molecule',molecule_id:'m',depiction:{coordinates:{a1:[0,0],a2:[0,1],a3:[1,2]}}}]};
  ({revision}=await call(client,'write_views',{report_id,expected_revision:revision,views:[scheme]}));
  const views=await call(client,'inspect_report',{report_id,section:'views',ids:['s']});
  assert.deepEqual(views.records[0],scheme);assert.ok(!JSON.stringify(views).includes('_drawing'));
  const rendered=await client.callTool({name:'render_view',arguments:{report_id,view_id:'s'}});
  assert.equal(rendered.isError,undefined);assert.match(JSON.stringify(rendered),/data-depiction-style/);
  await bad(client,'update_records',{report_id,expected_revision:revision,updates:[{target:{section:'molecules',id:'m'},set:{depiction:{coordinates:{a1:[0,0]}}}}]},/invalid_depiction/);
  assert.equal((await call(client,'inspect_report',{report_id})).revision,revision);
  ({revision}=await call(client,'update_records',{report_id,expected_revision:revision,updates:[{target:{section:'molecules',id:'m'},unset:['depiction']}]}));
  const {molecule:restored}=await call(client,'inspect_molecule',{report_id,molecule_id:'m'});
  assert.deepEqual(restored.graph,original.graph);assert.equal(restored.depiction,undefined);
});


test('drawing overlap warnings reach open, validate, mutations and scheme diagnostics', async t => {
  const {client} = await clientAt();
  t.after(() => client.close());
  const examples = JSON.parse(await fs.readFile(new URL('./fixtures/coordination-depictions.json', import.meta.url)));
  const ru = examples['ru-bpy3'];
  const scheme = {id:'scheme',kind:'scheme',title:'Ru',items:[{id:'structure',kind:'molecule',molecule_id:'ru'}]};
  const report = {...fixture,id:'overlapping-ru',molecules:{ru:{smiles:ru.smiles}},views:[scheme]};
  const validated = await call(client,'validate_report',{report});
  assert.equal(validated.valid,true);
  assert.equal(validated.warnings.length,1);
  assert.match(validated.warnings[0],/ru:.*4 overlapping atom pair.*Supply depiction/);
  let ref = await call(client,'open_report',{report});
  assert.deepEqual(ref.warnings,validated.warnings);
  assert.deepEqual((await call(client,'open_report',{report_id:ref.report_id})).warnings,ref.warnings);
  const preview = await client.callTool({name:'render_view',arguments:{report_id:ref.report_id,view_id:'scheme',diagnostics_only:true}});
  assert.ok(!preview.isError,JSON.stringify(preview));
  assert.ok(preview.structuredContent.warnings.includes(ref.warnings[0]));
  // Unrelated edits do not repeat the warning; fixing and reintroducing it does.
  ref = {...ref,...await call(client,'update_records',{report_id:ref.report_id,expected_revision:ref.revision,
    updates:[{target:{section:'report'},set:{title:'Renamed'}}]})};
  assert.deepEqual(ref.warnings,[]);
  ref = {...ref,...await call(client,'update_records',{report_id:ref.report_id,expected_revision:ref.revision,
    updates:[{target:{section:'molecules',id:'ru'},set:{depiction:ru.depiction}}]})};
  assert.deepEqual(ref.warnings,[]);
  assert.deepEqual((await call(client,'open_report',{report_id:ref.report_id})).warnings,[]);
  ref = {...ref,...await call(client,'update_records',{report_id:ref.report_id,expected_revision:ref.revision,
    updates:[{target:{section:'molecules',id:'ru'},unset:['depiction']}]})};
  assert.deepEqual(ref.warnings,validated.warnings);
  ref = {...ref,...await call(client,'write_views',{report_id:ref.report_id,expected_revision:ref.revision,
    views:[{...scheme,items:[{...scheme.items[0],depiction:ru.depiction}]}]})};
  assert.deepEqual((await call(client,'open_report',{report_id:ref.report_id})).warnings,[]);
});

test('write_molecules optionally exports the exact committed records for linking', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-mutation-export-'));
  const {client} = await clientAt(plugin, {SPECDECK_LIBRARY_HOME:path.join(dir,'library')});
  t.after(async () => {await client.close(); await fs.rm(dir,{recursive:true,force:true});});
  const opened = await call(client,'open_report',{report:fixture});
  let revision = opened.revision;
  const args = () => ({report_id:opened.report_id,expected_revision:revision});
  const molecules = {product:{smiles:'C[C@H](O)CC'},solvent:{smiles:'CO'}};
  const output = path.join(dir,'molecules.json');
  const result = await call(client,'write_molecules',{...args(),molecules,export_path:output});
  revision = result.revision;
  assert.equal(result.export_path,output);
  assert.equal(result.molecules,undefined);
  const exported = JSON.parse(await fs.readFile(output,'utf8'));
  assert.equal(exported.revision,revision);
  assert.deepEqual(Object.keys(exported.molecules),Object.keys(molecules));
  for (const id of Object.keys(molecules)) {
    const inspected = await call(client,'inspect_molecule',{...args(),molecule_id:id});
    assert.deepEqual(exported.molecules[id],inspected.molecule);
    assert.equal(exported.molecules[id].svg,undefined);
  }
  // Use only the returned export to author a real atom-level evidence link.
  const oxygen = exported.molecules.product.atoms.find(a=>a.element==='O').id;
  const linked = await call(client,'write_annotations',{...args(),annotations:[{
    id:'linked-oxygen',title:'Synthetic linking test',summary:'Oxygen target',
    anchor:{kind:'point',dataset_id:'proton',coordinates:{x:[2]}},
    targets:[{molecule_id:'product',atom_ids:[oxygen]}],
  }]});
  revision = linked.revision;
  const observations = await call(client,'inspect_report',{report_id:opened.report_id,section:'annotations'});
  assert.match(JSON.stringify(observations),new RegExp(oxygen));
  // An unchanged update still exports the requested molecule, not unrelated ones.
  const unchanged = await call(client,'write_molecules',{...args(),molecules:{solvent:molecules.solvent},export_path:path.join(dir,'unchanged.json')});
  assert.equal(unchanged.revision,revision);
  assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(unchanged.export_path,'utf8')).molecules),['solvent']);
  const input = path.join(dir,'input.json');
  await fs.writeFile(input,JSON.stringify({molecules:{water:{smiles:'O'}}}));
  const fileResult = await call(client,'write_molecules',{...args(),data_path:input,export_path:path.join(dir,'water.json')});
  revision = fileResult.revision;
  assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(fileResult.export_path,'utf8')).molecules),['water']);
  // Invalid paths and failed mutations do not create exports or change the report.
  await bad(client,'write_molecules',{...args(),molecules,export_path:'relative.json'},/absolute/);
  const unused = path.join(dir,'unused.json');
  await bad(client,'write_molecules',{...args(),expected_revision:opened.revision,molecules,export_path:unused},/Revision conflict/);
  await bad(client,'write_molecules',{...args(),molecules:{bad:{smiles:'C1('}},export_path:unused},/invalid_smiles/);
  await assert.rejects(fs.stat(unused),{code:'ENOENT'});
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,revision);
  // Export failure must not disguise a successful mutation or overwrite files.
  const previous = await fs.readFile(output,'utf8');
  const failedExport = await call(client,'write_molecules',{...args(),molecules:{added:{smiles:'CC'}},export_path:output});
  assert.notEqual(failedExport.revision,revision);
  revision = failedExport.revision;
  assert.equal(failedExport.export_path,undefined);
  assert.match(failedExport.warnings.join(' '),/Molecules saved, but export failed.*do not repeat the update/);
  assert.equal(await fs.readFile(output,'utf8'),previous);
  assert.ok((await call(client,'inspect_molecule',{...args(),molecule_id:'added'})).molecule);
  const missing = await call(client,'write_molecules',{...args(),molecules:{last:{smiles:'CCC'}},export_path:path.join(dir,'missing','file.json')});
  assert.equal(missing.export_path,undefined);
  assert.match(missing.warnings.join(' '),/Molecules saved, but export failed/);
  revision = missing.revision;
  const normal = await call(client,'write_molecules',{...args(),molecules:{last:{smiles:'CCC'}}});
  assert.equal(normal.export_path,undefined);
  assert.deepEqual(normal.warnings,[]);
});


test('validation waits for the shared storage lock before publishing imported evidence',async t=>{
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'sd-validation-lock-')),{client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home});
 t.after(async()=>{await client.close();await fs.rm(home,{recursive:true,force:true});});
 const lock=path.join(home,'server.lock');await fs.writeFile(lock,String(process.pid));let completed=false;
 const pending=call(client,'validate_report',{report:fixture}).then(value=>{completed=true;return value;});
 try{await new Promise(resolve=>setTimeout(resolve,250));assert.equal(completed,false);assert.equal(await fs.access(path.join(home,'objects')).then(()=>true,()=>false),false);}
 finally{await fs.rm(lock,{force:true});}
 assert.equal((await pending).valid,true);
});

test('fractional SVG metadata roundtrips through the full MCP report contract',async t=>{
 const {client}=await clientAt();t.after(()=>client.close());
 const report={format:"specdeck-report", "schema_version": "2.0.0",id:'fractional-mcp',title:'Figure',datasets:[],assets:[{id:'figure',data:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10.5 20.25"/>').toString('base64'),mime_type:'image/svg+xml',width:10.5,height:20.25}],views:[{id:'image',kind:'image',title:'Figure',asset_id:'figure',alt:'Figure'}]};
 const ref=await call(client,'open_report',{report});assert.equal((await call(client,'open_report',{report_id:ref.report_id})).revision,ref.revision);
 const changed=await call(client,'replace_report',{report_id:ref.report_id,expected_revision:ref.revision,report:{...report,title:'Updated'}});assert.notEqual(changed.revision,ref.revision);
});


test('special-file report, image and update inputs reject promptly without retaining library locks', {skip:process.platform==='win32'}, async t => {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-special-input-'));
  const home=path.join(dir,'library'),pipe=path.join(dir,'pipe');
  execFileSync('mkfifo',[pipe]);
  const {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:home});
  t.after(async()=>{await client.close();await fs.rm(dir,{recursive:true,force:true});});
  const opened=await call(client,'open_report',{report:fixture});
  const scope={report_id:opened.report_id,expected_revision:opened.revision};
  const original=await call(client,'inspect_report',{report_id:opened.report_id});
  const imageReport={...fixture,assets:[{id:'picture',file:pipe}]};
  for(const [name,args] of [
    ['validate_report',{package_path:pipe}],
    ['open_report',{package_path:pipe}],
    ['replace_report',{...scope,package_path:pipe}],
    ['open_report',{report:imageReport,base_dir:dir}],
    ['replace_report',{...scope,report:imageReport,base_dir:dir}],
    ['write_views',{...scope,data_path:pipe}],
  ]){
    // The request deadline plus client shutdown bounds regressions that block readFile.
    const response=await client.callTool({name,arguments:args},undefined,{timeout:5000});
    assert.equal(response.isError,true,JSON.stringify(response));
    assert.match(response.content[0].text,/expected regular file/);
    await assert.rejects(fs.access(path.join(home,'server.lock')),{code:'ENOENT'});
    assert.deepEqual(await call(client,'inspect_report',{report_id:opened.report_id}),original);
  }
  // Ordinary UTF-8 files and resolved symlinks must still work through the same readers.
  const packageFile=path.join(dir,'report.json'),alias=path.join(dir,'linked.json');
  await fs.writeFile(packageFile,JSON.stringify({...fixture,title:'μ — intact'}));await fs.symlink(packageFile,alias);
  const valid=await call(client,'open_report',{package_path:alias});assert.ok(valid.report_id);
  const edits=path.join(dir,'edits.json');await fs.writeFile(edits,JSON.stringify({views:[{...view,title:'μ — updated'}]}));
  const updated=await call(client,'write_views',{...scope,data_path:edits});assert.notEqual(updated.revision,opened.revision);
  await call(client,'export_report',{report_id:opened.report_id,expected_revision:updated.revision,output_dir:path.join(dir,'export')});
});

test('library entry points boot independently of old, damaged or interrupted libraries',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-upgrade-entry-'));
 const {client}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:root});
 t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
 const good=await call(client,'open_report',{report:fixture});
 const old=await call(client,'open_report',{report:{...fixture,id:'old'}});
 const file=path.join(root,old.report_id,'current.json'),legacy=JSON.parse(await fs.readFile(file,'utf8'));
 delete legacy.schema_version;legacy.format='specdeck-viewer-v1';await fs.writeFile(file,JSON.stringify(legacy));
 for(const [organization,code] of [[JSON.stringify({folders:{},reports:{}}),null],['{broken','invalid_organization'],[JSON.stringify({format_version:99,folders:{},reports:{}}),'unsupported_organization_format']]) {
  await fs.writeFile(path.join(root,'organization.json'),organization);
  for(const name of ['specdeck_home','specdeck_panel'])assert.deepEqual(await call(client,name,{}),{status:'loading'});
  if(code)await bad(client,'list_reports',{},new RegExp(code));
  else {
   const result=await call(client,'list_reports',{});assert.equal(result.total,1);assert.equal(result.reports[0].report_id,good.report_id);
   assert.equal(result.library_notice.code,'library_upgrade_required');assert.equal(result.unavailable_reports[0].code,'report_upgrade_required');
  }
 }
 await fs.writeFile(path.join(root,'.upgrade.json'),JSON.stringify({version:1,backup:'/unused'}));
 assert.deepEqual(await call(client,'specdeck_home',{}),{status:'loading'});await bad(client,'list_reports',{},/library_upgrade_incomplete/);
 const tools=(await client.listTools()).tools;const entry=tools.find(x=>x.name==='specdeck_home');
 const resource=(await client.readResource({uri:entry._meta.ui.resourceUri})).contents[0];assert.match(resource.text,/libraryUpgrade/);
 assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),legacy);
});

test('app-only conversion survives closing its MCP connection and reopens intact reports',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-mcp-conversion-')),root=path.join(dir,'library');
 let first,second;
 t.after(async()=>{await first?.close();await second?.close();await fs.rm(dir,{recursive:true,force:true});});
 ({client:first}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:root}));
 const ref=await call(first,'open_report',{report:fixture});
 const file=path.join(root,ref.report_id,'current.json'),doc=JSON.parse(await fs.readFile(file));
 doc.format='specdeck-viewer-v1';delete doc.schema_version;await fs.writeFile(file,JSON.stringify(doc));
 const {acquireSessionLock}=await import('../plugins/specdeck/src/session-lock.mjs');
 const release=await acquireSessionLock(root);
 try {
   const tools=await first.listTools();
   for(const name of ['viewer_migration','viewer_migration_status'])assert.deepEqual(tools.tools.find(t=>t.name===name)._meta.ui.visibility,['app']);
   assert.equal((await call(first,'viewer_migration',{action:'start'})).status,'running');
   await first.close();first=null;
   ({client:second}=await clientAt(plugin,{SPECDECK_LIBRARY_HOME:root}));
   assert.equal((await call(second,'viewer_migration_status',{})).status,'running');
 } finally {await release();}
 let status;
 for(let i=0;i<200;i++) {status=await call(second,'viewer_migration_status',{});if(status.status!=='running')break;await new Promise(r=>setTimeout(r,25));}
 assert.equal(status.status,'complete',JSON.stringify(status));
 assert.equal((await call(second,'list_reports',{})).reports[0].report_id,ref.report_id);
 assert.deepEqual(JSON.parse(await fs.readFile(file)),{...doc,format:'specdeck-report',schema_version:'2.0.0'});
 const state=await second.readResource({uri:`specdeck://reports/${ref.report_id}/state`});assert.ok(state.contents[0].text.includes('Signed trace'));
});

test('headerless authoring saves and exports versioned reports through inline and file MCP inputs', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-authoring-header-'));
  const home = path.join(dir, 'library');
  const {client} = await clientAt(plugin, {SPECDECK_LIBRARY_HOME:home});
  t.after(async () => {await client.close(); await fs.rm(dir,{recursive:true,force:true});});
  for (const mode of ['inline','file']) {
    const authored = {...fixture,id:`headerless-${mode}`};
    delete authored.format; delete authored.schema_version;
    const filename = path.join(dir,`${mode}.json`);
    const input = async () => {
      await fs.writeFile(filename,JSON.stringify(authored));
      return mode === 'inline' ? {report:authored} : {package_path:filename};
    };
    await call(client,'validate_report',await input());
    const opened = await call(client,'open_report',await input());
    const savedFile = path.join(home,opened.report_id,'current.json');
    const saved = JSON.parse(await fs.readFile(savedFile,'utf8'));
    assert.equal(saved.format,fixture.format);
    assert.equal(saved.schema_version,fixture.schema_version);
    authored.summary = 'A compatible optional finding.';
    const replaced = await call(client,'replace_report',{...await input(),report_id:opened.report_id,expected_revision:opened.revision});
    const updated = JSON.parse(await fs.readFile(savedFile,'utf8'));
    assert.equal(updated.summary,authored.summary);
    assert.equal(updated.schema_version,saved.schema_version);
    assert.equal(updated.created_at,saved.created_at);
    const exported = await call(client,'export_report',{report_id:opened.report_id,expected_revision:replaced.revision,output_dir:path.join(dir,`export-${mode}`)});
    const portable = JSON.parse(await fs.readFile(exported.package_path,'utf8'));
    assert.equal(portable.format,fixture.format);
    assert.equal(portable.schema_version,fixture.schema_version);
    await call(client,'validate_report',{package_path:exported.package_path});
    assert.equal(Object.hasOwn(authored,'format'),false);
    assert.equal(Object.hasOwn(JSON.parse(await fs.readFile(filename,'utf8')),'schema_version'),false);
  }
});

test('authoring never fills partial headers or relabels incompatible versions', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-invalid-header-'));
  const {client} = await clientAt();
  t.after(async () => {await client.close(); await fs.rm(dir,{recursive:true,force:true});});
  const opened = await call(client,'open_report',{report:fixture});
  for (const header of [
    {format:fixture.format}, {schema_version:fixture.schema_version},
    {format:'specdeck-viewer-v1'}, {format:fixture.format,schema_version:'3.0.0'},
    {format:null,schema_version:null},
  ]) {
    const doc = {...fixture}; delete doc.format; delete doc.schema_version;
    Object.assign(doc,header);
    const filename = path.join(dir,'report.json');
    await fs.writeFile(filename,JSON.stringify(doc));
    for (const input of [{report:doc},{package_path:filename}]) {
      for (const name of ['validate_report','open_report','replace_report']) {
        const args = name === 'replace_report' ? {...input,report_id:opened.report_id,expected_revision:opened.revision} : input;
        if (input.package_path && header.format === 'specdeck-viewer-v1') await call(client,name,args);
        else await bad(client,name,args,/format|schema|upgrad|Invalid input/i);
      }
    }
    assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,opened.revision);
  }
});

for(const host of ['codex','claude']) test('actionable ID diagnostics retain atomic writes and compact lists in '+host, async t=>{
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host});t.after(()=>client.close());
  const a={id:'a1',title:'Signal',summary:'Synthetic signal',anchor:{dataset_id:'proton',kind:'point',coordinates:{x:[2]}}};
  const report={...fixture,entities:[{id:'e1',kind:'component'}],annotations:[a],views:[view,{...view,id:'v2'},{...view,id:'v3'}]};
  const opened=await call(client,'open_report',{report});
  const scope={report_id:opened.report_id,expected_revision:opened.revision};
  const state=async()=>(await client.readResource({uri:'specdeck://reports/'+opened.report_id+'/state'})).contents[0].text;
  const before=await state();
  const failure=async(name,args)=>{
    const r=await client.callTool({name,arguments:args});assert.equal(r.isError,true,JSON.stringify(r));
    try{return JSON.parse(r.content[0].text).error;}catch{return r.content[0].text;}
  };
  for(const [name,args,expected] of [
    ['remove_records',{remove:{annotations:['ann-x']}},'annotations: unknown removal ID "ann-x"'],
    ['remove_records',{remove:{annotations:['a1','a1']}},'annotations: duplicate removal ID "a1"'],
    ['remove_records',{remove:{molecules:['m','m']}},'molecules: duplicate removal ID "m"'],
    ['remove_records',{remove:{molecules:['m']}},'molecules: unknown removal ID "m"'],
    ['write_views',{views:[view,view]},'views: duplicate update IDs: "proton"'],
    ['write_annotations',{annotations:[a,a]},'annotations: duplicate update IDs: "a1"'],
    ['write_entities',{entities:[{id:'e1',kind:'component'},{id:'e1',kind:'component'}]},'entities: duplicate update IDs: "e1"'],
    ['write_views',{view_order:['proton','proton','unknown']},'view_order: missing "v2", "v3"; unknown "unknown"; duplicate "proton"'],
  ]){
    assert.equal(await failure(name,{...scope,...args}),expected);
    assert.equal(await state(),before);
  }
  const unknown=Array.from({length:1000},(_,i)=>'missing-'+i);
  const many=await failure('remove_records',{...scope,remove:{annotations:unknown}});
  assert.match(many,/and 995 more/);assert.ok(many.length<250);assert.ok(!many.includes('missing-999'));
  assert.equal(await state(),before);
  for(const collection of ['sources','datasets','views','annotations','entities']){
    const record=collection==='sources'?{id:'s'}:report[collection][0];
    const broken={...report,[collection]:[record,record]};
    assert.equal(await failure('validate_report',{report:broken}),collection+': duplicate IDs: "'+record.id+'"');
  }
  const malformed=await failure('write_views',{...scope,views:[{...view,id:'view+a'}]});
  assert.match(malformed,/invalid ID "view\+a"/);assert.match(malformed,/ASCII letters/);
  assert.equal(await state(),before);
  const result=await call(client,'write_views',{...scope,views:[{...view,id:'new'}],view_order:['new','v3','proton','v2']});
  const inspected=await call(client,'inspect_report',{report_id:opened.report_id,section:'views',expected_revision:result.revision});
  assert.deepEqual(inspected.records.map(v=>v.id),['new','v3','proton','v2']);
});

for(const host of ['codex','claude']) test('reopening supplied content warns without overwriting saved reports in '+host,async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-reopen-warning-'));
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host});t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  const warning='Existing saved report reopened. Supplied content was not applied; use replace_report to apply changes.';
  for(const mode of ['inline','file']){
    const report={...fixture,id:'reopen-'+mode};const file=path.join(root,mode+'.json');await fs.writeFile(file,JSON.stringify(report));
    const input=mode==='inline'?{report}:{package_path:file};
    const first=await call(client,'open_report',input);assert.equal(first.reused,false);assert.deepEqual(first.warnings,[]);
    const same=await call(client,'open_report',input);assert.equal(same.reused,true);assert.deepEqual(same.warnings,[warning]);
    const edited={...report,title:'Edited package',summary:'New supplied summary'};await fs.writeFile(file,JSON.stringify(edited));
    const editedInput=mode==='inline'?{report:edited}:{package_path:file};
    const reopened=await call(client,'open_report',editedInput);
    assert.equal(reopened.title,first.title);assert.equal(reopened.revision,first.revision);assert.deepEqual(reopened.warnings,[warning]);
    assert.deepEqual((await call(client,'open_report',{report_id:first.report_id})).warnings,[]);
    const replaced=await call(client,'replace_report',{...editedInput,report_id:first.report_id,expected_revision:first.revision});
    const saved=await call(client,'inspect_report',{report_id:first.report_id,section:'report',expected_revision:replaced.revision});
    assert.equal(saved.records[0].title,edited.title);assert.equal(saved.records[0].summary,edited.summary);
  }
});

for(const host of ['codex','claude']) test('UUID and date errors are compact once and leave the library unchanged in '+host,async t=>{
  const {client}=await clientAt(plugin,{SPECDECK_HOST:host});t.after(()=>client.close());
  const opened=await call(client,'open_report',{report:fixture});
  const folder=await call(client,'manage_library',{action:'create_folder',name:'Format validation'});
  await call(client,'manage_library',{action:'move_reports',report_ids:[opened.report_id],folder_id:folder.folder_id});
  const before=await call(client,'list_reports',{});
  const compact=async(name,args,expected)=>{
    const result=await client.callTool({name,arguments:args});
    assert.equal(result.isError,true);assert.equal(result.content.length,1);
    assert.equal(result.content[0].text,'Input validation error: Invalid arguments for tool '+name+': '+expected);
  };
  for(const action of ['move_reports','rename_folder','delete_folder']) {
    const fields=action==='move_reports'?{report_ids:[opened.report_id]}:action==='rename_folder'?{name:'Unused'}:{};
    for(const folder_id of ['unfiled','not-a-uuid']) await compact('manage_library',{action,...fields,folder_id},'folder_id: Invalid UUID');
  }
  for(const action of ['rename_folder','delete_folder']) await compact('manage_library',{action,folder_id:null,...(action==='rename_folder'?{name:'Unused'}:{})},'folder_id: Invalid input: expected string, received null');
  await compact('manage_library',{action:'move_reports',report_ids:[opened.report_id]},'folder_id: Invalid input: expected string, received undefined');
  await compact('manage_library',{action:'create_folder',name:''},'name: Too small: expected string to have >=1 characters');
  for(const field of ['updated_since','updated_until']) await compact('search_reports',{[field]:'not-a-date'},field+': Invalid ISO datetime');
  await compact('search_reports',{updated_since:'bad',updated_until:'bad'},'updated_since, updated_until: Invalid ISO datetime');
  await compact('validate_report',{report:{...fixture,created_at:'bad'}},'report.created_at: Invalid ISO datetime');
  assert.deepEqual(await call(client,'list_reports',{}),before);
  assert.equal((await call(client,'inspect_report',{report_id:opened.report_id})).revision,opened.revision);
  assert.deepEqual(await call(client,'manage_library',{action:'move_reports',report_ids:[opened.report_id],folder_id:null}),{ok:true,changed:1,unchanged:0});
  const unfiled=await call(client,'list_reports',{folder:'unfiled'});assert.equal(unfiled.total,1);assert.equal(unfiled.reports[0].report_id,opened.report_id);
  await call(client,'search_reports',{updated_since:'2026-01-01T00:00:00Z',updated_until:'2030-01-01T00:00:00+01:00'});
});

for(const host of ['codex','claude']) test('export_html exports single reports and collections through the runtime snapshot launcher in '+host,async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-html-mcp-')),copy=path.join(root,'plugin');
  await fs.cp(plugin,copy,{recursive:true});
  const license=await fs.readFile(path.join(copy,'LICENSE'),'utf8');
  const {client}=await clientAt(copy,{SPECDECK_HOST:host,SPECDECK_LIBRARY_HOME:path.join(root,'library'),SPECDECK_MCP_HOME:path.join(root,'snapshots')},'mcp-launch.mjs');
  t.after(async()=>{await client.close();await fs.rm(root,{recursive:true,force:true});});
  await assert.rejects(fs.access(path.join(copy,'node_modules')));
  const definition=(await client.listTools()).tools.find(tool=>tool.name==='export_html');
  assert.ok(definition);
  assert.deepEqual(definition.annotations,{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false});
  const resource=await client.readResource({uri:'specdeck://docs/html-export'});
  assert.equal(resource.contents[0].text,await fs.readFile(path.join(copy,'skills/specdeck/references/html-export.md'),'utf8'));
  // Active connections must export independently of the removable installed cache.
  await fs.rm(copy,{recursive:true,force:true});
  const first=await call(client,'open_report',{report:fixture});
  const second=await call(client,'open_report',{report:{...fixture,id:'html-second',title:'Second <report>',
    datasets:[trace,{id:'grid',kind:'grid',source_ids:[],axes:{x:{label:'1H',unit:'ppm'},y:{label:'13C',unit:'ppm'},z:{label:'Intensity',unit:null}},data:{x:[3,2],y:[20,10],z:[1,-1,0.0002,0.25]}}],
    views:[view,{id:'contour',kind:'contour',title:'HSQC',series:[{dataset_id:'grid'}]}]}});
  const reports=[first,second].map(r=>({report_id:r.report_id,expected_revision:r.revision}));
  const before=await Promise.all(reports.map(r=>call(client,'inspect_report',{report_id:r.report_id,section:'report'})));
  const snapshot=async file=>{
    const html=await fs.readFile(file,'utf8');
    assert.match(html,/connect-src 'none'/);
    return JSON.parse(html.match(/<script id="specdeck-snapshot" type="application\/json">(.*?)<\/script>/s)[1]);
  };
  const {createOfflineTransport}=await import('../plugins/specdeck/web/offline-transport.mjs');
  for(const quality of ['compact','lossless']){
    const output=path.join(root,quality+'.html');
    const args={reports:[reports[1]],mode:'report',output,...(quality==='lossless'?{quality}:{})};
    const result=await call(client,'export_html',args);
    assert.equal(result.path,output);assert.equal(result.entry_path,output);assert.equal(result.quality,quality);
    assert.equal(result.bytes,(await fs.stat(output)).size);
    assert.equal(result.reports[0].revision,second.revision);assert.equal(result.reports[0].report_id,second.report_id);
    assert.ok((await fs.readFile(output,'utf8')).includes(license.replaceAll('--','—')));
    const payload=await snapshot(output);assert.equal(payload.quality,quality);
    const transport=await createOfflineTransport(payload);
    const data=await transport.fetch('api/arrays/grid/z?revision='+second.revision);
    const grid=Array.from(new Float64Array(await data.arrayBuffer()));
    assert.equal(grid.length,4);
    if(quality==='lossless')assert.deepEqual(grid,[1,-1,0.0002,0.25]);
    const bytes=await fs.readFile(output);
    await bad(client,'export_html',args,/already exists/i);
    assert.deepEqual(await fs.readFile(output),bytes);
    const repeat=path.join(root,quality+'-repeat.html');
    await call(client,'export_html',{...args,output:repeat});
    assert.deepEqual(await fs.readFile(repeat),bytes);
    const collection=await call(client,'export_html',{reports:[reports[0],{...reports[1],view_id:'contour'}],mode:'collection',output:path.join(root,quality+'-collection'),title:'Trial <collection>',quality});
    const index=await fs.readFile(collection.entry_path,'utf8');
    assert.ok(index.includes(license.replaceAll('--','—')));
    assert.match(index,/Trial &lt;collection&gt;/);assert.match(index,/href="report-001.html"/);assert.match(index,/href="report-002.html"/);
    assert.deepEqual(collection.reports.map(r=>r.report_id),reports.map(r=>r.report_id));
    let total=Buffer.byteLength(index);
    for(const item of collection.reports){
      const payload=await snapshot(item.path);assert.equal(payload.quality,quality);assert.equal((await (await createOfflineTransport(payload)).request('session')).revision,item.revision);
      const html=await fs.readFile(item.path,'utf8');assert.match(html,/href="SpecDeck-library.html"/);
      assert.equal(item.bytes,Buffer.byteLength(html));total+=item.bytes;
    }
    assert.equal((await snapshot(collection.reports[1].path)).view_id,'contour');
    assert.equal(total,collection.bytes);
    await bad(client,'export_html',{reports,mode:'collection',output:collection.path},/exist/i);
    assert.equal(await fs.readFile(collection.entry_path,'utf8'),index);
  }
  const output=path.join(root,'invalid.html'),args={reports:[reports[0]],mode:'report',output};
  await bad(client,'export_html',{...args,reports},/exactly one/);
  await bad(client,'export_html',{...args,title:'No'},/only valid/);
  await bad(client,'export_html',{...args,reports:[]},/small|least|>=1/i);
  await bad(client,'export_html',{...args,output:'relative.html'},/absolute/);
  await bad(client,'export_html',{...args,reports:[{...reports[0],view_id:'missing'}]},/Unknown view/);
  await bad(client,'export_html',{...args,reports:[{...reports[0],expected_revision:'stale'}]},/revision_conflict/);
  await bad(client,'export_html',{...args,reports:[{report_id:'0'.repeat(24)}]},/not found|ENOENT/i);
  await assert.rejects(fs.access(output));
  const partial=path.join(root,'partial');
  await bad(client,'export_html',{reports:[reports[0],{...reports[1],expected_revision:'stale'}],mode:'collection',output:partial},/revision_conflict/);
  await assert.rejects(fs.access(partial));
  assert.deepEqual(await Promise.all(reports.map(r=>call(client,'inspect_report',{report_id:r.report_id,section:'report'}))),before);
  // Existing portable exports remain available to the PDF workflow.
  const portable=await call(client,'export_report',{...reports[0],output_dir:path.join(root,'portable')});
  assert.ok(await fs.stat(portable.package_path));
});
