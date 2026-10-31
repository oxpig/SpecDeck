# Runtime code map

The product is in plugins/specdeck. The official MCP SDK is bundled for agent transport; the viewer uses Node standard libraries; scientific Python is provisioned separately; the reusable renderer uses ES modules and the MCP App build bundles them into a self-contained HTML resource.

## Building and checking changes

Run these commands from the repository root. Installed users should follow the
[installation guide](installation.md), rather than this development workflow.

```sh
npm ci
npm run build:mcp
sh plugins/specdeck/scripts/science runtime setup
npm test
node --check plugins/specdeck/web/app.mjs
```

Use the managed scientific launcher for Python work:

```sh
sh plugins/specdeck/scripts/science python prepare.py
sh plugins/specdeck/scripts/science runtime doctor
```

On Windows PowerShell, replace `sh plugins/specdeck/scripts/science` with
`& "plugins/specdeck/scripts/science.cmd"`.

Edit plugin identity, version and presentation in `plugins/specdeck/plugin.json`.
The build derives Codex and Claude manifests, marketplace entries and the Desktop
MCPB manifest from it; do not edit generated metadata separately. Commit the
built bundle with its source so installed copies need no development dependency
setup. `npm run check:package` checks for stale metadata and bundles without
rewriting files.

Keep private inputs, generated reports, browser captures and caches outside Git.
Browser-check affected interactions on real data.

PDF authoring uses the shared viewer drawing code and the managed Typst runtime.
See [PDF reporting](pdf-reporting.md) for the packaged commands, renderer
boundaries, dependency review, and verification.

## Source layout

| File | Responsibility |
| --- | --- |
| hosts/codex/ | Optional OpenAI entrypoint, attachment and deep-link adapters |
| hosts/claude/ | Desktop registration, launch environment and prompt-time selection mod; see claude-integration.md |
| src/data-contract.mjs, organization.mjs | Saved report/schema versions and validated folder/Trash records |
| src/release-version.mjs | Generated software version from plugin.json |
| src/derived-metadata.mjs | Rebuildable checksummed cache reads and atomic replacement |
| src/report-library.mjs | Persistent report IDs, short cross-process transactions, bounded array resources |
| src/report-state.mjs | Shared persistence and report publication validation |
| src/blob-store.mjs | Immutable content-addressed arrays/images, integrity metadata, bounded caches and ranged reads |
| src/array-blocks.mjs | Fixed-size verified scans of retained numerical arrays and gap masks |
| src/report-thumbnail.mjs | Bounded decorative trace/grid reductions and reusable molecule previews |
| src/file-input.mjs | Guarded regular-file reads for report/update JSON, arrays, masks and image inputs |
| src/array-files.mjs | Portable numerical file and gap-mask decoding for standalone packages |
| src/array-import.mjs | Bounded numerical/mask ingestion, exact-byte validation and request-local duplicate reuse |
| src/mask-summary.mjs | Verified derived mask metadata without whole-mask admission allocations |
| src/report-storage.mjs | Export snapshots protected by process-owned pins, portable copies and conservative collection of unreferenced objects |
| src/assets.mjs, asset-schema.mjs | Shared retained-image ingestion, inert SVG validation, provenance and anchored-asset identity |
| src/native-ui.mjs | MCP App resource, OpenAI entrypoints and human-interface tools |
| web/native-entry.mjs, native-transport.mjs | Host bridge, report library, selection context |
| web/theme.css, theme.mjs | Shared presentation tokens, host/system theme resolution and live renderer updates |
| web/transport.mjs | Host-independent renderer transport boundary |
| src/mcp-launch.mjs | Snapshot the running implementation before loading the MCP server; survive cache removal |
| src/preparation.mjs, readers/ | Explicit dataset decoding, per-source outcomes, common document assembly |
| src/mcp.mjs, mcp-server.mjs | Focused MCP tools/resources and generated SDK bundle |
| src/report-schema.mjs, report-schema-bundle.mjs | Shared report/input schemas and self-contained validation bundle |
| src/viewer-client.mjs, viewer-process.mjs | Local transport client and detached viewer lifecycle |
| src/report-operations.mjs, record-updates.mjs | Record replacement, field updates and mutation receipts |
| scripts/launch-node / launch-node.cmd | Resolve Codex’s Node for local MCP startup |
| scripts/science / science.cmd / science.mjs | External scientific Python and runtime management |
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
| web/data-loader.mjs | Decode little-endian arrays, cancel superseded selections, cache complete datasets by report identity and dataset fingerprint |
| web/geometry.mjs | Coordinate transforms, trace reduction, contours and selection geometry |
| web/image-view.mjs | Image fitting, intrinsic-pixel drawing, normalized region coordinates and coordinate-only context metadata |
| web/integration.mjs | Optional integration calculator, provided measurements and curve/normalization checks |
| web/app.mjs | Browser state, rendering, inspector and human interaction |
| web/view-group-model.mjs | Pure group-path contract, navigation tree and evidence view lookup shared by MCP and viewer |
| web/view-groups.mjs | Breadcrumb dropdowns, cascading panels and pointer/keyboard focus |
| web/index.html, styles.css, viewer.css | Static shell and SpecDeck visual identity |
| skills/specdeck | Focused intake workflow and conditional contract references |

