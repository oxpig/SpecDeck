# Integral overlays

Read this when adding an integral: choose built-in calculation or a supplied result, then normalization if needed.

An optional `integral` on an agent-authored x-only region annotation projects an integral onto a trace. **The agent chooses the scientific method.** The viewer offers a built-in calculator and accepts results from other calculations or software. It validates the representation, not whether the chosen method is scientifically correct.

For directly integrated regions, display the cumulative curve: use built-in calculation when appropriate, or supply your calculated `curve` with the area. Scalar-only results show a range line and optional value, not a staircase. Integrals have no diamond; record signal observations separately. Hover or select an integral for details.

## Built-in calculation

Omitting `mode` uses `"computed"`. This is a convenience for signed trapezoidal integration, not a requirement for all integrals.

```json
{
  "id": "integral-a",
  "title": "Envelope integral",
  "text": "Complete envelope with a reviewed local baseline.",
  "anchor": {"dataset_id": "proton", "kind": "region", "coordinates": {"x": [6.0, 6.2]}},
  "integral": {"mode": "computed", "baseline": {"kind": "linear", "y": [120, 140]}}
}
```

The calculator uses full-resolution, piecewise-linear data with signed trapezoidal increments over increasing physical x and interpolated boundaries. It preserves negative contributions and rejects gaps crossed by the region. This calculator needs strictly monotonic x; these restrictions **do not apply to the provided mode**.

Choose its baseline explicitly:
- `{"kind":"none"}`: use the supplied signal unchanged.
- `{"kind":"constant","value":120}`: subtract a constant signal offset.
- `{"kind":"linear","y":[120,140]}`: subtract the line between these baseline values at **low x, high x**, irrespective of bound order or display direction.

Record baseline estimation windows/method in annotation details or metadata. Source data stays unchanged. For a different quadrature rule, fitted component, nonlinear baseline, discrete peak sum, acquisition-path integral or vendor integration, use provided mode instead of forcing the input to fit this calculator.

## Agent-provided result

```json
{
  "id": "integral-fit",
  "title": "Fitted component integral",
  "text": "Fitted component area; model and uncertainty are recorded in provenance.",
  "anchor": {"dataset_id": "proton", "kind": "region", "coordinates": {"x": [6.0, 6.2]}},
  "integral": {
    "mode": "provided",
    "method": "Analytic integration of a fitted Lorentzian over the stated interval",
    "area": 13400.5,
    "area_unit": null,
    "provenance": {"software": "Your actual tool/version", "parameters": {}, "description": "Actual fit inputs, baseline treatment and result provenance"}
  }
}
```

Supply finite `area`, explicit `area_unit` (string or null), and a meaningful `method` string. There is no method whitelist. Preserve the calculation's sign and units; explain alternatives such as rectification or fitted-component separation. Additional metadata is retained. Use actual provenance instead of the illustrative placeholders above. The source link remains the annotation's dataset and its source records.

An optional `curve` contains `x` and `cumulative` arrays in physical x and area units. They must have equal lengths (at least two), finite values, and x coordinates within the annotation bounds. The cumulative endpoint change must match `area` within a tolerance of 1e-8 times the larger of `abs(area)` and the largest absolute cumulative change from the start, with a `Number.MIN_VALUE` floor; supply adequate precision. A constant cumulative offset is allowed and removed for display. Coordinate repetition permits discrete jumps. For a returning path, the supplied traversal is preserved. The viewer does not compare the curve to a trapezoidal calculation of the source.

Keep scalar-only results when the method provides no meaningful cumulative curve; do not invent one. Do not substitute expected atom counts for a measured/fitted result.

## Normalization

Normalization is optional and never changes the underlying area or the curve. The built-in reference ratio uses this object on each integral to compare:

```json
"normalization": {
  "reference_id": "integral-a", "value": 1, "unit": "rel.",
  "description": "The 6.0–6.2 ppm region is set to 1.00 for relative comparison, without asserting a proton count."
}
```

The ratio is `area / reference area × value`, using the unnormalized reference area. This helper requires a nonzero, noncancelling reference on the same dataset with matching area units.

For external calibration, a different normalization procedure or another dataset, supply the result directly:

```json
"normalization": {
  "mode": "provided", "value": 1.12, "unit": "H",
  "description": "Explain the actual external calibration and why this scale is justified."
}
```

Provided normalization has no `reference_id`. Use a meaningful unit and explanation. `H` is appropriate only with a justified proton calibration; use relative units for a display reference. Keep measured ratios distinct from inferred integer counts.

## Display and inspection

Curves share one area-to-height scale per dataset and area unit. Zoom, pan, logarithmic display and signal-height controls do not recalculate results. Monotonic curves are oriented to accumulate left to right; positive area rises and negative area falls. Returning paths retain their traversal. No-curve results do not set curve height. Click the curve or label for its area, method and normalization. The eye button toggles integrals with other annotations.

`inspect_report` with `section: "integrals"` returns integral summaries as paginated `records`: `id`, `dataset_id`, `area`, `area_unit`, `origin` (computed/provided), `method`, and optional normalization fields. Supplied values are preserved rather than replaced. To retrieve stored curve coordinates, read `section: "annotations"` with `include_curve_points: true`. Use `write_annotations` with the latest report revision, or `publish_report` for a complete replacement.

For proton NMR, consider integrals after the first view when signal ratios are useful. Choose a method suited to phase/baseline quality, overlap and acquisition conditions. Direct integration of complete envelopes and model-based separation of overlap are both possible; document what was done and any material uncertainty. Numerical integration alone does not establish quantitative acquisition or a proton count. Other trace types do not inherit NMR assumptions.
