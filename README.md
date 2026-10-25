# SpecDeck

SpecDeck is a local, vendor-independent experimental-data viewer.

The plugin in `plugins/specdeck` bundles a local MCP server, embedded MCP Apps viewer
and `specdeck` skill. All agent-facing viewer operations use MCP.
Native preparation decodes explicitly selected processed Bruker datasets and the supported SpectralWorks SWX/SWRX layouts. One input may produce multiple datasets and editable suggested views. Other formats and custom scientific processing use a separate managed Python launcher. There is no chemistry-checker admission step or viewer CLI.

## Use the plugin

Ask Codex or Claude Code:

> Install SpecDeck from https://github.com/oxpig/SpecDeck2

The installing agent should clone this repository, then run the installer below
from the checkout. It installs from the GitHub marketplace, finds the installed
plugin, registers its host connection, prepares scientific Python and checks MCP
startup. Do not stop after adding the marketplace or installing the plugin alone.

| Current host | macOS / Linux command |
| --- | --- |
| Codex (desktop or terminal) | `sh scripts/install-specdeck --host codex` |
| Claude Code in the Desktop app | `sh scripts/install-specdeck --host claude-desktop` |
| Terminal Claude Code | `sh scripts/install-specdeck --host claude-cli` |

On Windows PowerShell use `& ".\scripts\install-specdeck.cmd" --host TARGET`
with the same target. Desktop Claude setup supports macOS and Windows; Linux
Claude uses `claude-cli`. Choose the host where the user is installing, not simply
whichever app is present. The host CLI must be available; if it is not on PATH,
pass `--cli` with its absolute executable path (Codex can also supply
`CODEX_CLI_PATH`). No global Node or Python installation is required.

Wait for the installer to finish. Only `status: "installed"` confirms that all
installation steps passed; `restart_required: true` means the current conversation
has not yet loaded the new tools. Restart the host or start the fresh session
requested in the result, then use the registered SpecDeck tools. On failure,
resolve the reported cause and rerun the same command. Existing reports and
unrelated settings are preserved. The installer refuses conflicting marketplace
or unmanaged MCP registrations instead of replacing them.