Package loading orchestrates separate dataset and view checks. Validation checks representational integrity, not scientific interpretations. Axis defaults never reorder samples. Integrals consume full-resolution arrays; their optional calculator does not constrain externally calculated measurements.

The dataset loader owns its cache and request cancellation. A view change cancels prior requests; an old completion returns no result even if the transport ignores cancellation. A metadata-only revision reuses unchanged dataset fingerprints; report identity isolates caches between reports. A 128 MiB budget bounds complete datasets. Only complete, current datasets enter the cache. Browser rendering accepts results only for the current selection generation. A transport NaN is a gap only in a trace y channel; invalid coordinates are rejected.

The server snapshots its frontend assets on startup so an installed-plugin cache update cannot break an existing session. Add new browser modules to that asset list and to the cache-replacement regression test. Restart the server for code updates; publish for data updates.

Temporary selections retain original dataset coordinates or stable molecule/atom IDs and live only in the viewer/host context. Original experimental files are provenance inputs, not files the viewer rewrites. A new report revision clears temporary selections and display windows/gains. X-only point annotations with no sample at their nearest coordinate are marked at the plot edge; no zero intensity is invented.

Image views reference retained assets, not numerical datasets. Image observations use `asset_id` with normalized x/y coordinates in [0,1], top-left origin and downward y. They share evidence links, diamond selection and inspector navigation with spectra. Temporary image regions send asset identity, dimensions, provenance and coordinates; they do not send pixels or persist comments. Imported assets retain only their displayed bytes and an optional original path/page/conversion reference, never an automatic PDF archive. Annotated assets cannot change content under the same ID. Skill workflow guidance for image views is deferred pending review.

Tests are grouped by package/geometry behaviour, axis conventions, integration, asynchronous dataset loading and server/MCP lifecycle. Run `npm test` with the prepared scientific runtime, then browser-check affected interactions on real data. The refactor regression suite includes stale successes and failures, fingerprint cache reuse and invalidation, corrupt transport values, valid hidden filenames, and symlink containment.

Molecule records are keyed by ID and reused by collection/scheme views. SMILES/CXSMILES creates an explicit graph once, including stable IDs for individual hydrogens. Graph order and tetrahedral parity persist together; RDKit generates 2D hit coordinates and SVG from that graph. One optional geometry supplies ID-keyed coordinates in angstroms. The first geometry records CH2 hydrogen correspondence; later geometries must retain it and the declared stereo. It does not establish an experimental stereospecific assignment. Ordinary 2D drawings project hidden protons onto their parent atom; 3D selects them individually. Optional generic targets and resonance-bound observations share evidence navigation. Resonances support exact, collective and ambiguous assignments, with explicit paired alternatives when two protons are not individually resolved. No equivalence, assignment or conformer is inferred. Live publication rejects graph identity changes under an existing molecule ID. See the skill references [molecules](../plugins/specdeck/skills/specdeck/references/molecules.md) and [evidence](../plugins/specdeck/skills/specdeck/references/evidence.md) for the agent contract. Run `node --test tests/molecules.integration.mjs` with the prepared scientific runtime and local socket permission to test depiction and publication.

All tabs share the toolbar in `index.html` and the `.canvas-wrap` positioning context. `app.mjs` routes its actions to either the spectral renderer or molecular stage; renderers do not create their own buttons. The eye controls authored annotations. Option/Alt-drag and the Select regions toolbar mode add temporary context without changing the inspector layout. Atom and diamond selections use the existing direct context path.

Native MCP operations use the report library; the standalone reference server uses the same publication validation in report-state.mjs. Upserts preserve unrelated records; final validation protects atom/coordinate references. Mutations require the inspected revision. MCP fragment files and inline updates share schema validation before this path. Mutations return bounded acknowledgements; `inspect_report` selects and paginates metadata sections, with an optional revision guard for consistent reads. The browser keeps its complete `/api/session` rendering feed. Accepted reports retain exact numerical arrays and displayed image bytes in one content-addressed library store. Small report manifests reference these objects; metadata inspection does not decode their arrays. View selection requests bounded numerical chunks and only the images it needs. Unchanged integral dependencies and dataset fingerprints reuse validated state. `export_report` creates an independent portable package; a library manifest alone is not portable. Trash preserves references. Permanent deletion is restricted to Trash, and background cleanup removes only unreferenced objects after a grace period while holding the same storage transaction lock as publishers. Unreadable manifests stop cleanup. Native MCP disconnection leaves durable reports on disk. The old standalone reference transport retains its independent lifecycle.

