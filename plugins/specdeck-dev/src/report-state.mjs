// Shared persistence and reference integrity for browser and MCP access.
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { validateAnchor, requireValue, loadDocument, materializedDocument } from './package.mjs';
import { validateTargets, checkMoleculeIdentity } from './molecules.mjs';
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
export function commentIdentity(anchor, pkg) {
  if (anchor?.kind === "molecule") {
    requireValue(
      anchor.dataset_id === undefined && anchor.coordinates === undefined,
      "Molecule comments use molecule_id and optional atom_ids",
    );
    validateTargets([anchor], pkg.molecules);
    return {
      molecule_fingerprint: pkg.molecules.get(anchor.molecule_id).fingerprint,
    };
  }
  validateAnchor(anchor, pkg.datasets);
  return {
    dataset_fingerprint: pkg.datasets.get(anchor.dataset_id).fingerprint,
  };
}
export function checkComments(comments, pkg) {
  for (const c of comments) {
    const identity = commentIdentity(c.anchor, pkg);
    for (const [key, value] of Object.entries(identity)) {
      requireValue(
        c[key] === value,
        "Referenced structure or dataset changed beneath comment " +
          c.id +
          "; preserve the referenced content and ID",
      );
    }
  }
}

export async function acceptReport(pkg, comments, body, base, edit) {
  requireValue(body.base_revision === pkg.revision, 'Revision conflict; inspect the current report before publishing');
  const next = await loadDocument(edit ? applyEdits(pkg, body.edit) : body.package, {base});
  requireValue(next.doc.id === pkg.doc.id, 'Publish must retain package id');
  checkComments(comments, next);
  checkMoleculeIdentity(pkg, next);
  const document = materializedDocument(next);
  const accepted = await loadDocument(document, {base});
  return {document, accepted, receipt: mutationReceipt(pkg, accepted, edit ? body.edit : undefined)};
}
