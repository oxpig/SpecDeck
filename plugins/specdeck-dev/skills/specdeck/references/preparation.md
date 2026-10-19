# Native spectrum preparation

Read this for reader coverage and preparation failures. Select the processing version explicitly.

For raw-only inputs, choose suitable processing and record its parameters and limitations; a labelled FID view is acceptable while processing continues. For image/PDF-only spectra, retain PNG, WebP or static SVG in an [image view](contract.md#image-views); render PDF pages first. Numerical plotting requires arrays or explicitly labelled approximate digitization. Do not invent format semantics or undertake unbounded reverse-engineering.

A returned batch is `ready` when all selected inputs load, `partial` when some load, and `failed` with `package_path: null` when none load. Report each omitted input’s reason; never describe partial as complete. Per-source failures include `code` and `message`. Unsupported formats should normally go straight to external preparation, without probing this tool.

Runtime setup and repair are described in [scientific runtime](science-runtime.md).

Repeated preparation creates distinct dataset IDs without overwriting report state or original files.

Verify coordinate–sample correspondence; transpose or reverse grids and coordinate vectors together. For processed NMR, check axis assignment, FFT sign/centering, quadrature and referencing against source metadata or an independent feature. Record derivation and uncertainty; never alter data to force an expected diagonal or structure. When host inspection is available, check labelled endpoints and a known feature’s coordinates in each rendering used. Separate display settings from processing; preserve existing annotation coordinates when replacing data, or create a distinct derived dataset.
