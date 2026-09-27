# SpecDeck2 implementation audit — 27 September 2026

This audit reviewed the current working tree, including the existing uncommitted MCP, molecule and native-reader work. It is an implementation review, not a public-release certification or a scientific validation of arbitrary inputs.

## Changes made

| Finding | Change and reason |
| --- | --- |
| Build paths used URL pathname directly | Decode file URLs with fileURLToPath. Reproduced failure in a temporary checkout containing spaces; a regression now builds from a path containing both spaces and percent characters. |
| Linux storage roots differed by capitalization; Windows fallback differed | One application-data resolver now supplies viewer, MCP snapshot and science defaults. Existing explicit component overrides remain available. |
| Simultaneous viewer open could fail before the winning process published server.json | Contending openers wait within the existing startup timeout and reuse the accepted viewer. Six simultaneous child launches are tested. |
| Stale owner reclamation was not serialized | A short exclusive acquisition guard protects inspection, deletion and creation of the owner record. Concurrent recovery admits one writer. An interrupted guard is diagnosed conservatively and never automatically deleted. No lock dependency or background heartbeat was added. |
| Invalid PID records could be interpreted as process-group IDs | Validate owner records before process checks; retain invalid records and return an actionable error with the relevant path. |
| Report snapshots and viewer bearer URLs inherited broad file modes | Atomic JSON writes and owner locks use 0600; newly created state directories use 0700 on POSIX. Existing directory permissions are not recursively rewritten. |
| Malformed Bruker block metadata reached the underlying parser | Validate the positive integral XDIM values needed to reconstruct supported 2D blocked arrays. Missing, zero, fractional, negative and non-dividing values produce explicit unsupported-layout results. External preparation remains available. |
| Evidence navigation could complete after a newer tab selection | Ignore a superseded selection and check the currently loaded dataset before focusing an evidence anchor. Normal atom-to-spectrum navigation remains unchanged. |

## Boundaries retained

The MCP schema, generic report representation and thirteen-tool surface remain unchanged. Decoding stays separate from scientific interpretation and rendering. This change introduces no new scientific workflow, implicit archive discovery, formatting framework or runtime dependency. The generated SDK bundle was rebuilt.

The Linux default now consistently uses SpecDeck2 under XDG_DATA_HOME (or ~/.local/share). Older lowercase specdeck2 report directories are not moved or deleted; their saved current.json and explicit state_dir remain usable. macOS defaults do not change.

## Verification

- Full Node suite: 74 tests passed, including scientific decoding, molecular depictions, schema/reference validation, persistence, MCP lifecycle and new packaging/ownership regressions.
- Managed scientific runtime: cold provisioning and full scientific checks passed on Apple Silicon macOS. The resolver refactor changed the runtime implementation fingerprint, so verification was repeated in a newly provisioned slot.
- Plugin manifest validation, JavaScript syntax and Git whitespace checks passed. The refreshed installed plugin (0.1.0+codex.20260927193949) initialized from its retained snapshot, listed 13 tools and returned the expected structured ENOENT error for a missing report.
- Browser: molecule selection and atom-to-spectrum navigation verified using the existing mixed spectral/molecular demonstration. With an eight-second array-response delay, switching to the reaction tab superseded the pending evidence navigation; the selected tab and inspector remained correct and the browser reported no console errors.
- The first full run encountered offline MCP checks before the new runtime was ready. The completed rerun passed after provisioning; the initial failures are not counted as a successful run.

## Remaining release work

- Choose a repository license and review distribution notices before public distribution. This checkout has third-party notices but no project LICENSE; this audit does not select legal terms on the owner's behalf.
- Run native installation/lifecycle checks on Linux x64 and Windows x64, and verify the supported Node 20 baseline. This audit ran Node 25 on macOS; previous Linux arm64 development trials do not substitute for all-platform release checks.
- Establish CI for the supported matrix before advertising general availability. There is currently no CI workflow in this checkout.
- A large-array memory/latency benchmark and accessibility review remain separate release checks. The current implementation materializes reports in memory; this review does not claim unbounded dataset support.

No repository visibility change, commit or push was performed by this audit.
