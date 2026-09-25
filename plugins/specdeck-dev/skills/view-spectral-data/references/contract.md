# Viewer package v1

The package is UTF-8 JSON. Run `validate --package FILE` for numerical integrity before launching. All paths below refer to this plugin, not the original SpecDeck. The CLI provides `help`, `example`, `inspect`, `validate`, `launch`, `serve`, `comments`, `publish`, and `stop`.

## Minimal signed trace

```json
{
  "format": "specdeck-viewer-v1",
  "id": "my-report",
  "title": "My experimental data",
  "sources": [{"id": "original", "path": "/absolute/path/to/original.csv", "sha256": "actual-file-sha256-here"}],
  "datasets": [{
    "id": "trace-a", "kind": "trace", "source_ids": ["original"],
    "axes": {"x": {"label": "Wavenumber", "unit": "cm⁻¹"}, "y": {"label": "Intensity", "unit": null}},
    "data": {"x": [4000, 3000, 2000, 1000], "y": [0.1, 0.5, -0.1, 0.2]},
    "processing": {"description": "Decoded source columns without smoothing or normalization"}
  }],
  "views": [{
    "id": "infrared", "label": "IR — sample A", "kind": "line",
    "series": [{"dataset_id": "trace-a"}],
    "x": {"direction": "descending"}
  }],
  "annotations": [{"id": "region-1", "text": "Region to inspect", "anchor": {
    "dataset_id": "trace-a", "kind": "region", "coordinates": {"x": [1800, 2100]}
  }}]
}
```

Use actual source paths and checksums, not the illustrative checksum above. Source records are provenance metadata; the viewer does not open those original files. For generated data use `sources: []`, `source_ids: []`, and explicitly identify the data as synthetic in `processing`.

## Numerical arrays

`trace` datasets have equally sized `data.x` and `data.y`. Coordinates can be ascending, descending, irregular, repeated or non-monotonic. Row order is preserved. `null` in a trace's y array is a gap; x must remain finite. All other numerical values must be finite JSON numbers.

`grid` datasets have `data.x`, `data.y`, and flattened `data.z`. Grid axes must each contain at least two strictly monotonic coordinates. `z[j * x.length + i]` is the signal at `(x[i], y[j])`; this remains true for descending axes. Provide labels and units for x, y and z. Signed grids retain both signs.

Any array can instead be a file descriptor:

```json
{"file": "arrays/signal.f64", "dtype": "float64-le", "length": 32768, "sha256": "actual-sha256"}
```

Supported binary types are little-endian float64 and float32 (`float64-le`, `float32-le`). Files must be inside the package directory, with exact byte lengths. The checksum is optional but verified when present. Binary NaNs are rejected; use inline nulls to encode trace gaps. Large arrays should use files to keep authoring manageable. Ship the JSON and its array files together.

## Views

Views appear in package order, with exactly the supplied `label`. IDs use letters, numbers, underscore, dot or hyphen. Labels may contain Unicode and need not be unique.

- `line`: continuous traces, including signed DEPT, IR, UV, chromatograms and cyclic voltammetry.
- `sticks`: discrete centroid mass spectra.
- `contour`: a 2D grid, black positive and rose negative contours.
- `heatmap`: a 2D grid with a signed colour map.

Each view has `series: [{dataset_id, label?}]`. Line/stick views can overlay multiple datasets with matching units. For unlike units use separate views or explicitly convert the values and document the transformation. Grid views currently take one dataset. `series.label` names the channel in the comment selector; tab labels come from the view.

Optional `x`/`y` settings: `direction: "ascending" | "descending"`, `scale: "linear" | "log"`. Defaults are ascending and linear. Ascending x runs left to right; ascending y runs bottom to top. Log axes require positive data. For conventional 2D NMR put x descending and y ascending (high ppm at top). Optional `y.show_ticks` controls numerical y labels; by default these appear for grids and traces with known y units. A trace's initial y window includes zero and negative signals; +/- adjusts signal display without modifying numbers.

## Evidence and human comments

Annotations have unique IDs, text, and an anchor. A point uses `coordinates: {x: [value]}`; a region uses `{x: [low, high]}`. Add a corresponding y point/range for grids; y is optional for traces. Coordinates must lie inside the dataset. These are data coordinates, never screen pixels.

Human comments are created/edited in the viewer. The server assigns their IDs, timestamps and data fingerprints. Read them via `comments --url FULL_URL`. They are persisted outside the package in the session state directory. CLI launch reports that directory; `--state DIR` chooses a durable location. Retain this directory to preserve comments across restarts.

`launch --package FILE` starts a background server and returns JSON with a full `url`; open that URL including its session path. Repeating launch reuses an active server for the same state directory. It does not publish edits: use `publish` for that. `serve` runs in the foreground. `stop --url URL` stops the viewer without deleting comments. Only one server may own a state directory.

After `publish`, a snapshot of the accepted package is stored in the state directory and reused on restart. Edits to the initial input file do not overwrite that accepted revision. To start a separate report use a new state directory. `publish --revision HASH` can require a known revision (obtained from `inspect --url FULL_URL`); an incompatible revision is rejected. Without this option, publish reads the live revision immediately before its update.

The built-in browser Print / PDF action prints the active view. A composed multi-page report generator is a subsequent feature.
