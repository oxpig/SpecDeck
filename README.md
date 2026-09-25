# SpecDeck

SpecDeck2 is the development repository for the next SpecDeck: a local,
vendor-independent experimental-data viewer. The release name remains SpecDeck.

The first working plugin lives in `plugins/specdeck-dev`. Its development name
keeps it separate from the existing SpecDeck installation. It contains a small
CLI, a browser viewer, and one focused `view-spectral-data` skill. There is no
MCP server and no chemistry checker admission step.

When experimental files or data paths are supplied, the skill prepares and opens
a verified interactive view before scientific interpretation, including when the
request only asks for analysis. Automatic invocation is enabled. Skill selection
is model-driven; this is an agent workflow, not a host-level upload interceptor.
An explicit request to skip the viewer or use another viewer takes precedence.

## Run

Requires Node 20 or newer. There are no npm dependencies to install.

```sh
node plugins/specdeck-dev/scripts/specdeck.mjs example --out /tmp/my-specdeck/report.json
node plugins/specdeck-dev/scripts/specdeck.mjs validate --package /tmp/my-specdeck/report.json
node plugins/specdeck-dev/scripts/specdeck.mjs launch --package /tmp/my-specdeck/report.json
```

Open the complete returned `url`. The agent chooses the tab labels and order.
The viewer supports line and stick plots, full-resolution signed 2D contours,
heatmaps, reversed/logarithmic axes, and multiple trace channels. Drag to zoom,
Shift-drag to pan, scroll horizontally to pan, and Ctrl/pinch-wheel to zoom.
The +/- controls adjust signal display. Select the pencil to comment on a point
or region. Comments survive restarts when the same state directory is retained.

```sh
node plugins/specdeck-dev/scripts/specdeck.mjs comments --url FULL_SESSION_URL
node plugins/specdeck-dev/scripts/specdeck.mjs publish --url FULL_SESSION_URL --package revised.json
node plugins/specdeck-dev/scripts/specdeck.mjs stop --url FULL_SESSION_URL
```

`launch --state DIRECTORY` chooses a durable session directory. By default state
is under the operating system's temporary directory; retain it to retain comments.
Published reports are snapshotted there and remain the accepted revision across
restarts. The original input and experimental files are not modified.

See the [viewer contract](plugins/specdeck-dev/skills/view-spectral-data/references/contract.md)
for JSON and binary array examples. The viewer accepts agent-prepared numerical
projections, rather than claiming a universal parser for vendor binaries. Data
processing methods and limitations travel with the datasets.

## Scientific runtime

The plugin includes a reproducible scientific-runtime definition: Python 3.12.13,
NumPy, SciPy, NMRGlue, NMR-ESPy, RDKit and Matplotlib, with all dependencies locked.
The first scientific command downloads and verifies its own Python and packages.
Nothing is installed into system Python or the original SpecDeck environment.
Plugin installation alone does not run setup; the skill routes preparation through
this launcher. Existing numerical reports still open using Node alone.

```sh
node plugins/specdeck-dev/scripts/specdeck.mjs runtime setup
node plugins/specdeck-dev/scripts/specdeck.mjs python prepare.py
node plugins/specdeck-dev/scripts/specdeck.mjs runtime doctor
```

See [runtime distribution and verification](docs/science-runtime.md) for platform
support, storage, offline operation and dependency updates.

## Development

See the [runtime code map](docs/code-map.md) for module ownership and state invariants.

```sh
node --test tests/*.test.mjs
node --check plugins/specdeck-dev/web/app.mjs
```

The optional `scripts/build-development-gallery.py` reads the local development
corpus using NumPy/NMRGlue and emits a portable gallery outside the repository.
Run it through the plugin science launcher; neither the viewer nor the builder
needs the original SpecDeck runtime:

```sh
node plugins/specdeck-dev/scripts/specdeck.mjs python scripts/build-development-gallery.py --out /tmp/specdeck2-gallery
```

Its `--data`, `--supplement`, `--noesy`, and `--jeol-reader` options make the
external inputs explicit. The gallery uses non-blind development data, including
private NMR/LC–MS samples. Do not commit or publish those inputs or generated arrays.

The plugin can be installed through a local marketplace. Its relative paths
work from an installed cache snapshot; do not point its launcher at this checkout.
The skill uses the plugin-local CLI rather than the old global `specdeck` command.
A running server retains its frontend bundle in memory, so replacing the plugin
cache cannot blank an existing viewer. Restart the server to pick up frontend
code changes; `publish` updates report data without a restart.

## Boundaries of this first version

- Agent annotations and separate human comments have coordinate anchors and
  dataset fingerprints. Rich resonance/molecule relationships are future work.
- Mass spectra and chromatograms can be separate tabs; automatic linked scan
  navigation and fragment-to-molecule assignment are future work.
- The browser Print action can print the current view. Composed, publication
  quality multi-page PDF generation is the next milestone.
- The portable numerical contract is ready for additional clients, but the
  iPhone app has not been changed.
- Touch gestures, huge out-of-core datasets and native vendor import commands
  are not yet implemented. Large grids currently load fully into memory;
  binary transport avoids converting their numerical arrays to browser JSON.

See [development verification](docs/development-verification.md) for the first
fixture and skill tests.
