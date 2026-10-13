# Runtime code map

The product is in plugins/specdeck-dev. The official MCP SDK is bundled for agent transport; the viewer uses Node standard libraries; scientific Python is provisioned separately; the reusable renderer uses ES modules and the MCP App build bundles them into a self-contained HTML resource.

| File | Responsibility |
| --- | --- |
| src/report-library.mjs | Persistent report IDs, short cross-process transactions, bounded array resources and private drafts |
| src/report-state.mjs | Shared persistence, comment integrity and report publication validation |
| src/native-ui.mjs | MCP App resource, OpenAI entrypoints and human-interface tools |
| web/native-entry.mjs, native-transport.mjs | Host bridge, report library, selection context and draft recovery |
| web/transport.mjs | Host-independent renderer transport boundary |
| src/mcp-launch.mjs | Snapshot the running implementation before loading the MCP server; survive cache removal |
| src/preparation.mjs, readers/ | Explicit dataset decoding, per-source outcomes, common document assembly |
| src/mcp.mjs, mcp-server.mjs | Focused MCP tools/resources and generated SDK bundle |
| src/viewer-client.mjs, viewer-process.mjs | Local transport client and detached viewer lifecycle |
| src/report-operations.mjs | Targeted edits and model-facing metadata |
| scripts/science.mjs | External scientific Python and runtime management |
| src/ready-runtime.mjs | Offline runtime admission for MCP workers; actionable external setup command |
| src/science-runtime.mjs | Isolated Python provisioning, verified activation, repair and process execution |
| runtime/ | Exact dependency lock, bootstrap hashes and independent scientific checks |
| src/package.mjs | Array-file loading, dataset validation, view validation, anchors and metadata projection |
| src/molecules.mjs, molecule_model.py, draw_molecules.py | Persistent explicit graph, stereo/geometry validation and derived RDKit drawings |
| src/evidence.mjs | Resonance references, exact/collective/ambiguous assignments and viewer evidence projection |
| scripts/molecule_io.py | Exported graph → external RDKit computation → ID-keyed coordinates |
| web/conformer.mjs | Rotatable single-conformer display and individual hydrogen selection |
| web/molecules.mjs, molecules.css | Compact selector, collections, reaction rows and atom/evidence selection |
| web/molecule-stage.mjs | Molecular camera and pointer handling; exposes fit/zoom to the shared toolbar |
| web/paged-panel.mjs | Fixed-height details, with CSS text fragmentation and page controls instead of scrolling |
| src/presentation.mjs | Resolve optional display settings from axis quantities |
| src/paths.mjs | Shared platform application-data defaults; component overrides remain independent |
| src/session-lock.mjs | Guarded session ownership and stale-owner recovery |
| src/server.mjs | Local HTTP routes, serialized writes, atomic persistence and session ownership |
| web/data-loader.mjs | Decode little-endian arrays, cancel superseded selections, cache complete datasets by report revision |
| web/geometry.mjs | Coordinate transforms, trace reduction, contours and selection geometry |
| web/integration.mjs | Optional integration calculator, provided measurements and curve/normalization checks |
| web/app.mjs | Browser state, rendering, inspector and human interaction |
| web/view-group-model.mjs | Pure group-path contract, navigation tree and evidence view lookup shared by MCP and viewer |
| web/view-groups.mjs | Breadcrumb dropdowns, cascading panels and pointer/keyboard focus |
| web/index.html, styles.css, viewer.css | Static shell and SpecDeck visual identity |
| skills/view-spectral-data | Focused intake workflow and conditional contract references |

Package loading orchestrates separate dataset and view checks. Validation checks representational integrity, not scientific interpretations. Axis defaults never reorder samples. Integrals consume full-resolution arrays; their optional calculator does not constrain externally calculated measurements.

The dataset loader owns its cache and request cancellation. A view change cancels prior requests; an old completion returns no result even if the transport ignores cancellation. A new report revision discards the old cache. Only complete, current datasets enter the cache. Browser rendering accepts results only for the current selection generation. A transport NaN is a gap only in a trace y channel; invalid coordinates are rejected.

The server snapshots its frontend assets on startup so an installed-plugin cache update cannot break an existing session. Add new browser modules to that asset list and to the cache-replacement regression test. Restart the server for code updates; publish for data updates.

Human comments retain dataset or molecule fingerprints across publication and restart. Molecular anchors name a molecule and optionally atom IDs; spectral anchors retain their original coordinate contract. Both use the same comment persistence and editing routes. Original experimental files are provenance inputs, not files the viewer rewrites. Browser-only hover, windows and display gain are transient state. A new report revision clears display windows and gains. X-only point annotations with no signal sample at their nearest coordinate are marked at the plot edge; no zero intensity is invented.

