# MCP operations and examples

Use this reference for report identity, update semantics and recovery. The installed MCP server is named `specdeck`; hosts may namespace its tools. Tool descriptions provide routine input guidance.

## Open and inspect

To import a report, call `open_report` with exactly one of these inputs:

```json
{"package_path":"/absolute/path/report.json"}
```

```json
{"report":{"format":"specdeck-viewer-v1","id":"sample","title":"Proposed components","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}},"views":[{"id":"structures","kind":"molecules","label":"Components","molecule_ids":["ethanol"]}]}}
```

For an inline report with binary file descriptors, give an absolute `base_dir`. Binary files must remain beneath that directory. `validate_report` accepts the same report inputs when a separate preparation check is useful; opening and updates always validate too. Validation returns validity, report identity, revision and record counts, without echoing report records.

Results normally appear in `structuredContent.result`. `render_view` returns its metadata directly in `structuredContent`. Opening returns `report_id`, `id` (document ID), `title`, `revision` and `reused`. The host renders the associated MCP App resource. No separate browser launch is required. Verify actual rendering when host inspection is available.

Saved reports live under the user's application-data library (stored under `SpecDeck2`), outside the plugin cache. They survive MCP exit and panel closure. Reopen with `open_report({report_id})`; `list_reports` finds saved work. Importing the same path or inline document ID reopens accepted work rather than replacing it. Use explicit update tools to change it.

`inspect_report` with `report_id` returns the current `revision`, report identity/title, collection `counts`, and a short tab catalogue in `records`. Choose `section`: `report`, `assets`, `sources`, `datasets`, `views`, `molecules`, `annotations`, `integrals`, `entities` or `assignment_alternatives`. `report` returns the document ID, title and optional `details`. The default section is `overview`. `entity_ids` selects annotations linked to any listed entity; entities may be unassigned. Spectral overview and dataset records include `observation_count` (annotations without an integral) and `integral_count`. Counts cover whole datasets regardless of zoom or visibility; overlays count each distinct dataset once, and separate tabs may repeat the same dataset’s counts. Molecule/scheme tabs omit these fields. These are record counts, not peak counts or completeness scores.

`ids` optionally selects records in that section (up to 100 IDs; unknown IDs are errors). Overview IDs are view IDs; integral IDs are their annotation IDs. Results retain report order. Every section is paginated: `offset` defaults to 0, `limit` to 20 (maximum 100); `total` counts matching records and `next_offset` is null at the end. To keep multiple reads consistent, supply the first result's revision as `expected_revision`; a changed report returns a conflict.

For `annotations`, `dataset_id` selects dataset observations; `view_id` selects spectrum/image observations across all series, independent of zoom/visibility; `molecule_id` selects direct or entity-linked molecular evidence. Unknown IDs and molecule/scheme `view_id` values are errors. For `views`, `dataset_id` selects views containing that dataset. `query` searches `title`, `text`, `explanation` and nested `details` keys and values case-insensitively: every whitespace-separated term must match a literal substring in at least one field. Blank queries are errors; there is no regex, fuzzy matching or ranking. These filters intersect with each other, `ids` and `entity_ids`, before pagination and field selection. Integrals are included; results retain report order, `total` counts matches and report `counts` remain unchanged.

Optional `fields` selects up to 32 distinct top-level record fields, for example `["title", "text", "explanation"]`; `id` is always returned. The response echoes the selected `fields` and lists `unavailable_fields` absent from every record on that page (including absent optional, misspelled or excluded fields); this says nothing about other pages. No nested paths or excluded payloads are accessible. Partial reads are not replacement payloads.

For example, inspect selected dataset metadata:

```json
{"report_id":"REPORT_ID","section":"datasets","ids":["proton"],"expected_revision":"REVISION"}
```

Or read another page of annotations:

```json
{"report_id":"REPORT_ID","section":"annotations","offset":20,"limit":20,"expected_revision":"REVISION"}
```

Dataset metadata includes `lengths` (grid shape is [y length, x length]), `axes` (labels/units) and `bounds` (min/max for each array: y is signal for a trace, z for a grid). Dataset sample arrays, molecule SVG and atom tables are excluded. Annotation reads retain authored metadata but omit stored integral curve coordinates by default. The `integrals` section returns calculated or provided measurement summaries without curve arrays. Resolved view `x.direction` and `y.direction` describe display orientation independently of array storage order. These are descriptive facts, not scientific validation. `inspect_molecule` takes `report_id` and `molecule_id` and returns the persistent explicit graph, atom/bond table, stereo and geometry plus the revision. Optional `export_path` writes this to a new local JSON file with a compact response; see [molecule computation](molecules.md).

