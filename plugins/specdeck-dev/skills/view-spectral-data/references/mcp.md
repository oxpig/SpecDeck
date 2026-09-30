# SpecDeck2 MCP workflow

The plugin bundles a local stdio MCP server named `specdeck2`. Tool names may be host-namespaced. It exposes a standard MCP App for spectra, molecules and schemes, plus OpenAI sidebar and conversation entrypoints. The scientific launcher is independent; no viewer CLI remains.

## Prepare selected sources

Use `prepare_spectra` for supported exact datasets, as described in [native preparation](preparation.md). Review all per-source outcomes. The returned `package_path` can go directly to `open_report`, or to `add_datasets` as `data_path`. Unsupported formats and custom processing use external Python to produce the same document contract.

## Open and inspect

Call `open_report` with exactly one of:

```json
{"package_path":"/absolute/path/report.json"}
```

```json
{"report":{"format":"specdeck-viewer-v1","id":"sample","title":"Proposed components","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}}}}
```

For an inline report with binary file descriptors, give an absolute `base_dir`. Binary files must remain beneath that directory. `validate_report` accepts the same report inputs when a separate preparation check is useful; opening and updates always validate too.

Results are in `structuredContent.result`. Opening returns `report_id`, `id` (document ID), `title`, `revision` and `reused`. The host renders the associated MCP App resource. No separate browser launch is required. Verify actual rendering when host inspection is available.

Saved reports live under the user's SpecDeck2 application-data library, outside the plugin cache. They survive MCP exit and panel closure. Reopen with `open_report({report_id})`; `list_reports` finds saved work. Importing the same path or inline document ID reopens accepted work rather than replacing it. Use explicit update tools to change it. An old browser session can be imported from its saved current.json as a new library report; its source session remains unchanged.

`inspect_report` with `report_id` returns the current `revision`, report identity/title, collection `counts`, and a short tab catalogue in `records`. For details choose `section`: `sources`, `datasets`, `views`, `molecules`, `annotations`, `integrals`, `resonances` or `assignment_alternatives`. The default section is `overview`.

`ids` optionally selects records in that section (up to 100 IDs; unknown IDs are errors). Overview IDs are view IDs; integral IDs are their annotation IDs. Results retain report order. Every section is paginated: `offset` defaults to 0, `limit` to 20 (maximum 100); `total` counts matching records and `next_offset` is null at the end. To keep multiple reads consistent, supply the first result's revision as `expected_revision`; a changed report returns a conflict.

For example, inspect selected dataset metadata:

```json
{"report_id":"REPORT_ID","section":"datasets","ids":["proton"],"expected_revision":"REVISION"}
```

Or read another page of annotations:

```json
{"report_id":"REPORT_ID","section":"annotations","offset":20,"limit":20,"expected_revision":"REVISION"}
```

Dataset metadata includes `lengths` (grid shape is [y length, x length]), `axes` (labels/units) and `bounds` (min/max for each array: y is signal for a trace, z for a grid). Dataset sample arrays, molecule SVG and atom tables are excluded. Annotation records retain their authored metadata, including optional integral curves. The `integrals` section returns calculated or provided measurement summaries without curve arrays. Resolved view `x.direction` and `y.direction` describe display orientation independently of array storage order. These are descriptive facts, not scientific validation. `inspect_molecule` takes `report_id` and `molecule_id` and returns the persistent explicit graph, atom/bond table, stereo and geometry plus the revision. Optional `export_path` writes this to a new local JSON file with a compact response; see [molecule computation](molecules.md). `read_comments` returns saved human feedback.

## Small updates

Use the latest inspected or returned revision. Here `REVISION` and `REPORT_ID` stand for actual tool results:

```json
{"report_id":"REPORT_ID","expected_revision":"REVISION","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}}}
```

This is an `update_molecules` call. Optional `views` can accompany it so a reaction diagram and its participants arrive atomically. `update_views` accepts a `views` array. `write_annotations` accepts an `annotations` array. View and annotation upserts replace full records by ID, preserving their position; new records append. Molecular updates that omit `smiles` patch the existing record; supplying `smiles` replaces its authored metadata. Omitted collections remain unchanged. Preserve extra metadata when replacing a full record. `write_resonances` atomically upserts resonances, assignment alternatives and optional observations; see [evidence](evidence.md).

For generated batches, all three update tools also accept `data_path` instead of inline payload fields. The file contains `{"molecules":{...},"views":[...]}` (views optional), `{"views":[...]}`, or `{"annotations":[...]}` respectively. Do not include viewer URL/revision in the file, or mix file and inline payload fields. Files and inline records receive the same schema and reference validation; failed updates apply nothing.

For example, save this as `/absolute/path/annotations.json` for a report containing dataset `proton`:

```json
{"annotations":[{"id":"peak-1","text":"Signal to review","anchor":{"dataset_id":"proton","kind":"point","coordinates":{"x":[1.25]}}}]}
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

Every report mutation returns a compact acknowledgement: `id`, new `revision`, total collection `counts`, `changes`, and `warnings`. For each affected collection, `changes` gives `upserted_ids`, `removed_ids`, their counts, and `ids_truncated`. Each ID list is limited to 100; use selective inspection for more. Upserted IDs acknowledge submitted records, including generated views; they do not claim a scientific or semantic difference. Full replacement acknowledges all accepted records and removals. Existing metadata is not repeated, so inspect a section only when you need its contents. A stale revision or invalid reference returns `isError` without changing the accepted report. Inspect before reconciling concurrent edits. Reusing IDs prevents duplicate records; retries still need the accepted revision. Changing an existing molecule's exact SMILES requires a new ID, preserving atom identity.

## Replacement and removal

`publish_report` accepts the same file/inline report input as opening, plus `report_id` and `expected_revision`. It atomically replaces the complete report and is useful for changing tab order or coordinated removals/replacements. Keep the report ID and all data/structures referenced by human comments.

`remove_records` accepts `remove` with optional `sources`, `datasets`, `molecules`, `views`, `annotations`, `resonances` and `assignment_alternatives` ID arrays. Related records can be removed together, but dangling references and orphaned human comments are rejected. Human comment edits/deletions remain human browser actions.

The host owns panel lifetime. There is no detached HTTP viewer process in the native path and no close_viewer tool. Tools work with closed reports. Human comments are saved through app-visible MCP operations; selecting data supplies compact context through ui/update-model-context. The human asks questions in the host composer with a deliberate point, region, diamond or atom selection attached; no saved comment is required. Selection never starts an agent turn. Zooming and panning do not replace attached context. Unsent drafts are stored separately and never enter model context.

Large numerical arrays travel through bounded MCP resource chunks in float64, separate from model-facing tool results. UI resources use the standard MCP Apps bridge; OpenAI entrypoints are optional metadata. Actual presentation in other hosts depends on their MCP Apps support and needs separate verification.
