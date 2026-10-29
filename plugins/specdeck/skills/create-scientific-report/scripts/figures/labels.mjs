// PDF-only assignment labels, placed using the native plot projection and font metrics.
// No changes to saved data or post-processing of the finished SVG.
export function assignmentLabels(input, {view, loaded, markers = [], frame: r, project, projectFor, text, textWidth, size, mm}) {
  const labels = [], warnings = [], parts = [], boxes = markers.map(p => [p.x-p.radius,p.y-p.radius,p.x+p.radius,p.y+p.radius]);
  if (input === undefined) return {svg: '', labels, warnings};
  if (!Array.isArray(input) || input.length > 500) throw Error('labels must be an array of at most 500 entries');
  const grid = view.kind === 'contour';
  for (const [index, v] of input.entries()) {
    const fail = message => {throw Error(`labels[${index}]: ${message}`);};
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail('expected an object');
    for (const k of Object.keys(v)) if (!['x','y','text','dataset_id','color','offset_mm','leader'].includes(k)) fail('unknown field ' + k);
    if (!Number.isFinite(v.x) || (grid && !Number.isFinite(v.y)) || (!grid && v.y !== undefined)) fail(grid ? 'finite x and y required' : 'finite x required; y is derived from the trace');
    if (typeof v.text !== 'string' || !v.text.trim() || v.text.length > 120 || /[\u0000-\u001f\u007f]/u.test(v.text)) fail('text must contain 1–120 printable characters');
    if (v.color !== undefined && !['teal','grey'].includes(v.color) && !/^#[0-9a-fA-F]{6}$/.test(v.color)) fail('color must be teal, grey or #RRGGBB');
    if (v.leader !== undefined && typeof v.leader !== 'boolean') fail('leader must be boolean');
    const off = v.offset_mm ?? [0,0];
    if (!Array.isArray(off) || off.length !== 2 || off.some(n => !Number.isFinite(n) || Math.abs(n)>30)) fail('offset_mm must be two finite values within ±30 mm');
    const d = v.dataset_id === undefined ? (loaded.length === 1 ? loaded[0] : null) : loaded.find(d => d.id === v.dataset_id);
    if (!d) fail('specify a displayed dataset_id for labels on overlays');
    const proj = projectFor(d.id), ax = proj(v.x,'x');
    let ay;
    if (grid) ay = project(v.y,'y');
    else {
      let distance=Infinity, nearest=-1;
      for (let i=0; i<d.data.x.length; i++) if (Number.isFinite(d.data.y[i])) {
        const delta=Math.abs(d.data.x[i]-v.x);
        if (delta<distance) {distance=delta;nearest=i;}
      }
      if (nearest<0) fail('trace contains no finite signal samples');
      ay=proj(d.data.y[nearest],'y');
      // Lift above nearby peaks without changing the requested ppm anchor.
      for (let i=0; i<d.data.x.length; i++) if (Number.isFinite(d.data.y[i]) && Math.abs(proj(d.data.x[i],'x')-ax)<=size*.45) ay=Math.min(ay,proj(d.data.y[i],'y'));
    }
    if (![ax,ay].every(Number.isFinite)) fail('coordinates cannot be projected');
    if (ax<r.left || ax>r.left+r.width || (grid && (ay<r.top || ay>r.top+r.height))) {warnings.push(`Label "${v.text}" is outside the panel window and was omitted`); continue;}
    const w=textWidth(v.text,size,600), h=size*1.25;
    if (w>r.width-4) fail('label is wider than the panel; shorten it or use a wider panel');
    const nearby = grid ? [] : markers.filter(p => Math.abs(p.x-ax) < w/2+p.radius);
    const anchorTop = nearby.reduce((top,p) => Math.min(top,p.y-p.radius), ay);
    let x=ax+mm(off[0])+(grid?size:0), y=anchorTop+mm(off[1])-(grid?size*.5:size*.9);
    x=Math.max(r.left+w/2+2,Math.min(r.left+r.width-w/2-2,x));
    const intersects = b => x+w/2+2>b[0] && x-w/2-2<b[2] && y>b[1] && y-h<b[3];
    // Explicit offsets take precedence; otherwise lift overlapping labels.
    if (v.offset_mm === undefined) for (let tries=0; boxes.some(intersects) && tries<30; tries++) y-=h;
    if (y-h<r.top || y>r.top+r.height) warnings.push(`Label "${v.text}" reaches the panel edge; adjust its offset or the panel window`);
    y=Math.max(r.top+h+2,Math.min(r.top+r.height-2,y));
    if (boxes.some(intersects)) warnings.push(`Label "${v.text}" overlaps another label; adjust offset_mm`);
    const box=[x-w/2,y-h,x+w/2,y]; boxes.push(box);
    const color=v.color==='grey'?'#8d877f':v.color==='teal'||v.color===undefined?'#0F766E':v.color;
    const leader=v.leader ?? (grid || Math.abs(x-ax)>size*.5 || Math.abs(y-ay)>size*1.8);
    if (leader) parts.push(`<path d="M${ax},${Math.max(r.top,Math.min(r.top+r.height,ay))}L${x},${y+2}" stroke="${color}" stroke-width="0.6" fill="none"/>`);
    parts.push(text(v.text,x,y,size,color,{anchor:'middle',weight:600}));
    labels.push({...v,dataset_id:d.id,offset_mm:off,leader,position:[x,y],bounds:box});
  }
  return {svg: parts.length?`<g data-pdf-labels="assignments">${parts.join('')}</g>`:'',labels,warnings};
}
