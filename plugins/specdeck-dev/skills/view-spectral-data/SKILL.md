---
name: view-spectral-data
description: Open experimental spectra or numerical traces in the SpecDeck viewer, choose labelled tabs, add coordinate-based observations, and read human comments. Use for interactive inspection of data, including unfamiliar experiments.
---

# View spectral data

Use SpecDeck to give the human navigable numerical evidence. The user's requested analysis and presentation take precedence over the examples here.

The plugin's CLI is `scripts/specdeck.mjs`, two directories above this skill folder. Run it with Node 20 or newer using its absolute path; it requires no npm install. Start with `node <plugin-root>/scripts/specdeck.mjs help` to discover commands. Do not use a globally installed `specdeck`, which may belong to a different product version.

The viewer consumes an agent-prepared JSON package with numerical arrays. Read [the contract](references/contract.md) when constructing or editing one. `example --out <new-report.json>` creates a small working example; `inspect --package <report.json>` returns metadata without dumping arrays.

Choose a reader or write a parser appropriate to the source. Keep original files unchanged; record source paths/checksums and meaningful processing steps. Preserve numerical values, acquisition order, signed intensities and distinct channels. Use explicit units, or `null` when unknown. Do not infer absorbance/transmittance merely from an IR trace's magnitude. These are representation requirements, not an analysis sequence.

Declare each known axis quantity while preparing the dataset: `nmr_chemical_shift` for NMR shift axes and `ir_wavenumber` for IR wavenumber. The runtime then supplies conventional directions, including high ppm at the left and bottom of a 2D NMR plot. Other quantities remain unrestricted; explicit view directions override defaults. See [axis conventions and verification](references/contract.md#axis-conventions-and-verification) for mixed dimensions and unfamiliar experiments. Display direction must never be repaired by reversing coordinates without the matching signal samples.

Choose `line`, `sticks`, `contour` or `heatmap` views as appropriate. The agent controls tab labels and order. No known experiment name, molecular structure or scientific checker is required. Add observations only when useful to the requested task; anchor their text to dataset coordinates.

Validate and launch the package with the CLI. Open the returned full local URL using the host's browser/open capability. Check labelled axis endpoints and a known coordinate or feature, not just whether a plot appears; inspect a 2D diagonal where the experiment should have one. The user can zoom, pan, select data and write comments. Read those with `comments --url <full-url>`; they remain separate from agent observations.

If a sandbox reports `listen EPERM` or `connect EPERM` on loopback, use the host's normal permission mechanism for local sockets; do not change the package or reinstall dependencies. Validation and inspection work without a server.

Use `publish --url <full-url> --package <report.json>` to update a live report. Keep dataset IDs stable when their numbers, axes and provenance are unchanged. If these change, use a new dataset ID and retain any dataset referenced by existing comments. View labels and order can change without changing dataset identity. Invalid updates leave the current report intact.

Report what was displayed and any material parsing/processing limitations. Successful loading does not establish calibrated processing or a scientifically correct interpretation. Processing choices and missing vendor support should not prevent viewing a valid, explicitly described numerical projection.
