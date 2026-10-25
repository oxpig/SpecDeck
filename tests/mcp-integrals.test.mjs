import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

async function connect(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sd-integral-schema-'));
  const client = new Client({name: 'integral-schema-test', version: '1'});
  t.after(async () => {await client.close(); await fs.rm(root, {recursive: true, force: true});});
  await client.connect(new StdioClientTransport({command: process.execPath,
    args: [fileURLToPath(new URL('../plugins/specdeck/src/mcp-server.mjs', import.meta.url))],
    env: {...process.env, SPECDECK_LIBRARY_HOME: root, SPECDECK_SCIENCE_OFFLINE: '1'}, stderr: 'pipe'}));
  const call = async (name, args) => {
    const result = await client.callTool({name, arguments: args});
    assert.ok(!result.isError, JSON.stringify(result));
    return result.structuredContent.result;
  };
  return {client, root, call};
}
const fixture = {
  format: "specdeck-report", "schema_version": "2.0.0", id: 'integral-schema', title: 'Integral schema test',
  datasets: [{id: 'trace', kind: 'trace', source_ids: [],
    axes: {x: {label: 'Time', unit: 's'}, y: {label: 'Signal', unit: 'A'}},
    data: {x: [0, 1, 2], y: [0, 2, 0]}}],
  views: [{id: 'trace', title: 'Trace', kind: 'line', series: [{dataset_id: 'trace'}]}],
};
const region = {dataset_id: 'trace', kind: 'region', coordinates: {x: [0, 2]}};

test('MCP rejects cancelling normalization references atomically but retains small and negative integrals', async t => {
  const {client, root, call} = await connect(t);
  const normalization = id => ({reference_id:id,value:1,unit:'rel.',description:'Test calibration'});
  const annotations = ['cancelling','small','negative'].map((id,i) => ({id,title:id,summary:'Measured test region',
    anchor:{...region,coordinates:{x:[i*2,i*2+1]}},
    integral:{baseline:{kind:'none'},...(i ? {normalization:normalization(id)} : {})}}));
  const doc = {...fixture,id:'cancellation-guard',annotations,datasets:[{...fixture.datasets[0],
    data:{x:[0,1,2,3,4,5],y:[-1,1+1e-15,1e-30,1e-30,-2,-2]}}]};
  const ref = await call('open_report',{report:doc});
  const read = () => call('inspect_report',{report_id:ref.report_id,section:'annotations'});
  const before = await read();
  const measured = await call('inspect_report',{report_id:ref.report_id,section:'integrals'});
  assert.equal(measured.records.find(r=>r.id==='small').area,1e-30);
  assert.equal(measured.records.find(r=>r.id==='negative').area,-2);
  for(const id of ['small','negative'])assert.equal(measured.records.find(r=>r.id===id).normalized_value,1);
  const integral = {...annotations[0].integral,normalization:normalization('cancelling')};
  for(const name of ['write_annotations','update_records'])for(const fromFile of [false,true]) {
    const payload = name==='write_annotations'
      ? {annotations:[{...annotations[1],title:'Must not persist'},{...annotations[0],integral}]}
      : {updates:[{target:{section:'annotations',id:'small'},set:{title:'Must not persist'}},
          {target:{section:'annotations',id:'cancelling'},set:{integral}}]};
    const data_path = path.join(root,'cancelling.json');
    await fs.writeFile(data_path,JSON.stringify(payload));
    const result = await client.callTool({name,arguments:{report_id:ref.report_id,expected_revision:before.revision,
      ...(fromFile?{data_path}:payload)}});
    assert.equal(result.isError,true);
    assert.match(JSON.stringify(result),/normalization reference has zero or cancelling area/);
    assert.deepEqual(await read(),before);
  }
  await call('open_report',{report_id:ref.report_id});
  assert.deepEqual(await read(),before);
});

