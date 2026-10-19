# Viewer package v1

Use this reference when authoring custom arrays or view settings. The package is UTF-8 JSON; opening and updates validate it automatically.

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
  "annotations": [{"id": "region-1", "title": "Unresolved feature", "text": "Broad envelope", "anchor": {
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

Views appear in package order with the supplied `label`. Labels may contain Unicode and need not be unique; filenames belong in source metadata. IDs use letters, numbers, underscore, dot or hyphen; `.` and `..` alone are invalid.

- `line`: continuous traces, including signed DEPT, IR, UV, chromatograms and cyclic voltammetry.
- `sticks`: discrete centroid mass spectra.
- `contour`: a 2D grid, black positive and rose negative contours.
- `heatmap`: a 2D grid with a signed colour map.

Views optionally carry `group_path: ["Small molecules", "Compound 8"]`, outermost group first. Use up to 8 trimmed, nonblank labels of at most 120 characters each. Tabs appear only in their assigned group. Omit `group_path` or use `[]` to leave a tab ungrouped. In grouped reports, ungrouped tabs are accessible through Overview in the group menu. Groups apply equally to spectral, molecule and scheme views and affect navigation only. Names are free text, not IDs or scientific categories. Group order follows first appearance; tabs within each location retain the report's `views` order. Reorder tabs with `update_views` and `view_order`, listing every resulting view ID exactly once. Parent groups can contain their own views as well as subgroups. Regroup with `update_records`, setting or unsetting `group_path`; overview reads include paths.

Each spectrum view has `series: [{dataset_id, label?, style?, display?}]`. Line/stick views can overlay multiple datasets with matching units. For unlike units use separate views or explicitly convert the values and document the transformation. For stacked line/stick views, optional `display: {y_scale, y_offset}` applies `display y = source y × y_scale + y_offset` (defaults 1, 0). Scale must be positive and finite, offset finite; use a linear y axis and each dataset once. This changes presentation only: reuse original datasets and annotations; coordinates, measurements and evidence remain in source units. No automatic normalization. Grid views currently take one dataset. `series.label` names the series in the plot legend; tab labels come from the view.

Spectrum and image views accept `observation_ids`: omit for all observations, use `[]` for none, or list a fixed subset, including integrals. IDs must belong to the view’s data. Evidence remains accessible; selecting an omitted observation temporarily reveals it. Set or unset this field with `update_records`.

Optional `x.range` / `y.range`: finite increasing `[low, high]` pairs in displayed axis units before logarithms, independent of axis direction. These set initial and Reset framing; reuse the original dataset and annotations for focused views. Explicit ranges override automatic padding and `include_zero` on that axis; omitted ranges retain full-data scaling. Ranges must overlap the displayed data and be positive on log axes. Panning and evidence navigation still use the full data extent.

Optional `x`/`y` settings: `direction: "ascending" | "descending"`, `scale: "linear" | "log"`. Ascending x runs left to right; ascending y runs bottom to top. Descending x has high values at the left; descending y has high values at the bottom. Log axes require positive data; linear is the default. Optional `y.show_ticks` controls numerical y labels; by default these appear for grids and traces with known y units. Optional `include_zero: true | false` on either axis controls whether its full window includes zero. The default is true only for a linear trace y axis; log axes cannot include zero. Negative signals are preserved. +/- adjusts signal display without modifying numbers.

Optional `navigation: "x" | "xy"` chooses axes for zoom, pan and focus. Traces default to x, grids to xy. Use xy for parametric traces such as cyclic voltammetry or Nyquist plots; acquisition order remains unchanged. Temporary chat regions use x ranges on traces and xy rectangles on grids.

Contour views optionally accept `contour_levels: [values...]` in the dataset's z units. Supply any finite levels, including negative or zero levels; they are drawn as supplied without normalization or a required threshold estimator. The default uses geometric levels beginning at 12% of the largest absolute signal. The +/- control scales these display levels. Heatmaps currently use a signed square-root colour scale and the strongest absolute sample per screen pixel; these are display approximations, not transformed measurements.

### Plot styling

Styling belongs to the view and never changes measurements or evidence. Use the existing view creation/update operations; omitted fields use defaults.

- Line/stick views: optional `palette: "specdeck" | "tol" | "monochrome" | "plasma"`. Default SpecDeck colours begin with black and teal. Series cycle through colours with solid lines by default; monochrome distinguishes traces by pattern.
- A line/stick series can override `style: {color: "#RRGGBB", line_style, line_width}`. Patterns: `solid`, `dashed`, `dotted`, `dash-dot`, `long-dash`, `dash-dot-dot`. Width is >0 and ≤10 CSS pixels. The legend matches the trace.
- Contours retain solid black positive/red negative defaults. Optional `contour_style: {positive: {color, line_style, line_width}, negative: {color, line_style, line_width}}` overrides either sign independently.
- Heatmaps: optional `color_scale: "teal" | "rose-teal" | "purple-green" | "plasma"`, or an array of 2–32 `#RRGGBB` stops. Default is teal for nonnegative data and rose–white–teal when negatives are present. Custom stops span the full scale. Signed data use a symmetric range with zero at its midpoint; named diverging scales use their positive half for nonnegative data. A sequential scale such as Plasma does not have a neutral white zero.

Apply Plasma through the view fields (for contours, explicit purple/orange sign colours). Annotation classification and molecular element colours are independent.

Example overlay series: `{"dataset_id":"measured","label":"Measured","style":{"color":"#0f766e","line_style":"solid"}}`. No styling fields are required for ordinary viewing.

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

`quantity` is an optional, open string, not an experiment whitelist. Unknown quantities remain usable. Units alone do not identify an experiment: ppm can also mean concentration, and Hz can describe a J dimension, EIS frequency or NMR frequency. Declare known meanings; choose explicit directions for other conventions instead of guessing from labels or sample order. Overlays with conflicting inferred directions need an explicit view direction or separate views. `inspect_report` returns the resolved x/y settings.

- **1D NMR/DEPT:** x chemical shift descends; y intensity increases upwards and retains negative signals.
- **2D NMR:** map direct F2 to x and indirect F1 to y when using the usual layout. Both chemical-shift axes descend, for homonuclear and heteronuclear spectra. A homonuclear self-correlation lies at x = y when the axes share a reference; it rises from bottom left to top right. Different ranges or aspect ratios need not yield a literal 45-degree line. J-resolved ppm/Hz maps reverse the shift axis only by default; describe the J-axis sign convention separately.
- **IR:** wavenumber descends; absorbance or transmittance increases upwards. Absorption bands may point up or down depending on the measured signal; do not invert intensities to make the trace resemble another convention. IR wavelength, UV/Vis and CD wavelength normally increase to the right.
- **Mass spectra/chromatograms:** m/z or retention time increases to the right; intensity upwards. FID time increases to the right. CV sweep order stays intact; impedance uses the labelled imaginary-component sign without silently negating it again.

For source-to-coordinate verification, see [preparation](preparation.md). For observation anchors and markers, see [observations](observations.md).

The browser Print/PDF action prints the active view; automatic multi-page report export is not an MCP tool.

## Image views

Image views use `kind: "image"`, `asset_id` and `alt`. See [preparation](preparation.md) for image/PDF inputs and [observations](observations.md#anchors) for image annotations.

## Molecular views

See [molecules](molecules.md) for molecule views, [schemes](schemes.md) for reaction schemes and [evidence](evidence.md) for molecular assignments.
