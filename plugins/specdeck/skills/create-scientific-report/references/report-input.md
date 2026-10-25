# Input and rendering

Run from any directory; paths in the JSON resolve relative to the input JSON, not the working directory:

```sh
python /path/to/skill/scripts/render_report.py report.json --layout double --output report.pdf
```

The renderer requires Python 3.10+, the versions in `scripts/requirements.txt`, and a local Chromium/Chrome executable. It discovers common executable locations or accepts `--chrome PATH` / `SPECDECK_CHROME`. It installs nothing, never disables browser sandboxing, and does not require LaTeX. If the host provides an appropriate managed runtime, use it. Runtime installation or plugin integration is outside this draft's rendering command.

`--describe-style` prints final figure widths and font sizes without rendering. `--force` rebuilds an otherwise cached output. The returned JSON includes PDF path, cache status, timing and warnings. A 60-second browser timeout prevents hanging indefinitely.

## Document fields

Required: `title` (plain text), `abstract` (inline text), `blocks` (ordered array). Optional: `layout` (`single` or `double`, default double), `report_type` (short header label), `generated_by` (footer credit), `sources` (provenance records retained in build manifest).

Supported blocks:

```json
{
  "title": "Changing the metal changes the accessible electronic states",
  "abstract": "A concise account of the evidence and conclusions.",
  "layout": "double",
  "report_type": "Inorganic chemistry report",
  "generated_by": "Report generated using SpecDeck",
  "sources": [{"report_id": "saved-report-id", "revision": "record-when-known"}],
  "blocks": [
    {"type": "heading", "text": "The spectra distinguish the complexes"},
    {"type": "paragraph", "text": "Figure 1 shows the measured response."},
    {"type": "figure", "kind": "spectrum", "src": {"single": "figures/visible-single.svg", "double": "figures/visible-double.svg"}, "caption": "Measured traces; vertical scales differ."},
    {"type": "table", "caption": "Selected bands.", "headers": ["Sample", "Wavelength / nm"], "rows": [["Complex A", "480"], ["Complex B", "610"]], "note": "Synthetic illustrative values."},
    {"type": "reference", "text": "[1] <a href=\"https://example.org/article\">Source title</a>."}
  ]
}
```

Text fields except title support only `b`, `strong`, `i`, `em`, `sub`, `sup`, `br` and `a href` with https/http/mailto. No arbitrary HTML, CSS or scripts. Escape literal angle brackets and ampersands using HTML entities. The renderer rejects unsupported tags and unbalanced markup. It numbers figures and tables in block order; author and verify references to them in prose. Automatic cross-reference rewriting is not implemented.

Figure `src` may also be one local path if suitable for both layouts. The file must be inside the input directory; SVG, PNG and JPEG are supported. `kind` is `spectrum`, `hero` or `scheme`. Keep SVGs self-contained. Figure files are embedded into generated HTML; the renderer does not fetch remote figures or fonts. Large multi-page tables and full-width spans within double-column text are not yet implemented; do not use them without extending and testing the renderer.

## Outputs and checks

The PDF is accompanied by `.html`, `.build.json` and `.layout.json`. The build manifest records input/figure/template/font hashes, dependency and browser versions, source records and timing. An exact unchanged build is reused after checking the PDF and layout-file hashes. A changed layout or asset triggers a rebuild. Source records describe provenance; original experimental files outside this input bundle are not independently reverified.

The layout JSON includes page dimensions and text counts, plus page/bounding-box matches for section headings and figure/table caption labels. It detects text outside page bounds and flags missing text anchors and very sparse final pages. It does not validate all column alignment, inter-element overlap, figure content, missing SVG glyphs, caption attachment or scientific correctness. Bounding boxes are in PDF points from the top-left. Query them to investigate a concrete placement concern; do not treat the result as a comprehensive visual pass.

For a preview, use the host's PDF previewer or `pdftoppm -scale-to 1200 -png report.pdf preview`. Preview tools are not bundled. Inspect changed or unusual components and issues that numerical checks cannot settle. Stop refining once the requested content and layout are correct; cosmetic differences without a demonstrated problem do not require repeated rendering.

The draft bundles Liberation Sans/Serif under their included licence. This gives a portable font baseline but differs from the original macOS Arial/Georgia proof. Chromium is detected and its version recorded, not pinned or bundled. Therefore exact cross-platform pagination still needs release testing; identical PDF bytes are not promised.
