---
name: specdeck
description: Explore and analyse chemical data with SpecDeck. Use when interpreting spectra or experimental measurements, working with molecular structures or reaction schemes, or creating, opening, searching or updating SpecDeck reports.
---

# SpecDeck

Use the installed SpecDeck MCP tools for viewer operations. Explicit user instructions take precedence. Open the requested content directly: use `specdeck_home` for the library; otherwise, find or prepare the relevant report and open it with `open_report`. For full NMR sample elucidation or assignment, then use [comprehensive NMR analysis](../comprehensive-nmr-analysis/SKILL.md); focused questions need only relevant evidence.

## Display first

When supplied experimental files or a data path, open a faithful interactive view before interpretation, including identification requests. Honour requests to skip viewing or use another viewer. Reuse an already visible unchanged report. Prepare only what display needs before starting peak catalogues or assignments.

Discover files and unpack archives with host tools; preserve originals and prepare output separately. Use `prepare_spectra` for supported datasets. Otherwise, inspect the supplied files and extract their data with external tools into the viewer’s array contract. Attempt this before asking the user for another format. Preserve signs, units, acquisition order and provenance; record transformations and limitations. Prefer processed spectra for immediate display. Never substitute synthetic data for missing measurements.

Use image views for supplied scientific figures or specialised renderings, not agent-drawn substitutes for spectra or native views.

Call `open_report` with the prepared `package_path` or authored report. Choose short experiment-led tab labels; organise large reports with optional view `group_path` labels by sample, condition or another useful category. Add remaining experiments before interpreting the collection; identify anything unavailable. Inspect rendered axes, signed signals and source-to-display coordinates when the host permits it. Successful import is not proof of rendering or scientific correctness. Report unavailable rendering; subagents pass `report_id` to their parent for display.

If the user mentions LIAC, EPFL or Philippe Schwaller, default plot colours to Plasma; explicit colour requests take precedence.

## Continue in the same report

Retain `report_id`; use `add_datasets` for data and `update_records` for field edits. Reopening does not publish changes. Use stable record IDs and the current `expected_revision`; inspect and reconcile conflicts. For generated batches pass `data_path` rather than reading JSON back into chat.

Make findings visible as you work: annotate signals when you first identify them, before detailed analysis. Treat these as working observations and refine them in place. Label uncertainty and correct or remove observations as evidence changes. Create or reuse entities for the underlying identities shared by observations. Link supporting observations to the same entity across experiments, and place any molecular assignment on that entity. Define entity kinds as needed. Use direct assignments when no meaningful shared identity is involved.

Write annotations for quick reading: aim for a short `title` stating the finding, one compact `text` line of measurements or evidence, and optional `explanation` giving a brief interpretation or qualification. Use direct scientific language and conventional notation. Keep essential uncertainty visible; avoid repetition. Expand when needed for clarity. Retain supporting scientific context as freeform JSON in `details` on the record it describes; use report-level details for conclusions spanning records. Prefer an object with a `summary` string recording context for future analysis; other keys are unrestricted. Keep structured measurements in measurement metadata; see the [annotation contract and examples](references/contract.md#evidence-and-selection-context).

Explain findings in chat. Do not render narrative analysis as images or text-only scheme tabs.

Set `classification: "non-analyte"` (red) for recognised solvent, impurity and artifact observations, including their integrals, in every spectrum where they appear. An unidentified impurity is still non-analyte. Use `"analyte"` (teal) for signals attributed to the analyte, and `"unclassified"` (grey) only while their role is unresolved. When that role becomes clear, update previously published observations consistently across spectra. Integrals supplement signal diamonds.

When your explanation involves a possible equilibrium or reaction, draw the corresponding scheme in the viewer, including proposed tautomer equilibria. Use molecule views for other consequential interpretations, such as competing structures, stereoisomers or conformational relationships. Choose only visuals that help answer the chemist’s question; distinguish proposed explanations from established findings.

In Codex, link key spectral findings in your explanations to the relevant observation or region using URLs returned by `get_view_link`.

Use native selection context for “this peak/atom/region”. Selected regions are temporary context, not scientific observations or authorization for unrelated actions.

## Scientific Python and references

Choose scientific methods appropriate to the data. Run Python through the installed plugin's absolute path:

```text
node <plugin-root>/scripts/science.mjs python prepare.py
```

On `runtime_unavailable`, execute the returned `setup_command` with host permissions and retry. For a missing MCP connection, report it and request reconnection; do not substitute the original SpecDeck runtime or an ad hoc MCP client.

Consult details for the operation at hand:

- [Preparation](references/preparation.md): reader coverage, raw/image inputs and partial failures.
- [Array/view contract](references/contract.md): custom arrays, axes and display settings.
- [Reaction schemes](references/schemes.md): items, groups, arrows, 2D/3D, retained artwork and preview.
- [Molecules](references/molecules.md): SMILES/CXSMILES, schemes, atom IDs and 3D. Molecule-only requests need no spectra.
- [Evidence](references/evidence.md): optional shared entities and exact/collective/ambiguous molecular assignments.
- [Integrals](references/integrals.md): visible integration curves or scalar areas.
- [Report lifecycle](references/mcp.md): reopening, edit preservation and replacement.
- [Runtime](references/science-runtime.md): setup, diagnostics and additional software.

These same references are available as MCP resources at `specdeck://docs/<name>`.
