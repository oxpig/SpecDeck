import test from "node:test";
import assert from "node:assert/strict";
import {
  collectionLayout,
  fittedCamera,
} from "../plugins/specdeck-dev/web/molecule-stage.mjs";
test("molecule collections fit within both narrow and wide fixed stages", () => {
  for (const count of [1, 2, 4, 7, 25])
    for (const [width, height] of [
      [320, 480],
      [1200, 500],
      [250, 160],
    ]) {
      const layout = collectionLayout(count, width - 60, height - 60);
      const camera = fittedCamera(width, height, layout.width, layout.height);
      assert.ok(layout.columns >= 1 && layout.columns <= count);
      assert.ok(camera.x >= 0 && camera.y >= 0);
      assert.ok(camera.x + layout.width * camera.scale <= width + 1e-8);
      assert.ok(camera.y + layout.height * camera.scale <= height + 1e-8);
    }
});
test("multistep and many-component schemes fit without discarding rows or structures", () => {
  for (const [w, h] of [
    [1800, 270],
    [760, 2700],
  ]) {
    const camera = fittedCamera(450, 500, w, h);
    assert.ok(camera.scale > 0);
    assert.ok(camera.x >= 0 && camera.y >= 0);
    assert.ok(
      camera.x + w * camera.scale <= 450 && camera.y + h * camera.scale <= 500,
    );
  }
});

test('scheme camera caps enlargement while still fitting every scene edge',()=>{
 for(const [w,h] of [[500,260],[1400,1100]]){
  const c=fittedCamera(900,650,w,h,1.4);
  assert.ok(c.scale<=1.4);assert.ok(c.x>=0&&c.y>=0);
  assert.ok(c.x+w*c.scale<=900&&c.y+h*c.scale<=650);
 }
});

test('wrapped captions contribute to collection bounds without changing drawing width', () => {
  for (const rowHeight of [250, 290, 400]) {
    const layout = collectionLayout(7, 500, 700, rowHeight);
    const rows = Math.ceil(7 / layout.columns);
    assert.equal(layout.height, rows * rowHeight + (rows - 1) * 16);
    assert.equal(layout.width, layout.columns * 360 + (layout.columns - 1) * 16);
    const camera = fittedCamera(560, 760, layout.width, layout.height);
    assert.ok(camera.y + layout.height * camera.scale <= 760);
  }
});