test('MCP advertises integral alternatives and numeric arrays on shared annotation inputs', async t => {
  const {client} = await connect(t);
  const tools = (await client.listTools()).tools;
  const schema = tools.find(t => t.name === 'write_annotations').inputSchema.properties.annotations.items;
  assert.ok(!schema.required.includes('integral'));
  for (const field of ['title', 'summary']) assert.ok(schema.required.includes(field));
  for (const field of ['explanation']) {
    assert.ok(!schema.required.includes(field));
    assert.equal(schema.properties[field].type, 'string');
    assert.equal(schema.properties[field].minLength, 1);
  }
  assert.ok(!schema.required.includes('details'));
  assert.deepEqual(schema.properties.details.type, ['object','array','string','number','boolean']);
  assert.ok(JSON.stringify(schema.properties.details).length < 600);
  const update = tools.find(t => t.name === 'update_records').inputSchema;
  assert.ok(update.properties.updates.items.properties.unset);
  assert.ok(!tools.some(t => t.name === 'update_details'));
  const [computed, provided] = schema.properties.integral.anyOf;
  assert.ok(!computed.required.includes('mode'));
  assert.ok(computed.required.includes('baseline'));
  const linear = computed.properties.baseline.anyOf.find(s => s.properties.kind.const === 'linear');
  assert.deepEqual(linear.properties.y.items, {type: 'number'});
  assert.equal(linear.properties.y.minItems, 2);
  assert.equal(linear.properties.y.maxItems, 2);
  assert.ok(provided.required.includes('area'));
  assert.ok(provided.required.includes('area_unit'));
  assert.ok(!provided.required.includes('curve'));
  assert.deepEqual(provided.properties.curve.properties.x.items, {type: 'number'});
  assert.deepEqual(provided.properties.curve.properties.cumulative.items, {type: 'number'});
  for (const branch of [computed, provided]) assert.equal(branch.additionalProperties, false);
  assert.deepEqual(tools.find(t => t.name === 'write_entities').inputSchema.properties.annotations.items, schema);
});

test('inline and file annotations retain integral defaults, external results, metadata and evidence', async t => {
  const {client, root, call} = await connect(t);
  let ref = await call('open_report', {report: fixture});
  const args = () => ({report_id: ref.report_id, expected_revision: ref.revision});
  ref = {...ref, ...await call('write_entities', {...args(), entities: [{id: 'signal', kind: 'feature'}]})};
  const inspect = section => call('inspect_report', {report_id: ref.report_id, section, ...(section === 'annotations' ? {include_curve_points: true} : {})});
  const before = (await inspect('datasets')).records;
  const diamond = {id: 'peak', title: "Test observation", summary: 'Peak', anchor: {dataset_id: 'trace', kind: 'point', coordinates: {x: [1]}}, entities: [{entity_id: 'signal'}]};
  const settings = [
    {baseline: {kind: 'none'}},
    {mode: 'computed', baseline: {kind: 'constant', value: 1}},
    {mode: null, baseline: {kind: 'linear', y: [0, 1]}, method: 'trapezoid',
      normalization: {reference_id: 'area-0', value: 1, unit: 'rel.', description: 'Relative to area-0'}},
    {mode: 'provided', area: -5, area_unit: null, method: 'External fitted area',
      normalization: {mode: 'provided', value: -2.5, unit: 'rel.', description: 'External calibration'}},
    {mode: 'provided', area: 7, area_unit: 'A s', method: 'External cumulative integral',
      curve: {x: [0, 2], cumulative: [10, 17]}},
  ];
  const annotations = [diamond, ...settings.map((integral, i) => ({id: `area-${i}`, title: "Test observation", summary: 'Measured region', explanation: 'Relative area; calibration uncertainty.', details: {method:'Full integration method.',integral:[{baseline:{note:'Uncorrected'},provenance:{software:'test'}},{},{normalization:{note:'Preserve'}},{baseline:{kind:'external-spline',parameters:[1,2]},provenance:{method_version:2}},{curve:{note:'Offset retained in authored record'}}][i]}, anchor: region,
    classification: 'non-analyte', entities: [{entity_id: 'signal'}], integral}))];
  for (const fromFile of [false, true]) {
    const data_path = path.join(root, 'annotations.json');
    await fs.writeFile(data_path, JSON.stringify({annotations}));
    ref = {...ref, ...await call('write_annotations', {...args(), ...(fromFile ? {data_path} : {annotations})})};
    assert.deepEqual((await inspect('annotations')).records, annotations);
    const measured = (await inspect('integrals')).records;
    assert.deepEqual(measured.map(r => r.area), [2, 0, 1, -5, 7]);
    assert.equal(measured[2].normalized_value, 0.5);
    assert.equal(measured[3].normalized_value, -2.5);
    assert.deepEqual((await inspect('datasets')).records, before.map(d => ({...d, observation_count: 6, integral_count: 5})));
  }
  for (const integral of [
    {mode: 'computed'},
    {baseline: {kind: 'linear', y: ['0', '1']}},
    {mode: 'provided', area: 1, method: 'Missing unit'},
    {mode: 'provided', area: 1, area_unit: null, method: 'Mismatched arrays', curve: {x: [0, 2], cumulative: [0, 0.5, 1]}},
    {mode: 'provided', area: 1, area_unit: null, method: 'Wrong endpoint', curve: {x: [0, 2], cumulative: [0, 2]}},
    {baseline: {kind: 'none'}, normalization: {reference_id: 'missing', value: 1, unit: 'rel.', description: 'Invalid reference'}},
  ]) {
    for (const fromFile of [false, true]) {
      const invalid = {annotations: [{...annotations[1], integral}]};
      const data_path = path.join(root, 'invalid.json');
      await fs.writeFile(data_path, JSON.stringify(invalid));
      const result = await client.callTool({name: 'write_annotations', arguments: {...args(), ...(fromFile ? {data_path} : invalid)}});
      assert.equal(result.isError, true, JSON.stringify(result));
      const after = await inspect('annotations');
      assert.equal(after.revision, ref.revision);
      assert.deepEqual(after.records, annotations);
    }
  }
});

