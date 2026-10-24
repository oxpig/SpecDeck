import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const plugin=fileURLToPath(new URL('../plugins/specdeck/',import.meta.url));
const report={id:'host-parity',title:'Host integration test',datasets:[{id:'trace',kind:'trace',source_ids:[],axes:{x:{label:'Shift',unit:'ppm'},y:{label:'Signal',unit:null}},data:{x:[3,2,1],y:[0,null,-3]}}],views:[{id:'v',title:'Proton',kind:'line',series:[{dataset_id:'trace'}]}],annotations:[{id:'peak',title:'Selected signal',summary:'1 ppm',anchor:{kind:'point',dataset_id:'trace',coordinates:{x:[1]}}}]};
test('Codex and Claude shipped launchers share schema, persistent reports and conflict protection',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-two-hosts-'));const clients=[];
 t.after(async()=>{await Promise.all(clients.map(c=>c.close()));await fs.rm(root,{recursive:true,force:true});});
 async function connect(entry){const client=new Client({name:'host-test',version:'1'});clients.push(client);
  const transport=new StdioClientTransport({command:process.execPath,args:[path.join(plugin,entry)],env:{...process.env,SPECDECK_LIBRARY_HOME:path.join(root,'library'),SPECDECK_MCP_HOME:path.join(root,'mcp'),SPECDECK_APP_LINK_BASE:'codex://plugins/specdeck@specdeck/app/specdeck_home'},stderr:'pipe'});
  await client.connect(transport);return client;}
 const codex=await connect('src/mcp-launch.mjs'),claude=await connect('hosts/claude/launch.mjs');
 const catalogs=await Promise.all([codex,claude].map(c=>c.listTools()));
 const contract=tools=>tools.tools.map(({name,description,inputSchema,outputSchema})=>({name,description,inputSchema,outputSchema}));
 assert.deepEqual(contract(catalogs[0]),contract(catalogs[1]));
 for(const catalog of catalogs){
  const names=catalog.tools.map(tool=>tool.name);
  for(const name of ['write_datasets','write_molecules','write_views','manage_library'])assert(names.includes(name),name);
  for(const name of ['add_datasets','update_molecules','update_views','viewer_library'])assert(!names.includes(name),name);
 }
 async function call(c,name,args){const out=await c.callTool({name,arguments:args});assert(!out.isError,JSON.stringify(out));return out.structuredContent.result;}
 const opened=await call(codex,'open_report',{report});
 assert.equal((await call(claude,'open_report',{report_id:opened.report_id})).revision,opened.revision);
 const results=await Promise.all([codex,claude].map((c,i)=>c.callTool({name:'update_records',arguments:{report_id:opened.report_id,expected_revision:opened.revision,updates:[{target:{section:'views',id:'v'},set:{summary:'Host '+i}}]}})));
 assert.equal(results.filter(r=>!r.isError).length,1,JSON.stringify(results));
 assert.equal(results.filter(r=>r.isError).length,1);
 const fresh=await call(claude,'open_report',{report_id:opened.report_id});assert.notEqual(fresh.revision,opened.revision);
 assert.equal((await call(codex,'open_report',{report_id:opened.report_id})).revision,fresh.revision);
 const resource=await claude.readResource({uri:`specdeck://reports/${opened.report_id}/arrays/trace/y/${fresh.revision}/0/3`});
 const bytes=Buffer.from(resource.contents[0].blob,'base64');assert.equal(bytes.readDoubleLE(16),-3);assert(Number.isNaN(bytes.readDoubleLE(8)));
 const linkArgs={report_id:opened.report_id,view_id:'v'};
 assert.match((await call(codex,'get_view_link',linkArgs)).url,/^codex:/);
 const browserLink=await call(claude,'get_view_link',linkArgs);
 assert.match(browserLink.url,/^http:\/\/127\.0\.0\.1:/);
 const browserBase=new URL('.',browserLink.url);
 const browserState=async()=> (await fetch(new URL('api/state?report_id='+opened.report_id,browserBase))).json();
 assert.equal((await browserState()).revision,fresh.revision);
 assert.equal(new URL((await call(claude,'get_view_link',linkArgs)).url).origin,new URL(browserLink.url).origin);
 const home=catalogs[1].tools.find(t=>t.name==='specdeck_home');assert.equal(home._meta?.['openai/ui'],undefined);
 let revision=fresh.revision;
 for(const [index,client] of [codex,claude].entries()){
  for(const [name,payload] of [
   ['write_datasets',{datasets:report.datasets}],
   ['write_molecules',{molecules:{ethanol:{smiles:'CCO'}}}],
   ['write_views',{views:report.views}],
   ['manage_library',{action:'rename_report',name:'Renamed by host '+index}],
  ])revision=(await call(client,name,{report_id:opened.report_id,expected_revision:revision,...payload})).revision;
 }
 assert.equal((await call(codex,'open_report',{report_id:opened.report_id})).title,'Renamed by host 1');
 assert.equal((await browserState()).title,'Renamed by host 1');
 assert.equal((await browserState()).revision,revision);
});