Tests are grouped by package/geometry behaviour, axis conventions, integration, asynchronous dataset loading and server/MCP lifecycle. Run `npm test` with the prepared scientific runtime, then browser-check affected interactions on real data. The refactor regression suite includes stale successes and failures, revision cache invalidation, corrupt transport values, valid hidden filenames, and symlink containment.

Molecule records are keyed by ID and reused by collection/scheme views. SMILES/CXSMILES creates an explicit graph once, including stable IDs for individual hydrogens. Graph order and tetrahedral parity persist together; RDKit generates 2D hit coordinates and SVG from that graph. One optional geometry supplies ID-keyed coordinates in angstroms. The first geometry records CH2 hydrogen correspondence; later geometries must retain it and the declared stereo. It does not establish an experimental stereospecific assignment. Ordinary 2D drawings project hidden protons onto their parent atom; 3D selects them individually. Optional generic targets and resonance-bound observations share evidence navigation. Resonances support exact, collective and ambiguous assignments, with explicit paired alternatives when two protons are not individually resolved. No equivalence, assignment or conformer is inferred. Live publication rejects graph identity changes under an existing molecule ID. See the skill references [molecules](../plugins/specdeck-dev/skills/view-spectral-data/references/molecules.md) and [evidence](../plugins/specdeck-dev/skills/view-spectral-data/references/evidence.md) for the agent contract. Run `node --test tests/molecules.integration.mjs` with the prepared scientific runtime and local socket permission to test depiction and publication.

All tabs share the toolbar in `index.html` and the `.canvas-wrap` positioning context. `app.mjs` routes its actions to either the spectral renderer or molecular stage; renderers do not create their own buttons. The eye controls authored annotations and human comment markers. The pencil selects a spectral coordinate or a molecular target, with one shared comment editor and edit/delete controls.

Native MCP operations use the report library; the standalone reference server uses the same publication validation in report-state.mjs. Upserts preserve unrelated records; final validation protects atom/coordinate references and human comments. Mutations require the inspected revision. MCP fragment files and inline updates share schema validation before this path. Mutations return bounded acknowledgements; `inspect_report` selects and paginates metadata sections, with an optional revision guard for consistent reads. The browser keeps its complete `/api/session` rendering feed. Accepted reports freeze array files into a self-contained snapshot, including initial open. Native MCP disconnection leaves durable reports on disk. The old standalone reference transport retains its independent lifecycle.

Portable plugin.json discovers mcp.json and skills/. Build the committed SDK bundle with npm run build:mcp; dependencies and third-party notices are pinned. No scientific execution tools are exposed through MCP.

MCP initialization advertises the solid diamond through `serverInfo.icons` as an embedded PNG from `assets/specdeck-icon.png` (128 × 128, rendered from the adjacent SVG). Plugin manifests use the same PNG for `composerIcon` and `logo`. Keep both assets visually identical when updating the brand; no hosted icon URL or per-tool override is needed.

Native preparation uses the shared array/view contract and writes unique float64 array files. A small Python reader registry dispatches Bruker pdata and SpectralWorks SWX/SWRX. Each selected input can produce multiple datasets and editable views; file decoding, common array packaging and viewer publication remain separate. Inputs are exact processed directories or files, never archives or experiment trees. Compact results link to detailed diagnostics. Unsupported and failed sources have explicit outcomes; only validated successes enter the prepared document. Neither this layer nor its tool manages viewer state. Agent-authored processing remains external.

MCP startup snapshots packaged src, web, runtime, assets, skills and scripts into a content-addressed application-data directory before importing the server. It never deletes previous snapshots while they may be in use. The copied interpreter definition and reader/renderer files therefore survive installed-cache removal. Child startup errors are returned through IPC. A regression test deletes the original plugin after initialization, then prepares data and launches a new viewer.

Session acquisition uses a short exclusive guard around reading, reclaiming and creating the owner lock. A dead owner can be recovered automatically; an interrupted recovery guard is reported with its path and requires checking that no opener is active before removal. Concurrent openers wait for the winning viewer to finish startup. New POSIX session directories use mode 0700 and persisted JSON/locks use mode 0600.

`npm run check:package` verifies the shipped MCP bundle and third-party notices against source without writing. `scripts/test.mjs` supplies explicit test paths across shells. The manual-only GitHub verification workflow exercises the configured platform matrix with runtime provisioning followed by offline tests.

