// Human selections reference original datasets, never display-transformed values.
export const spectralAnchors = anchor => anchor?.kind === 'regions' ? anchor.anchors : anchor?.dataset_id ? [anchor] : [];
export function comparisonRegion(datasets, range) {
  const [lo, hi] = [...range].sort((a,b) => a-b);
  const anchors = [...new Map(datasets.map(d=>[d.id,d])).values()].filter(d => d.kind === 'trace').map(d => ({
    kind:'region', dataset_id:d.id,
    coordinates:{x:[Math.max(lo,d.bounds.x[0]), Math.min(hi,d.bounds.x[1])]},
  })).filter(a => a.coordinates.x[0] < a.coordinates.x[1]);
  return anchors.length > 1 ? {kind:'regions', anchors} : anchors[0] ?? null;
}
export function visibleRegion(anchor, datasetIds) {
  if (anchor?.kind !== 'regions') return anchor;
  const anchors = anchor.anchors.filter(a => datasetIds.has(a.dataset_id));
  if (!anchors.length) return null;
  return {kind:'region',dataset_id:anchors[0].dataset_id,coordinates:{x:[
    Math.min(...anchors.map(a=>a.coordinates.x[0])), Math.max(...anchors.map(a=>a.coordinates.x[1])),
  ]}};
}
export function nearestTraceSelection(pointer, datasets, indexFor, projectFor, radius = 14) {
  let result = null, distance = radius * radius;
  for (const dataset of datasets) {
    const coordinates = indexFor(dataset)(pointer, ['x','y']);
    if (!coordinates) continue;
    const project = projectFor(dataset.id);
    const next = (project(coordinates.x[0],'x')-pointer.x)**2 + (project(coordinates.y[0],'y')-pointer.y)**2;
    // Keep report order for exact ties; the preview and click use the same rule.
    if (next < distance || (!result && next === distance)) {
      result = {dataset, coordinates}; distance = next;
    }
  }
  return result;
}
