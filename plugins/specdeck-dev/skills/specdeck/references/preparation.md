# Native spectrum preparation

Read this for reader coverage and preparation failures. Use prepare_spectra after selecting individual datasets. The agent unpacks archives and discovers files outside MCP. Inputs are explicit; this tool neither searches a sample tree nor selects a processing version.

Prefer processed spectra for immediate display. For raw-only inputs, choose suitable processing and record its parameters and limitations; a labelled FID view is acceptable while processing continues. For image/PDF-only spectra, retain PNG, WebP or static SVG in an [image view](contract.md#image-views); render PDF pages first. Numerical plotting requires arrays or explicitly labelled approximate digitization. Do not invent format semantics or undertake unbounded reverse-engineering.

For ZIP files, use host utilities or the supplied Python's standard library: `node <plugin-root>/scripts/science.mjs python -m zipfile -l archive.zip` lists contents; `-e archive.zip destination` extracts to a separate directory.

The optional output_dir is an absolute parent for a new unique directory. Otherwise output is retained in SpecDeck application data. The result contains package_path and one indexed result per input. Status ready means all selected inputs loaded; partial means only some loaded; failed has package_path null. Report omissions; never describe partial as complete. Per-source failures include a code and actionable message. Unsupported formats should normally go straight to external preparation, without probing this tool.

Runtime setup and repair are described in [scientific runtime](science-runtime.md).

Prepared documents use the same contract as external Python output. Repeated preparation creates distinct dataset IDs and does not overwrite report state or original files.

## Example: selected inputs to a visible report

1. After discovering inputs with host tools, call `prepare_spectra`:

```json
{"sources":[{"format":"bruker-pdata","path":"/data/sample/1/pdata/1","label":"¹H NMR"},{"format":"bruker-pdata","path":"/data/sample/6/pdata/1","label":"HSQC"}],"title":"Sample spectra"}
```

2. Read `structuredContent.result`. If status is `ready` or `partial`, call `open_report` with its actual `package_path`:

```json
{"package_path":"<package_path returned by prepare_spectra>"}
```

For `partial`, show the loaded spectra and report each omitted input's reason. For `failed`, there is no package to open; address the reported cause or prepare the data externally without inventing missing metadata.

3. Retain the returned `report_id` for updates. When useful, `inspect_report` sections `datasets` and `views` provide numerical bounds and resolved directions. Opening already validates the data; there is no separate mandatory validation call.

For unsupported formats or custom processing, write a document using the [array contract](contract.md) in a separate writable directory with the [scientific launcher](science-runtime.md), then enter the same sequence at `open_report`. Native decoding is an optional convenience. To extend an already open report, use `add_datasets` with the prepared path and current revision instead of opening another viewer.

Verify coordinate–sample correspondence; transpose or reverse grids and coordinate vectors together. For processed NMR, check axis assignment, FFT sign/centering, quadrature and referencing against source metadata or an independent feature. Record derivation and uncertainty; never alter data to force an expected diagonal or structure. When host inspection is available, check labelled endpoints and a known feature’s coordinates in each rendering used. Successful decoding does not establish scientific correctness. Separate display settings from processing; preserve existing annotation coordinates when replacing data, or create a distinct derived dataset.

## Reader: bruker-pdata

Select the exact processed directory containing 1r or 2rr, procs and (for 2D) proc2s. Acquisition parameters at the conventional ../../acqus and ../../acqu2s locations are optional and used for labels. The reader records checksums for every consumed file. It supports int32 and float64, both byte orders, and regular submatrix layouts reconstructed by nmrglue. It applies the recorded NC_proc scale, preserves signs, and derives ppm from OFFSET, SW_p, SF and SI with the endpoint excluded. It returns the real component only. Other components remain in the originals.

Raw fid/ser, 3D, inconsistent sizes, ambiguous or unsupported partial/padded layouts, and missing calibration metadata receive explicit failures. They can be processed externally; native coverage does not restrict the common viewer contract. No phasing, baseline correction, normalization, referencing change or Fourier transform is performed. Pulse-program-based names are suggestions, not proof of experiment identity. Override labels as needed.

## SpectralWorks LC–MS

Use exact files with format `spectralworks-swx` or `spectralworks-swrx`. Select both explicitly when both are supplied; no companion search or archive extraction occurs.

`spectralworks-swx` supports the checked directory-based header layout and compressed float64 centroid scans. It preserves all nonempty scans, per-channel TIC/BPC, retention times in minutes, and channel labels. Suggested views show each channel's chromatograms and a scan at its highest stored TIC; this is a display default, not a component assignment. Empty scans are recorded in diagnostics without invented points. Section 9 auxiliary vectors are retained with unknown units/identity. Other uninterpreted sections remain in the source and are reported.

`spectralworks-swrx` supports the checked MessagePack root/channel/peak array layout. Stored chromatograms and peak-associated spectrum fields 27/31 are preserved. They are vendor-processed results, potentially selected subsets; do not describe them as complete raw scans or infer processing algorithms. The reader does not automatically match these files to SWX scans. Unknown layouts receive explicit unsupported results. These are layout-scoped readers, not a claim of support for every vendor version.

Results include `dataset_count`, `view_count`, a compact `summary`, `warnings` and `diagnostics_path` per loaded input. The diagnostics file lists dataset IDs, channel/scan metadata, array hashes and validation results. SWX TIC/BPC comparisons are representation-specific consistency checks; differences are reported without altering either stored chromatograms or scans. Files larger than 512 MiB, more than 20,000 scans or 20 million centroid pairs need external preparation.

Inspect the prepared report/diagnostics for dataset IDs. Use `update_views` to create or replace views, or reorder them with `view_order`; use `update_records` for field edits. `replace_report` replaces the entire report. No chromatogram-to-scan interactive selector is implied by storing the scans.

Example input:

```json
{"sources":[{"format":"spectralworks-swx","path":"/data/sample.swx"},{"format":"spectralworks-swrx","path":"/data/sample.swrx"}],"title":"Sample · LC–MS"}
```
