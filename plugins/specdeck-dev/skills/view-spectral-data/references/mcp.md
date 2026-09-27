# SpecDeck2 MCP workflow

The plugin bundles a local stdio MCP server named `specdeck2`. Tool names may be host-namespaced. It controls the same browser viewer for spectra, molecules and schemes. The scientific launcher is independent; no viewer CLI remains.

## Prepare selected sources

Use `prepare_spectra` for supported exact datasets, as described in [native preparation](preparation.md). Review all per-source outcomes. The returned `package_path` can go directly to `open_report`, or to `add_datasets` as `data_path`. Unsupported formats and custom processing use external Python to produce the same document contract.

## Open and inspect

Call `open_report` with exactly one of:

```json
{"package_path":"/absolute/path/report.json","state_dir":"/absolute/path/session"}
```

```json
{"report":{"format":"specdeck-viewer-v1","id":"sample","title":"Proposed components","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}}}}
```

For an inline report with binary file descriptors, give an absolute `base_dir`. Binary files must remain beneath that directory. `validate_report` accepts the same report inputs when a separate preparation check is useful; opening and updates always validate too.

Results are in `structuredContent.result`. Opening returns `url`, `state_dir`, `revision` and `reused`. Open the returned URL with the host's browser tool. No MCP call by itself confirms that the human can see the page.

Default state lives under the user's SpecDeck2 application-data directory, outside the plugin cache. `state_dir` selects an explicit location. Accepted data and comments survive MCP exit, viewer restart and removal of original prepared array files. Keep the state directory to keep the report. `open_report` with the same state directory reopens its accepted snapshot rather than overwriting it; supply its `current.json` as `package_path` if the original input no longer exists. A different report ID cannot reuse that directory.

`inspect_report` accepts `viewer_url` and returns metadata without numerical arrays, SVG or atom tables. `inspect_molecule` additionally takes `molecule_id` and returns its atoms/bonds. Both return the current revision. For numerical inspection, datasets already include `lengths` (grid shape is [y length, x length]), `axes` (labels/units) and `bounds` (min/max for each array: y is signal for a trace, z for a grid). Resolved `views[].x.direction` and `views[].y.direction` describe display orientation independently of array storage order. These are descriptive facts, not scientific validation. `read_comments` returns saved human feedback.

## Small updates

Use the latest inspected or returned revision. Here `REVISION` and `URL` stand for actual tool results:

```json
{"viewer_url":"URL","expected_revision":"REVISION","molecules":{"ethanol":{"smiles":"CCO","label":"Ethanol"}}}
```

This is an `update_molecules` call. Optional `views` can accompany it so a reaction diagram and its participants arrive atomically. `update_views` accepts a `views` array. `write_annotations` accepts an `annotations` array. All upsert full records by ID: existing records are replaced in their existing position and new records append. Omitted collections remain unchanged. Preserve extra metadata when replacing a record.

For prepared spectral data call `add_datasets` with `data_path` referencing a JSON fragment:

```json
{"datasets":[...],"sources":[...],"views":[...]}
```

Use actual records from the array contract in place of the ellipses. Binary arrays resolve beside that fragment. Small datasets may be provided directly as `datasets`, with optional `sources`, `views`, and `base_dir`. This tool does not decode vendor files or infer experiment types. A data-only edit may add a dataset before its view; the current report must retain a usable view or molecule.

Updates return current metadata and a new `revision`. A stale revision or invalid reference returns `isError` without changing the accepted report. Inspect before reconciling concurrent edits. Reusing IDs prevents duplicate records; retries still need the accepted revision. Changing an existing molecule's exact SMILES requires a new ID, preserving atom identity.

## Replacement and removal

`publish_report` accepts the same file/inline report input as opening, plus `viewer_url` and `expected_revision`. It atomically replaces the complete report and is useful for changing tab order or coordinated removals/replacements. Keep the report ID and all data/structures referenced by human comments.

`remove_records` accepts `remove` with optional `sources`, `datasets`, `molecules`, `views`, and `annotations` ID arrays. Related records can be removed together, but dangling references and orphaned human comments are rejected. Human comment edits/deletions remain human browser actions.

`close_viewer` stops the local HTTP server without deleting accepted report data, comments or saved drafts. Loaded browser pages keep their viewer alive, including background tabs; MCP disconnection does not close them. After the last page disconnects, the viewer finishes in-flight work and stops after a 90-second reconnection grace period. A viewer that is never opened stops after ten minutes without requests. There is no reading/inactivity limit on connected pages. Reopening a stopped report returns a new URL; reuse its state directory and saved current.json. Drafts are private, unsubmitted human text, separate from comments and scientific evidence.

## Scientific preparation

Run agent-authored Python through `scripts/science.mjs` using the host's execution tools. Save arrays and metadata to local files, then deposit their paths via MCP. No arbitrary-code execution tool is exposed by this server. File paths refer to the same local machine as the MCP server; hosted uploads and embedded MCP Apps UI are separate future integrations.

## Errors

A failed tool call returns `isError: true` with JSON text containing `error` and `code`. Recognized operational failures also include `recovery` and a relevant `path` or `log_path` when available. Follow the cause rather than repeating an unchanged call; unknown failures keep their original message without a guessed repair. Host permissions remain controlled by the host. Per-source decoding failures from `prepare_spectra` are instead in its ordinary `results` array, so partial successes remain usable.
