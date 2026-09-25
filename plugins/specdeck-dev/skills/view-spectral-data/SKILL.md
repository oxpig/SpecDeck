---
name: view-spectral-data
description: First step for uploaded or path-supplied experimental data. Display it in SpecDeck2 before analysis skills or structure identification, even when the user asks only for interpretation. Covers raw and processed NMR, MS, IR, EPR and other measurements; also navigate views, publish annotations and read comments. Excludes canonical SpecDeck package/checker tasks.
---

# View spectral data

This is the general SpecDeck2 (`specdeck-dev`) viewer. Use its array contract and plugin-local CLI. The original SpecDeck resonance-centred package and chemistry-checker skills describe a separate workflow; use that workflow only when requested, rather than routing supplied experimental files through it automatically.

## Display first

When the user supplies experimental files, an archive or a data path, make their data visible in SpecDeck **before scientific analysis**, including uploads with no plotting request and requests to identify a compound. Honour explicit user instructions to skip this or use another viewer.

Before that milestone, do only intake, preparation and verification needed for faithful display. Defer peak catalogues, assignments, scientific fitting, identification and conclusions. An initial package needs no annotations, molecule or checker. For multiple experiments, open the first usable data promptly, then add the rest before interpreting the collection. Account for unavailable experiments. If unchanged data is already visible, verify that view instead of launching a duplicate.

## Prepare and open

1. Locate the supplied files; preserve originals and vendor companion files. Select a suitable reader. Prefer processed spectra for an immediate view. For raw-only data, choose appropriate processing and record parameters and limitations; a labelled time-domain view can provide access while processing continues. Never label an FID as a processed spectrum.
2. Reuse a viewer package or prepare numerical arrays following [the array and view contract](references/contract.md). There is no vendor whitelist. Keep provenance, signed values, channel identity and acquisition order; record transformations. Supply units or null when unknown. Do not infer signal meaning from magnitude alone.
3. Choose tab labels and display settings appropriate to the data. Declare known axis quantities for conventional directions; explicitly override when needed. Follow the contract's [axis checks](references/contract.md#axis-conventions-and-verification). Never reverse coordinates without matching samples. Navigation and contour levels are display choices, not scientific constraints.
4. Validate and launch with the CLI. **Open the returned full URL in a visible browser/viewer panel.** Check rendered axes, signed signals and at least one source-to-display coordinate; check a diagonal when the experiment should have one. Use source metadata and sampled coordinate/value pairs for preparation checks, not a pre-view feature catalogue. Leave the panel available and send its link before beginning interpretation. An unopened URL, JSON file or hidden tab does not satisfy this milestone. Continue requested analysis without waiting for approval of a correctly displayed view.

A subagent without a human-visible browser must return the package, URL and session state directory to its parent and wait for confirmation that it is visible before interpreting.

If decoding fails, show valid available data and identify what remains unavailable. Never substitute synthetic data. For image/PDF-only spectra, open the original document and explain that interactive numerical plotting needs source arrays; later digitization must be labelled approximate. If files or visible-browser access are missing, report the blocker and request only what is needed, instead of claiming display or silently proceeding with interpretation.

## CLI and continued inspection

Use Node 20+ and the plugin's absolute CLI path, two directories above this skill folder. No npm installation is needed. Do not use the original globally installed specdeck command. For Python preparation, analysis and plotting, use `node <plugin-root>/scripts/specdeck.mjs python SCRIPT_OR_ARGUMENTS`; it provisions the pinned NumPy, SciPy, NMRGlue, NMR-ESPy, RDKit and Matplotlib runtime on first use. Read [scientific runtime](references/science-runtime.md) for setup, diagnosis or additional software. Runtime setup is preparation and does not replace opening the data in the viewer.

Use the host's local-socket permission mechanism for `launch`/`serve` and commands that connect to `--url`. In Codex `exec_command` under a restricted sandbox, use `sandbox_permissions: "require_escalated"` with a local-viewer justification on the **first** invocation. File-only `validate` and `inspect --package` do not need sockets.

```text
node <plugin-root>/scripts/specdeck.mjs help
node <plugin-root>/scripts/specdeck.mjs validate --package <report.json>
node <plugin-root>/scripts/specdeck.mjs launch --package <report.json> --state <session-directory>
```

Use a new state directory for a new report. `inspect --package FILE` reads metadata without arrays. `example --out FILE` creates a synthetic schema example, never a substitute for supplied data.

After display, add coordinate-anchored observations as needed. The agent chooses scientific methods; the viewer projects their results. For integrated areas, read [integral overlays](references/integrals.md): use the optional calculator or provide externally calculated areas and curves with method/provenance. Integrals are not required for initial display.

Read human comments with `comments --url FULL_URL`; they remain separate from agent observations. Add data or annotations with `publish --url FULL_URL --package FILE`; relaunching does not publish edits. Keep dataset IDs stable only while numbers, axes and provenance remain unchanged, and retain datasets referenced by comments. Invalid updates preserve the current report.

A loopback listen/connect EPERM is a permission issue; do not reinstall dependencies. Successful display does not establish calibrated processing or scientific correctness.
