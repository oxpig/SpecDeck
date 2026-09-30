import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createFileOpener,fileFormats} from '../plugins/specdeck-dev/src/file-opening.mjs';
test('file opening requires host local access and never decodes opaque URIs as paths',async()=>{
 const open=createFileOpener({},()=>assert.fail('Must not prepare'));
 await assert.rejects(open({name:'x.swx',resourceUri:'file:///secret.swx'},{}),{code:'file_access_unavailable'});
 await assert.rejects(open({name:'x.swx'}, {'openai/resource':{path:'relative.swx'}}),{code:'file_access_unavailable'});
 await assert.rejects(open({name:'x.zip'}, {'openai/resource':{path:'/tmp/x.zip'}}),{code:'unsupported_format'});
 assert.deepEqual(Object.keys(fileFormats),['.swx','.swrx']);
});
test('both LCMS formats reuse preparation, preserve warnings and deduplicate concurrent requests',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-file-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 for(const [ext,format] of Object.entries(fileFormats)) {
  const source=path.join(dir,'sample'+ext);await fs.writeFile(source,'original');let calls=0;
  const open=createFileOpener({open:async input=>{assert.equal(input.package_path,'prepared.json');return {report_id:'saved'};}},async input=>{
   calls++;assert.deepEqual(input.sources,[{path:source,format}]);await new Promise(r=>setTimeout(r,20));
   return {package_path:'prepared.json',results:[{warnings:['Vendor-processed data']}]};
  });
  const args=[{name:'sample'+ext,resourceUri:'host-resource://sample'},{'openai/resource':{path:source}}];
  const results=await Promise.all([open(...args),open(...args)]);assert.equal(calls,1);assert.equal(results[0].report_id,'saved');assert.deepEqual(results[0].warnings,['Vendor-processed data']);
  assert.equal(await fs.readFile(source,'utf8'),'original');
  await assert.rejects(open({name:'sample.zip'},args[1]),{code:'unsupported_format'});
 }
});
test('failed preparation retains actionable runtime errors and permits retry',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'sd-file-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const source=path.join(dir,'a.swx');await fs.writeFile(source,'x');
 const open=createFileOpener({open:()=>assert.fail('Must not publish')},async()=>({package_path:null,results:[{code:'runtime_unavailable',message:'Setup required',recovery:'Run setup',setup_command:{command:'node',args:['setup']}}]}));
 for(let i=0;i<2;i++) await assert.rejects(open({name:'a.swx'},{'openai/resource':{path:source}}),e=>e.code==='runtime_unavailable'&&e.setup_command.command==='node');
});
