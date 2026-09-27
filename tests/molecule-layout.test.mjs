import test from "node:test";
import assert from "node:assert/strict";
import {
  collectionLayout,
  schemeLayout,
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

test("reaction participants stack only when that improves the fitted scale", () => {
  const steps = [{ from: ["a", "b"], to: ["c", "d"] }];
  assert.equal(schemeLayout(steps, 420, 500).stacked, true);
  assert.equal(schemeLayout(steps, 1200, 350).stacked, false);
});
