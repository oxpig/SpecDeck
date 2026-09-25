# First viewer milestone — 25 September 2026

## Real-data fixtures

`scripts/build-development-gallery.py` creates 28 datasets in 23 views. Numerical
files remain outside Git. Original files are read without modification and their
SHA-256 hashes are recorded. Arrays are written little-endian float64 with
checksums. All values are finite; raw grid dimensions are retained.

| Case | Verification purpose |
| --- | --- |
| Bruker 1H and 13C | Full-resolution traces and descending ppm |
| DEPT-135 | 32,768 points; min -1,280,562.53125, max 4,524,463.59375; negative signal preserved |
| COSY / HMBC | 1024×1024 deposited processed matrices |
| Edited HSQC | 2048×4096 deposited matrix; positive and negative contours |
| J-resolved | 128×8192, ppm vs Hz, contour and heatmap views |
| NMRPipe | 360×67 processed grid, unequal axes |
| 2D NOESY | Genuine NP-MRD NP0352049 raw acquisition; explicitly provisional magnitude reconstruction |
| JEOL JDF | Original FID and explicitly provisional magnitude FFT |
| LC–MS | Sample and reference TICs separated, centroid scan as sticks, stored ordering retained |
| FTIR | Two numerical exports; descending wavenumber; unknown signal units remain unknown |
| UV–Vis | Single trace and seven timepoints, including negative baseline values |
| Circular dichroism | Positive and negative signal, ascending wavelength |
| Cyclic voltammetry | Potential/current loop preserves acquisition order |
| Impedance | Nyquist and log/log Bode views, no double-negation of stored −Z″ |

The NOESY acquisition is a genuine two-dimensional `noesygpphpp` experiment
with FnMODE 5 (States-TPPI), distinct from the corpus's 1D NOESY-presaturation
experiment. The fixture removes digital-filter delay, decodes quadrature,
applies stated windows and computes a 256×2048 magnitude transform. This is a
viewer fixture; phase-sensitive reconstruction and independent calibration
have not been established. JEOL previews have analogous limitations documented
in the package. These tests demonstrate representation and navigation, not
scientific assignment accuracy or universal vendor support.

## Automated checks

`node --test tests/*.test.mjs` exercises numerical integrity, binary length and
checksum validation, file boundaries, negative values, reversed sweep order,
invalid axes/shapes/anchors, mixed-unit overlays, signed grid geometry,
peak-preserving trace reduction, and the HTTP comment/publication lifecycle.
The latter includes browser-independent create/edit/delete, restart persistence,
tab renaming/reordering, stale-revision rejection, failed-update atomicity and
protection against changed data beneath comments.

## Independent skill tests

Two separate GPT-6 Luna agents at medium reasoning received the skill and
realistic requests without implementation guidance:

1. Loaded a semicolon-delimited FTIR file, supplied the requested custom tab
   label, preserved all 1,906 numerical pairs exactly and left unspecified
   intensity units unknown. Validation, launch and HTTP comparison succeeded.
2. Created a synthetic signed 4×3 grid with unequal axes and a negative 1D
   trace, anchored an observation, then published renamed/reordered tabs.
   Both dataset fingerprints remained unchanged.

Both encountered sandbox loopback permissions. A narrow operational note was
added to the skill explaining `listen EPERM`/`connect EPERM`, without imposing
a new analytical sequence. Their tests did not operate the browser. Browser
interaction and visual verification were performed by the primary agent.

The original SpecDeck shell styles and control placement are reused. Scientific
state and rendering coordinate transforms are new and generic. Exact pixel
parity across every original molecular/assignment state is not claimed; those
states are outside the first viewer milestone.

## Installed-build browser verification

All 23 real-data views were opened in the installed plugin from outside the
checkout, with no browser console errors or warnings. Visual checks covered
DEPT negative peaks, signed HSQC contours, genuine NOESY, multiple other 2D
grids, IR, mass sticks, cyclic sweeps, logarithmic axes and UV channel legends.
A browser-created negative DEPT point comment was read back through the CLI
with the exact stored coordinate and intensity. An HSQC region comment was
created, focused, edited and recovered after browser reload. Two-dimensional
box zoom was checked visually. Automated tests additionally verify persistence
after server restart and atomic update rejection. Seven automated tests pass.

Heatmap labels, quantitative y labels and multitrace legends were corrected
after visual testing. Heatmaps retain the strongest signed sample per display
cell; line overviews retain extrema and acquisition order, with original local
samples used on zoom. Large grid arrays use binary HTTP transport.

The local development plugin is installed as `specdeck-dev@personal`; use a
new Codex task to load its skill into the agent context. No MCP is configured.

## Axis convention correction

The initial smoke checks missed reversed 2D NMR y axes and CD wavelength. See
[the axis audit](axis-conventions-audit.md) for root cause, corrected runtime
defaults, numerical correspondence checks and the expanded 12-test suite.

## Visual style audit

The inspector was compared with the original SpecDeck CSS and rendered component
reference. Point annotations now use solid diamonds in both selection states.
The original centered empty state, compact headings, coordinate rows, comment
body, tooltips and editor controls replace the initial generic evidence cards.
Heading, body and coordinate font family, size, weight, line height and spacing
were compared through browser computed styles and match the original rules.
Human comments retain the original orange title and badge; agent observations
use the existing teal. Provenance is collapsed by default and uses readable
fields rather than raw JSON.

Browser checks covered selected/unselected DEPT markers, human comment creation
and editing, tooltips, provenance expansion and the narrow viewer layout.
The existing 12 automated tests and frontend syntax/whitespace checks pass.
