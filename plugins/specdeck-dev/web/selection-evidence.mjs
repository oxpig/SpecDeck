import { matchesTargets } from './molecules.mjs';

// Context is a bounded snapshot, not another copy of the report.
const MAX_RECORDS = 8, MAX_CHARS = 12000, MAX_TEXT = 1000;
function overlaps(selection, anchor) {
  if (!selection || !anchor) return false;
  if (selection.kind === 'regions') return selection.anchors.some(a => overlaps(a, anchor));
  if (selection.asset_id ? selection.asset_id !== anchor.asset_id :
    !selection.dataset_id || selection.dataset_id !== anchor.dataset_id) return false;
  const axes = Object.entries(selection.coordinates || {});
  return axes.length > 0 && axes.every(([axis, range]) => {
    const other = anchor.coordinates?.[axis];
    return other?.length && Math.max(...range) >= Math.min(...other) && Math.max(...other) >= Math.min(...range);
  });
}
function compact(record, fields) {
  const result = {id: record.id}, shortened = [];
  for (const key of fields) {
    const value = record[key];
    if (value === undefined) continue;
    if (typeof value === 'string') {
      result[key] = value.length > MAX_TEXT ? value.slice(0, MAX_TEXT) + '…' : value;
      if (value.length > MAX_TEXT) shortened.push(key);
    } else if (JSON.stringify(value).length <= 2000) result[key] = value;
    else shortened.push(key); // Never cut identifiers or partial assignment structures.
  }
  const summary = record.details?.summary;
  if (typeof summary === 'string') {
    result.details = {summary: summary.length > MAX_TEXT ? summary.slice(0, MAX_TEXT) + '…' : summary};
    if (summary.length > MAX_TEXT) shortened.push('details.summary');
  }
  if (shortened.length) result.truncated_fields = shortened;
  return result;
}
export function selectionEvidence(session, selection) {
  const matches = (session.annotations || []).filter(row => selection.selected_annotation_id
    ? row.id === selection.selected_annotation_id
    : selection.selected_anchor?.kind === 'molecule' || selection.molecular_targets?.length
      ? matchesTargets(row, selection.molecular_targets || [selection.selected_anchor])
      : overlaps(selection.selected_anchor, row.anchor));
  const result = {observations: [], entities: [], matched_count: matches.length, truncated: false};
  const append = (key, row) => {
    result[key].push(row);
    if (JSON.stringify(result).length > MAX_CHARS) {result[key].pop(); result.truncated = true; return false;}
    if (row.truncated_fields) result.truncated = true;
    return true;
  };
  const entityIDs = new Set();
  for (const row of matches.slice(0, MAX_RECORDS)) {
    const item = compact(row, ['title', 'text', 'explanation', 'classification', 'anchor', 'entities', 'targets', 'evidence']);
    if (!append('observations', item)) break;
    for (const link of row.entities || []) entityIDs.add(link.entity_id);
  }
  if (result.observations.length < matches.length) result.truncated = true;
  const entities = new Map((session.entities || []).map(row => [row.id, row]));
  for (const id of entityIDs) {
    if (result.entities.length >= MAX_RECORDS * 2) {result.truncated = true; break;}
    const row = entities.get(id);
    if (row && !append('entities', compact(row, ['label', 'kind', 'properties', 'assignment']))) break;
  }
  return result;
}
