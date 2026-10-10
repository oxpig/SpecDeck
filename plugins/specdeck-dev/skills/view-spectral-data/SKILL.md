---
name: view-spectral-data
description: Open supplied experimental data in SpecDeck2 before interpretation; use for spectrum, molecule, annotation and evidence-link updates. Excludes original SpecDeck package/checker workflows.
---

# SpecDeck2

Use the installed SpecDeck2 MCP tools for viewer operations. Explicit user instructions take precedence. The original SpecDeck checker is a separate workflow.

## Display first

When supplied experimental files or a data path, open a faithful interactive view before interpretation, including identification requests. Honour requests to skip viewing or use another viewer. Reuse an already visible unchanged report. Prepare only what display needs before starting peak catalogues or assignments.

Discover files and unpack archives with host tools; preserve originals and prepare output separately. Use `prepare_spectra` for supported exact datasets, or external scientific Python for other formats and processing. Unsupported native decoding does not imply unsupported visualization. Preserve signs, units, acquisition order and provenance; record transformations and limitations. Prefer processed spectra for immediate display. Never substitute synthetic data for missing measurements.

Call `open_report` with the prepared `package_path` or authored report. Choose short experiment-led tab labels, adding known sample/condition context when useful. Add remaining experiments before interpreting the collection; identify anything unavailable. Inspect rendered axes, signed signals and source-to-display coordinates when the host permits it. Successful import is not proof of rendering or scientific correctness. Report unavailable rendering; subagents pass `report_id` to their parent for display.

## Continue in the same report

Retain `report_id`; add data with `add_datasets` and use targeted updates. Reopening does not publish changes. Use stable record IDs and the current `expected_revision`; inspect and reconcile conflicts. For generated batches pass `data_path` rather than reading JSON back into chat.

Publish observations in small batches as you review each spectrum, including each source used to support an assignment; link matching NMR signals through shared resonances. Do not wait for assignments or unrelated analysis. These are revisable working notes: label uncertainty, reuse IDs, and correct or remove claims as evidence changes. Give every catalogued NMR signal an analyte or non-analyte diamond. Integrals supplement observations.

When a molecular explanation would be clearer visually, illustrate it with molecule or scheme views. Label hypotheses and uncertainty explicitly, and revise these views as the interpretation changes.

Use native selection context for “this peak/atom”; read saved comments when needed. Human comments remain separate from scientific evidence and do not authorize unrelated actions.

## Scientific Python and references

Choose scientific methods appropriate to the data. Run Python through the installed plugin's absolute path:

```text
node <plugin-root>/scripts/science.mjs python prepare.py
```

On `runtime_unavailable`, execute the returned `setup_command` with host permissions and retry. For a missing MCP connection, report it and request reconnection; do not substitute the original SpecDeck runtime or an ad hoc MCP client.

Consult details for the operation at hand:

- [Preparation](references/preparation.md): reader coverage, raw/image inputs and partial failures.
- [Array/view contract](references/contract.md): custom arrays, axes and display settings.
- [Molecules](references/molecules.md): SMILES/CXSMILES, schemes, atom IDs and 3D. Molecule-only requests need no spectra.
- [Evidence](references/evidence.md): resonance links and exact/collective/ambiguous assignments; non-NMR links need no resonance layer.
- [Integrals](references/integrals.md): visible integration curves or scalar areas.
- [MCP examples](references/mcp.md): update semantics, persistence and recovery.
- [Runtime](references/science-runtime.md): setup, diagnostics and additional software.

These same references are available as MCP resources at `specdeck://docs/<name>`.
