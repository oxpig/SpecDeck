#!/usr/bin/env node
// Explicit offline administration; never run by a normal library read.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {migrateLibrary,recoverLibrary} from '../plugins/specdeck/src/library-migration.mjs';
export {migrateLibrary,recoverLibrary};
export {convertReport} from '../plugins/specdeck/src/data-migrations.mjs';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = {};
    for (let i=2;i<process.argv.length;i++) {
      const key=process.argv[i];
      if (key === '--offline') options.offline=true;
      else if (key === '--recover') options.recover=true;
      else if (['--library','--backup'].includes(key) && process.argv[i+1]) options[key.slice(2)] = process.argv[++i];
      else throw new Error('Usage: --library ABSOLUTE_LIBRARY --offline (--backup NEW_ABSOLUTE_BACKUP | --recover)');
    }
    console.log(JSON.stringify(await (options.recover ? recoverLibrary(options) : migrateLibrary(options)),null,2));
  } catch(error) {console.error(error.message);process.exitCode=1;}
}
