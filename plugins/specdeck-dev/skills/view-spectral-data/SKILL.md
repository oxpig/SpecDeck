---
name: view-spectral-data
description: Load uploaded experimental data or supplied data paths into SpecDeck before scientific analysis. Use when a chemist supplies spectra, chromatograms or numerical measurements, even when asking only for interpretation; also use to navigate existing views and comments. Not for code, documents or non-experimental tables.
---

# View spectral data

## Display first

When the user supplies experimental files, an archive, or a data-file/directory path, make their data visible in SpecDeck **before interpreting it**. This also applies to an upload with no explicit request to plot, and to requests such as “identify this compound” or “analyse this folder”. Do not ask whether they want the viewer first. Honour an explicit user instruction to skip it or use another viewer.

The first milestone is a verified, human-accessible interactive view of the supplied data. Before that milestone, perform only intake, numerical preparation and checks needed for a faithful display. Defer peak picking/inventories, chemical assignments, peak interpretation, identification, fitting for scientific conclusions and report conclusions until afterward. For preparation checks, use dimensions, ranges, ordering and sampled coordinate/value pairs; do not compute a feature catalogue before opening the view. Do not delay the first view to complete those tasks or add agent observations. An initial package can have `annotations: []` and needs no molecular structure or checker.

For multiple experiments, open the first usable data promptly, then add the remaining supplied experiments to the same report before interpreting the collection. Account for files that cannot be displayed; do not silently show a convenient subset. If the same unchanged data is already visible, verify that view and continue without launching a duplicate.

## Prepare and open

1. Locate the actual attachment or supplied path and inspect enough metadata to select a reader and axes. Extract archives into a working directory, preserving their contents and the original archive. Keep vendor companion files together.
2. Reuse a valid viewer package, or decode the experimental data into numerical arrays. Prefer available processed spectra for an immediate view. For raw-only data, perform the processing needed for a useful spectrum when supported, recording parameters and limitations; a clearly labelled raw time-domain view can provide immediate access while processing continues. Do not present an FID as a processed spectrum. Choose a reader or parser appropriate to the format; there is no vendor whitelist.
3. Read [the array and view contract](references/contract.md) when constructing or editing a package. Keep source paths/checksums and meaningful processing steps. Preserve signed values, channel identity and acquisition order; record any transformation. Use explicit units or `null` when unknown. Do not guess absorbance versus transmittance from trace magnitude. Choose suitable `line`, `sticks`, `contour` or `heatmap` views and clear tab labels.
4. Declare known axis quantities: `nmr_chemical_shift` for NMR shift axes and `ir_wavenumber` for IR wavenumber. These give conventional directions, including high ppm at the left and bottom in 2D NMR. Follow the contract's [axis checks](references/contract.md#axis-conventions-and-verification) for other or mixed dimensions. Never reverse coordinates without their matching signal samples.
5. Validate and launch the package with the CLI, then **open the returned full URL in a visible browser/viewer panel** using the host's browser or open capability. A JSON file, successful validation or an unopened URL is not this milestone. Check the actual rendered axes, signed signals and at least one source-to-display coordinate; check the diagonal when the experiment should have one. Make the panel visible, leave it available to the user, and send a short message containing the viewer link before beginning interpretation. Do not defer this link until the final analytical answer. Continue the requested work without waiting for approval of a correctly displayed view.

If working as a subagent without a human-visible browser, return the prepared package and URL to the parent for opening; do not interpret until the parent confirms that it is visible. Opening a hidden tab alone does not satisfy display first.

If a file cannot yet be decoded faithfully, show any valid data available and state precisely which experiment remains unavailable and why. Never substitute synthetic data or treat an image/PDF as measured numerical arrays. For image-only spectra, open the supplied image/document for the human and explain that the numerical viewer needs source arrays; any later digitization must be identified as approximate. If files or browser access are unavailable, state the blocker instead of claiming they are displayed or silently proceeding with interpretation. Ask only for missing information or access needed to resolve it.

## CLI and continued inspection

The plugin's CLI is `scripts/specdeck.mjs`, two directories above this skill folder. Use Node 20+ and its absolute path; no npm installation is needed. Do not use the original globally installed `specdeck` command.

```text
node <plugin-root>/scripts/specdeck.mjs help
node <plugin-root>/scripts/specdeck.mjs validate --package <report.json>
node <plugin-root>/scripts/specdeck.mjs launch --package <report.json> --state <session-directory>
```

Use a new state directory for a new report. `inspect --package <report.json>` reads metadata without dumping arrays. `example --out <new-report.json>` provides a synthetic schema example, never a substitute for the user's data.

After display, add coordinate-anchored observations when useful to the requested analysis. Read human comments with `comments --url <full-url>`; they remain separate from agent observations. For additional data or annotations, use `publish --url <full-url> --package <report.json>`; relaunching does not publish edits. Keep dataset IDs stable only while numbers, axes and provenance are unchanged; retain datasets referenced by existing comments. Invalid updates leave the current report intact.

If loopback reports `listen EPERM` or `connect EPERM`, use the host's normal permission mechanism for local sockets; do not alter data or reinstall dependencies to address socket permissions. Loading a numerical projection establishes display availability, not calibrated processing or scientific correctness.
