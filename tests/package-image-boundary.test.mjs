import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {loadPackage} from '../plugins/specdeck/src/package.mjs';
import {readReportInput} from '../plugins/specdeck/src/viewer-client.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';

const svg='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><text x="0" y="8">Private image</text></svg>';
const outside=/Image "photo" points outside the report package/;
function report(file){return {id:'image-boundary',title:'Image boundary',assets:[{id:'photo',file}],
  views:[{id:'image',kind:'image',asset_id:'photo',title:'Image',alt:'Test image'}]};}
async function fixture(t){
  const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'sd-image-boundary-')));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const base=path.join(root,'package'), filename=path.join(base,'report.json'), external=path.join(root,'private.svg');
  await fs.mkdir(path.join(base,'images'),{recursive:true});
  await fs.writeFile(external,svg);
  await fs.writeFile(path.join(base,'images','local.svg'),svg);
  const write=async file=>{const doc={format:'specdeck-report',schema_version:'2.0.0',...report(file)};
    await fs.writeFile(filename,JSON.stringify(doc));return doc;};
  return {root,base,filename,external,write};
}

test('package loaders reject parent, absolute and sibling-prefix image escapes',async t=>{
  const f=await fixture(t);
  await fs.mkdir(f.base+'-other');
  await fs.writeFile(path.join(f.base+'-other','private.svg'),svg);
  for(const file of ['../private.svg',f.external,'../package-other/private.svg']){
    await f.write(file);
    await assert.rejects(loadPackage(f.filename),outside);
    await assert.rejects(readReportInput({package_path:f.filename}),outside);
  }
});

test('image containment follows file and directory symlinks and allows internal targets',async t=>{
  const f=await fixture(t);
  try{
    await fs.symlink(f.external,path.join(f.base,'outside.svg'),'file');
    await fs.symlink(f.root,path.join(f.base,'outside-dir'),'junction');
    await fs.symlink(path.join(f.base,'images','local.svg'),path.join(f.base,'inside.svg'),'file');
    await fs.symlink(f.base,path.join(f.root,'package-alias'),'junction');
  }catch(error){if(process.platform==='win32'&&error.code==='EPERM'){t.skip('File symlinks require Windows developer mode');return;}throw error;}
  for(const file of ['outside.svg','outside-dir/private.svg']){
    await f.write(file);
    await assert.rejects(readReportInput({package_path:f.filename}),outside);
  }
  await f.write('inside.svg');
  const pkg=await readReportInput({package_path:path.join(f.root,'package-alias','report.json')});
  assert.equal(Buffer.from(pkg.assets[0].data,'base64').toString(),svg);
});

test('package-local images and explicit external authoring retain identical bytes',async t=>{
  const f=await fixture(t);
  for(const file of ['images/local.svg',path.join(f.base,'images','local.svg')]){
    await f.write(file);
    const pkg=await readReportInput({package_path:f.filename});
    assert.equal(Buffer.from(pkg.assets[0].data,'base64').toString(),svg);
  }
  for(const input of [{report:report(f.external)},{report:report('../private.svg'),base_dir:f.base}]){
    const pkg=await readReportInput(input);
    assert.equal(Buffer.from(pkg.assets[0].data,'base64').toString(),svg);
  }
  // An original source path is descriptive provenance, not a file to read.
  const doc=await f.write('images/local.svg');doc.assets[0].details={provenance:{path:'/missing/original.pdf',page:1}};
  await fs.writeFile(f.filename,JSON.stringify(doc));
  assert.equal((await readReportInput({package_path:f.filename})).assets[0].details.provenance.page,1);
});

test('rejected package imports retain no images and replacements preserve the saved report',async t=>{
  const f=await fixture(t), libraryRoot=path.join(f.root,'library'), lib=new ReportLibrary(libraryRoot);
  const doc=await f.write('../private.svg');
  // A valid first image must not be retained before a later path is rejected.
  doc.assets.unshift({id:'local',file:'images/local.svg'});
  await fs.writeFile(f.filename,JSON.stringify(doc));
  await assert.rejects(lib.open({package_path:f.filename}),outside);
  assert.equal((await lib.list()).total,0);
  const objects=path.join(libraryRoot,'objects');
  assert.deepEqual(await fs.readdir(objects).catch(e=>{if(e.code==='ENOENT')return [];throw e;}),[]);
  const opened=await lib.open({report:report(f.external)});
  const current=path.join(libraryRoot,opened.report_id,'current.json'), original=await fs.readFile(current);
  await assert.rejects(lib.replace(opened.report_id,{package_path:f.filename},opened.revision),outside);
  assert.deepEqual(await fs.readFile(current),original);
  await f.write('images/local.svg');
  await lib.replace(opened.report_id,{package_path:f.filename},opened.revision);
});

test('external authoring becomes self-contained and exported packages remain portable',async t=>{
  const f=await fixture(t),lib=new ReportLibrary(path.join(f.root,'library'));
  const opened=await lib.open({report:report(f.external)});
  await fs.unlink(f.external);
  const exported=await lib.export(opened.report_id,path.join(f.root,'export'),opened.revision);
  const fresh=new ReportLibrary(path.join(f.root,'fresh-library'));
  const imported=await fresh.open({package_path:exported.package_path});
  assert.equal(imported.title,'Image boundary');
  const pkg=await readReportInput({package_path:exported.package_path});
  assert.equal(Buffer.from(pkg.assets[0].data,'base64').toString(),svg);
});

test('shipped MCP applies the boundary to open, validate and replace without breaking explicit image addition',async t=>{
  const f=await fixture(t),libraryRoot=path.join(f.root,'mcp-library');
  const client=new Client({name:'image-boundary-test',version:'1'});
  const plugin=fileURLToPath(new URL('../plugins/specdeck/',import.meta.url));
  const transport=new StdioClientTransport({command:process.execPath,args:[path.join(plugin,'src/mcp-server.mjs')],
    cwd:os.tmpdir(),stderr:'pipe',env:{...process.env,SPECDECK_LIBRARY_HOME:libraryRoot,SPECDECK_SCIENCE_OFFLINE:'1'}});
  t.after(()=>client.close());
  transport.stderr.on('data',()=>{});
  await client.connect(transport);
  const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent.result;};
  const reject=async(name,args)=>{const r=await client.callTool({name,arguments:args});assert.equal(r.isError,true);assert.match(r.content[0].text,/points outside the report package/);};
  await f.write('../private.svg');
  for(const name of ['open_report','validate_report'])await reject(name,{package_path:f.filename});
  const opened=await call('open_report',{report:report(f.external)});
  const current=path.join(libraryRoot,opened.report_id,'current.json'),original=await fs.readFile(current);
  await reject('replace_report',{report_id:opened.report_id,expected_revision:opened.revision,package_path:f.filename});
  assert.deepEqual(await fs.readFile(current),original);
  await call('write_views',{report_id:opened.report_id,expected_revision:opened.revision,
    assets:[{id:'second',file:f.external}],views:[{id:'second',kind:'image',asset_id:'second',title:'Second',alt:'Explicit image'}]});
  await f.write('images/local.svg');
  await call('validate_report',{package_path:f.filename});
  await call('open_report',{package_path:f.filename});
});
