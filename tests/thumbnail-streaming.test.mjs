import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {thumbnailSpec} from '../plugins/specdeck/src/report-thumbnail.mjs';
import {ObjectStore} from '../plugins/specdeck/src/blob-store.mjs';
import {arrayBlocks} from '../plugins/specdeck/src/array-blocks.mjs';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {thumbnailFixtures} from './thumbnail-fixtures.mjs';
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
// SVG hashes captured from the committed pre-change renderer, including gaps.
const goldens={
 signed:'788c01a489beb515d830c46bbef1d5c9110fa1393146941aa4cb6d723c20af7e',
 gaps:'22dd9842097997f437b8659c2ee31c2c4e21e5f646307bde82cc83523ed11d31',
 reversed:'c83317ff32b175927c5ceeebdcd9e5f2ad9a42eaa8ace82a043737f18913b070',
 returning:'e15f1734e0f4e38b014b8685b7f6a4370309003f78717c4dd2924da3ca5f072e',
 'log-sticks':'8e22feb53a5d4be7df774a212c3448c4e6342cce0872ac3b25af85ebb941809d',
 constant:'28b1e1eccaf7d55712ff0630a7f7f32f3e2f2e0a1c75f02d104efa9f6ec1422a',
 'signed-sticks':'3e8d98e4bba699d3b5644998003573fb588f6231cdf56bd1f68bf1f3fd7b138b',
 grid:'e037892fd8ed66df893454ad69c394b70bc679774e316479b154da7f2042d83a',
 'grid-reversed':'e037892fd8ed66df893454ad69c394b70bc679774e316479b154da7f2042d83a',
};
async function setup(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-thumbnail-stream-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return {root,store:new ObjectStore(path.join(root,'objects'))};}
async function retained(store,root,values,dtype,axis){
 const width=dtype==='float32-le'?4:8,bytes=Buffer.alloc(values.length*width),mask=Buffer.alloc(Math.ceil(values.length/8));let gaps=false;
 for(let i=0;i<values.length;i++){const v=values[i];if(v===null){mask[i>>3]|=1<<(i&7);gaps=true;}width===4?bytes.writeFloatLE(v??0,i*width):bytes.writeDoubleLE(v??0,i*width);}
 await fs.writeFile(path.join(root,axis),bytes);await fs.writeFile(path.join(root,axis+'.mask'),mask);
 return store.putArray({file:axis,dtype,length:values.length,sha256:hash(bytes),...(gaps?{nulls:{file:axis+'.mask',sha256:hash(mask)}}:{})},root,axis,{gaps:axis==='y'});
}
for(const dtype of ['float32-le','float64-le'])for(const fixture of thumbnailFixtures())test('bounded '+dtype+' thumbnail matches original SVG: '+fixture.name,async t=>{
 const {root,store}=await setup(t),data_ref={};
 for(const [axis,values]of Object.entries(fixture.dataset.data))data_ref[axis]=await retained(store,root,values,dtype,axis);
 const dataset={...fixture.dataset,data_ref};Object.defineProperty(dataset,'data',{get(){throw Error('No full numerical arrays for thumbnail');}});
 store.readArray=store.readBytesSync=()=>{throw Error('No whole-array or whole-mask reads');};store.clear();
 const spec=thumbnailSpec({molecules:new Map(),datasets:new Map([['d',dataset]]),views:[fixture.view],store});
 assert.equal(hash(spec.create().svg),goldens[fixture.name]);assert.equal(store.cacheBytes,0);
});

test('block reader handles short reads, reused buffers, early close and late failures',async t=>{
 const {root,store}=await setup(t),n=131079,values=Array.from({length:n},(_,i)=>i);values[65535]=null;values[65536]=null;
 const ref=await retained(store,root,values,'float32-le','y');store.clear();
 const read=sync.readSync,close=sync.closeSync;let closed=0,maxRead=0;
 sync.readSync=(fd,b,o,l,p)=>{maxRead=Math.max(maxRead,l);return read(fd,b,o,Math.min(l,997),p);};sync.closeSync=fd=>{closed++;return close(fd);};
 try{
   let count=0,backing;for(const b of arrayBlocks(store,ref)){assert.ok(b.values.length<=65536);backing??=b.values.buffer;assert.equal(b.values.buffer,backing);for(let i=0;i<b.values.length;i++)assert.equal(b.values[i],values[b.offset+i]??NaN);count+=b.values.length;}
   assert.equal(count,n);assert.equal(closed,2);assert.ok(maxRead<=65536*4);
   const early=arrayBlocks(store,ref);early.next();early.return();assert.equal(closed,4);
   const late=arrayBlocks(store,ref);late.next();const fd=sync.openSync(store.filename(ref.blob),'r+');try{sync.writeSync(fd,Buffer.from([0,0,192,127]),0,4,(n-1)*4);}finally{close(fd);}
   assert.throws(()=>{for(const _ of late){}},/finite numbers/);assert.equal(closed,6);
 }finally{sync.readSync=read;sync.closeSync=close;}
});

