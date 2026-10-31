# HTML export

Use this reference when the user explicitly requests an interactive HTML
export of SpecDeck reports. Opening or analysing a report does not request
an export.

## Saved reports

Use `export_html`. Obtain report IDs from SpecDeck; do not guess them.

- For one self-contained HTML file, use `mode: "report"` with one report
  and a new absolute `.html` output path.
- For a collection, use `mode: "collection"` with the selected reports,
  a new absolute output directory, and an optional collection title.
  The exporter creates `index.html` and linked report files.
- Supply `expected_revision` when exporting a revision you have inspected.
  If it conflicts, inspect the current report before retrying.
- Supply `view_id` only when a particular opening view is wanted.

Use compact quality unless the user requests lossless numerical values.
Both modes use compression. Compact reduces intensity precision and
suppresses 2D values below 0.1% of each grid’s maximum magnitude; it does
not change the original report.

Use the exporter directly. Do not recreate the report in custom HTML.

## Existing portable packages

Packages outside the library can be exported without importing them.
Use the installed plugin’s launcher:

macOS/Linux:
```sh
sh "<plugin-root>/scripts/export-html" --package "/absolute/report.json" --output "/absolute/report.html"
```

Windows:
```powershell
& "<plugin-root>\scripts\export-html.cmd" --package "C:\absolute\report.json" --output "C:\absolute\report.html"
```

Add `--quality lossless` when requested. Keep the complete input package,
including its assets and numerical arrays, available during export.

## Deliver the result

Return a link to the HTML file or collection’s `index.html`, its size,
and any export warnings. Do not promise a fixed maximum file size.

Single-report HTML files are self-contained. Collections must be shared
as a complete folder; if packaged as a ZIP, recipients should extract it
before opening `index.html`.

Recipients should download the files and open them in a browser.
Email previews may not run interactive HTML.

Exports support interactive viewing, not AI assistance or saved editing.
They contain report content and retained metadata; compression does not
anonymise them. Creating an export does not authorise uploading or sending it.

Use `export_report` for portable data packages and the PDF-report skill
for explicitly requested PDF reports.
