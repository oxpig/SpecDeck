// Decorative, bounded previews. Never used as scientific data or evidence.
import {hash} from './package.mjs';
const shell = content => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 150">'+content+'</svg>';
const rounded = n => Number(n.toFixed(1));
function projection(values,settings,start,end) {
  const transform = settings?.scale === 'log' ? v => v > 0 ? Math.log10(v) : NaN : v => v;
  let lo=Infinity,hi=-Infinity;
  for(const value of values) if(value !== null) {const v=transform(value);if(Number.isFinite(v)){lo=Math.min(lo,v);hi=Math.max(hi,v);}}
  if(settings?.include_zero && settings.scale !== 'log'){lo=Math.min(lo,0);hi=Math.max(hi,0);}
  if(!Number.isFinite(lo))return ()=>NaN;
  if(hi===lo){lo-=.5;hi+=.5;}
  if(settings?.direction==='descending')[start,end]=[end,start];
  return value => value===null?NaN:start+(transform(value)-lo)/(hi-lo)*(end-start);
}
function traceSVG(dataset,view) {
  const {x,y}=dataset.data, px=projection(x,view.x,12,228),py=projection(y,view.y,136,14);
  const bucket=Math.max(1,Math.ceil(x.length/160));
  let commands='',connected=false;
  for(let from=0;from<x.length;from+=bucket){
    const end=Math.min(x.length,from+bucket);let min=from,max=from,gap=false;
    for(let i=from;i<end;i++){if(!Number.isFinite(px(x[i]))||!Number.isFinite(py(y[i])))gap=true;if(y[i]<y[min])min=i;if(y[i]>y[max])max=i;}
    if(gap){connected=false;continue;}
    // Retain extrema, in original sample order, so narrow peaks remain visible.
    const indices=[...new Set([from,min,max,end-1])].sort((a,b)=>a-b);
    for(const i of indices){
      const X=rounded(px(x[i])),Y=rounded(py(y[i]));
      if(view.kind==='sticks')commands+='M'+X+','+rounded(view.y?.scale==='log'?136:Math.max(14,Math.min(136,py(0))))+'V'+Y;
      else {commands+=(connected?'L':'M')+X+','+Y;connected=true;}
    }
  }
  return shell('<path d="'+commands+'" fill="none" stroke="#0f766e" stroke-width="1.2" stroke-linejoin="round"/>');
}
function gridSVG(dataset,view) {
  const {x,y,z}=dataset.data, nx=32,ny=20,cells=new Float64Array(nx*ny);
  for(let j=0;j<y.length;j++)for(let i=0;i<x.length;i++){
    const col=Math.min(nx-1,Math.floor(i*nx/x.length)),row=Math.min(ny-1,Math.floor(j*ny/y.length)),k=row*nx+col;
    if(Math.abs(z[j*x.length+i])>Math.abs(cells[k]))cells[k]=z[j*x.length+i];
  }
  const peak=Math.max(...cells.map(Math.abs));let content='';
  const reverseX=(x[0]>x.at(-1)) !== (view.x?.direction==='descending');
  const reverseY=(y[0]>y.at(-1)) === (view.y?.direction==='descending');
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const value=cells[j*nx+i];if(!value||!peak)continue;
    const X=12+(reverseX?nx-1-i:i)*216/nx,Y=14+(reverseY?ny-1-j:j)*122/ny;
    content+='<rect x="'+rounded(X)+'" y="'+rounded(Y)+'" width="6.8" height="6.2" fill="'+(value<0?'#b45309':'#0f766e')+'" opacity="'+Math.sqrt(Math.abs(value)/peak).toFixed(2)+'"/>';
  }
  return shell(content);
}
export function thumbnailSpec(pkg) {
  const entry=pkg.molecules.entries().next().value;
  if(entry){
    const [id,m]=entry;
    return {key:hash('thumbnail-v1:'+JSON.stringify([id,m.label,m.svg])),create:()=>({kind:'molecule',molecule_id:id,label:m.label,svg:m.svg})};
  }
  const view=pkg.views.find(v=>v.series?.length),dataset=pkg.datasets.get(view?.series[0].dataset_id);
  if(!dataset)return {key:'empty-v1',create:()=>null};
  return {key:hash('thumbnail-v1:'+JSON.stringify([dataset.id,dataset.fingerprint,view.kind,view.label,view.x,view.y])),create:()=>({kind:'spectrum',dataset_id:dataset.id,label:view.label,svg:dataset.kind==='grid'?gridSVG(dataset,view):traceSVG(dataset,view)})};
}
