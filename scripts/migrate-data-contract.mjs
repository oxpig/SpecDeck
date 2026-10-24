#!/usr/bin/env node
// Explicit offline, header-only conversion. Ordinary reads never migrate data.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {acquireSessionLock} from '../plugins/specdeck/src/session-lock.mjs';
import {atomic} from '../plugins/specdeck/src/report-state.mjs';
import {loadDocument, storedReportRevision} from '../plugins/specdeck/src/package.mjs';
import {report as reportSchema} from '../plugins/specdeck/src/report-schema-bundle.mjs';
import {ObjectStore, isBlobRef} from '../plugins/specdeck/src/blob-store.mjs';
import {checkedReportBlobs} from '../plugins/specdeck/src/report-storage.mjs';
import {validateOrganization} from '../plugins/specdeck/src/organization.mjs';
import {REPORT_FORMAT, REPORT_SCHEMA_VERSION, ORGANIZATION_FORMAT_VERSION} from '../plugins/specdeck/src/data-contract.mjs';
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const within = (parent, child) => child === parent || child.startsWith(parent + path.sep);
export function convertReport(doc) {
  if (doc?.format === 'specdeck-viewer-v1' && doc.schema_version === undefined)
    return {...doc, format:REPORT_FORMAT, schema_version:REPORT_SCHEMA_VERSION};
  // Already migrated is allowed; unknown versions are never guessed.
  checkedReportBlobs(doc);
  return doc;
}
export async function migrateLibrary({library, backup, offline = false}) {
  if (!offline) throw new Error('Stop every SpecDeck connection, then explicitly pass --offline. A short file lock cannot stop old idle processes from writing later.');
  if (!path.isAbsolute(library ?? '') || !path.isAbsolute(backup ?? '')) throw new Error('Library and backup paths must be absolute.');
  library = await fs.realpath(library);
  backup = path.join(await fs.realpath(path.dirname(backup)), path.basename(backup));
  if (within(library, backup) || within(backup, library)) throw new Error('Backup must be separate from the library.');
  const release = await acquireSessionLock(library);
  try {
    const names = await fs.readdir(library);
    if (names.some(name => name.startsWith('.deleting-') || name.startsWith('.export-pin-')))
      throw new Error('Finish or recover pending deletions/exports with the previous release before migration.');
    await fs.mkdir(backup, {mode:0o700}); // Never reuse/overwrite a backup.
    const plan = [], store = new ObjectStore(path.join(library, 'objects'));
    const stage = async (relative, before, after) => {
      if (before === after) return;
      const saved = path.join(backup, relative);
      await fs.mkdir(path.dirname(saved), {recursive:true, mode:0o700});
      await fs.writeFile(saved, before, {flag:'wx', mode:0o600});
      await fs.writeFile(saved + '.next', after, {flag:'wx', mode:0o600});
      plan.push({relative, before:hash(before), after:hash(after)});
    };
    let organization;
    try {organization = await fs.readFile(path.join(library, 'organization.json'), 'utf8');}
    catch (error) {if (error.code !== 'ENOENT') throw error;}
    if (organization !== undefined) {
      const doc = JSON.parse(organization);
      const next = validateOrganization(doc.format_version === undefined ? {...doc, format_version:ORGANIZATION_FORMAT_VERSION} : doc);
      if (!isDeepStrictEqual(doc, next)) await stage('organization.json', organization, JSON.stringify(next));
    }
    const reports = [];
    // Preflight all reports and back up all changed metadata before publishing any.
    for (const id of names.filter(name => /^[a-f0-9]{24}$/.test(name)).sort()) {
      const dir = path.join(library, id);
      const entry = await fs.lstat(dir);
      if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Expected a regular report directory: ' + id);
      const unlock = await acquireSessionLock(dir);
      try {
        const raw = await fs.readFile(path.join(dir, 'current.json'), 'utf8'), doc = JSON.parse(raw), next = convertReport(doc);
        reportSchema.parse(next);
        const refs = checkedReportBlobs(next);
        const managed = (next.datasets ?? []).every(d => d.kind === 'table' || Object.values(d.data).every(isBlobRef)) && (next.assets ?? []).every(a => a.blob);
        if (refs.size && !managed) throw new Error('Mixed managed and external data requires a separate storage conversion: ' + id);
        // Managed objects are verified in bounded reads. No source files are rewritten.
        for (const blob of refs) store.verify(blob);
        const pkg = await loadDocument(next, {base:dir, ...(managed ? {store} : {})});
        const revision = storedReportRevision(next) ?? pkg.revision;
        if (!isDeepStrictEqual(doc, next)) {
          await stage(path.join(id,'current.json'), raw, JSON.stringify(next));
          // info.json is a derived index, but keep its old bytes for exact rollback.
          const infoFile = path.join(dir, 'info.json');
          const infoRaw = await fs.readFile(infoFile, 'utf8'), info = JSON.parse(infoRaw);
          if (info.report_id !== id || info.id !== doc.id) throw new Error('Report index identity mismatch: ' + id);
          await stage(path.join(id,'info.json'), infoRaw, JSON.stringify({...info, revision}));
        }
        reports.push({report_id:id, status:isDeepStrictEqual(doc,next)?'unchanged':'migrated', revision});
        store.clear();
      } finally {await unlock();}
    }
    const journal = {status:'prepared', library, reports, files:plan};
    const journalFile = path.join(backup,'migration.json');
    await atomic(journalFile,journal);
    // Recheck every source against its backup before the first authoritative write.
    for (const item of plan) if (hash(await fs.readFile(path.join(library,item.relative))) !== item.before)
      throw new Error('Saved metadata changed during migration: ' + item.relative);
    const applied = [];
    try {
      for (const item of plan) {
        // atomic() may throw during cleanup after its rename has succeeded.
        // Include the attempted file in rollback even in that case.
        applied.push(item);
        await atomic(path.join(library,item.relative), JSON.parse(await fs.readFile(path.join(backup,item.relative)+'.next','utf8')));
      }
      journal.status='complete';await atomic(journalFile,journal);
    } catch (error) {
      // Normal failures roll back changed metadata; a process crash leaves the
      // journal and all original bytes available for explicit offline recovery.
      const failures=[];
      for (const item of applied.reverse()) try {
        const filename=path.join(library,item.relative), temporary=filename+'.'+crypto.randomUUID()+'.tmp';
        try {await fs.copyFile(path.join(backup,item.relative),temporary,fs.constants.COPYFILE_EXCL);await fs.rename(temporary,filename);}
        finally {await fs.rm(temporary,{force:true});}
      } catch (rollback) {failures.push(rollback.message);}
      journal.status=failures.length?'recovery-required':'rolled-back';journal.rollback_errors=failures;
      await atomic(journalFile,journal);
      throw error;
    }
    return {backup, reports, changed:reports.filter(r=>r.status==='migrated').length};
  } finally {
    await release();
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = {};
    for (let i=2;i<process.argv.length;i++) {
      const key=process.argv[i];
      if (key === '--offline') options.offline=true;
      else if (['--library','--backup'].includes(key) && process.argv[i+1]) options[key.slice(2)] = process.argv[++i];
      else throw new Error('Usage: --library ABSOLUTE_LIBRARY --backup NEW_ABSOLUTE_BACKUP --offline');
    }
    console.log(JSON.stringify(await migrateLibrary(options),null,2));
  } catch(error) {console.error(error.message);process.exitCode=1;}
}
