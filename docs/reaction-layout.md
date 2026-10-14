# Reaction layout backend

`plugins/specdeck-dev/web/scheme-model.mjs` is the stable facade used by package
validation, the interactive viewer and static SVG export. The modules live under
`web` because the same pure JavaScript implementation runs in Node and the browser.

The layout pipeline is:

1. `scheme-contract.mjs`: validate authored references and normalize legacy steps.
2. `scheme-model.mjs` / `scheme-measure.mjs`: prepare drawing dimensions, wrapped
   captions and stereo qualification notes from molecules and assets.
3. `scheme-layout.mjs`: select a deterministic layout candidate from measured data.
4. `scheme-placement.mjs`: place groups and items, then relax obstructed placements.
5. `scheme-routing.mjs` / `scheme-geometry.mjs`: construct paths and coordinate detours.
6. `scheme-labels.mjs` / `scheme-diagnostics.mjs`: place labels, report collisions and
   score candidates using internal codes rather than warning text.
7. `scheme-svg.mjs` and `scheme-view.mjs`: consume the same positioned result for
   static export and interactive presentation.

The replacement boundary is `layoutReactionScene(scene, viewport)`. Its input is
the normalized `view`, measured `items` and prepared `notes`; it needs no molecular
graphs, SVG content, report library, filesystem, DOM or MCP connection. Inputs must
already pass scheme validation. Units are logical diagram units, not pixels tied
to a particular display. Authored positions, anchors and waypoints are constraints.

Its output retains `view`, `items`, `roots` and `connections`, with drawing boxes,
paths, arc metadata, label positions, bounds, note lines and warning strings as
consumed by the two renderers. Each candidate owns its mutable geometry; authored
records are read-only. A replacement implements this output at the facade without
changing MCP tools, package validation or molecule rendering. It need not reproduce
internal scoring or routing strategies.

Refinement remains bounded and heuristic. It preserves the baseline if alternatives
score worse and reports unresolved collisions; it does not guarantee a crossing-free
embedding for arbitrary networks. SVG export and the browser must continue to use the
same geometry. No new dependencies or agent instructions are needed.

Verification: `tests/scheme-engine.test.mjs` checks the dependency boundary, immutable
serializable inputs and diagnostic-code scoring. Scheme and geometry tests cover
authored constraints, routing, captions, arcs and export. Lifecycle tests check that
every browser dependency is served within the token-scoped asset root.
