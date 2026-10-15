import test from 'node:test';
import assert from 'node:assert/strict';
import {compactMoleculeScale} from '../plugins/specdeck-dev/web/molecules.mjs';
const vb = {x:0,y:0,width:360,height:220};

test('small and roomy drawings enlarge by at most ten percent', () => {
  for (const bounds of [{x:150,y:90,width:60,height:40},{x:40,y:30,width:280,height:160}]) {
    assert.equal(compactMoleculeScale(bounds,vb,220,170),1.1);
  }
});
test('wide and tall drawings stop at the eight-pixel border', () => {
  for (const [bounds,width,height] of [
    [{x:22,y:50,width:316,height:120},220,170],
    [{x:90,y:15,width:180,height:190},360,220],
  ]) {
    const scale=compactMoleculeScale(bounds,vb,width,height);
    assert.ok(scale>=1 && scale<1.1);
    const fit=Math.min(width/360,height/220);
    const rx=Math.max(Math.abs(bounds.x-180),Math.abs(bounds.x+bounds.width-180))+2;
    const ry=Math.max(Math.abs(bounds.y-110),Math.abs(bounds.y+bounds.height-110))+2;
    assert.ok(width/2-fit*scale*rx>=8-1e-9);
    assert.ok(height/2-fit*scale*ry>=8-1e-9);
  }
});
test('already full, hidden or zero-sized drawings keep their original scale', () => {
  assert.equal(compactMoleculeScale({x:0,y:0,width:360,height:220},vb,220,135),1);
  assert.equal(compactMoleculeScale({x:40,y:30,width:280,height:160},vb,0,0),1);
});
test('off-centre labels constrain enlargement and repeated fitting does not accumulate zoom', () => {
  const bounds={x:140,y:70,width:198,height:80};
  const a=compactMoleculeScale(bounds,vb,220,170);
  assert.ok(a<1.1);
  assert.equal(compactMoleculeScale(bounds,vb,220,170),a);
  assert.equal(compactMoleculeScale({x:bounds.x+10,y:bounds.y+20,width:bounds.width,height:bounds.height},{...vb,x:10,y:20},220,170),a);
});
