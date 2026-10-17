# Claude integration

SpecDeck uses the same stdio MCP server, report library and MCP Apps viewer in
Codex and Claude. No scientific workflow or evidence contract changes are made.

## Claude Code

The generated `.claude-plugin/marketplace.json` points to the shipped plugin.
For local development:

```text
/plugin marketplace add /absolute/path/to/SpecDeck2
/plugin install specdeck-dev@specdeck
```

After these changes are pushed, users with repository access can instead add
`oxpig/SpecDeck2`. The plugin's generated `.claude-plugin/plugin.json` launches
`src/mcp-launch.mjs` using `${CLAUDE_PLUGIN_ROOT}`. Claude discovers the existing
`skills/` directory. The existing scientific launcher and host permissions apply;
no shell-execution MCP tool has been added. A terminal does not render the viewer.
Start a fresh Claude Code session after installation. If the original SpecDeck
plugin is enabled, disable it when testing this plugin to avoid competing scientific
instructions. For local development updates, use `claude plugin update
specdeck-dev@specdeck`; then start a new session.

## Ordinary Claude Desktop chat

Build the local Desktop extension:

```sh
npm ci
npm run build:mcp
npm run package:claude
```

This generates `artifacts/specdeck-dev.mcpb` with the pinned official MCPB packer.
Install that file using Claude Desktop's extension installer. The bundle includes
only shipped plugin files and license notices, not repository data or reports.
Claude Desktop supplies Node; the manifest requires Node 20+.

For development, the same packaged server can be connected through
`claude_desktop_config.json` using an absolute Node executable and the installed
`src/mcp-launch.mjs` path. Preserve other configuration. Restart Claude to reload.
Use `SPECDECK_LIBRARY_HOME` to isolate synthetic test reports if needed.

An MCPB connects the server; it does not install the plugin skills automatically.
The MCP descriptions and reference resources remain available. Ordinary chat also
does not automatically share its code-execution filesystem with the local server.
Full scientific analysis in Desktop chat is not yet certified: runtime setup and
transfer of chat-uploaded/generated files require separate testing. Do not add
scientific workflow instructions or a general execution tool to conceal that gap.

MCP tools use an already prepared scientific runtime. On a fresh machine, prepare
it with the existing installed `scripts/science.mjs runtime setup` command before
imports or molecule generation. Desktop extension installation alone does not
provision Python. Reports remain in the existing application-data
library (stored under `SpecDeck2`), outside either host's plugin cache.

## Shared viewer behaviour

- `open_report` renders the report; `specdeck_home` opens the library through an
  agent call as well as the existing Codex entrypoint.
- Fullscreen is negotiated through standard MCP Apps capabilities. A small
  expansion button appears only in inline mode when fullscreen is advertised.
  The host supplies the return/close control. Host safe areas and sizing are used.
- Surrounding chrome uses host theme tokens. Scientific plots and molecular
  drawings retain their white surface and established scientific colours.
- Deliberate selections use standard `ui/update-model-context`. OpenAI attachment
  titles, icons and composer-removal synchronization remain optional enhancements;
  equivalent Claude attachment chips are not assumed.
- No Claude-specific HTTP server, sidebar imitation or file-opening hook is added.
  Local paths can still be supplied to `prepare_spectra` as before.

## Validation

Both Claude manifests validate, and MCPB packing validates its manifest. The test
suite checks installer entrypoints, persistence and arrays, context/message
separation, fullscreen refusal/re-entry and partial host-context updates.

On 2026-10-12 the packaged server was connected in Claude Desktop through its
local development configuration, using a separate library containing synthetic
ethanol 1H/IR traces and a molecule. Native inline rendering, fullscreen, IR tab
selection and saved-comment retrieval worked. The scientific runtime was already
prepared. This was not a cold extension-installer or Windows test.

Direct selection context did **not** pass the user-assisted test: after selecting
the unsaved 3.45–3.8 ppm observation, Claude reported receiving no selection
context when asked to answer without tools. The viewer advertised selection
support and showed no sharing error. The existing transport uses the documented
`app.updateModelContext({content})` API; this test does not establish whether the
loss occurred in the host or our integration. Saved comments were retrieved by
`read_comments`, which is a separate path and does not prove silent context
delivery. Do not claim selection-context parity with Codex yet.

The same day, `specdeck-dev@specdeck` was installed at user scope in Claude Code
from the local marketplace. A fresh read-only Code session successfully called
`inspect_report` on the synthetic report and discovered both shipped skills.
The installed launcher, MCP/UI bundles, runtime lock and skills matched the local
source; the installed scientific runtime passed `runtime doctor`. This verifies
Code discovery and tool access, not an end-to-end scientific analysis.

## References

- [MCP Apps](https://claude.com/docs/connectors/building/mcp-apps/getting-started)
- [UI guidance](https://claude.com/docs/connectors/building/mcp-apps/design-guidelines)
- [Desktop bundles](https://claude.com/docs/connectors/building/mcpb)
- [Plugin manifests](https://code.claude.com/docs/en/plugins-reference)
- [Plugin availability](https://support.claude.com/en/articles/13837440-use-plugins-in-claude)
