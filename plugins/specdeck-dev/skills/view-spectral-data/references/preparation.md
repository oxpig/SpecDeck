# Native spectrum preparation

Use prepare_spectra after selecting individual datasets. The agent unpacks archives and discovers files outside MCP. Inputs are explicit; this tool neither searches a sample tree nor selects a processing version.

The optional output_dir is an absolute parent for a new unique directory. Otherwise output is retained in SpecDeck2 application data. The result contains package_path and one indexed result per input. Status ready means all selected inputs loaded; partial means only some loaded; failed has package_path null. Report omissions; never describe partial as complete. Per-source failures include a code and actionable message. Unsupported formats should normally go straight to external preparation, without probing this tool.

On `runtime_unavailable`, run the returned `setup_command` through the host execution tool and retry; the MCP reader does not install dependencies itself.

Open package_path using open_report. For an existing viewer, inspect its revision and use add_datasets with data_path equal to package_path. Prepared documents use the same contract as external Python output. Repeated preparation creates distinct dataset IDs and does not overwrite report state or original files.

## Example: selected inputs to a visible report

1. After discovering inputs with host tools, call `prepare_spectra`:

```json
{"sources":[{"format":"bruker-pdata","path":"/data/sample/1/pdata/1","label":"¹H NMR"},{"format":"bruker-pdata","path":"/data/sample/6/pdata/1","label":"HSQC"}],"title":"Sample spectra"}
```

2. Read `structuredContent.result`. If status is `ready` or `partial`, pass its actual `package_path` to `open_report`:

```json
{"package_path":"<package_path returned by prepare_spectra>"}
```

For `partial`, show the loaded spectra and report each omitted input's reason. For `failed`, there is no package to open; address the reported cause or prepare the data externally without inventing missing metadata.

3. Open the complete `structuredContent.result.url` from `open_report` with the host browser tool so the chemist can see it. Inspect the rendered data as appropriate; optionally inspect the `datasets` section of `inspect_report` for numerical bounds and the `views` section for resolved directions. Select specific `ids` when useful. There is no separate mandatory validation call.

For unsupported formats or custom processing, write a document using the [array contract](contract.md) in a separate writable directory with the [scientific launcher](science-runtime.md), then enter the same sequence at `open_report`. Native decoding is an optional convenience. To extend an already open report, use `add_datasets` with the prepared path and current revision instead of opening another viewer.

## Current reader: bruker-pdata

Select the exact processed directory containing 1r or 2rr, procs and (for 2D) proc2s. Acquisition parameters at the conventional ../../acqus and ../../acqu2s locations are optional and used for labels. The reader records checksums for every consumed file. It supports int32 and float64, both byte orders, and regular submatrix layouts reconstructed by nmrglue. It applies the recorded NC_proc scale, preserves signs, and derives ppm from OFFSET, SW_p, SF and SI with the endpoint excluded. It returns the real component only. Other components remain in the originals.

Raw fid/ser, 3D, inconsistent sizes, ambiguous or unsupported partial/padded layouts, and missing calibration metadata receive explicit failures. They can be processed externally; native coverage does not restrict the common viewer contract. No phasing, baseline correction, normalization, referencing change or Fourier transform is performed. Pulse-program-based names are suggestions, not proof of experiment identity. Override labels as needed.

Check the visible plot against the source: successful decoding proves representation checks, not scientific correctness. Use view settings for presentation issues; correct decoding or processing separately and record the derivation. Preserve existing annotation/comment coordinates when replacing data, or publish a distinct derived dataset.