test('block reader rejects changed checksums, lengths, gap padding and symlinks',async t=>{
 const {root,store}=await setup(t),ref=await retained(store,root,[1,null,3,4,5,6,7,8,9],'float64-le','y');
 const consume=r=>{for(const _ of arrayBlocks(store,r)){};};
 assert.throws(()=>consume({...ref,length:10}),/length mismatch/);
 const badMask=await store.putBytes(Buffer.from([2,128]));assert.throws(()=>consume({...ref,nulls:badMask.blob}),/padding/);
 const maskPath=store.filename(ref.nulls);await fs.writeFile(maskPath,Buffer.from([4,0]));store.clear();assert.throws(()=>consume(ref),/checksum mismatch/);
 const file=store.filename(ref.blob);await fs.writeFile(file,Buffer.alloc(72,0));store.clear();assert.throws(()=>consume({...ref,nulls:undefined}),/checksum mismatch/);
 await fs.unlink(file);await fs.symlink(path.join(root,'y'),file);assert.throws(()=>consume(ref),/regular file/);
});

test('initial, cached and cold-worker thumbnails stay identical without decoded arrays or derived stats',async t=>{
 const {root}=await setup(t),lib=new ReportLibrary(path.join(root,'library'));lib.store.readArray=lib.store.readBytesSync=()=>{throw Error('No whole data reads, including cold metadata rebuild');};
 const values=Array.from({length:131079},(_,i)=>i%100),x=values.map((_,i)=>i);values[65536]=null;values[90000]=-31;
 // File ingestion creates its own integrity metadata without whole-object reads.
 const refs={x:await retained(lib.store,root,x,'float64-le','x'),y:await retained(lib.store,root,values,'float32-le','y')};
 const doc={format:"specdeck-report", "schema_version": "2.0.0",id:'thumb',title:'Test',datasets:[{id:'d',kind:'trace',source_ids:[],axes:{x:{label:'δ',unit:'ppm',quantity:'nmr_chemical_shift'},y:{label:'Signal',unit:null}},data:refs}],views:[{id:'v',kind:'line',title:'Spectrum',series:[{dataset_id:'d'}]}]};
 const opened=await lib.open({report:doc}),preview=await lib.thumbnail(opened.report_id),file=path.join(lib.root,opened.report_id,'thumbnail.json'),before=await fs.readFile(file);
 const saved=JSON.parse(await fs.readFile(path.join(lib.root,opened.report_id,'current.json')));
 let rev=opened.revision;
 for(const edit of [{title:'Renamed'}, {annotations:[{id:'a',title:'Peak',summary:'Example',anchor:{kind:'point',dataset_id:'d',coordinates:{x:[90000]}}}]}]){
   rev=(await lib.mutate(opened.report_id,{base_revision:rev,edit})).revision;assert.deepEqual(await fs.readFile(file),before);
 }
 for(const name of await fs.readdir(lib.store.root))if(name.endsWith('.json'))await fs.unlink(path.join(lib.store.root,name));
 lib.store.clear();lib.cache.clear();await lib.load(opened.report_id);assert.equal(lib.store.cacheBytes,0);
 // Force the actual worker to rebuild missing stats and the preview, not just a warm process.
 for(const name of await fs.readdir(lib.store.root))if(name.endsWith('.json'))await fs.unlink(path.join(lib.store.root,name));
 await fs.unlink(file);const cold=new ReportLibrary(lib.root);
 assert.deepEqual(await cold.thumbnail(opened.report_id),preview);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(lib.root,opened.report_id,'current.json'))).datasets,saved.datasets);
 const changed=await lib.mutate(opened.report_id,{base_revision:rev,edit:{views:[{...doc.views[0],x:{direction:'ascending'}}]}});
 assert.notEqual((await lib.thumbnail(opened.report_id)).svg,preview.svg);assert.equal(changed.warnings.length,0);
});
