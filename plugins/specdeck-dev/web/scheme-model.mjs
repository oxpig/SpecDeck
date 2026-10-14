// Scheme composition is independent of molecular identity and chemical inference.
export const ARROWS = ['forward', 'equilibrium', 'reversible', 'resonance', 'retrosynthetic', 'blocked'];
const check = (ok, message) => { if (!ok) throw new Error(message); };
const idOK = id => typeof id === 'string' && /^(?!\.{1,2}$)[\w.-]+$/.test(id);
const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
export function normalizeScheme(view) {
  if (view.items) return {...view, groups:view.groups ?? [], connections:view.connections ?? []};
  const items=[], groups=[], connections=[], notes=[];
  for (const [i,s] of (view.steps ?? []).entries()) {
    for (const side of ['from','to']) {
      const ids=s[side].map((m,j)=>{const id=`s${i}-${side}-${j}`; items.push({id,kind:'molecule',molecule_id:m});return id;});
      groups.push({id:`s${i}-${side}`,item_ids:ids,separator:'plus'});
    }
    const long=(s.label??'').length>85;
    if(long)notes.push(`${i+1}. ${s.label}`);
    connections.push({id:`step-${i}`,from:{group:`s${i}-from`},to:{group:`s${i}-to`},arrow:s.arrow??'forward',above:long?`[${i+1}]`:s.label});
  }
  return {...view,items,groups,connections,layout:{kind:'rows'},note:[view.note,...notes].filter(Boolean).join('\n')};
}
export function schemeMoleculeIDs(view) {
  return normalizeScheme(view).items.map(i=>i.molecule_id).filter(Boolean);
}
export function validateScheme(view, molecules, assets = []) {
  const hasItems=Array.isArray(view.items);
  check(hasItems !== Array.isArray(view.steps), `${view.id}: supply items OR legacy steps`);
  if(!hasItems){
    check(view.groups===undefined&&view.connections===undefined&&view.layout===undefined,'Legacy steps cannot be combined with graph layout fields');
    check(view.steps.length>0, 'Scheme steps required');
    for(const s of view.steps){
      check(s && ['from','to'].every(k=>Array.isArray(s[k])&&s[k].length&&s[k].every(id=>molecules.has(id))), 'Scheme step references unknown molecule');
      check(s.label===undefined||typeof s.label==='string','Step label must be text');
      check(s.arrow===undefined||ARROWS.includes(s.arrow),'Unsupported arrow');
    }
  }
  const v=normalizeScheme(view), ids=new Set(), itemIds=new Set(), grouped=new Set(), groupIds=new Set();
  check(v.items.length>0&&v.items.length<=200,'Scheme requires 1–200 items');
  const register=id=>{check(idOK(id)&&!ids.has(id),'Scheme IDs must be valid and unique');ids.add(id);};
  const text=(s,name)=>check(s===undefined||typeof s==='string'&&s.length<=20000,`${name} must be text (at most 20000 characters)`);
  const size=s=>check(s===undefined||point(s)&&s.every(n=>n>=24&&n<=2000),'Size must be [width,height], each 24–2000');
  for(const i of v.items){
    register(i.id);itemIds.add(i.id);
    check(['molecule','text','image'].includes(i.kind),'Unknown scheme item kind');
    if(i.molecule_id!==undefined)check(molecules.has(i.molecule_id),'Unknown scheme molecule '+i.molecule_id);
    if(i.kind==='molecule'){
      check(molecules.has(i.molecule_id),'Molecule item needs molecule_id');
      check(i.representation===undefined||['2d','3d'].includes(i.representation),'Unsupported representation');
      if(i.representation==='3d')check(molecules.get(i.molecule_id).geometry,'3D item requires stored geometry');
      if(i.orientation!==undefined)check(i.representation==='3d'&&Array.isArray(i.orientation)&&i.orientation.length===3&&i.orientation.every(Number.isFinite)&&i.orientation[2]>=0.3&&i.orientation[2]<=4,'orientation requires 3d and [yaw,pitch,zoom], zoom 0.3–4');
    } else if(i.kind==='text')check(typeof i.text==='string'&&i.text.trim()&&i.text.length<=2000,'Text item requires text');
    else {check(assets.some(a=>a.id===i.asset_id),'Unknown image asset '+i.asset_id);check(typeof i.alt==='string'&&i.alt.trim(),'Image item requires alt text');}
    text(i.caption,'Caption');size(i.size);check(i.position===undefined||point(i.position),'Item position must be [x,y]');
  }
  check(v.groups.length<=200&&v.connections.length<=400,'Too many groups or connections');
  for(const g of v.groups){
    register(g.id);groupIds.add(g.id);
    check(Array.isArray(g.item_ids)&&g.item_ids.length&&g.item_ids.every(id=>itemIds.has(id)&&!grouped.has(id))&&new Set(g.item_ids).size===g.item_ids.length,'Groups must contain existing items, each in only one group');
    g.item_ids.forEach(id=>grouped.add(id));
    check(g.separator===undefined||['plus','none'].includes(g.separator),'Unsupported group separator');
    check(g.position===undefined||point(g.position),'Group position must be [x,y]');
    check(g.item_ids.every(id=>!v.items.find(i=>i.id===id).position),'Position the group, not its members');
  }
  const endpoint=e=>{
    check(e&&((e.item!==undefined)!==(e.group!==undefined))&&Object.keys(e).every(k=>['item','group','anchor'].includes(k)),'Endpoint requires item OR group and optional anchor; atom/bond endpoints are unsupported');
    check(e.item!==undefined?itemIds.has(e.item):groupIds.has(e.group),'Unknown connection endpoint');
    check(e.anchor===undefined||point(e.anchor)&&e.anchor.every(n=>n>=0&&n<=1),'Anchor must be normalized [x,y]');
  };
  for(const c of v.connections){register(c.id);endpoint(c.from);endpoint(c.to);check(c.arrow===undefined||ARROWS.includes(c.arrow),'Unsupported arrow');text(c.above,'Arrow label');text(c.below,'Arrow label');check(c.via===undefined||Array.isArray(c.via)&&c.via.length<=8&&c.via.every(point),'via must contain at most 8 routing points');}
  const layout=v.layout??{kind:'flow'};
  check(['flow','cycle','manual','rows'].includes(layout.kind),'Unsupported scheme layout');
  check(layout.direction===undefined||['right','down'].includes(layout.direction),'Flow direction must be right or down');
  const roots=[...groupIds,...[...itemIds].filter(id=>!grouped.has(id))];
  if(layout.kind==='cycle')check(Array.isArray(layout.order)&&layout.order.length>=3&&new Set(layout.order).size===layout.order.length&&layout.order.every(id=>roots.includes(id)),'Cycle order requires at least three distinct top-level items/groups');
  if(layout.kind==='manual')check([...v.groups,...v.items.filter(i=>!grouped.has(i.id))].every(i=>point(i.position)),'Manual layout requires every top-level position');
  text(v.note,'Scheme note');
  return v;
}
export function drawingBounds(m) {
  const atoms=(m.atoms??[]).filter(a=>a.visible!==false&&Number.isFinite(a.x)&&Number.isFinite(a.y));
  if(!atoms.length)return [0,0,360,220];
  const xs=atoms.map(a=>a.x),ys=atoms.map(a=>a.y), pad=25;
  const x=Math.min(...xs)-pad,y=Math.min(...ys)-pad;
  return [x,y,Math.max(52,Math.max(...xs)-x+pad),Math.max(52,Math.max(...ys)-y+pad)];
}
export function wrapText(value='',width=160,size=13) {
  const capacity=Math.max(8,Math.floor(width/(size*0.55))),lines=[];
  for(const paragraph of value.split('\n')){
    let line='';
    for(const word of paragraph.split(/\s+/)){
      if(line.length+word.length+1>capacity&&line){lines.push(line);line='';}
      // Break long uninterrupted labels too, preserving every character.
      let rest=word;while(rest.length>capacity){if(line){lines.push(line);line='';}lines.push(rest.slice(0,capacity));rest=rest.slice(capacity);}
      line+=(line?' ':'')+rest;
    }lines.push(line);
  }return lines;
}
// Bounded deterministic packing keeps reaction order stable across renders. The
// viewport selects a composition; it never changes the authored chemistry.
const overlaps=(a,b,pad=0)=>a.x<b.x+b.w+pad&&a.x+a.w+pad>b.x&&a.y<b.y+b.h+pad&&a.y+a.h+pad>b.y;
const extent=bs=>{const x=Math.min(...bs.map(b=>b.x)),y=Math.min(...bs.map(b=>b.y));return {x,y,w:Math.max(...bs.map(b=>b.x+b.w))-x,h:Math.max(...bs.map(b=>b.y+b.h))-y};};
const fitScore=(bs,viewport)=>{const b=extent(bs);return Math.min(viewport.width/(b.w+50),viewport.height/(b.h+90));};
const edgeGap=c=>{
  const widths=['above','below'].map(k=>Math.max(...wrapText((c[k]??'').length>85?'[1]':c[k]??'',110,12).map(s=>s.length*6.6)));
  return Math.max(76,Math.min(146,Math.max(...widths)+38));
};
function packComponents(components,viewport,edges){
  if(components.length<2)return;
  const bounds=components.map(extent),minWidth=Math.max(...bounds.map(b=>b.w)),maxWidth=bounds.reduce((sum,b)=>sum+b.w+70,0);let best;
  for(let step=0;step<=16;step++){
    const limit=minWidth+(maxWidth-minWidth)*step/16,positions=[];let x=0,y=0,rowHeight=0;
    for(const b of bounds){
      if(x&&x+b.w>limit){x=0;y+=rowHeight+80;rowHeight=0;}
      positions.push({x:x-b.x,y:y-b.y});x+=b.w+70;rowHeight=Math.max(rowHeight,b.h);
    }
    const score=fitScore(components.flatMap((bs,i)=>bs.map(b=>({...b,x:b.x+positions[i].x,y:b.y+positions[i].y}))),viewport);
    if(!best||score>best.score)best={score,positions};
  }
  // Small disconnected legends can occupy clear space beside a branch rather
  // than forcing another full-width row. Do not cover nodes or their connectors.
  const packed=[],offsets=[];
  for(const nodes of components){
    const bounds=extent(nodes),area=packed.length?extent(packed):{x:0,y:0,w:0,h:0};
    const xs=[area.x,...packed.map(b=>b.x+b.w+45)],ys=[area.y,...packed.map(b=>b.y+b.h+55)];let choice;
    const byId=new Map(packed.map(b=>[b.id,b]));
    for(const x of xs)for(const y of ys){
      const box={x,y,w:bounds.w,h:bounds.h};if(packed.some(b=>overlaps(box,b,24)))continue;
      if(edges.some(e=>{const a=byId.get(e.a),b=byId.get(e.b);return a&&b&&segmentHits([a.x+a.w/2,a.y+a.drawingHeight/2],[b.x+b.w/2,b.y+b.drawingHeight/2],box,25);}))continue;
      const score=fitScore([...packed,box],viewport);if(!choice||score>choice.score)choice={x:x-bounds.x,y:y-bounds.y,score};
    }
    if(!choice){choice={x:area.x-bounds.x,y:area.y+area.h+80-bounds.y};}
    offsets.push(choice);packed.push(...nodes.map(b=>({...b,x:b.x+choice.x,y:b.y+choice.y})));
  }
  const score=fitScore(packed,viewport);if(score>best.score)best={score,positions:offsets};
  components.forEach((bs,i)=>bs.forEach(b=>{b.x+=best.positions[i].x;b.y+=best.positions[i].y;}));
}
function flowLayout(roots,edges,viewport,down){
  const byId=new Map(roots.map(b=>[b.id,b])),remaining=new Set(byId.keys()),components=[];
  while(remaining.size){const ids=new Set(),queue=[remaining.values().next().value];while(queue.length){const id=queue.shift();if(!remaining.delete(id))continue;ids.add(id);for(const e of edges){if(e.a===id)queue.push(e.b);if(e.b===id)queue.push(e.a);}}components.push(roots.filter(b=>ids.has(b.id)));}
  for(const nodes of components){
    const ids=new Set(nodes.map(b=>b.id)),links=edges.filter(e=>ids.has(e.a)&&e.a!==e.b);
    // Back edges remain visible, but do not force every node into a separate rank.
    const seen=new Set(),active=new Set(),forward=[];
    function visit(id){seen.add(id);active.add(id);for(const e of links.filter(e=>e.a===id)){if(active.has(e.b))continue;forward.push(e);if(!seen.has(e.b))visit(e.b);}active.delete(id);}
    for(const b of [...nodes].sort((a,b)=>links.filter(e=>e.b===a.id).length-links.filter(e=>e.b===b.id).length))if(!seen.has(b.id))visit(b.id);
    const incoming=new Map(nodes.map(b=>[b.id,forward.filter(e=>e.b===b.id).length])),rank=new Map(nodes.map(b=>[b.id,0]));
    const queue=nodes.filter(b=>!incoming.get(b.id)).map(b=>b.id),ordered=[];
    while(queue.length){const a=queue.shift();ordered.push(a);for(const e of forward.filter(e=>e.a===a)){rank.set(e.b,Math.max(rank.get(e.b),rank.get(a)+1));incoming.set(e.b,incoming.get(e.b)-1);if(!incoming.get(e.b))queue.push(e.b);}}
    const chain=nodes.length>2&&links.length===nodes.length-1&&nodes.every(b=>links.filter(e=>e.a===b.id).length<=1&&links.filter(e=>e.b===b.id).length<=1);
    if(chain&&!down){
      const sequence=ordered.map(id=>byId.get(id)),gap=Math.max(...links.map(e=>edgeGap(e.connection))),colW=Math.max(...nodes.map(b=>b.w)),rowH=Math.max(...nodes.map(b=>b.h));let best;
      for(let columns=components.length>1?nodes.length:1;columns<=nodes.length;columns++){
        const positions=sequence.map((b,i)=>{const row=Math.floor(i/columns),col=row%2?columns-1-i%columns:i%columns;return {...b,x:col*(colW+gap)+(colW-b.w)/2,y:row*(rowH+85)+(Math.max(...nodes.map(n=>n.drawingHeight))-b.drawingHeight)/2};});
        const score=fitScore(positions,viewport);
        if(!best||score>best.score*1.01)best={positions,score};
      }
      sequence.forEach((b,i)=>{b.x=best.positions[i].x;b.y=best.positions[i].y;});
    }else{
      let x=0;
      for(let r=0;r<=Math.max(...rank.values());r++){
        const column=nodes.filter(b=>rank.get(b.id)===r);
        // A barycentric pass reduces crossings while preserving stable tie order.
        const bary=b=>{const parents=forward.filter(e=>e.b===b.id).map(e=>byId.get(e.a));return parents.length?parents.reduce((s,p)=>s+(down?p.x+p.w/2:p.y+p.h/2),0)/parents.length:0;};
        column.sort((a,b)=>bary(a)-bary(b));
        const span=column.reduce((n,b)=>n+(down?b.w:b.h),0)+40*Math.max(0,column.length-1);let y=-span/2;
        for(const b of column){if(down){b.x=y;b.y=x;y+=b.w+40;}else{b.x=x;b.y=y;y+=b.h+40;}}
        if(r>0){
          let previous=-Infinity;
          for(const b of column){const parents=forward.filter(e=>e.b===b.id).map(e=>byId.get(e.a));
            if(!parents.length)continue;
            const desired=parents.reduce((s,p)=>s+(down?p.x+p.w/2:p.y+p.drawingHeight/2),0)/parents.length-(down?b.w:b.drawingHeight)/2;
            const value=Math.max(previous,desired);if(down)b.x=value;else b.y=value;previous=value+(down?b.w:b.h)+40;
          }
          // Fan-out nodes stay centered on their shared parent.
          const parents=new Set(column.flatMap(b=>forward.filter(e=>e.b===b.id).map(e=>e.a)));
          if(column.length>1&&parents.size===1){const p=byId.get([...parents][0]),first=column[0],last=column.at(-1),mid=down?(first.x+last.x+last.w)/2:(first.y+last.y+last.h)/2,offset=(down?p.x+p.w/2:p.y+p.drawingHeight/2)-mid;column.forEach(b=>{if(down)b.x+=offset;else b.y+=offset;});}
        }
        const gap=Math.max(76,...forward.filter(e=>rank.get(e.a)===r).map(e=>edgeGap(e.connection)));
        x+=Math.max(0,...column.map(b=>down?b.h:b.w))+gap;
      }
    }
  }
  packComponents(components,viewport,edges);
}
function cycleLayout(roots,edges,order,boxes,viewport){
  const ring=order.map(id=>boxes.get(id));
  const inset=roots.find(b=>!order.includes(b.id)&&!edges.some(e=>e.a===b.id||e.b===b.id));let placement;
  // One circle is the construction geometry for both nodes and arrow shafts.
  const maxRadius=Math.max(1000,2*Math.max(inset?.w??0,inset?.h??0),ring.reduce((sum,b)=>sum+Math.max(b.w,b.h)+100,0)/Math.PI,3*Math.max(...ring.map(b=>Math.max(b.w,b.h))));
  for(let step=0;step<=48;step++){
    const radius=100+(maxRadius-100)*step/48;
    const positions=ring.map((b,i)=>{const a=-Math.PI/2+i*2*Math.PI/ring.length;return {...b,x:Math.cos(a)*radius-b.w/2,y:Math.sin(a)*radius-b.drawingHeight/2,cycleAngle:a,cycleRadius:radius};});
    if(positions.some((a,i)=>positions.slice(i+1).some(b=>overlaps(a,b,90))))continue;
    const middle=inset?{...inset,x:-inset.w/2,y:-inset.h/2}:null;
    if(middle&&(Math.hypot(middle.w/2,middle.h/2)+28>radius||positions.some(b=>overlaps(middle,b,28))))continue;
    placement={positions,middle};break;
  }
  ring.forEach((b,i)=>{Object.assign(b,{x:placement.positions[i].x,y:placement.positions[i].y,cycleAngle:placement.positions[i].cycleAngle,cycleRadius:placement.positions[i].cycleRadius});});
  const placed=[...ring];
  if(inset){inset.x=placement.middle.x;inset.y=placement.middle.y;placed.push(inset);}
  for(const b of roots.filter(b=>!order.includes(b.id)&&b!==inset)){
    const e=edges.find(e=>e.b===b.id&&order.includes(e.a)||e.a===b.id&&order.includes(e.b)),source=e?boxes.get(e.a===b.id?e.b:e.a):null;
    const bounds=extent(placed),s=source??bounds;
    const inset={...b,x:-b.w/2,y:-b.h/2};
    if(!source&&!placed.some(p=>overlaps(inset,p,24))){b.x=inset.x;b.y=inset.y;placed.push(b);continue;}
    const gap=source?100:45;
    const candidates=[
      [s.x+s.w+gap,s.y+(s.h-b.h)/2],[s.x-b.w-gap,s.y+(s.h-b.h)/2],
      [s.x+(s.w-b.w)/2,s.y+s.h+gap],[s.x+(s.w-b.w)/2,s.y-b.h-gap],
    ].map(([x,y])=>({...b,x,y})).filter(p=>!placed.some(q=>overlaps(p,q,28)));
    const chosen=candidates.sort((a,b)=>fitScore([...placed,b],viewport)-fitScore([...placed,a],viewport))[0]??{x:bounds.x+bounds.w+100,y:bounds.y};
    b.x=chosen.x;b.y=chosen.y;placed.push(b);
  }
}
export function arcPoint(arc,t,radius=arc.radius){
  const a=arc.startAngle+(arc.endAngle-arc.startAngle)*t;
  return [arc.center[0]+radius*Math.cos(a),arc.center[1]+radius*Math.sin(a)];
}
function cycleArc(a,b){
  const tau=2*Math.PI;let delta=((b.cycleAngle-a.cycleAngle)%tau+tau)%tau;
  if(delta>Math.PI+1e-8)delta-=tau;
  if(Math.abs(delta)<1e-8)return null;
  const arc={center:[0,0],radius:a.cycleRadius,startAngle:a.cycleAngle,endAngle:a.cycleAngle+delta};
  const inside=(p,box)=>p[0]>box.x-18&&p[0]<box.x+box.w+18&&p[1]>box.y-18&&p[1]<box.y+box.h+18;
  let start=0,end=1;
  for(let i=0;i<=256;i++){const t=i/256;if(!inside(arcPoint(arc,t),a)){start=t;break;}}
  for(let i=256;i>=0;i--){const t=i/256;if(!inside(arcPoint(arc,t),b)){end=t;break;}}
  if(end<=start)return null;
  return {...arc,startAngle:a.cycleAngle+delta*start,endAngle:a.cycleAngle+delta*end};
}
// Exact line/rectangle clipping, also used to diagnose authored manual routes.
function segmentHits(a,b,box,pad=7){
  const lo=[box.x-pad,box.y-pad],hi=[box.x+box.w+pad,box.y+box.h+pad];let t0=0,t1=1;
  for(let k=0;k<2;k++){const d=b[k]-a[k];if(Math.abs(d)<1e-9){if(a[k]<lo[k]||a[k]>hi[k])return false;}else{const ts=[(lo[k]-a[k])/d,(hi[k]-a[k])/d].sort((a,b)=>a-b);t0=Math.max(t0,ts[0]);t1=Math.min(t1,ts[1]);if(t0>t1)return false;}}return true;
}
function sampledPath(points){if(points.length!==3)return points;return Array.from({length:17},(_,i)=>{const t=i/16;return [0,1].map(k=>(1-t)**2*points[0][k]+2*(1-t)*t*points[1][k]+t*t*points[2][k]);});}
function pathHits(path,box){return path.slice(1).some((p,i)=>segmentHits(path[i],p,box));}
function routeHits(points,boxes){const path=sampledPath(points);return boxes.filter(b=>pathHits(path,b));}
function placeLabels(connections, roots, warnings) {
  // Routes are fixed before labels are placed. Sample each route once, then use
  // the same geometry for every collision check and candidate label position.
  const occupied = [...roots];
  const paths = new Map(connections.map(c => [c, sampledPath(c.points)]));
  for (const c of connections) for (const name of ['above', 'below']) {
    const lines = c[name];
    if (!lines.some(Boolean)) continue;
    const w = Math.max(...lines.map(l => l.length * 7.2)) + 12;
    const h = lines.length * 16 + 4;
    const path = paths.get(c), sign = name === 'above' ? 1 : -1;
    let best;
    // Prefer the requested side and midpoint, moving only as far as necessary.
    for (const side of [sign, -sign])
      for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8])
        for (const distance of [10, 20, 32, 48, 68, 90]) {
          const t = fraction * (path.length - 1);
          const i = Math.min(path.length - 2, Math.floor(t)), f = t - i;
          const mid = path[i].map((n, k) => n + (path[i + 1][k] - n) * f);
          const dx = path[i + 1][0] - path[i][0], dy = path[i + 1][1] - path[i][1];
          const len = Math.hypot(dx, dy) || 1;
          let normal = [dy / len, -dx / len];
          if (c.arc) {
            if (normal[0] * (mid[0] - c.arc.center[0]) + normal[1] * (mid[1] - c.arc.center[1]) < 0)
              normal = normal.map(n => -n);
          } else if (normal[1] > 0) normal = normal.map(n => -n);
          const offset = Math.abs(normal[0]) * w / 2 + Math.abs(normal[1]) * h / 2 + distance;
          const box = {x: mid[0] + normal[0] * offset * side - w / 2,
            y: mid[1] + normal[1] * offset * side - h / 2, w, h};
          const collisions = occupied.filter(b => overlaps(box, b, 5)).length;
          const crossings = connections.filter(other => pathHits(paths.get(other),
            {x: box.x - 5, y: box.y - 5, w: box.w + 10, h: box.h + 10})).length;
          const cost = collisions * 10000 + crossings * 2000 + distance +
            Math.abs(fraction - 0.5) * 40 + (side === sign ? 0 : 150);
          if (!best || cost < best.cost) best = {box, cost, collisions, crossings};
        }
    c.labelPositions[name] = [best.box.x + w / 2, best.box.y + 13];
    (c.labelBoxes ??= {})[name] = best.box;
    occupied.push(best.box);
    if (best.collisions || best.crossings) warnings.push(`${c.id}: ${name} label needs more space.`);
  }
}
// All dimensions are logical diagram units, shared by browser and static preview.
export function layoutScheme(view, molecules, assets=[], viewport={width:1000,height:650}) {
  const v=normalizeScheme(view), boxes=new Map(), itemBoxes=new Map(), rootFor=new Map(), warnings=[];
  for(const item of v.items){
    const m=molecules[item.molecule_id];
    const caption=item.caption??(item.kind==='molecule'?m?.label:'')??'';
    let w,h,bounds;
    if(item.kind==='molecule'&&item.representation!=='3d'){bounds=drawingBounds(m);w=bounds[2]*0.8;h=bounds[3]*0.8;}
    else if(item.kind==='text'){w=Math.max(48,...item.text.split('\n').map(t=>t.length*10));h=item.text.split('\n').length*24+12;}
    else if(item.kind==='image'){const a=assets.find(a=>a.id===item.asset_id);h=160;w=Math.min(300,h*a.width/a.height);h=w*a.height/a.width;}
    else {w=230;h=180;}
    if(item.size)[w,h]=item.size;
    const captionWidth=Math.max(w,Math.min(170,caption.length*7));w=Math.max(w,captionWidth);
    const lines=caption?wrapText(caption,w,13):[];
    const b={id:item.id,item,w,h:h+lines.length*17+(lines.length?12:0),drawingHeight:h,bounds,captionLines:lines,x:0,y:0};
    itemBoxes.set(item.id,b);boxes.set(item.id,b);rootFor.set(item.id,item.id);
  }
  for(const g of v.groups){
    const members=g.item_ids.map(id=>itemBoxes.get(id)),gap=g.separator==='plus'?34:22;
    const w=members.reduce((n,b)=>n+b.w,0)+gap*(members.length-1),above=Math.max(...members.map(b=>b.drawingHeight/2)),below=Math.max(...members.map(b=>b.h-b.drawingHeight/2));
    boxes.set(g.id,{id:g.id,group:g,w,h:above+below,drawingHeight:above*2,x:0,y:0,members,gap});
    g.item_ids.forEach(id=>rootFor.set(id,g.id));
  }
  const roots=[...boxes.values()].filter(b=>b.group||rootFor.get(b.id)===b.id);
  const key=e=>rootFor.get(e.item)??e.group;
  const edges=v.connections.map(c=>({a:key(c.from),b:key(c.to),connection:c}));
  const kind=v.layout?.kind??'flow';
  if(kind==='cycle') cycleLayout(roots,edges,v.layout.order,boxes,viewport);
  else if(kind==='rows'){
    let y=0;for(const c of v.connections){const a=boxes.get(key(c.from)),b=boxes.get(key(c.to));a.x=0;a.y=y;b.x=a.w+edgeGap(c);b.y=y+a.drawingHeight/2-b.drawingHeight/2;y+=Math.max(a.h,b.h)+45;}
  } else if(kind==='flow') flowLayout(roots,edges,viewport,v.layout?.direction==='down');
  for(const b of roots){const p=b.item?.position??b.group?.position;if(p)[b.x,b.y]=p;}
  for(const b of roots.filter(b=>b.group)){
    let x=b.x;for(const member of b.members){member.x=x;member.y=b.y+b.drawingHeight/2-member.drawingHeight/2;x+=member.w+b.gap;}
  }
  const center=b=>[b.x+b.w/2,b.y+b.drawingHeight/2];
  const endpoint=(e,toward)=>{const b=boxes.get(e.item??e.group);if(e.anchor)return [b.x+b.w*e.anchor[0],b.y+b.drawingHeight*e.anchor[1]];const c=center(b),dx=toward[0]-c[0],dy=toward[1]-c[1];const vertical=dy>0?b.h-b.drawingHeight/2:b.drawingHeight/2;const k=1/Math.max(Math.abs(dx)/(b.w/2+12),Math.abs(dy)/(vertical+12),1e-6);return [c[0]+dx*k,c[1]+dy*k];};
  const notes=v.note?[v.note]:[];
  const connections=v.connections.map(c=>{
    const ac=center(boxes.get(c.from.item??c.from.group)),bc=center(boxes.get(c.to.item??c.to.group));
    const fromBox=boxes.get(key(c.from)),toBox=boxes.get(key(c.to));
    const positioned=b=>b.item?.position??b.group?.position;
    const via=c.via?.length?c.via:undefined;
    // A member endpoint must retain its own boundary, not inherit the ring group.
    const rootEndpoints=(c.from.item??c.from.group)===fromBox.id&&(c.to.item??c.to.group)===toBox.id;
    const arc=kind==='cycle'&&rootEndpoints&&!via&&!c.from.anchor&&!c.to.anchor&&!positioned(fromBox)&&!positioned(toBox)&&fromBox.cycleRadius&&toBox.cycleRadius?cycleArc(fromBox,toBox):null;
    let start=endpoint(c.from,via?.[0]??bc),end=endpoint(c.to,via?.at(-1)??ac),points=arc?Array.from({length:49},(_,i)=>arcPoint(arc,i/48)):[start,...(via??[]),end];
    if(arc){start=points[0];end=points.at(-1);}
    const obstacles=roots.filter(b=>b.id!==key(c.from)&&b.id!==key(c.to));
    const reverse=v.connections.findIndex(other=>key(other.from)===key(c.to)&&key(other.to)===key(c.from));
    if(!arc&&!via&&(routeHits(points,obstacles).length||(reverse>=0&&v.connections.indexOf(c)>reverse))){
      const all=extent(roots),a=boxes.get(key(c.from)),b=boxes.get(key(c.to)),pair=extent([a,b]);
      const candidates=[];
      // Opposite authored reactions get a short curved return before trying a
      // perimeter detour. This keeps attachment directions local to the nodes.
      const dx=bc[0]-ac[0],dy=bc[1]-ac[1],len=Math.hypot(dx,dy)||1;
      for(const distance of [75,-75,120,-120])candidates.push([[(ac[0]+bc[0])/2-dy/len*distance,(ac[1]+bc[1])/2+dx/len*distance]]);
      for(const margin of [45,75])for(const bound of [pair,all]){
        for(const y of [bound.y-margin,bound.y+bound.h+margin])candidates.push([[ac[0],y],[bc[0],y]]);
        for(const x of [bound.x-margin,bound.x+bound.w+margin])candidates.push([[x,ac[1]],[x,bc[1]]]);
      }
      let best;
      for(const route of candidates){const ps=[endpoint(c.from,route[0]),...route,endpoint(c.to,route.at(-1))];const hits=routeHits(ps,roots).length;const distance=ps.slice(1).reduce((s,p,i)=>s+Math.hypot(p[0]-ps[i][0],p[1]-ps[i][1]),0);const cost=hits*100000+distance;if(!best||cost<best.cost)best={ps,cost};}
      points=best.ps;start=points[0];end=points.at(-1);
    }
    if(routeHits(points,obstacles).length)warnings.push(`${c.id}: route intersects an item/group.`);
    let mid=[(start[0]+end[0])/2,(start[1]+end[1])/2];
    if(points.length===3)mid=start.map((n,i)=>n*0.25+points[1][i]*0.5+end[i]*0.25);
    else if(points.length>3){const lengths=points.slice(1).map((p,i)=>Math.hypot(p[0]-points[i][0],p[1]-points[i][1]));let remaining=lengths.reduce((a,b)=>a+b,0)/2;for(let i=0;i<lengths.length;i++){if(remaining<=lengths[i]){const f=remaining/(lengths[i]||1);const tangent=points[i+1].map((n,j)=>n-points[i][j]);mid=points[i].map((n,j)=>n+tangent[j]*f);break;}remaining-=lengths[i];}}
    const labels={};for(const name of ['above','below']){let text=c[name]??'';if(text.length>85){notes.push(`${notes.length+1}. ${text}`);text=`[${notes.length}]`;warnings.push(`${c.id}: long ${name} label moved intact to scheme notes.`);}labels[name]=wrapText(text,110,12);}
    return {...c,points,arc,mid,...labels,labelPositions:{}};
  });
  placeLabels(connections,roots,warnings);
  const xs=roots.flatMap(b=>[b.x,b.x+b.w]),ys=roots.flatMap(b=>[b.y,b.y+b.h]);
  for(const c of connections){xs.push(...c.points.map(p=>p[0]));ys.push(...c.points.map(p=>p[1]));for(const name of ['above','below']){if(!c[name].some(Boolean))continue;const b=c.labelBoxes[name];xs.push(b.x,b.x+b.w);ys.push(b.y,b.y+b.h);}}
  for(let i=0;i<roots.length;i++)for(let j=i+1;j<roots.length;j++){const a=roots[i],b=roots[j];if(a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y)warnings.push(`Items/groups overlap: ${a.id}, ${b.id}.`);}
  const x=Math.min(...xs)-35,y=Math.min(...ys)-35,width=Math.max(...xs)-x+35,height=Math.max(...ys)-y+35;
  const noteLines=notes.flatMap(n=>wrapText(n,Math.max(450,width-30),13));
  return {view:v,items:[...itemBoxes.values()],roots,connections,x,y,width:Math.max(width,noteLines.length?480:0),height:height+(noteLines.length?noteLines.length*19+40:0),drawingHeight:height,noteLines,warnings:[...new Set(warnings)]};
}