## Standalone browser reference: ownership and cleanup

`src/viewer-lifecycle.mjs` owns the browser-presence streams, operation accounting and automatic shutdown. `web/viewer-session.mjs` connects each page using native EventSource and closes its stream on pagehide; ordinary hidden tabs retain it. No MCP Apps bridge or host-specific hooks are required. Browser crashes close the local TCP connection; TCP keepalive, periodic stream writes and bounded buffering cover broken/blocked connections. The server never infers abandonment from mouse inactivity or paused update polling.

Defaults: 90 seconds after the last disconnect or completed request; ten minutes without requests if no page ever connected; heartbeat every 15 seconds. A timer gap consistent with sleep/event-loop suspension or a backward clock step starts a fresh 90-second recovery window. These are backend defaults, not schema fields or agent instructions. `lifecycleOptions` is an internal injection point for deterministic/accelerated tests, not an MCP option. Explicit close and termination signals drain accepted operations before closing HTTP; finished streams also release keep-alive sockets.

`src/comment-drafts.mjs` saves unsent human comments in private `drafts.json`, independently of accepted `comments.json` and report revisions. A connected page claims one draft; a different page cannot take that draft while its owner remains connected. Abandoned drafts recover on reopen even after the URL changes. Sequenced autosaves ignore late requests/beacons, and recovery drops an anchor if its source fingerprint changed, retaining the text. The browser displays saving/saved/failure status. Only acknowledged saves are durable; a process or machine crash can still lose text not yet delivered. Drafts are never included in MCP inspection or evidence.

This is connection ownership, not host-tab introspection: a host that retains a live hidden page retains its viewer. A host that discards/suspends the page and closes its connection may require reopening after grace. MCP Apps presentation and Claude-specific live verification remain separate work.

Saved spectral annotations and comments use solid diamond markers for both points and regions. Selecting a diamond or linked atom highlights the full vertical region on traces and the local region or point halo on grids. Empty plot clicks clear annotation and atom selections. Unselected regions remain diamond-only; only the diamond is a hit target. Region bounds remain available in the inspector and focus navigation. Default trace diamonds sit beside the strongest signed signal within their range; explicit y anchors use their coordinate centre. Optional annotation marker placement selects above, below, at, or auto without changing evidence coordinates. Diamond radii (5.5/7 px), opaque cores and trace gap (19 px) match the installed SpecDeck1 viewer. Red warning diamonds contain its inset white diagonal slash. Integral overlays show the cumulative curve and value label, without boundary brackets or region shading. A temporary dashed selection rectangle remains while dragging to choose new coordinates.

Interaction work is shared by representation, independent of experiment/vendor. Plot transforms snapshot viewport geometry without per-sample DOM reads. The active spectrum bitmap is reused for overlay changes and invalidated by revision, view, bounds, contour gain or canvas size. Marker positions, exact pencil search indexes and integral paths/segment indexes live only for that viewport. Original arrays are unchanged; these indexes accelerate interaction without altering scientific data. Regression tests compare indexed results with exhaustive selection on descending, signed, logarithmic and returning traces. First loading, zooming and contour extraction still scale with data size.

Display settings retain the SpecDeck1 sliders icon and switch styling. Annotation classification controls marker colour and internal marks: unclassified/omitted is grey with a white dot, analyte is solid teal, and non-analyte is red #dc2626 with a white slash. Classification is explicit and revisable, independent of molecular assignments. Display settings filter non-analyte observations, control linked-atom highlighting, and optionally label integral curves above their visible extent (off by default). Labels that cannot fit without overlap stay in the inspector. The optional Debug tab shows report metadata, not chemistry-checker claims or numerical arrays.

Spectrum, molecule and Debug tabs use the same tab-label renderer. Debug presents a compact dataset/axis summary, keeps JSON behind a disclosure, and hides the unrelated spectrum inspector. Its text uses the existing inspector typography tokens.

All tab activations share one cancellable transition, including Debug. Selection clearing resets both the spectrum and linked atom targets; interaction preferences are synchronized from one place. Browser-session tests cover idempotent startup, pending writes, failed-save retry, pagehide/reconnect and stale draft recovery. Closing a viewer stops browser report polling.

## Native MCP App

See [native architecture](native-mcp-app.md) for the active host integration. MCP tools use report_id, not viewer_url. The native panel never starts the standalone server. Browser-reference modules remain for standalone regression tests and visual comparison; they are not an agent-facing fallback or a second CLI.
