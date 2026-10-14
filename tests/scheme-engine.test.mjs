import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import {
  prepareSchemeScene,
  layoutScheme,
} from "../plugins/specdeck-dev/web/scheme-model.mjs";
import { layoutReactionScene } from "../plugins/specdeck-dev/web/scheme-layout.mjs";
import {
  layoutQuality,
  hasRouteCrossings,
} from "../plugins/specdeck-dev/web/scheme-diagnostics.mjs";
import { reactionSchemes } from "./fixtures/reaction-schemes.mjs";

function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

test("prepared scenes can be serialized and laid out repeatedly with no molecular runtime or input mutation", () => {
  for (const fixture of reactionSchemes) {
    const input = freeze(structuredClone(fixture));
    const scene = freeze(
      JSON.parse(
        JSON.stringify(prepareSchemeScene(input.view, input.molecules)),
      ),
    );
    const first = layoutReactionScene(scene);
    assert.deepEqual(
      JSON.parse(JSON.stringify(first)),
      JSON.parse(JSON.stringify(layoutScheme(input.view, input.molecules))),
    );
    layoutReactionScene(scene, { width: 500, height: 800 });
    assert.deepEqual(
      layoutReactionScene(scene),
      first,
      "another viewport must not pollute the candidate state",
    );
  }
});

test("candidate selection uses diagnostic codes, not user-facing warning prose", () => {
  const layout = { connections: [], width: 100, height: 100 };
  const a = {
    layout,
    diagnostics: [{ code: "route_crossing", message: "Original warning" }],
  };
  const b = {
    layout,
    diagnostics: [{ code: "route_crossing", message: "Reworded diagnostic" }],
  };
  assert.equal(layoutQuality(a), layoutQuality(b));
  assert.ok(hasRouteCrossings(b.diagnostics));
  assert.equal(
    hasRouteCrossings([
      {
        code: "long_label",
        message: "Routes cross or overlap: misleading prose",
      },
    ]),
    false,
  );
  assert.ok(layoutQuality(a) > layoutQuality({ layout, diagnostics: [] }));
});

test("engine bundles for a browser using only scheme modules and no plugin infrastructure", async () => {
  const { metafile } = await build({
    entryPoints: ["plugins/specdeck-dev/web/scheme-layout.mjs"],
    bundle: true,
    write: false,
    platform: "browser",
    metafile: true,
    logLevel: "silent",
  });
  for (const name of Object.keys(metafile.inputs))
    assert.match(name, /^plugins\/specdeck-dev\/web\/scheme-[\w-]+\.mjs$/);
});
