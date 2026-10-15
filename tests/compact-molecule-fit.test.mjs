import test from 'node:test';
import assert from 'node:assert/strict';
import {compactMoleculeViewBox} from '../plugins/specdeck-dev/web/molecules.mjs';
const small={x:150,y:90,width:60,height:40};

test('small molecules respect the bond-size cap even in a large panel', () => {
  const vb=compactMoleculeViewBox(small,800,600,30);
  assert.ok(Math.abs(800/vb.width*30-27)<1e-9);
});
test('wide, tall and off-centre artwork fits with an eight-pixel border', () => {
  for (const bounds of [{x:-20,y:50,width:600,height:120},{x:90,y:-80,width:180,height:600},{x:140,y:70,width:198,height:80}]) {
    const w=220,h=145,vb=compactMoleculeViewBox(bounds,w,h,30),s=w/vb.width;
    assert.ok(Math.abs(s-h/vb.height)<1e-9);
    assert.ok((bounds.x-2-vb.x)*s>=8-1e-9);
    assert.ok((vb.x+vb.width-bounds.x-bounds.width-2)*s>=8-1e-9);
    assert.ok((bounds.y-2-vb.y)*s>=8-1e-9);
    assert.ok((vb.y+vb.height-bounds.y-bounds.height-2)*s>=8-1e-9);
  }
});
test('fitting depends on artwork, not source canvas size or accumulated zoom', () => {
  const a=compactMoleculeViewBox(small,220,145);
  assert.deepEqual(compactMoleculeViewBox(small,220,145),a);
  const b=compactMoleculeViewBox({...small,x:small.x+100,y:small.y-50},220,145);
  assert.deepEqual(b,{...a,x:a.x+100,y:a.y-50});
});
test('resizing fits a crowded drawing smaller while preserving its proportions', () => {
  const bounds={x:0,y:0,width:300,height:180};
  const a=compactMoleculeViewBox(bounds,220,150),b=compactMoleculeViewBox(bounds,160,100);
  assert.ok(160/b.width<220/a.width);
  assert.ok(Math.abs(160/b.width-100/b.height)<1e-9);
});
test('hidden or unusably small viewports do not overwrite the last fit', () => {
  assert.equal(compactMoleculeViewBox(small,0,0),null);
  assert.equal(compactMoleculeViewBox(small,16,120),null);
  assert.equal(compactMoleculeViewBox({x:0,y:0,width:0,height:0},220,150),null);
});
