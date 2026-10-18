// Shared persistence and reference integrity for browser and MCP access.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import { requireValue, loadDocument, materializedDocument } from './package.mjs';
import { checkMoleculeIdentity } from './molecules.mjs';
import { checkAssetIdentity } from './assets.mjs';
import { applyEdits, mutationReceipt } from './report-operations.mjs';
export async function atomic(filename, value) {
  const tmp = filename + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(tmp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
    await fs.rename(tmp, filename);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
export async function readJSON(filename, fallback) {
  try {
    return JSON.parse(await fs.readFile(filename, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return fallback;
    throw e;
  }
}
export async function acceptReport(pkg, body, base, edit) {
  requireValue(body.base_revision === pkg.revision, 'Revision conflict; inspect the current report before publishing');
  const next = await loadDocument(edit ? applyEdits(pkg, body.edit) : body.package, {base});
  requireValue(next.doc.id === pkg.doc.id, 'Publish must retain package id');
  checkMoleculeIdentity(pkg, next);
  checkAssetIdentity(pkg, next);
  const document = materializedDocument(next);
  if (isDeepStrictEqual(document, materializedDocument(pkg)))
    return {document, accepted:pkg, receipt:mutationReceipt(pkg, pkg, edit ? body.edit : undefined)};
  const accepted = await loadDocument(document, {base});
  return {document, accepted, receipt: mutationReceipt(pkg, accepted, edit ? body.edit : undefined)};
}
