# Viewer package v1

The package is UTF-8 JSON. Use `validate_report` for a separate numerical integrity check when useful; opening and updates validate automatically. All paths below refer to this plugin, not the original SpecDeck. Use the SpecDeck2 MCP tools described in [MCP workflow](mcp.md).

## Minimal signed trace

```json
{
  "format": "specdeck-viewer-v1",
  "id": "my-report",
  "title": "My experimental data",
  "sources": [{"id": "original", "path": "/absolute/path/to/original.csv", "sha256": "actual-file-sha256-here"}],
  "datasets": [{
    "id": "trace-a", "kind": "trace", "source_ids": ["original"],
    "axes": {"x": {"label": "Wavenumber", "unit": "cm⁻¹", "quantity": "ir_wavenumber"}, "y": {"label": "Intensity", "unit": null}},
    "data": {"x": [4000, 3000, 2000, 1000], "y": [0.1, 0.5, -0.1, 0.2]},
    "processing": {"description": "Decoded source columns without smoothing or normalization"}
  }],
  "views": [{
    "id": "infrared", "label": "IR — sample A", "kind": "line",
    "series": [{"dataset_id": "trace-a"}]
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

Views appear in package order, with exactly the supplied `label`. IDs use letters, numbers, underscore, dot or hyphen; `.` and `..` alone are reserved URL segments and are not IDs. Labels may contain Unicode and need not be unique. The agent authors the display name independently of source filenames: prefer experiment-first labels such as `¹H NMR`, `NOESY · crude mixture` or `IR · product`, using only known context. For several samples, include a concise sample identifier; for repeated experiments, include a distinguishing condition or acquisition identifier when needed. Preserve full filenames and paths in source metadata. These are presentation guidelines, not validation rules.

- `line`: continuous traces, including signed DEPT, IR, UV, chromatograms and cyclic voltammetry.
- `sticks`: discrete centroid mass spectra.
- `contour`: a 2D grid, black positive and rose negative contours.
- `heatmap`: a 2D grid with a signed colour map.

Each view has `series: [{dataset_id, label?}]`. Line/stick views can overlay multiple datasets with matching units. For unlike units use separate views or explicitly convert the values and document the transformation. Grid views currently take one dataset. `series.label` names the channel in the comment selector; tab labels come from the view.

Optional `x`/`y` settings: `direction: "ascending" | "descending"`, `scale: "linear" | "log"`. Ascending x runs left to right; ascending y runs bottom to top. Descending x has high values at the left; descending y has high values at the bottom. Log axes require positive data; linear is the default. Optional `y.show_ticks` controls numerical y labels; by default these appear for grids and traces with known y units. Optional `include_zero: true | false` on either axis controls whether its full window includes zero. The default is true only for a linear trace y axis; log axes cannot include zero. Negative signals are preserved. +/- adjusts signal display without modifying numbers.

Optional `navigation: "x" | "xy"` chooses axes for zoom, pan, focus and region selection. Traces default to x, grids to xy. Use xy for parametric traces such as cyclic voltammetry or Nyquist plots; acquisition order remains unchanged. Human point comments on traces snap to the nearest sample along the navigation axes (x only for ordinary traces, both axes for xy plots). On an x-only grid, region comments cover the visible y extent.

Contour views optionally accept `contour_levels: [values...]` in the dataset's z units. Supply any finite levels, including negative or zero levels; they are drawn as supplied without normalization or a required threshold estimator. The default uses geometric levels beginning at 12% of the largest absolute signal. The +/- control scales these display levels. Heatmaps currently use a signed square-root colour scale and the strongest absolute sample per screen pixel; these are display approximations, not transformed measurements.

### Axis conventions and verification

Declare a known physical quantity in each dataset axis, for example:

```json
"axes": {
  "x": {"label": "F2, 1H", "unit": "ppm", "quantity": "nmr_chemical_shift"},
  "y": {"label": "F1, 1H", "unit": "ppm", "quantity": "nmr_chemical_shift"},
  "z": {"label": "Intensity", "unit": null}
}
```

The runtime resolves defaults once for MCP inspection and browser rendering (including browser print). Omit a view direction to use the convention. An explicit direction takes precedence, including a user-requested alternative. Tab names do not control scientific behaviour.

| Axis meaning | Default direction | Expected display |
| --- | --- | --- |
| `nmr_chemical_shift` | descending | High shift at left on x, at bottom on y |
| `ir_wavenumber` | descending | High wavenumber at left on the usual x axis |
| Other or unspecified quantity | ascending | x increases rightwards, y increases upwards |

`quantity` is an optional, open string, not an experiment whitelist. Unknown quantities remain usable. Units alone do not identify an experiment: ppm can also mean concentration, and Hz can describe a J dimension, EIS frequency or NMR frequency. Declare known meanings; choose explicit directions for other conventions instead of guessing from labels or sample order. Overlays with conflicting inferred directions need an explicit view direction or separate views. `inspect` returns the resolved x/y settings.

- **1D NMR/DEPT:** x chemical shift descends; y intensity increases upwards and retains negative signals.
- **2D NMR:** map direct F2 to x and indirect F1 to y when using the usual layout. Both chemical-shift axes descend, for homonuclear and heteronuclear spectra. A homonuclear self-correlation lies at x = y when the axes share a reference; it rises from bottom left to top right. Different ranges or aspect ratios need not yield a literal 45-degree line. J-resolved ppm/Hz maps reverse the shift axis only by default; describe the J-axis sign convention separately.
- **IR:** wavenumber descends; absorbance or transmittance increases upwards. Absorption bands may point up or down depending on the measured signal; do not invert intensities to make the trace resemble another convention. IR wavelength, UV/Vis and CD wavelength normally increase to the right.
- **Mass spectra/chromatograms:** m/z or retention time increases to the right; intensity upwards. FID time increases to the right. CV sweep order stays intact; impedance uses the labelled imaginary-component sign without silently negating it again.

Before choosing display direction, verify coordinate-to-sample correspondence: grid `z[j * nx + i]` belongs to `(x[i], y[j])`. Array order is independent of display order. If import requires a transpose or reversal, transform the matrix and coordinate vectors together. Check axis assignment, FFT sign/centering, quadrature decoding and frequency referencing against source metadata or an independently known feature. Record processing uncertainty. Never shift, mirror or re-reference raw-derived data merely to force a diagonal or agree with an expected structure.

After launch, inspect labelled endpoints and a known feature in both contour and heatmap modes when used. Verify clicked/commented coordinates at that feature. A visually plausible diagonal does not establish phase-sensitive processing or absolute referencing.

Conventions: [nmrglue's 2D plotting example](https://nmrglue.readthedocs.io/en/latest/examples/plot_2d_spectrum.html) uses descending x and y limits; [Oxford NMR processing guidance](https://nmr.chem.ox.ac.uk/files/2dacquisitionandprocessingpdf) describes F2/F1 layout and phase-sensitive processing.

## Evidence and human comments

Annotations have unique IDs, text, and an anchor. A point uses `coordinates: {x: [value]}`; a region uses `{x: [low, high]}`. Add a corresponding y point/range for grids; y is optional for traces. Coordinates must lie inside the dataset. These are data coordinates, never screen pixels. Points and regions display as solid diamonds; repeated clicks cycle coincident markers. Optional `marker: {placement: "above" | "below" | "at" | "auto"}` changes presentation only. Default `auto` offsets x-only trace markers toward the strongest signed signal; anchors with explicit y coordinates stay at those coordinates (or the centre of a region). `above`/`below` place a diamond outside the trace region or offset it from an explicit y anchor; `at` removes the offset. Use explicit point x/y coordinates when the marker should sit at a particular data location. Recorded bounds, evidence links and integral calculations are unchanged. Integral annotations use their curve instead of a diamond; value labels are off by default and can be shown above the curve from Display settings. Optional `marker.tone: "warning"` uses the original opaque red diamond with an inset white diagonal slash (for example, solvent, impurity, uncertain or artifact observations); explain the reason in the annotation text. Omitted/default tone uses teal. Tone is presentation only: it does not classify resonances or change evidence. The viewer can hide warning annotations.

Region annotations on continuous traces can optionally define an `integral`; see [integral overlays](integrals.md) for baseline, normalization, computed measurements and display behavior.

With the pencil active, an amber dashed vertical guide previews x on ordinary traces. Grids and traces with xy navigation show a crosshair with both axis labels and units. Trace point previews and clicks share nearest-sample selection along the navigation axes in displayed coordinates; grids use the cursor coordinate. During a region drag the guide follows the region boundary without snapping. Guides are transient and excluded from print/PDF.

Human comments are created/edited in the viewer. The server assigns their IDs, timestamps and dataset or molecule fingerprints. Molecular comments use `anchor: {kind: "molecule", molecule_id, atom_ids?}`; see [molecules](molecules.md). Read them with `read_comments`. They are persisted outside the package in the session state directory. `open_report` returns that directory; `state_dir` chooses a location. Its `server.json` records the exact session URL for reopening or handing a view to another agent. Retain this directory to preserve comments across restarts.

`open_report` opens the native MCP App and returns a persistent `report_id`. Use MCP update tools with that ID and the current revision; reopening does not publish edits. The host owns panel lifetime. Reports and human comments persist when panels close, and multiple MCP connections share the same report library. See [MCP workflow](mcp.md).

Initial opening and accepted updates persist a self-contained snapshot in the state directory, reused on restart. Edits to the original input file do not overwrite that revision. Use a new state directory for a separate report. Every MCP update requires `expected_revision` from inspection or the last successful update; stale writes are rejected.

The built-in browser Print / PDF action prints the active view. A composed multi-page report generator is a subsequent feature.

## Molecular views

Optional `molecules` records and `kind: "molecules"` or `kind: "scheme"` views use
the [SMILES molecule contract](molecules.md). Molecular-only reports may omit
`datasets`, `sources` and `views`; a molecular overview is generated when needed.
Spectral annotations may have optional explicit molecular `targets`.
