---
name: create-scientific-report
description: Create or revise scientific PDF reports from SpecDeck results or supplied evidence. Use for explicit requests to generate, edit or export a PDF; interactive SpecDeck reports use the specdeck skill.
---

# Scientific reports

Produce a readable scientific argument with traceable evidence using the packaged renderer. Follow the user's requested scope and layout; explicit user choices override these defaults. A request to change a SpecDeck viewer report alone does not require a PDF.

## Write and select evidence

Start from the requested data or saved analysis. Explain what each result establishes, how it supports the conclusion, and material uncertainty. Distinguish measurements, supplied reference data, calculated results and illustrative models. Do not add analysis or filler solely to fill pages, or present missing assignments as complete.

Use a declarative title, an unheaded abstract, descriptive section headings, and figures discussed in the text. Use the requested layout; otherwise choose double column for a compact paper-style narrative and single column for detailed evidence or wide content. Do not force the section order or number of figures from the example.

## Build and render

Read [report-input.md](references/report-input.md) when creating or changing the report input or running the renderer. It defines supported blocks, source records, runtime requirements and the command. Keep an editable report JSON and its assets together.

Read [figures.md](references/figures.md) when creating or revising figures. Reuse existing exports where they remain appropriate at the final print size. Use available SpecDeck data/export tools for spectra; if a new 3D molecular render is needed, use the separate `render-3d-molecules` skill when available. Existing images can be used without it. Do not infer tool names or internal library paths from the example.

Use `scripts/render_report.py` and its shared style assets rather than writing a fresh PDF generator. For ordinary content edits, preserve the template. The renderer supports single-column figures and double-column figures; full-width spanning blocks within a two-column body are not yet supported. Use a single-column layout or a suitable appendix for genuinely wide content; do not silently shrink labels.

## Review and deliver

Read the generated layout JSON. Fix reported errors; investigate warnings that affect readability or scientific meaning. Its text-position checks are partial, not proof that every graphic is correct. Inspect pages containing new figure types, template changes or unresolved layout concerns; reuse approved styling without repeated aesthetic tuning. Re-render only when an identified defect warrants it.

Deliver a clickable PDF link and retain the input, assets and build manifest for reproduction. Identify material evidence limitations. Use a model credit only when its identity is supplied or reliably known; otherwise use a neutral agent credit. Never add the user's name as an author automatically.
