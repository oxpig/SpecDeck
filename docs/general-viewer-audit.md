# General viewer audit — 25 September 2026

SpecDeck2 projects agent-prepared numerical data and coordinate-anchored explanations. Scientific methods belong to the agent; the runtime checks whether the projection can be represented faithfully. The original SpecDeck supplies visual identity, not a required NMR analysis model.

## Review and changes

Reviewed the package loader and validation, presentation defaults, server and persistence, CLI, plot geometry, browser interactions, integral overlays, styles, plugin manifest, skill and references, tests and development fixture builder.

| Area | Finding and decision |
| --- | --- |
| Trace interaction | Grid versus trace was also deciding whether y could be navigated. Added optional view navigation x/xy for zoom, pan, focus and region selection. Parametric traces now support both axes without changing sample order. |
| Initial range | Every linear trace included y=0. Added per-axis include_zero so an agent can retain a narrow measured range. Defaults preserve existing spectra. Log axes cannot include zero. |
| Contours | Rendering always selected geometric levels from 12% of maximum absolute signal. Added absolute contour_levels in z units; signs and zero levels are allowed. Default policy remains an optional display convenience. |
| Axis direction | Known quantities supply conventional defaults, explicit settings override them, and unknown quantity strings remain valid. No inference from tab names or ppm units alone. Retained. |
| Integrals | Earlier work already separated an optional trapezoidal calculator from externally supplied areas and curves. The viewer does not require agreement with its calculator. Retained; representation checks do not validate chemistry. |
| Observations | Free text and coordinate anchors already support arbitrary explanations. No extra experiment-specific observation fields or required scientific catalogue added. |
| Provenance | Source records and processing metadata are retained; original files are not opened or authenticated by the viewer. Array-file checksums are verified when supplied. Dataset fingerprints preserve the data beneath human comments. Retained. |
| Skill | Shortened the root instructions and retained schemas and scientific display examples in references. Preserved the user's explicit display-before-analysis requirement. Scientific method selection remains with the agent. |
| Plugin architecture | The existing CLI and packaged skill cover this local workflow. No MCP server, dependency framework or mandatory workflow engine added. |
| Styling | Removed 368 unused lines for molecule, assignment and correlation UI from the original viewer. Active typography, controls, solid diamonds and inspector styling are retained. |
| Fixture builder | Vendor-specific choices are development examples outside the installed plugin, not an intake whitelist. No universal-reader claim. |

## Deliberate current boundaries

The small rendering vocabulary is line, sticks, contour and heatmap. Traces preserve irregular/repeated/non-monotonic x and allow null y gaps. Grids are finite rectilinear row-major arrays with monotonic coordinate vectors. Unstructured meshes, volumes, 3D molecules, error bars and independent secondary axes need future renderer work; accepting an arbitrary format name would not implement them.

Overlays share units because they share one coordinate axis. Grid views currently display one dataset. Agents can prepare converted/derived datasets with provenance, rather than silently treating unlike units as comparable.

Trace display reduction retains extrema and acquisition order; measurements use full arrays. Heatmaps currently use signed square-root colour mapping and maximum-absolute pixel aggregation, which favour visible weak features and narrow peaks. They are display approximations, not analysis results. A different colour/aggregation contract should be added when a real use case needs it, rather than introducing an unrestricted renderer API now.

Signal controls adjust amplitude/contour display and can be hidden in display settings. Annotations remain free text; richer measurement tables or other visual primitives can be introduced when needed without enforcing a chemistry ontology.

The HTTP body limit and local-origin/session checks are resource and access boundaries. Atomic publication and stable comment references protect user work; they do not judge a chemical interpretation. Browser print exports the active view; composed multi-page reporting and mobile projection remain future work.

## Guidance and verification

OpenAI's [Build skills](https://developers.openai.com/plugins/build/skills) guidance calls for a focused user goal, a precise trigger, concise instructions and conditional supporting references. It explicitly permits skills without MCP when packaged instructions/resources suffice. The [plugin concepts](https://developers.openai.com/plugins/concepts/plugins) guidance supports starting with the smallest useful plugin. These guide the packaging; scientific display conventions are a separate concern.

Validation: 30 Node tests pass, including returning-path data preservation, display-independent fingerprints, log/zero rejection, and exact negative/zero/positive contour coordinates. JavaScript syntax, whitespace, plugin manifest and skill validation pass. Browser checks cover two-axis trace zoom and saved region coordinates, absolute contours, and x-only grid regions spanning the visible y range. Skill text was reviewed and schema-validated; no new independent-agent activation evaluation was run during this audit.

The refreshed installed plugin was also checked against the live gallery: NOESY retains the conventional diagonal, proton integral styling is preserved, and real CV data zooms on both axes. CV and Nyquist now explicitly request xy navigation. All 29 datasets, 256 annotations, sources and the existing human comment were verified unchanged.