Portable plugin.json discovers mcp.json and skills/. Build the committed SDK bundle with npm run build:mcp; dependencies and third-party notices are pinned. No scientific execution tools are exposed through MCP.

MCP initialization advertises the solid diamond through `serverInfo.icons` as an embedded PNG from `assets/specdeck-icon.png` (128 × 128, rendered from the adjacent SVG). Plugin manifests use the same PNG for `composerIcon` and `logo`. Keep both assets visually identical when updating the brand; no hosted icon URL or per-tool override is needed.

Native preparation uses the shared array/view contract and writes unique float64 array files. A small Python reader registry dispatches Bruker pdata and SpectralWorks SWX/SWRX. Each selected input can produce multiple datasets and editable views; file decoding, common array packaging and viewer publication remain separate. Inputs are exact processed directories or files, never archives or experiment trees. Compact results link to detailed diagnostics. Unsupported and failed sources have explicit outcomes; only validated successes enter the prepared document. Neither this layer nor its tool manages viewer state. Agent-authored processing remains external.

MCP startup snapshots packaged src, web, runtime, assets, skills and scripts into a content-addressed application-data directory before importing the server. It never deletes previous snapshots while they may be in use. The copied interpreter definition and reader/renderer files therefore survive installed-cache removal. Child startup errors are returned through IPC. A regression test deletes the original plugin after initialization, then prepares data and launches a new viewer.

Session acquisition uses a short exclusive guard around reading, reclaiming and creating the owner lock. A dead owner can be recovered automatically; an interrupted recovery guard is reported with its path and requires checking that no opener is active before removal. Concurrent openers wait for the winning viewer to finish startup. New POSIX session directories use mode 0700 and persisted JSON/locks use mode 0600.

`npm run check:package` verifies the shipped MCP bundle and third-party notices against source without writing. `scripts/test.mjs` supplies explicit test paths across shells. The manual-only GitHub verification workflow exercises the configured platform matrix with runtime provisioning followed by offline tests.

## Standalone browser reference: ownership and cleanup

`src/viewer-lifecycle.mjs` owns the browser-presence streams, operation accounting and automatic shutdown. `web/viewer-session.mjs` connects each page using native EventSource and closes its stream on pagehide; ordinary hidden tabs retain it. No MCP Apps bridge or host-specific hooks are required. Browser crashes close the local TCP connection; TCP keepalive, periodic stream writes and bounded buffering cover broken/blocked connections. The server never infers abandonment from mouse inactivity or paused update polling.

Defaults: 90 seconds after the last disconnect or completed request; ten minutes without requests if no page ever connected; heartbeat every 15 seconds. A timer gap consistent with sleep/event-loop suspension or a backward clock step starts a fresh 90-second recovery window. These are backend defaults, not schema fields or agent instructions. `lifecycleOptions` is an internal injection point for deterministic/accelerated tests, not an MCP option. Explicit close and termination signals drain accepted operations before closing HTTP; finished streams also release keep-alive sockets.


This is connection ownership, not host-tab introspection: a host that retains a live hidden page retains its viewer. A host that discards/suspends the page and closes its connection may require reopening after grace. MCP Apps presentation and Claude-specific live verification remain separate work.

Authored spectral annotations use solid diamond markers for both points and regions. Selecting a diamond or linked atom highlights the full vertical region on traces and the local region or point halo on grids. Empty plot clicks clear annotation and atom selections. Unselected authored regions remain diamond-only; only the diamond is a hit target. Region bounds remain available in the inspector and focus navigation. Default trace diamonds sit beside the strongest signed signal within their range; explicit y anchors use their coordinate centre. Optional annotation marker placement selects above, below, at, or auto without changing evidence coordinates. Diamond radii (5.5/7 px), opaque cores and trace gap (19 px) match the installed SpecDeck1 viewer. Red warning diamonds contain its inset white diagonal slash. Integral overlays show the cumulative curve, without boundary brackets or region shading. Temporary context regions use highlight-only overlays with no hit target; the optional marker display remains disabled. A temporary dashed selection rectangle remains while dragging to choose new coordinates.

Interaction work is shared by representation, independent of experiment/vendor. Plot transforms snapshot viewport geometry without per-sample DOM reads. The active spectrum bitmap is reused for overlay changes and invalidated by revision, view, bounds, contour gain or canvas size. Marker positions and integral paths/segment indexes live only for that viewport. Original arrays are unchanged; these indexes accelerate interaction without altering scientific data. Regression tests cover annotation sampling, integral hit testing and coordinate round trips on descending, signed, logarithmic and returning traces. First loading, zooming and contour extraction still scale with data size.

