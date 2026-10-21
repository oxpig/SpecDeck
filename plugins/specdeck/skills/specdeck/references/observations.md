# Observations

Read this for annotation fields, anchors and marker placement. For shared identities and molecular assignments, see [evidence](evidence.md); for integration, see [integrals](integrals.md).

## Fields

Annotations require unique IDs, nonblank `title` and `text`, and an `anchor`. Optional `explanation` must be nonblank. These display fields are plain text; line breaks are preserved. `details` is inspectable but not displayed; it accepts any non-null JSON value, including nested nulls and empty values.

`title`: main finding. `text`: compact measurements or key evidence. `explanation`: interpretation or qualification when useful.

Illustrative presentation fields (IDs, anchors and evidence omitted here):

| Case | `title` | `text` | Optional `explanation` |
| --- | --- | --- | --- |
| Proton NMR | Ring methylene | Triplet · J = 5.84 Hz · approximately 2H | Consistent with the ring N–CH₂ group. |
| HSQC | Boc methyl H–C correlation | Positive phase | Connects the tert-butyl proton and carbon signals. |
| Calculated PXRD | Calculated (001) reference | d = 5.628 Å | Literature structure; arbitrary intensity. |
| Kinetics | Provisional binding estimate | Kᴅ = 1.29 µM | Correlated residuals; model uncertainty. |
| HRMS | Protonated molecule · [M+H]⁺ | m/z 247.13350 · calc. 247.13287 · +2.56 ppm | Consistent with protonated C₁₅H₁₈O₃. |
| LCMS | Sodium adduct of the hydroxy candidate | tᵣ 1.28 min · [M+Na]⁺ · extracted m/z 191.0423 | Coelutes with the candidate’s protonated ion. |
| LCMS · unresolved component | Unresolved higher-mass component | tᵣ 2.75 min · extracted m/z 337.1159 | Elutes separately from the hydroxy candidate. |
| MS · isotope peak | ³⁷Cl peak of the protonated molecule | [M+H]⁺ · M+2 · Δm/z 1.997 · 32% of M | Consistent with the ³⁷Cl counterpart of [M+H]⁺. |

Keep structured measurements on the observation. Spectral coordinates are already displayed from the anchor; repeat only when informative, such as a fitted centre within a region. Image coordinates are not displayed. No experiment-specific text templates or length limits apply.

Classification is authored, not inferred from prose or molecule links; it is independent of assignment certainty and visibility.

## Anchors

Spectral anchors use `dataset_id` and data coordinates within the dataset bounds. Points use `kind: "point", coordinates: {x: [value]}`; regions use `kind: "region", coordinates: {x: [low, high]}`. Grids require corresponding y coordinates; traces may omit y.

Image anchors use `asset_id` and normalized x/y coordinates in [0,1], with origin top-left and y increasing downward. Both axes are required; points use one value per axis, regions two.

## Markers

`marker.placement` changes display only. Choose `above` for upward peaks and `below` for troughs, including positive-valued IR minima: use signal shape, not absolute intensity sign. These positions sit outside a trace region or offset an explicit y anchor. Default `auto` offsets x-only trace markers toward the strongest signed signal; explicit-y anchors remain at their coordinates or region centre. `at` removes the offset; use explicit point x/y to mark a specific data location. Repeated clicks cycle coincident markers. Placement leaves bounds, evidence and integral calculations unchanged.