The repository is private: installation requires a GitHub account with access.
Installations use the version pushed to GitHub. Host permissions, authentication
or a restart may still require the user's action. Installation does not depend
on keeping the initial clone. For host-specific details, see
[Claude integration](docs/claude-integration.md#installation-and-updates).

Both MCP and scientific commands use the packaged Node launcher. It reuses a saved compatible Node selection or discovers Codex’s bundled Node / Node 22+ on PATH; if none is available, it installs a pinned, checksum-verified private Node runtime automatically. No global Node installation or shell-profile edits are needed. The MCP server is already bundled: installed users do not run npm or install Python themselves. macOS/Linux use `scripts/launch-node`; Windows uses `scripts/launch-node.cmd` without Bash or WSL. The portable entry points are `plugin.json` and `mcp.json`; Codex presentation metadata is also retained in `.codex-plugin/plugin.json`.

After installing an update, restart Codex or reconnect Claude before opening SpecDeck. An already running connection retains its previous plugin build; refreshing installed files does not hot-update that connection.

Existing personal development installs can continue using their current configuration. When switching marketplace, disable the duplicate plugin entry; reports and scientific runtime are shared outside the plugin cache.
For Claude Code and the Desktop MCPB bundle, see [Claude integration](docs/claude-integration.md).

Use `prepare_spectra` for exact supported datasets, or prepare a report externally, then call `open_report` with its absolute `package_path`. A compatible host renders the embedded viewer. Inline molecular-only reports
are also supported. `inspect_report` returns a revision for subsequent updates.
Use `update_records` for existing-record field edits, specialised tools for additions,
and `replace_report` for complete replacement. Use the returned persistent `report_id` for all report operations.

The skill displays supplied experimental data before interpretation unless the
user asks otherwise. Skill selection is model-driven, not an upload interceptor.
The agent discovers files and chooses readers and scientific methods; native and external readers both supply the same arrays and provenance. See [native preparation](plugins/specdeck/skills/specdeck/references/preparation.md). Original experimental files are not modified.

Saved reports live in the user's application-data library (stored under `SpecDeck2`), outside the plugin cache. Use `list_reports` to find them and `open_report({report_id})` to reopen accepted data. Panel closure does not remove reports. The native path has no detached localhost viewer process. MCP startup retains a content-addressed runtime snapshot so installed-cache updates do not break an active connection.

## Viewer

The same surface supports lines, mass-spectrum sticks, signed 2D contours,
heatmaps, reversed/logarithmic axes, overlays and integrals. Agent-authored labels
and order define tabs. SMILES records are reused across collections, reactions,
multistep schemes, tautomerism and equilibrium diagrams. Optional links connect
spectral annotations to atoms or molecules. The eye controls authored annotations. Option/Alt-drag or the Select regions button adds temporary spectrum regions to chat context, one block per drag; questions are written in chat.

See the [array contract](plugins/specdeck/skills/specdeck/references/contract.md),
[molecular API](plugins/specdeck/skills/specdeck/references/molecules.md)
and [integrals](plugins/specdeck/skills/specdeck/references/integrals.md).

## Codex evidence links

`get_view_link` returns native evidence-navigation URLs using `SPECDECK_APP_LINK_BASE` from the installation’s MCP environment. The repository marketplace configuration targets `codex://plugins/specdeck@specdeck/app/specdeck_home`; other marketplaces must set their own identity (for example `@personal` for a personal development install). The viewer route is `/reports/{report_id}?view={view_id}` with optional observation and axis bounds. Reports must exist in the receiving installation’s library. Claude configurations leave this Codex-only setting unset. Navigation uses the documented `openai/deepLink` host context and opens the global app; targeting an existing conversation panel is not supported. The host URL wrapper is separate from the SpecDeck destination and navigation logic.

## Scientific preparation outside MCP

```sh
sh plugins/specdeck/scripts/science python prepare.py
sh plugins/specdeck/scripts/science runtime setup
sh plugins/specdeck/scripts/science runtime doctor
```

On Windows PowerShell, replace `sh plugins/specdeck/scripts/science` with `& "plugins/specdeck/scripts/science.cmd"` in these commands.

The isolated runtime pins Python, NumPy, SciPy, NMRGlue, NMR-ESPy, RDKit,
Matplotlib and MessagePack. The external launcher provisions verified dependencies. MCP tools return an actionable setup command if that runtime is not ready, keeping first-use installation outside tool deadlines. This does
not change system Python or original SpecDeck. MCP does not execute arbitrary
Python or shell code. Save prepared arrays to files and deposit them with MCP.
See [runtime distribution](docs/science-runtime.md).

## Development

```sh
npm ci
npm run build:mcp
sh plugins/specdeck/scripts/science runtime setup
npm test
node --check plugins/specdeck/web/app.mjs
```

Edit plugin identity, version and presentation in `plugins/specdeck/plugin.json`.
The build derives the Codex and Claude plugin manifests, repository marketplace entries
and Desktop MCPB manifest from that identity; do not edit generated metadata separately. `npm run check:package` detects stale metadata
and bundles without rewriting files.

The build bundles the official MCP and MCP Apps SDKs, emits a self-contained UI resource and records third-party notices. Commit the
bundle with its source so installed copies need no dependency setup. Tests cover
numerical integrity, rendering geometry, lifecycle, real stdio MCP transport,
installation without node_modules, conflicting edits, binary imports, temporary
region context and restart recovery. Browser-check affected interactions on real data.
See the [code map](docs/code-map.md) and [release and saved-data versioning policy](docs/versioning.md).

The optional gallery builder runs through the science launcher:

```sh
sh plugins/specdeck/scripts/science python scripts/build-development-gallery.py --out /tmp/specdeck-gallery
```

Development inputs are non-blind and may be private. Do not commit those inputs,
generated arrays, browser captures or session directories.

## Current boundaries

- Native MCP Apps resources and OpenAI sidebar/conversation entrypoints are implemented. Claude Code in Desktop inline/fullscreen rendering and fresh selection-to-chat delivery have been tested with synthetic data (see the Claude integration notes for scope and limitations). Hosted uploads and accounts are not implemented.
- Molecules support one supplied 3D conformer. MolJSON, richer resonance/environment relationships and the iPhone client remain future work. SMILES atom links do not establish chemical correctness.
- Browser Print/PDF exports the current view. Automated multi-page reports are
  not an MCP tool yet.
- Large grids load into memory. Tool calls can reference binary files and return
  compact metadata, but accepted snapshots still materialize arrays on disk.
