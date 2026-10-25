# Releases and saved-data compatibility

SpecDeck uses 0.x release numbers while the product evolves. The next planned
release is 0.2.0; ordinary commits do not change the published version.

- Planned releases containing improvements: 0.2.0, 0.3.0, 0.4.0.
- Corrective patches to a released version: 0.2.1, 0.2.2.
- Publish each version once. Record breaking changes and upgrade steps in release notes.
- plugins/specdeck/plugin.json is the only authored software release number.
  build:mcp embeds that number in MCP, the viewer, and distribution manifests.
  Claude's plugin manifest deliberately omits `version`: its native manager uses
  the Git commit to detect updates during development. This does not change the
  software release number or the saved-data contract.

## Saved data

Reports use format specdeck-report and schema_version 2.0.0. This contract covers
field structure and meaning, numerical representation, molecular identity and
evidence references. Keep this version stable for compatible optional fields,
features and corrections. UI, dependency and documentation updates do not change
it. Only an incompatible saved-data change requires a new contract version and
an explicit, tested conversion; this should be rare. Never assume an unknown
version is readable: this implementation accepts exactly 2.0.0.

Version 2 makes record/configuration keys explicit and places supporting metadata
in `details`. The existing conversion engine applies the 1.0.0 → 2.0.0 step
(and the earlier legacy step when needed). It preserves scientific data and dates,
and stops before publication if metadata conflicts with existing `details` or an
unknown setting needs review. Normal reads never convert saved reports.

Newly authored input may omit both format and schema_version, inline or in a JSON
file. The authoring boundary supplies the current header and validates the report
before saving. Supplied headers must be complete and supported; they are never
silently replaced. Agents preserve headers when reusing exported reports.
Persisted-library reads remain strict, and saved/exported reports always carry
their header. Compatible additions therefore do not block older reports or
require conversion. No general automatic-upgrade framework is needed.

Library folder/Trash records use format_version: 1 in organization.json. This
internal marker changes only when that separate persisted structure changes.
Unknown formats stop affected operations before edits or deletion. A missing
organisation file means no saved organisation; it is not a substitute for an
existing damaged or unsupported file. Deletion recovery requires the file.

Cleanup must understand every retained report (including Trash) before sweeping
unreferenced objects. Unknown formats and invalid reference envelopes abort the
sweep. Runtime fingerprints and derived cache identifiers remain internal.
Outdated or malformed derived caches rebuild from verified evidence; unreadable
files, missing evidence and checksum failures remain errors.

## Opening a library that needs upgrading

The plugin opens its library screen before requesting saved reports. A mixed
library shows compatible reports alongside a neutral count of reports needing
an upgrade. Reading the screen does not convert reports. Known unversioned
folder metadata can be read after validation, but changes remain blocked until
that shared index is upgraded. Damaged or unsupported folder metadata gets a
separate recovery/update message rather than an empty library.

## Converting saved reports

The library offers **Convert reports** for supported older formats. A separate
Node process checks every report, saves original changed metadata and a journal,
then publishes the conversion. The viewer shows progress and refreshes when it
finishes. Closing the tab or its MCP connection does not stop the worker. Opening
the library alone never converts data.

Conversion uses the existing library and report locks. New readers are gated
while conversion runs; existing operations finish before their data is changed.
Repeated clicks join the active job. Lock owner records are prepared before their guard directory is published
atomically, so a terminated worker cannot leave an empty PID record. Recovery clears only guards identified as belonging to that dead
migration worker; unrelated or malformed locks are not guessed away. The UI cannot supply arbitrary paths: the
job uses its connected library and creates a unique backup in the sibling
`<library-name>-migration-backups` directory. Backup locations are visible in
the panel. Backups are retained; normal report cleanup does not remove them.
They contain changed metadata, not another copy of immutable scientific data.

The engine is `plugins/specdeck/src/library-migration.mjs`; transformations
are in `data-migrations.mjs`. Explicit ordered steps support skipped releases.
Missing, ambiguous or unknown conversion paths stop before publication. The
current conversion only changes the known old report header and unversioned
folder index. IDs, dates, narrative, groups, evidence links and binary objects
are preserved. No original experiment files are rewritten.

A persistent marker distinguishes checking (no authoritative writes) from
publication. Normal publication failures roll back. After a crash or failed
rollback, the library offers **Recover migration**. Recovery verifies backups
and affected files before restoring anything; unexpected edits or checksums
stop recovery. A committed journal is never rolled back. Interrupted recovery
can be retried. Temporary-library tests cover both interruption phases.

`migration-job.mjs` handles job launch and status; `migration-worker.mjs` calls
the same engine outside the MCP event loop. The status file is advisory; the
engine's durable journal and marker decide recovery. App-only MCP tools expose
status and start/recover actions, without extending scientific tools. The small
`scripts/migrate-data-contract.mjs` wrapper remains for offline maintainer
recovery; users and agents do not need scripts or manually chosen backup paths.

Install the updated plugin and restart older Codex/Claude connections before
conversion. Arbitrarily old runtimes cannot retroactively gain today's access
checks; locks coordinate supported clients, not unrelated software or direct
filesystem edits. Do not downgrade against a converted library. Metadata and
directory entries are flushed before publication on POSIX; Node has no portable
Windows directory-fsync API. Keep independent backups for hardware failures.

## Release checks

Before publication, test the candidate against a temporary library created by
the previous release: launch, reopen reports, use representative MCP reads and
writes, inspect the viewer, retain folders/Trash, and export/import data. If
saved formats change, rehearse migration plus interrupted/failed upgrades.
Test installation on supported hosts and document any restart or prerequisites.
Do not refresh a running user's installation into an incompatible data format
without coordinating conversion and restarting old connections.
