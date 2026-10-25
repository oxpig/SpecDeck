import test from 'node:test';
import assert from 'node:assert/strict';
import {TRACE_PALETTES, LINE_PATTERNS, traceStyle, contourStyle, heatmapScale} from '../plugins/specdeck/web/plot-style.mjs';
import {loadDocument, materializedDocument} from '../plugins/specdeck/src/package.mjs';
const axes={x:{label:'x',unit:null},y:{label:'y',unit:null},z:{label:'z',unit:'a.u.'}};
const trace={id:'a',kind:'trace',source_ids:[],axes,data:{x:[0,1,2],y:[0,2,-1]}};
const grid={id:'g',kind:'grid',source_ids:[],axes,data:{x:[0,1],y:[0,1],z:[-2,0,1,2]}};
const view={id:'v',title:'View',kind:'line',series:[{dataset_id:'a'}]};
function doc(v=view){return {format:"specdeck-report", "schema_version": "2.0.0",id:'styles',title:'Styles',datasets:[trace,grid],views:[v]};}
const near=(actual,expected)=>actual.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<1e-8));
test('palette and explicit overrides are deterministic; patterns distinguish monochrome traces',()=>{
 const v={...view,series:Array.from({length:8},()=>({dataset_id:'a'}))};
 assert.deepEqual(traceStyle(v,0),{color:'#171717',dash:[],width:0.85});
 assert.equal(traceStyle(v,1).color,'#0f766e');
 assert.equal(new Set(TRACE_PALETTES.specdeck).size,7);
 assert.equal(traceStyle(v,6).color,'#667638');
 assert.equal(traceStyle(v,7).color,'#171717');
 assert.deepEqual(Object.keys(TRACE_PALETTES),['specdeck','monochrome','plasma']);
 for(const kind of ['line','sticks']) for(const palette of [undefined,...Object.keys(TRACE_PALETTES)]) for(let i=0;i<v.series.length;i++) {
  const style=traceStyle({...v,kind,palette},i);
  const colors=TRACE_PALETTES[palette??'specdeck'];
  assert.equal(style.color,colors[i%colors.length]);
  assert.equal(style.width,0.85);
  if(palette!=='monochrome') assert.deepEqual(style.dash,[]);
 }
 assert.deepEqual(new Set(Array.from({length:6},(_,i)=>JSON.stringify(traceStyle({...v,palette:'monochrome'},i).dash))).size,6);
 v.series[1].style={color:'#123456',line_style:'dash-dot',line_width:2};
 for(const palette of [undefined,...Object.keys(TRACE_PALETTES)]) {
  assert.deepEqual(traceStyle({...v,palette},1),{color:'#123456',dash:LINE_PATTERNS['dash-dot'],width:2});
 }
 v.series[1].style={line_style:'solid'};
 assert.deepEqual(traceStyle({...v,palette:'monochrome'},1),{color:'#171717',dash:[],width:0.85});
});
test('default contour signs, linewidth and dashes match the existing renderer exactly',()=>{
 assert.deepEqual(contourStyle({},1),{color:'#171717',dash:[],width:0.8});
 assert.deepEqual(contourStyle({},-1),{color:'#be123c',dash:[],width:0.8});
 assert.deepEqual(contourStyle({contour_style:{negative:{color:'#654321',line_style:'dotted'}}},-1),{color:'#654321',dash:[1,3],width:0.8});
});
test('signed default preserves previous square-root RGB mapping; legend domain follows gain',()=>{
 for(const gain of [0.2,1,4]){
  const scale=heatmapScale({},[-2,4],gain);
  assert.deepEqual(scale.domain,[-4/gain,4/gain]);
  for(const value of [-8,-2,0,1,4,8]){
   const t=Math.sqrt(Math.min(1,Math.abs(value)/4*gain));
   near(scale.color(value),(value<0?[190,18,60]:[15,118,110]).map(c=>255+(c-255)*t));
  }
 }
});
test('sequential, diverging and custom scales retain endpoints, zero and finite all-zero rendering',()=>{
 near(heatmapScale({},[0,4]).color(0),[243,250,248]);
 near(heatmapScale({},[0,4]).color(4),[3,63,59]);
 near(heatmapScale({color_scale:'purple-green'},[-2,2]).color(0),[255,255,255]);
 for(const color_scale of ['teal','rose-teal','purple-green','plasma',['#000000','#ffffff']]){
  const scale=heatmapScale({color_scale},[0,0]);assert.deepEqual(scale.domain,[0,0]);assert.ok(scale.color(0).every(Number.isFinite));
 }
 const custom=heatmapScale({color_scale:['#000000','#ffffff']},[0,4]);
 near(custom.color(0),[0,0,0]);near(custom.color(4),[255,255,255]);
 near(heatmapScale({color_scale:'plasma'},[-1,1]).color(-1),[13,8,135]);
 near(heatmapScale({color_scale:'plasma'},[-1,1]).color(1),[240,249,33]);
});
test('styles survive package loading without changing data, fingerprints or authored fields',async()=>{
 const plain=await loadDocument(doc());
 const styled={...view,palette:'specdeck',series:[{dataset_id:'a',style:{color:'#123456',line_style:'dotted',line_width:1.5}}]};
 const pkg=await loadDocument(doc(styled));
 assert.deepEqual(materializedDocument(pkg).views[0],styled);
 assert.equal(pkg.datasets.get('a').fingerprint,plain.datasets.get('a').fingerprint);
 assert.deepEqual(pkg.datasets.get('a').data,plain.datasets.get('a').data);
 for(const v of [{...view,kind:'heatmap',series:[{dataset_id:'g'}],color_scale:['#123456','#abcdef']},{...view,kind:'contour',series:[{dataset_id:'g'}],contour_style:{negative:{line_style:'dash-dot'}}}]) await loadDocument(doc(v));
});
test('package validation rejects invalid styles and inappropriate plot types',async()=>{
 await assert.rejects(loadDocument(doc({...view,palette:'tol'})),/palette/);
 for(const fields of [{palette:'rainbow'},{palette:['specdeck']},{color_scale:'teal'},{contour_style:{}},...['red','#fff','url(x)',null].map(color=>({series:[{dataset_id:'a',style:{color}}]})),...[0,-1,11,Infinity].map(line_width=>({series:[{dataset_id:'a',style:{line_width}}]})),{series:[{dataset_id:'a',style:{line_style:['solid']}}]},{series:[{dataset_id:'a',style:{colour:'#123456'}}]}]) await assert.rejects(loadDocument(doc({...view,...fields})));
 for(const color_scale of [[],['#000000'],['red','#ffffff'],'unknown',null]) await assert.rejects(loadDocument(doc({...view,kind:'heatmap',series:[{dataset_id:'g'}],color_scale})));
 await assert.rejects(loadDocument(doc({...view,kind:'contour',series:[{dataset_id:'g',style:{color:'#123456'}}]})),/requires a line/);
});