## Evidence links

`get_view_link` takes `report_id`, `view_id`, optional `annotation_id` and optional `bounds: {x: [min, max], y: [min, max]}`. It returns a Codex URL for Markdown links without opening or changing the report. Bounds use displayed axis units before logarithms; they override automatic annotation framing. Links navigate the current saved report in the global app, not a frozen revision or a particular conversation panel. Unsupported installations return a configuration error.

## Small updates

Use `update_records` for existing-record field edits. Supply `report_id`, `expected_revision` and `updates` (up to 100 distinct targets): `[{"target":{"section":"annotations","id":"peak-1"},"set":{"title":"Revised assignment"},"unset":["explanation"]}]`. Omitted fields stay unchanged; each supplied object or array replaces that field completely. `unset` removes optional fields; use it to clear `details`. Target report context with `{"section":"report"}`. Integral details belong to their annotation. IDs, molecule structure and dataset numerical data cannot be patched; use the specialised replacement tools where needed.

Use the latest inspected or returned revision. Here `REVISION` and `REPORT_ID` stand for actual tool results:

```json
{"report_id":"REPORT_ID","expected_revision":"REVISION","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}}}
```

This is an `update_molecules` call. Optional `views` can accompany it so a reaction diagram and its participants arrive atomically. `update_views` accepts `views` and/or `view_order`. The latter lists every resulting view ID exactly once, and is applied after upserts; it can reorder tabs without resending records. `write_annotations` accepts an `annotations` array. View and annotation upserts replace full records by ID, preserving their position; new records append. Molecule replacements require `smiles`; use `update_records` for individual field edits. Omitted collections remain unchanged. Include fields that should remain when replacing a full record; omit superseded optional fields to clear them. To withdraw an unsupported observation, use `remove_records` and reconcile any references. A report revision is a concurrency guard, not scientific approval or a finalization state. `write_entities` atomically upserts shared entities, assignment alternatives and optional observations; see [evidence](evidence.md).

`update_records`, `update_molecules`, `update_views`, `write_annotations` and `write_entities` accept `data_path` instead of inline payload fields. The file contains the same payload keys as the tool, excluding `report_id` and `expected_revision`. Do not mix file and inline payloads. Both routes use the same validation; failed updates apply nothing.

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

Use actual records from the array contract in place of the ellipses. Binary arrays resolve beside that fragment. Small datasets may be provided directly as `datasets`, with optional `sources`, `views`, and `base_dir`. This tool does not decode vendor files or infer experiment types. A data-only edit may add a dataset before its view; the current report must retain an explicit view.

Record-update and report-replacement receipts contain `id`, the new `revision`, `counts`, `changes` and `warnings`. Change lists acknowledge submitted IDs, not scientific differences; lists above 100 IDs are truncated. Inspect the relevant section for full records. An unchanged update retains its revision and modification time. A stale revision or invalid reference returns `isError` without modifying the report; inspect and reconcile before retrying. Molecule structure changes require a new ID to preserve atom identity.

## Replacement and removal

`publish_report` atomically replaces the complete report using opening’s file/inline inputs plus `report_id` and `expected_revision`. Retain the document ID, valid references and saved molecule identity fields (`graph`, `hydrogen_reference`); do not author those fields.

`remove_records` accepts `remove` with optional `assets`, `sources`, `datasets`, `molecules`, `views`, `annotations`, `entities` and `assignment_alternatives` ID arrays. Related records can be removed together, but dangling references are rejected.

The host owns panel lifetime. There is no detached HTTP viewer process in the native path and no close_viewer tool. Tools work with closed reports. Deliberate diamond/atom selections and Option/Alt-drag regions supply context through ui/update-model-context, one independently removable block per selection. A region across overlaid traces contains per-dataset x ranges in original coordinates. Selections are temporary; they neither save observations nor start an agent turn. The human asks questions in chat. Zooming and panning do not replace attached context.

Large numerical arrays travel through bounded MCP resource chunks in float64, separate from model-facing tool results. UI resources use the standard MCP Apps bridge; OpenAI entrypoints are optional metadata. Actual presentation in other hosts depends on their MCP Apps support and needs separate verification.
