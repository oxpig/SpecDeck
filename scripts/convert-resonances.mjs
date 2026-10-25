// Explicit one-time conversion. Never called by the plugin runtime.
import fs from 'node:fs/promises';
import {convertMetadataV1} from '../plugins/specdeck/src/metadata-migration.mjs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function convertResonances(document) {
  document = structuredClone(document);
  if (document.entities !== undefined) throw new Error('Report already contains entities; do not mix contracts');
  if ((document.annotations ?? []).some(a => a.entities !== undefined))
    throw new Error('Report contains entity links; do not mix contracts');
  const { resonances = [], ...doc } = document;
  const link = ({ resonance_id, ...rest }) => {
    if (!resonance_id || rest.entity_id !== undefined) throw new Error('Expected a resonance_id link');
    return { ...rest, entity_id: resonance_id };
  };
  return convertMetadataV1({
    ...doc,
    entities: resonances.map(({ nucleus, ...r }) => ({
      ...r,
      kind: r.kind ?? 'nmr_resonance',
      ...(nucleus === undefined ? {} : { properties: { ...r.properties, nucleus } }),
    })),
    annotations: (doc.annotations ?? []).map(({ resonances, ...a }) => ({
      ...a,
      ...(resonances === undefined ? {} : { entities: resonances.map(link) }),
    })),
    assignment_alternatives: (doc.assignment_alternatives ?? []).map(g => ({
      ...g, alternatives: g.alternatives.map(option => option.map(link)),
    })),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output) throw new Error('Usage: node scripts/convert-resonances.mjs INPUT.json NEW-OUTPUT.json');
  const doc = JSON.parse(await fs.readFile(input, 'utf8'));
  const hasFiles = (doc.datasets ?? []).some(d => Object.values(d.data).some(a => a?.file));
  if (hasFiles && path.dirname(path.resolve(input)) !== path.dirname(path.resolve(output)))
    throw new Error('Write beside the input report to preserve relative array paths');
  await fs.writeFile(output, JSON.stringify(convertResonances(doc)), { flag: 'wx', mode: 0o600 });
  console.log('Converted report written; original file unchanged: ' + output);
}