test('compact MCP reads support explicit curve retrieval and lossless inline/file replacement after reopening',async t=>{
  const {client,root,call}=await connect(t);
  const tools=(await client.listTools()).tools;
  const inspection=tools.find(t=>t.name==='inspect_report');
  assert.equal(inspection.inputSchema.properties.include_curve_points.type,'boolean');
  assert.ok(!inspection.inputSchema.required.includes('include_curve_points'));
  assert.ok(!tools.some(t=>t.name==='update_annotations'));
  let ref=await call('open_report',{report:{...fixture,annotations:[{
    id:'area',title:'External area',summary:'Retain this text',context:'Integral background',details:{summary:'Supporting metadata'},anchor:region,
    integral:{mode:'provided',area:2,area_unit:'A s',method:'External trapezoids',curve:{x:[0,1,2],cumulative:[4,5,6]}}
  }]}});
  const fullArgs={report_id:ref.report_id,section:'annotations',ids:['area'],include_curve_points:true};
  const original=(await call('inspect_report',fullArgs)).records[0];
  assert.equal(original.context,'Integral background');assert.deepEqual(original.details,{summary:'Supporting metadata'});
  for(const fromFile of [false,true]){
    const compact=await call('inspect_report',{report_id:ref.report_id,section:'annotations',ids:['area']});
    assert.equal(compact.records[0].integral.curve,undefined);
    assert.deepEqual(compact.omitted_fields,[{id:'area',fields:['integral.curve']}]);
    const full=await call('inspect_report',{...fullArgs,expected_revision:compact.revision});
    const replacement={...full.records[0],title:fromFile?'File rename':'Inline rename'};
    const data_path=path.join(root,'replacement.json');
    await fs.writeFile(data_path,JSON.stringify({annotations:[replacement]}));
    const receipt=await call('write_annotations',{report_id:ref.report_id,expected_revision:full.revision,...(fromFile?{data_path}:{annotations:[replacement]})});
    ref={...ref,...receipt};
    const after=(await call('inspect_report',fullArgs)).records[0];
    assert.deepEqual(after,{...original,title:replacement.title});
    assert.ok(!JSON.stringify(receipt).includes('cumulative'));
  }
  for(const arguments_ of [
    {report_id:ref.report_id,section:'annotations',include_curve_points:'true'},
    {report_id:ref.report_id,section:'integrals',include_curve_points:true},
    {report_id:ref.report_id,section:'datasets',include_curve_points:false},
  ])assert.equal((await client.callTool({name:'inspect_report',arguments:arguments_})).isError,true);
  const beforeClose=await call('inspect_report',fullArgs);
  await client.close();
  const reopened=new Client({name:'curve-reopen-test',version:'1'});
  t.after(()=>reopened.close());
  await reopened.connect(new StdioClientTransport({command:process.execPath,
    args:[fileURLToPath(new URL('../plugins/specdeck/src/mcp-server.mjs',import.meta.url))],
    env:{...process.env,SPECDECK_LIBRARY_HOME:root,SPECDECK_SCIENCE_OFFLINE:'1'},stderr:'pipe'}));
  const result=await reopened.callTool({name:'inspect_report',arguments:fullArgs});
  assert.ok(!result.isError,JSON.stringify(result));
  assert.deepEqual(result.structuredContent.result,beforeClose);
  const opened=await reopened.callTool({name:'open_report',arguments:{report_id:ref.report_id}});
  assert.ok(!opened.isError,JSON.stringify(opened));
});
