# Native SpecDeck MCP App

The scientific document contract and rendering geometry are unchanged. This migration changes application identity and host transport.

- Agent tools address persistent report_id and expected_revision. Importing a prepared document retains its exact arrays and displayed image bytes in the shared immutable object store. Reopening preserves accepted data. Closing a panel never deletes a report.
- ReportLibrary uses a cross-process report lock for each transaction; imports, mutations, exports and cleanup also share a library storage lock so reclamation cannot race publication. It reloads changed snapshots and bounds the loaded-report cache to three entries. All publication reuses shared reference validation. No HTTP process or active panel is needed for tools.
- The UI uses the official MCP Apps SDK. A content-hashed ui:// resource contains all JavaScript and styles with no external network dependencies. OpenAI global and thread entrypoints open the same component. Other hosts can use the standard render tool if they support MCP Apps; support is capability-detected, not inferred from host names.
- The renderer consumes a transport interface. Native operations use tools/call and resources/read. Array resources are revision-guarded float64 chunks of at most 65,536 elements. Preview reduction remains a rendering choice; numbers are not downsampled in transport.
- Deliberate diamond/atom clicks share a titled evidence snapshot through ui/update-model-context. Option/Alt-drag (or the Select regions toolbar button) adds one region context block per drag, retaining prior selections. Trace regions use x intervals; grid regions use xy rectangles. Overlaid traces share one comparison block with per-dataset ranges. Each block retains report/revision, view, coordinates, axes and source metadata. Temporary regions display only a highlight. Toolbar selection mode persists across tabs; Escape cancels an unfinished drag and disables it, leaving completed selections intact. Ordinary clicks replace selection; Shift-click accumulates. Pan, zoom and tab changes do not publish context. No selection saves an annotation or sends a chat message.
- The OpenAI model-context extension notifies the app of composer removals. The adapter reconciles partial removals and clears with the local collection, while ignoring acknowledgements of its own updates. Dismissing a region preserves unrelated inspector selection; Back navigation cannot reattach a dismissed block. Pending updates are serialized and reconciled without dropping newer clicks. We do not guess whether sending a message clears the composer: the host's reported attachment state is authoritative. Hosts without this extension still receive standard model-context updates but cannot synchronize composer-side removals. Hosts without updateModelContext disable both the region toolbar control and its Alt-drag shortcut.
- The viewer has no additional native header. The sidebar entry opens the report chooser; active reports use the existing spectrum/molecule shell. A small notice appears only for errors.
- Report navigation is serialized. Returning to the library pauses polling and clears selection context. Resource responses carry a panel-generation guard, so a response from an earlier opening cannot replace current state, even when reopening the same report. Teardown stops polling before awaiting pending context delivery.
- Application data lives outside installed caches. The UI's ephemeral selections can disappear when the host discards a panel. Saved reports survive. Legacy comment/draft files are ignored and left untouched. There is no background process per native panel.

## Evidence navigation

`get_view_link` validates the report, view, optional observation and axis bounds
before returning a link. Links open the current saved report, not a frozen
revision. The report must exist in the receiving library.

For Codex, `SPECDECK_APP_LINK_BASE` in the installation's MCP environment selects
the native app. The repository marketplace uses
`codex://plugins/specdeck@specdeck/app/specdeck_home`; another marketplace must
use its own installed identity. The host adapter reads the documented
`openai/deepLink` context. Native links open the global app, not a specifically
targeted conversation panel.

The shared destination is `/reports/{report_id}?view={view_id}`, with optional
observation and axis bounds. Host URL wrapping is separate from destination
validation and viewer navigation. Claude leaves the Codex link base unset.
Without a native link base, the shared navigation service starts or reuses a
protected local browser viewer reading the same library; it does not copy the
report into a separate store. Browser links depend on that local server remaining
available. Opening the native panel itself does not start a browser server.

## Appearance

The shared `web/theme.css` tokens and `web/theme.mjs` controller own light and dark presentation. The native adapter supplies the standard MCP Apps host theme and style variables, including live updates; browser previews fall back to the operating-system preference. Renderers consume resolved tokens without changing report data, axis ranges, selection or molecular geometry. Brand annotation fills and explicit plot colours are preserved; dark mode adds contrasting annotation edges and text. Supplied images retain their original colours.

## Verification and boundaries

The regression suite covers report persistence across MCP restarts, concurrent edits, resource precision and revision rejection, region gestures, and context/message separation. A temporary browser harness using the official AppBridge renders the real NMR/IR/molecule report and exercises interactions against the actual stdio server. That proves the standard bridge, not installation-specific Codex or Claude UI availability.

Browser AppBridge checks do not establish installed-host behavior. Verify the conversation panel with the updated plugin connection before claiming complete live-host support. Other hosts have not yet been verified. No hosted service, composer mentions or cloud account system is included. Local file entrypoints are described below.

## Opening experimental files

The app-visible specdeck_file entrypoint registers .swx and .swrx. It passes the opaque host resource to the component; viewer_open_file obtains the local path from host-injected openai/resource request metadata. This local integration requires that host capability and never interprets a resource URI as a path. Preparation reuses the existing explicit readers, snapshots the result in the report library, preserves warnings and never edits the input. It does not auto-refresh or re-import a changing source.

Bruker processed files (1r, 2rr, procs) have no filename extension and require companion files. The extension-only host API cannot register them reliably. Continue using prepare_spectra with one exact pdata directory through the agent. No generic ZIP or JSON associations are registered.

Context contract: [OpenAI model-context extension](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#uiupdate-model-context-extensions), linked from the [official extension guide](https://developers.openai.com/plugins/build/extensions).

## Claude

The same viewer and server are packaged for Claude Code and Claude Desktop.
See [Claude integration](claude-integration.md) for installation, runtime boundaries
and the native-host test results. The report library entrypoint is also model-visible
so it can be opened without a host-specific sidebar.
