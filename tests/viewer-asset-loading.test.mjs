import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

test('obsolete image and scheme failures cannot replace the newly selected view with an error',async()=>{
  const source=await fs.readFile(new URL('../plugins/specdeck/web/app.mjs',import.meta.url),'utf8');
  const begin=source.indexOf('async function select(id,'),end=source.indexOf('  displays = new Map',begin);
  assert.ok(begin>=0&&end>begin);
  const pending=[],state={generation:0,session:{revision:'one',views:[{id:'image',kind:'image',asset_id:'asset'},{id:'scheme',kind:'scheme',items:[{asset_id:'asset'}]},{id:'other',kind:'molecule'}],assets:[{id:'asset'}]},view:null};
  const context={state,observationHistory:[],dataLoader:{cancel(){}},transport:{asset:()=>new Promise((resolve,reject)=>pending.push({resolve,reject}))}};
  vm.createContext(context);vm.runInContext(source.slice(begin,end)+"return 'READY';\n};globalThis.select=select;",context);
  for(const kind of ['image','scheme']){
    const old=context.select(kind);assert.equal(await context.select('other'),'READY');pending.shift().reject(new Error('obsolete'));
    assert.equal(await old,undefined);assert.equal(state.view.id,'other');
    const active=context.select(kind),failure=assert.rejects(active,/active failure/);pending.shift().reject(new Error('active failure'));await failure;
  }
});
