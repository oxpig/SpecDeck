# Claude integration

SpecDeck has one scientific backend, report contract, library and viewer. Codex
and Claude adapters handle host installation, navigation and selection delivery.
No report migration or scientific skill fork is needed.

## Installation and updates

Follow the [installation guide](installation.md). The installer uses Claude's
marketplace commands, prepares the managed runtime, and runs the installed
host-specific registration helper. The guide also documents these steps separately. Desktop uses
`hosts/claude/install.mjs`; terminal Claude uses
`hosts/claude/register-terminal.mjs`. Both register a stable launcher in the Claude
profile's plugin data directory. On startup it resolves the installed user plugin,
so a cache-directory change does not leave the connection pointing at an old copy.
Explicit local development marketplaces retain Claude's in-place loading behavior.
Verify MCP startup and reconnect before claiming the host connection works.

For Desktop, setup uses `hosts/claude/install.mjs`: unrelated configuration
is preserved, original configuration is backed up, and unmanaged connections are
not overwritten. Linux uses `$XDG_CONFIG_HOME/Claude/claude_desktop_config.json`,
or `~/.config/Claude/claude_desktop_config.json` when XDG_CONFIG_HOME is unset or
not absolute. The default configuration folder must already exist. Setup retries
unrelated concurrent preference changes and refuses conflicting changes to the
SpecDeck connection. Restart Claude and start a fresh **local Code** session after installation.

The plugin supplies the shared skills and a Claude selection-context mod. The
Desktop connection supplies MCP tools and the embedded viewer. Registering the
server only through the plugin currently produces a widget without the required
resource/tool bridge in Desktop Code. Do not install a second plugin MCP
connection alongside the Desktop connection. Existing PoC/development servers
are not removed automatically; disable duplicates when choosing production setup.

Both hosts use the normal application-data library (stored under `SpecDeck2`)
and the same managed scientific runtime by default. Neither adapter sets
`SPECDECK_LIBRARY_HOME`. An explicit override selects a different library;
set identical overrides on both hosts if sharing a custom location. Multiple
processes retain the backend's locking and revision checks.

### Terminal Claude Code

Install the same plugin and run `hosts/claude/register-terminal.mjs`. It registers
the installed server at user scope through `claude mcp add-json`. Terminal Claude does not read
Desktop's MCP configuration. The helper marks its connection so reruns can
update it, and refuses to replace an unmanaged server named `specdeck`.
Terminal sessions can author and inspect reports but do not render MCP Apps.
Choose Desktop setup for Desktop sessions; do not add a second terminal connection
to compensate for a Desktop session that has not been restarted.

### Ordinary Desktop chat and MCPB

`npm run package:claude` builds the optional `artifacts/specdeck.mcpb` from
shipped files with the pinned official packer. It connects the same server but
does not install Code skills or the prompt-submit mod. Ordinary Desktop chat is
not covered by the Code selection-delivery guarantee. Its hosted file sandbox
also differs from the local server; full scientific workflows there remain
uncertified. Do not install both the MCPB and the managed Desktop registration.

## Host boundaries

- `src/`, `web/`, `runtime/`, `scripts/science*` and `skills/` remain shared.
  MCP tools, report fields, arrays, evidence links and storage are identical.
- `hosts/codex/` owns OpenAI entrypoint metadata, deep-link extraction,
  attachment metadata and the optional report-to-composer affordance.
- `hosts/claude/` owns registration, launch configuration and the mod that reads
  the active widget's context on prompt submission. It appends fresh evidence
  without replacing the user's message or inventing scientific instructions.
- The shared MCP Apps transport still owns rendering, standard context updates,
  resource access, fullscreen negotiation and theme tokens. A generic theme
  probe resolves host `light-dark()` colours; there is no second viewer.
- Claude does not advertise Codex sidebar/thread entrypoints or inherit Codex
  evidence URLs. Without a native link base, `get_view_link` uses the shared
  local browser viewer and library. See [evidence navigation](native-mcp-app.md#evidence-navigation).

The Claude mod isolates state by session, reads context at submission, rejects
mixed-report/conflicting-current-view snapshots, bounds response size and waits at most three
seconds. On read failure it sends a short warning instead of stale evidence.
Deliberate selections from multiple views retain their original view identities.
The “Ask SpecDeck” button appends a question to the composer; it never
sends a message automatically. Slash commands bypass context attachment.

## Verification on 24 October 2026

- The final full repository suite passed: 779 tests in approximately 37 seconds.
  An earlier run intermittently failed the unchanged corrupt-progress migration
  recovery test; 20 isolated repetitions and the final full run passed. Its
  migration/locking source was not changed by this integration.
- Real Codex and Claude launchers against a temporary shared library exposed
  identical tool schemas/descriptions, read the same saved report and binary
  arrays with gaps, and rejected one of two conflicting simultaneous edits.
- Claude's own plugin validator and mod test runner passed. Mod tests cover
  changing selections, failure/recovery and the composer affordance.
- A native local Code session in Claude Desktop opened a synthetic two-view
  report, rendered it inline and in a separate expanded pane, and switched tabs.
  With Signal A selected, Claude answered “Signal A at 3 ppm” without tool calls.
  Clearing selection and switching tabs delivered “Second view” with no selected
  observation, again without tools. Multi-selection delivered both 3 and 7 ppm
  observations. The actual shared-library benzoin report also opened with its
  existing revision; selecting oxygen atom a4 and changing spectrum preserved
  the selection’s original view while identifying the newly active view.
  No report content was changed by these tests.
- The plugin-only connection failure was reproduced before changing registration;
  the Desktop connection resolved it. The separate PoC is not a dependency.

These checks establish the tested macOS native path, not Windows native UI
certification or arbitrary host-version compatibility. Existing Codex tests cover
its attachment metadata, composer synchronization and navigation. Both hosts
continue to use the same backend tests for scientific and storage behavior.

## References

- [Claude Desktop MCP connections](https://code.claude.com/docs/en/desktop#mcp-servers-from-the-claude-desktop-chat-app)
- [Claude plugin mods](https://code.claude.com/docs/en/plugins/mods/reference)
- [MCP Apps](https://claude.com/docs/connectors/building/mcp-apps/getting-started)
- [OpenAI shared MCP Apps UI](https://developers.openai.com/plugins/build/chatgpt-ui)
