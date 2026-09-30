# Native SpecDeck MCP App

The scientific document contract and rendering geometry are unchanged. This migration changes application identity and host transport.

- Agent tools address persistent report_id and expected_revision. Importing a prepared document snapshots its arrays. Reopening preserves accepted data. Closing a panel never deletes a report.
- ReportLibrary uses a short cross-process lock for each transaction. It reloads changed snapshots and bounds the loaded-report cache to three entries. All publication reuses shared reference/comment validation. No HTTP process or active panel is needed for tools.
- The UI uses the official MCP Apps SDK. A content-hashed ui:// resource contains all JavaScript and styles with no external network dependencies. OpenAI global and thread entrypoints open the same component. Other hosts can use the standard render tool if they support MCP Apps; support is capability-detected, not inferred from host names.
- The renderer consumes a transport interface. Native operations use tools/call and resources/read. Array resources are revision-guarded float64 chunks of at most 65,536 elements. Preview reduction remains a rendering choice; numbers are not downsampled in transport.
- Deliberate diamond/atom clicks and pencil point/region selections share a titled evidence snapshot through ui/update-model-context. It includes report/revision, view, exact coordinates and relevant axis/source metadata. Pan, zoom, hover, tab changes and unsent text do not replace it. Click-off or composer removal clears the context; host removal notifications are capability-dependent. The human writes questions in the host composer. No comment save or agent turn is triggered by selecting data. Saved comments remain optional and durable.
- The viewer has no additional native header. The sidebar entry opens the report chooser; active reports use the existing spectrum/molecule shell. A small notice appears only for errors.
- Human comments and drafts use app-visible tools. Tool visibility is a host routing hint, not an authentication boundary. This remains a local single-user plugin; hosted multi-user authorization is a separate deployment project.
- Report navigation is serialized. Returning to the library pauses polling and clears selection context. Resource responses carry a panel-generation guard, so a response from an earlier opening cannot replace current state, even when reopening the same report. Teardown stops polling before awaiting persistence and settles both save/context requests on failure.
- Draft recovery checks the original report, panel generation and unchanged editor state before applying returned text. Changing reports closes the recovery chooser.
- Draft writes are serialized by the panel and acknowledged by the server. Explicit recovery moves ownership atomically and rejects late writes from a recovered panel. Unsent text never appears in read_comments or selection context.
- Application data lives outside installed caches. The UI's ephemeral selections can disappear when the host discards a panel. Saved reports/comments survive. There is no background process per native panel.

## Verification and boundaries

The regression suite covers report persistence across MCP restarts, concurrent edits, resource precision and revision rejection, draft recovery, and context/message separation. A temporary browser harness using the official AppBridge renders the real NMR/IR/molecule report and exercises interactions against the actual stdio server. That proves the standard bridge, not installation-specific Codex or Claude UI availability.

The Codex native UI cannot currently be controlled with the available computer-use tool. Verify the diamond sidebar entry and conversation panel in an updated local installation before claiming complete live-host support. Other hosts have not yet been verified. No hosted service, composer mentions or cloud account system is included. Local file entrypoints are described below.

## Opening experimental files

The app-visible specdeck_file entrypoint registers .swx and .swrx. It passes the opaque host resource to the component; viewer_open_file obtains the local path from host-injected openai/resource request metadata. This local integration requires that host capability and never interprets a resource URI as a path. Preparation reuses the existing explicit readers, snapshots the result in the report library, preserves warnings and never edits the input. It does not auto-refresh or re-import a changing source.

Bruker processed files (1r, 2rr, procs) have no filename extension and require companion files. The extension-only host API cannot register them reliably. Continue using prepare_spectra with one exact pdata directory through the agent. No generic ZIP or JSON associations are registered.
