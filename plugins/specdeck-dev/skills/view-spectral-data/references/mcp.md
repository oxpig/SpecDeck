# MCP operations and examples

Use this reference for report identity, update semantics and recovery. The installed MCP server is named `specdeck2`; hosts may namespace its tools. Tool descriptions provide routine input guidance.

## Open and inspect

To import a report, call `open_report` with exactly one of these inputs:

```json
{"package_path":"/absolute/path/report.json"}
```

```json
{"report":{"format":"specdeck-viewer-v1","id":"sample","title":"Proposed components","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}}}}
```

For an inline report with binary file descriptors, give an absolute `base_dir`. Binary files must remain beneath that directory. `validate_report` accepts the same report inputs when a separate preparation check is useful; opening and updates always validate too. Validation returns validity, report identity, revision and record counts, without echoing report records.

Results normally appear in `structuredContent.result`. `render_view` returns its metadata directly in `structuredContent`. Opening returns `report_id`, `id` (document ID), `title`, `revision` and `reused`. The host renders the associated MCP App resource. No separate browser launch is required. Verify actual rendering when host inspection is available.

Saved reports live under the user's SpecDeck2 application-data library, outside the plugin cache. They survive MCP exit and panel closure. Reopen with `open_report({report_id})`; `list_reports` finds saved work. Importing the same path or inline document ID reopens accepted work rather than replacing it. Use explicit update tools to change it.

`inspect_report` with `report_id` returns the current `revision`, report identity/title, collection `counts`, and a short tab catalogue in `records`. For details choose `section`: `sources`, `datasets`, `views`, `molecules`, `annotations`, `integrals`, `entities` or `assignment_alternatives`. The default section is `overview`. For `annotations`, optional `entity_ids` selects observations linked to any listed entity, with the same pagination; entities can remain unassigned. Spectral overview and dataset records include `observation_count` (annotations without an integral) and `integral_count`, excluding human comments. Counts cover whole datasets regardless of zoom or visibility; overlays count each distinct dataset once, and separate tabs may repeat the same dataset’s counts. Molecule/scheme tabs omit these fields. These are record counts, not peak counts or completeness scores.

`ids` optionally selects records in that section (up to 100 IDs; unknown IDs are errors). Overview IDs are view IDs; integral IDs are their annotation IDs. Results retain report order. Every section is paginated: `offset` defaults to 0, `limit` to 20 (maximum 100); `total` counts matching records and `next_offset` is null at the end. To keep multiple reads consistent, supply the first result's revision as `expected_revision`; a changed report returns a conflict.

For example, inspect selected dataset metadata:

```json
{"report_id":"REPORT_ID","section":"datasets","ids":["proton"],"expected_revision":"REVISION"}
```

Or read another page of annotations:

```json
{"report_id":"REPORT_ID","section":"annotations","offset":20,"limit":20,"expected_revision":"REVISION"}
```

Dataset metadata includes `lengths` (grid shape is [y length, x length]), `axes` (labels/units) and `bounds` (min/max for each array: y is signal for a trace, z for a grid). Dataset sample arrays, molecule SVG and atom tables are excluded. Annotation records retain their authored metadata, including optional integral curves. The `integrals` section returns calculated or provided measurement summaries without curve arrays. Resolved view `x.direction` and `y.direction` describe display orientation independently of array storage order. These are descriptive facts, not scientific validation. `inspect_molecule` takes `report_id` and `molecule_id` and returns the persistent explicit graph, atom/bond table, stereo and geometry plus the revision. Optional `export_path` writes this to a new local JSON file with a compact response; see [molecule computation](molecules.md). `read_comments` returns saved human feedback. A comparison comment has `anchor: {kind: "regions", anchors: [...]}` containing per-dataset x-region anchors in original coordinates; it is one comment across those datasets.

## Evidence links

`get_view_link` takes `report_id`, `view_id`, optional `annotation_id` and optional `bounds: {x: [min, max], y: [min, max]}`. It returns a Codex URL for Markdown links without opening or changing the report. Bounds use displayed axis units before logarithms; they override automatic annotation framing. Links navigate the current saved report in the global app, not a frozen revision or a particular conversation panel. Unsupported installations return a configuration error.

