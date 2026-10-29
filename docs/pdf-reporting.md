# PDF reporting

The authoritative reporting skill is `plugins/specdeck/skills/create-scientific-report/`.
It replaces the former HTML/Chromium renderer. Codex and Claude use the same skill,
Typst style package, fonts, and file-based commands. There are no new MCP tools or
report schema changes. Authoring a PDF does not update the saved report.

```sh
sh plugins/specdeck/scripts/pdf figures views WORKSPACE/export
sh plugins/specdeck/scripts/pdf figures WORKSPACE/figures.json
sh plugins/specdeck/scripts/pdf molecules WORKSPACE/export MOLECULE_ID --out WORKSPACE/figs
sh plugins/specdeck/scripts/pdf build WORKSPACE/report.typ
```

Windows PowerShell uses `& "plugins/specdeck/scripts/pdf.cmd"` with the same
arguments. The launcher uses managed Node and the existing scientific Python
runtime, whose lock now includes Typst. No browser or system Typst installation
is needed. The command runs separately from MCP and terminates its worker after
three minutes or cancellation.

## Implementation boundaries

- `scripts/figures/figure.mjs` records the shared viewer drawing code as SVG and
  adds physical print sizing. It imports the plugin's live geometry, styles,
  presentation, integration, and view modules; no viewer copy is packaged.
  Drawing bodies are currently extracted from `web/app.mjs`, with explicit
  missing-boundary errors. Changes to these functions require exporter tests.
- `scripts/molecules/molecule.py` imports the core depiction implementation,
  preserving saved coordinates and bond styles; it only crops and sets print size.
- `assets/packages/local/specdeck-report/0.1.0/` and `assets/fonts/` provide the
  approved typography. Column/full figures are 90.5/187 mm wide. The starter is
  content-neutral; narrative and section structure remain the agent's choice.
- `scripts/build.py` compiles the source and page PNGs into temporary outputs,
  then publishes them. It does not rewrite inputs. It refuses to replace a
  preview directory containing unrelated files. `--check` compares page pixels;
  `--update-reference` explicitly accepts reviewed pages.

## Dependency review and limits

Typst 0.15.0 is the prototype's tested Python binding (`messense/typst-py`), not a
separately installed official Typst executable. Wheels are pinned with hashes in
`runtime/uv.lock`; source builds are disabled by the runtime provisioner. Fonts
retain their redistribution licences beside the files.

The dependency inventory scan on 2026-10-29 matched four security advisories:
RUSTSEC-2026-0186 (memmap2), RUSTSEC-2026-0204 (crossbeam-epoch), and
RUSTSEC-2026-0194/0195 (quick-xml), plus maintenance notices. Reachability has not
been established and these findings have not been cleared. The user authorised
local installation of the tested build after reviewing these findings. A newer
binding or other distribution must be audited and visually compared before
changing the pin; updating Python packages cannot patch Rust libraries embedded
in its wheel.

The supported style uses bundled fonts and a local template, and can compile
without network access. The binding can download third-party packages if a
Typst document requests them; a local package path is not a network restriction.
The compiler root is the document workspace, but the Python/Node process is not
an OS sandbox. Do not treat this wrapper as a service for hostile documents.
Timeouts bound execution duration, not peak memory consumption.

## Verification

```sh
node --test tests/pdf-renderer.test.mjs tests/science-runtime.test.mjs
node --test tests/pdf-renderer.integration.mjs
node --test tests/science-runtime.integration.mjs
```

The first group tests exports without Python. PDF integration uses the managed
runtime; the last test provisions an isolated runtime with network access and
checks offline reuse. Use temporary workspaces for genuine report comparisons;
do not commit report exports, scientific content, PDFs, or page images.
