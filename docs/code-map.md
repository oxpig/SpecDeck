# Runtime code map

The product is in plugins/specdeck-dev. Node's standard library is sufficient for the viewer; scientific Python is provisioned separately; the browser uses native ES modules without a build step.

| File | Responsibility |
| --- | --- |
| scripts/specdeck.mjs | CLI arguments, launch/reuse, inspection and publication |
| src/science-runtime.mjs | Isolated Python provisioning, verified activation, repair and process execution |
| runtime/ | Exact dependency lock, bootstrap hashes and independent scientific checks |
| src/package.mjs | Array-file loading, dataset validation, view validation, anchors and metadata projection |
| src/presentation.mjs | Resolve optional display settings from axis quantities |
| src/server.mjs | Local HTTP routes, serialized writes, atomic persistence and session ownership |
| web/data-loader.mjs | Decode little-endian arrays, cancel superseded selections, cache complete datasets by report revision |
| web/geometry.mjs | Coordinate transforms, trace reduction, contours and selection geometry |
| web/integration.mjs | Optional integration calculator, provided measurements and curve/normalization checks |
| web/app.mjs | Browser state, rendering, inspector and human interaction |
| web/index.html, styles.css, viewer.css | Static shell and SpecDeck visual identity |
| skills/view-spectral-data | Focused intake workflow and conditional contract references |

Package loading orchestrates separate dataset and view checks. Validation checks representational integrity, not scientific interpretations. Axis defaults never reorder samples. Integrals consume full-resolution arrays; their optional calculator does not constrain externally calculated measurements.

The dataset loader owns its cache and request cancellation. A view change cancels prior requests; an old completion returns no result even if the transport ignores cancellation. A new report revision discards the old cache. Only complete, current datasets enter the cache. Browser rendering accepts results only for the current selection generation. A transport NaN is a gap only in a trace y channel; invalid coordinates are rejected.

The server snapshots its frontend assets on startup so an installed-plugin cache update cannot break an existing session. Add new browser modules to that asset list and to the cache-replacement regression test. Restart the server for code updates; publish for data updates.

Human comments retain dataset fingerprints across publication and restart. Original experimental files are provenance inputs, not files the viewer rewrites. Browser-only hover, windows and display gain are transient state. A new report revision clears display windows and gains. X-only point annotations with no signal sample at their nearest coordinate are marked at the plot edge; no zero intensity is invented.

Tests are grouped by package/geometry behaviour, axis conventions, integration, asynchronous dataset loading and server/CLI lifecycle. Run node --test tests/*.test.mjs, then browser-check affected interactions on real data. The refactor regression suite includes stale successes and failures, revision cache invalidation, corrupt transport values, valid hidden filenames, and symlink containment.