## Small updates

Use the latest inspected or returned revision. Here `REVISION` and `REPORT_ID` stand for actual tool results:

```json
{"report_id":"REPORT_ID","expected_revision":"REVISION","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}}}
```

This is an `update_molecules` call. Optional `views` can accompany it so a reaction diagram and its participants arrive atomically. `update_views` accepts `views` and/or `view_order`. The latter lists every resulting view ID exactly once (including automatic tabs), and is applied after upserts; it can reorder tabs without resending records. `write_annotations` accepts an `annotations` array. View and annotation upserts replace full records by ID, preserving their position; new records append. Molecular updates that omit `smiles` patch the existing record; supplying `smiles` replaces its authored metadata. Omitted collections remain unchanged. Include fields that should remain when replacing a full record; omit superseded optional fields to clear them. To withdraw an unsupported observation, use `remove_records` and reconcile any references. A report revision is a concurrency guard, not scientific approval or a finalization state. `write_entities` atomically upserts shared entities, assignment alternatives and optional observations; see [evidence](evidence.md).

`update_molecules`, `update_views`, `write_annotations` and `write_entities` accept `data_path` instead of inline payload fields. The file contains the same payload keys as the tool, excluding `report_id` and `expected_revision`. Do not mix file and inline payloads. Both routes use the same validation; failed updates apply nothing.

For example, save this as `/absolute/path/annotations.json` for a report containing dataset `proton`:

```json
{"annotations":[{"id":"peak-1","title":"Unresolved signal","text":"Weak peak","anchor":{"dataset_id":"proton","kind":"point","coordinates":{"x":[1.25]}}}]}
```

Then call `write_annotations` without reading that file back through the model:

```json
{"report_id":"REPORT_ID","expected_revision":"REVISION","data_path":"/absolute/path/annotations.json"}
```

For prepared spectral data call `add_datasets` with `data_path` referencing a JSON fragment:

```json
{"datasets":[...],"sources":[...],"views":[...]}
```

Use actual records from the array contract in place of the ellipses. Binary arrays resolve beside that fragment. Small datasets may be provided directly as `datasets`, with optional `sources`, `views`, and `base_dir`. This tool does not decode vendor files or infer experiment types. A data-only edit may add a dataset before its view; the current report must retain a usable view or molecule.

Mutation receipts contain `id`, the new `revision`, `counts`, `changes` and `warnings`. Change lists acknowledge submitted IDs, not scientific differences; lists above 100 IDs are truncated. Inspect the relevant section for full records. A stale revision or invalid reference returns `isError` without modifying the report; inspect and reconcile before retrying. Molecule structure changes require a new ID to preserve atom identity.

## Replacement and removal

`publish_report` accepts the same file/inline report input as opening, plus `report_id` and `expected_revision`. It atomically replaces the complete report and is useful for coordinated removals/replacements. Keep the report ID and all data/structures referenced by human comments.

`remove_records` accepts `remove` with optional `sources`, `datasets`, `molecules`, `views`, `annotations`, `entities` and `assignment_alternatives` ID arrays. Related records can be removed together, but dangling references and orphaned human comments are rejected. Human comment edits/deletions remain human browser actions.

The host owns panel lifetime. There is no detached HTTP viewer process in the native path and no close_viewer tool. Tools work with closed reports. Human comments are saved through app-visible MCP operations; selecting data supplies compact context through ui/update-model-context. The human asks questions in the host composer with a deliberate point, region, diamond or atom selection attached; no saved comment is required. Selection never starts an agent turn. Zooming and panning do not replace attached context. Unsent drafts are stored separately and never enter model context.

Large numerical arrays travel through bounded MCP resource chunks in float64, separate from model-facing tool results. UI resources use the standard MCP Apps bridge; OpenAI entrypoints are optional metadata. Actual presentation in other hosts depends on their MCP Apps support and needs separate verification.
