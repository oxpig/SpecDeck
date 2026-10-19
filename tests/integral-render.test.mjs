import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {measureIntegrals, displayedIntegral, createIntegralHitTest} from '../plugins/specdeck-dev/web/integration.mjs';
import {annotationSelectionShape, annotationAppearance, hitAnnotation} from '../plugins/specdeck-dev/web/geometry.mjs';

const source = await fs.readFile(new URL('../plugins/specdeck-dev/web/app.mjs', import.meta.url), 'utf8');
const curves = source.slice(source.indexOf('const integralScaleKey'), source.indexOf('let spectrumFrameKey'));
const overlayStart = source.indexOf('  state.integralHits = [];', source.indexOf('function drawNow('));
const overlays = source.slice(overlayStart, source.indexOf('  for (const item of contextRegions())', overlayStart));

function harness() {
  const dataset = {id:'trace',kind:'trace',axes:{x:{unit:'s'},y:{unit:'A'}},bounds:{y:[0,2]},data:{x:[0,1,2],y:[0,2,0]}};
  const rows = ['computed','provided','scalar'].map((id,i)=>({id,title:id,text:'Authored result',classification:'analyte',
    anchor:{kind:'region',dataset_id:'trace',coordinates:{x:[0,2]}},
    integral:i===0?{baseline:{kind:'none'}}:{mode:'provided',area:2,area_unit:'A s',method:'External',
      ...(i===1?{curve:{x:[0,1,2],cumulative:[0,0,2]}}:{})}}));
  const state = {visible:true,selected:null,loaded:[dataset],integrals:measureIntegrals(rows,new Map([[dataset.id,dataset]])),integralHits:[]};
  const drawn = {diamonds:[],regions:[],curves:[]};
  const r = {left:0,top:0,width:100,height:100};
  const h = {state,drawn,r,displayedIntegral,createIntegralHitTest,annotationSelectionShape,annotationAppearance,hitAnnotation,
    integralLayout:null,integralSelection:null,rect:()=>r,cfg:()=>({direction:'ascending'}),
    displayedRecords:()=>rows.filter(row=>!h.visibleIds || h.visibleIds.includes(row.id) || row.id===state.selected),
    project:(v,a)=>a==='x'?v*50:100-v*20,projectFor:()=>h.project,
    displays:new Map(),hasDisplayTransform:()=>false,molecules:{evidenceTargets:[]},
    matchesTargets:row=>h.molecules.evidenceTargets.includes(row.id),chatSelection:{hasRecord:id=>h.collected===id},
    viewAnchor:a=>a,isImage:()=>false,
    markerFor:a=>({x:a.coordinates.x[0]*50+50,y:40}),
    overlay:(anchor,color,selected)=>drawn.diamonds.push({anchor,selected}),
    drawAnnotationSelection:(ctx,shape)=>drawn.regions.push(shape),
    ctx:{stroke(path){drawn.curves.push({path,width:this.lineWidth,alpha:this.globalAlpha});}},
    Path2D:class {points=[];moveTo(x,y){this.points.push([x,y]);}lineTo(x,y){this.points.push([x,y]);}},
  };
  runInNewContext(curves+'\nfunction render(){'+overlays+'}',h);
  return Object.assign(h,{rows});
}

test('computed and supplied curves supplement the same observation diamonds; scalar results retain diamonds',()=>{
  const h=harness();h.render();
  assert.equal(h.drawn.diamonds.length,3);
  assert.equal(h.drawn.curves.length,2);
  assert.deepEqual(Array.from(h.state.integralHits,item=>item.row.id),['computed','provided']);
  for(const item of h.state.integralHits) {
    const [x,y]=item.path.points[1];
    assert.strictEqual(h.hitRecord({x,y}),item.row);
  }
  assert.strictEqual(h.hitRecord({x:50,y:40}),h.rows[0]);
  assert.strictEqual(h.hitRecord({x:50,y:40},'provided'),h.rows[2]);
});

for(const mode of ['selected','collected','molecular'])test(`${mode} integral observation retains its region and emphasized curve`,()=>{
  const h=harness();
  if(mode==='selected')h.state.selected='computed';
  if(mode==='collected')h.chatSelection.hasRecord=id=>id==='computed';
  if(mode==='molecular')h.molecules.evidenceTargets=['computed'];
  h.render();
  assert.equal(h.drawn.regions.length,1);
  assert.equal(h.drawn.regions[0].left,0);assert.equal(h.drawn.regions[0].width,100);
  assert.equal(h.drawn.diamonds[0].selected,true);
  assert.equal(h.drawn.curves[0].width,1.8);
});

test('hiding observations removes integral curves, diamonds and region selection together',()=>{
  const h=harness();h.state.selected='computed';h.render();
  h.drawn.curves.length=0;h.drawn.diamonds.length=0;h.drawn.regions.length=0;
  h.state.visible=false;h.render();
  assert.equal(h.state.integralHits.length,0);
  assert.equal(h.drawn.curves.length+h.drawn.diamonds.length+h.drawn.regions.length,0);
});

test('evidence selection temporarily reveals a hidden integral and clearing it removes the curve',()=>{
  const h=harness();h.visibleIds=['scalar'];h.render();
  assert.equal(h.state.integralHits.length,0);
  h.state.selected='provided';h.render();
  assert.deepEqual(Array.from(h.state.integralHits,item=>item.row.id),['provided']);
  const [x,y]=h.state.integralHits[0].path.points[1];
  assert.strictEqual(h.hitRecord({x,y}),h.rows[1]);
  h.state.selected=null;h.render();
  assert.equal(h.state.integralHits.length,0);
  assert.equal(h.hitRecord({x,y}),null);
});
