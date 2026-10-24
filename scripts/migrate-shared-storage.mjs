#!/usr/bin/env node
// Explicit one-off migration. No implicit rewrites when old reports are read.
import fs from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {ReportLibrary} from '../plugins/specdeck/src/report-library.mjs';
import {loadDocument,materializedDocument} from '../plugins/specdeck/src/package.mjs';
import {atomic} from '../plugins/specdeck/src/report-state.mjs';
import {isBlobRef} from '../plugins/specdeck/src/blob-store.mjs';
const args=process.argv.slice(2),options={};
for(let i=0;i<args.length;i+=2){if(!['--library','--backup'].includes(args[i])||!args[i+1])throw Error('Usage: --library ABSOLUTE_LIBRARY --backup NEW_ABSOLUTE_BACKUP');options[args[i].slice(2)]=path.resolve(args[i+1]);}
if(!options.library||!options.backup)throw Error('--library and --backup are required');
options.library=await fs.realpath(options.library);
options.backup=path.join(await fs.realpath(path.dirname(options.backup)),path.basename(options.backup));
if(options.backup===options.library||options.backup.startsWith(options.library+path.sep))throw Error('Backup must be outside the library');
await fs.mkdir(options.backup,{mode:0o700});
const library=new ReportLibrary(options.library),results=[];
for(const id of (await fs.readdir(options.library)).filter(n=>/^[a-f0-9]{24}$/.test(n))){
  try{
    const result=await library.storageTransaction(()=>library.locked(id,async dir=>{
      const filename=path.join(dir,'current.json'),raw=await fs.readFile(filename,'utf8'),doc=JSON.parse(raw);
      if((doc.datasets??[]).every(d=>d.kind==='table'||Object.values(d.data??{}).every(isBlobRef))&&(doc.assets??[]).every(a=>a.blob))return {id,status:'already-managed'};
      // COPYFILE_FICLONE uses copy-on-write where supported, with ordinary copy fallback.
      await fs.cp(dir,path.join(options.backup,id),{recursive:true,force:false,errorOnExist:true,mode:constants.COPYFILE_FICLONE,filter:src=>!['server.lock','server.lock.guard'].includes(path.basename(src))});
      const pkg=await loadDocument(doc,{base:dir,store:library.store});
      // Every putArray verifies bytes, dtype, dimensions and checksum on import.
      // Re-open the resulting reference document independently before publication.
      const saved=materializedDocument(pkg),verified=await loadDocument(saved,{base:dir,store:library.store});
      if(verified.revision!==pkg.revision)throw Error('Reference roundtrip changed report identity');
      for(const key of ['id','title','created_at','updated_at','sources','annotations','entities','assignment_alternatives','views'])if(JSON.stringify(saved[key])!==JSON.stringify(doc[key]))throw Error('Migration changed '+key);
      await atomic(filename,saved);
      const stat=await fs.stat(filename);library.cache.set(id,{stamp:stat.ino+':'+stat.mtimeMs+':'+stat.size,pkg:verified});
      await atomic(path.join(dir,'info.json'),library.reference(id,{pkg:verified}));await library.saveSummary(id,library.reference(id,{pkg:verified}),saved);
      return {id,status:'migrated',before:Buffer.byteLength(raw),after:stat.size};
    }));results.push(result);console.log(JSON.stringify(result));
  }catch(e){results.push({id,status:'failed',error:e.message});console.error(JSON.stringify(results.at(-1)));}
  library.cache.clear();library.store.clear();globalThis.gc?.();
}
await fs.writeFile(path.join(options.backup,'migration-results.json'),JSON.stringify(results,null,2));
console.log(JSON.stringify({migrated:results.filter(r=>r.status==='migrated').length,failed:results.filter(r=>r.status==='failed').length,backup:options.backup}));
if(results.some(r=>r.status==='failed'))process.exitCode=1;
