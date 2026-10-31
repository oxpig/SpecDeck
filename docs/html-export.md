# Interactive HTML export

Export an existing SpecDeck report to one self-contained HTML file. Recipients
save the attachment and open it in a current browser. No installation, server,
account, or internet connection is needed to explore it. Email clients generally
do not run interactive attachments inside their preview; some institutions block
HTML attachments, so file sharing may be needed instead.

From a portable package (keep its data and assets alongside `report.json`):

```sh
sh plugins/specdeck/scripts/export-html \
  --package /absolute/path/report.json \
  --output /absolute/path/report.html
```

From the saved library:

```sh
sh plugins/specdeck/scripts/export-html \
  --report REPORT_ID \
  --output /absolute/path/report.html
```

Use the installed plugin's `scripts/export-html` outside a development checkout.
On Windows, run `scripts/export-html.cmd` with the same arguments. The packaged
Node launcher is reused; there is no npm installation or browser dependency at
export time. This command does not change the MCP interface.

Options:

- `--quality compact` (default): gzip compression, duplicate-array removal,
  reduced intensity precision (16-bit scale for traces, 17-bit for grids), and
  suppression of grid values below 0.1% of each grid's maximum absolute intensity.
  Coordinates and sample counts are unchanged. Trace gaps are retained.
- `--quality lossless`: gzip compression and duplicate-array removal, with
  numerical values preserved. This can produce much larger files.
- `--view VIEW_ID`: initially show this view; all other views remain available.
- `--library /absolute/path/library`: select a different library for `--report`.
- `--revision REVISION`: require this saved revision for `--report`.

The output path must be absolute, end in `.html`, and not already exist. The
command prints JSON containing the path, byte size, quality, source revision,
and warnings. Files over 5 MB generate a size warning. Compression cannot guarantee
a size limit without discarding additional information; images and large noisy
grids can still produce large exports.

## What the recipient gets

The shared SpecDeck viewer supports tabs and groups, zoom and pan, signal and
contour controls, observation selection, linked molecular evidence, integral
displays, images, tables, molecules, and schemes. This is a frozen viewing copy:
there is no connected AI assistant, live library, or saved editing. The HTML
contains report metadata, retained images, and data, including any private text
or paths already present in the report. Review the content before sharing it.

A compact header shows the SpecDeck wordmark, report title, and a Viewing copy
disclosure. The information button opens the full title, summary, and explanation.
The title truncates at narrow widths; wide screens use slightly larger type.
The shared viewer controls and evidence panels retain their existing layout.

The Viewing copy disclosure identifies compact or lossless exports. Observations, explanations, molecular
geometry, table cells, and saved integral results remain unchanged; displayed
spectral intensities are approximated. Use the original report or a lossless copy
for quantitative work or inspection of weak 2D signals. The embedded manifest
records the encoding, maximum error, and number of suppressed samples per array.
Neither mode changes the saved report or its original experimental files.

## Implementation and verification

- `src/html-export.mjs`: read a validated package (or a revision-pinned library
  export), assemble the single file, and publish without overwriting.
- `src/html-header.mjs`: export-only responsive header and report information dialog.
- `src/html-codec.mjs`: deterministic numeric encoding and compression.
- `web/offline-codec.mjs` and `web/offline-transport.mjs`: lazy array decoding and
  the existing viewer's data interface, without network requests.
- `web/offline-entry.mjs`: connect that transport to the shared viewer.
- `scripts/export-html.mjs`: command-line argument handling.

`npm run build:mcp` also builds `web/offline.mjs`. Its viewer source is the same
as the live viewer; it is not a parallel plotting implementation. The exporter
embeds the bundle and stylesheet, and a Content Security Policy prevents network
requests. Decompression uses the browser's built-in gzip support.

Run `node --test tests/html-export.test.mjs` for encoding, transport, file safety,
and temporary-library tests, then smoke-test the generated HTML in a browser.

## Collections of reports

Export several reports with a library-style landing page. The collection uses
SpecDeck's existing molecule/spectrum thumbnails and library typography, with the
same banner as report exports. Cards use one column on phones and fit additional columns as the window
widens. Narrow exports retain compact responsive margins. At desktop widths,
header and library gutters grow with the window (4vw, capped at 96px). The plot
shares their left edge. In the wide layout, the evidence column uses 22vw,
clamped to 260–320px, leaving more width for spectra. Individual molecule and
evidence cards align with the header chip on the right. There is no enclosing evidence-panel border. A compact row shows the total reports,
sources, observations, and molecules using the live library’s count icons. There
are no search or sorting controls; cards retain the supplied report order. Cards show report
counts, update dates, and technique chips from explicit dataset metadata. File
sizes are not shown on the page.
Click a report to explore it; its top-left SpecDeck logo returns to the collection.
A standalone single-report export has no collection link.

Create a JSON manifest, using absolute package paths or saved library report IDs:

```json
{
  "title": "Reaction investigations",
  "reports": [
    {"package_path": "/absolute/path/benzoin/report.json"},
    {"report_id": "SAVED_REPORT_ID", "view_id": "overview"}
  ]
}
```

```sh
sh plugins/specdeck/scripts/export-html \
  --collection /absolute/path/collection.json \
  --output /absolute/path/new-collection-directory
```

`--quality` and `--library` also apply to collections. Each entry may specify
`view_id`; saved entries may also specify `expected_revision`. Report order follows
the manifest. The output directory must not already exist. Reports are exported
sequentially, and the index is written only after every report succeeds.

The resulting directory contains `SpecDeck-library.html` and numbered report HTML files.
Open `SpecDeck-library.html` locally, or zip the directory to share it. Recipients extract the
whole folder and open the index. Each report remains self-contained; keep the files
together for collection navigation. The index embeds its thumbnails and needs no
network connection.
Collection generation lives in `src/html-collection.mjs`; it does not change the
live library, its controls, or MCP tools.
