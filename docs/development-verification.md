# First viewer milestone — 25 September 2026

Historical verification notes; installation and runtime instructions are in [README](../README.md).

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

At this milestone the development installation used the personal marketplace without MCP. The current plugin uses `specdeck@specdeck` with a bundled MCP server.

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

## Display-first skill

The existing `specdeck` skill now treats supplied experimental uploads,
archives and file/directory paths as intake triggers, including analysis-only
requests. It requires numerical preparation, launch, a visible browser view and
source-to-display checks before scientific interpretation. Initial packages need
no assignments or observations. Raw processing is allowed for display, with
provenance; unavailable files and image-only spectra are reported explicitly.
The user's explicit choice of another viewer or no viewer takes precedence.

The implementation follows [OpenAI's skill authoring guidance](https://learn.chatgpt.com/docs/build-skills):
front-loaded description, one focused skill, progressive disclosure, imperative
steps and explicit inputs/outputs. `agents/openai.yaml` declares automatic
invocation and a targeted example prompt. [Astra guidance](https://developers.openai.com/api/docs/guides/latest-model#gpt-6-astra-behavior)
emphasises sensitivity to skill instructions; the mandatory order is confined to
this intake workflow. Implicit selection remains model-driven and is not a
host-enforced upload event.

An independent GPT-6 Luna Medium description-routing review covered ten prompts:
NMR identification, a contextual experimental archive, LC-MS quantification,
conceptual NOESY, parser maintenance, an invoice CSV, existing viewer comments,
an explicit skip-view request, cyclic voltammetry and a spectrum PDF. It routed
experimental intake and existing viewer work to the skill, excluded conceptual,
software and invoice tasks, and preserved the user override and PDF limitation.
This was a simulated selection review, not proof of automatic host invocation.

A separate Luna Medium forward test received the skill and one real IR CSV.
Its report preserved all 1,798 source pairs exactly, correct SHA-256 and unknown
intensity units. However, the test exposed two workflow failures: it computed a
peak inventory before launch, and its subagent browser could not expose the tab
to the human. It also supplied the URL only in its final analytical answer.
The skill was tightened to defer peak inventories, require a pre-analysis viewer
link, and hand off to the parent when a subagent cannot provide visible display.
This first run is a failed sequencing test, not a successful display-first test.

A fresh Luna Medium retest with a second real IR CSV stopped after preparation
and launch, returned its URL to the parent, and explicitly awaited visible-view
confirmation before interpretation. The parent opened it in a visible browser,
checked axis direction and a sampled trace coordinate, independently verified all
1,906 numerical pairs and source checksum, and sent the user the viewer link.
Only then was the agent released to interpret. This tested the delegated handoff;
it does not establish universal implicit-selection reliability. Skill and plugin
metadata validation pass. Product runtime code is unchanged.

## Correctness review and focused refactor

The review covered package loading and axis resolution, numerical geometry,
HTTP persistence and publication, CLI lifecycle, and browser interactions. It
found and corrected the following issues:

- A running viewer read static files from an installed plugin cache that could
  be removed during reinstall. The small frontend bundle is now read at startup
  and retained with the running server; frontend edits require a restart.
- CLI launch could reuse a live state directory belonging to another report,
  and return an obsolete revision after publication. It now checks report
  identity and reports the live revision.
- Failed metadata writes could leave a listening server and session lock;
  failed child launches could retain process resources. Cleanup now covers
  both failure paths. Atomic-write temporary files are removed on failure.
- Hover during tab loading could access absent arrays. Loading is guarded,
  received array lengths are checked, and stale tooltips are cleared.
- The first region in report order could intercept a diamond inside it. Hover
  and selection share a tested hit-test helper that prefers the nearest point,
  then the smallest containing region.
- Comment editing let a new visual anchor be chosen while PATCH saved only text.
  Editing now explicitly keeps the existing selection and disables relocation.
- Signal adjustment divided logarithmic coordinates about zero, changing the
  lower display bound incorrectly. Log magnification now retains that bound;
  signed linear magnification remains centred on zero.

Eighteen automated tests pass. New lifecycle regressions exercise deletion of a
running plugin's files, current-revision reuse, wrong-report rejection, startup
metadata failure and an occupied-port child failure. Geometry tests cover
point/region overlap and linear/log signal adjustment. Browser checks cover
point selection inside a region, comment creation/editing with attempted anchor
relocation, logarithmic signal controls, and signed 2D zoom/reset, with no console
warnings or errors. Scientific fixture parsing and composed PDF generation were
not expanded by this refactor.