The viewer keeps signal controls visible and uses one scrolling direction at a time for ordinary 1D spectra. Annotation classification controls marker colour and internal marks: unclassified/omitted is grey with a white dot, analyte is solid teal, and non-analyte is red #dc2626 with a white slash. All classifications remain included when annotations are visible. Linked atoms are highlighted on selection; integral values remain in tooltips and the inspector. There is no display-settings menu or Debug tab; report metadata is available through MCP inspection.

Spectrum and molecule tabs use the same tab-label renderer and cancellable transition. Selection clearing resets both the spectrum and linked atom targets. Browser-session tests cover idempotent startup, pagehide/reconnect and server shutdown. Closing a viewer stops browser report polling.

## Native MCP App

See [native architecture](native-mcp-app.md) for the active host integration. MCP tools use report_id, not viewer_url. The native panel never starts the standalone server. Browser-reference modules remain for standalone regression tests and visual comparison; they are not an agent-facing fallback or a second CLI.

## Input validation boundary

The MCP schemas and report-file imports share definitions in `src/report-schema.mjs`.
The generated `report-schema-bundle.mjs` includes Zod for external runtime modules;
`npm run build:mcp` and `check:package` build/check both bundles.
Inline and file inputs are schema-validated before file resolution and the existing
numerical/reference integrity checks. Closed structural objects reject unknown
fields; additional scientific metadata belongs in `details`. View variants
are selected by `kind` so field errors identify the relevant representation.

Whole-report imports accept file-backed or retained image assets. Saved library
state still loads through `loadPackage`/`loadDocument`, retaining graphs, image bytes,
arrays and the accepted revision without reinterpreting it as an update payload.
`update_records` preserves omitted fields; collection upserts replace complete records.
`write_datasets` accepts a fragment or prepared report, consuming only datasets, sources
and views. Both update routes validate the complete candidate before saving.

## Shared-storage migration

`scripts/migrate-shared-storage.mjs --library ABSOLUTE_LIBRARY --backup NEW_ABSOLUTE_BACKUP` explicitly converts existing reports. It backs up each original report outside the library, validates the retained-reference roundtrip, preserves IDs/dates/views/evidence and atomically publishes each manifest. It does not rewrite original experiment files or delete backup files. Report-owned old array files remain after conversion; this small residual is retained conservatively. Restart pre-change MCP connections after migration.

Objects retain float32 or float64 source precision and exact samples, with a separate bitmask for trace gaps; there is no scientific thinning or lossy compression. Metadata caches are derived and tied to object identity. Portable exports hash and copy shared bytes once per package with at most four concurrent copies and at most 1 MiB per copy, including exact dtype and gap-mask files. They do not populate the interactive data cache. An interrupted export has no valid report.json, but its partial directory may need removal or a new export destination.

Managed export captures the saved manifest and revision under short library/report locks, then copies outside them. A process-owned pin retains its exact object references across concurrent edits, deletion and cleanup. Cleanup retains live or uncertain owners, rejects malformed pins before deleting evidence, and reclaims dead owners. Pin release follows complete worker drainage.

File-backed numerical import uses bounded buffers and preserves original dtype, numerical bytes and gap masks. Identical sources can be reused within one admission after checking source and stored identities. Computed integrals may still need decoded arrays: ingestion warms only explicitly needed arrays that fit the existing cache budget, without changing integration mathematics. Inline arrays and full computed-integral curves are not claimed to have bounded memory.

Thumbnail generation scans retained numerical evidence in fixed-size blocks and keeps only the existing preview buckets/cells. It preserves the SVG selection, scaling, gaps and cache keys without decoding whole arrays or populating the interactive data cache. Missing derived numerical metadata uses the same bounded scanner. Cached previews are still reused; this does not change scientific data, integral calculation or full-resolution viewer requests.

## Explicit data-contract upgrades

See [versioning policy](versioning.md). Current reports declare `format: "specdeck-report"`
and `schema_version: "2.0.0"`; folder/Trash records declare `format_version: 1`.
The offline `scripts/migrate-data-contract.mjs` converter backs up known previous
metadata before publishing the new headers. Normal reads never convert reports.
Cleanup rejects unsupported reports before sweeping objects, and organisation
validation precedes writes and deletion recovery. Derived array/mask caches can
rebuild after a format or checksum failure, but evidence bytes must verify.

## Standalone HTML viewing copies

See [HTML export](html-export.md) for the compact, self-contained export command,
encoding limits, and offline viewer architecture. This uses the shared viewer and
does not change the MCP export interface.
