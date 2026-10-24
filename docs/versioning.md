# Releases and saved-data compatibility

SpecDeck uses 0.x release numbers while the product evolves. The next planned
release is 0.2.0; ordinary commits do not change the published version.

- Planned releases containing improvements: 0.2.0, 0.3.0, 0.4.0.
- Corrective patches to a released version: 0.2.1, 0.2.2.
- Publish each version once. Record breaking changes and upgrade steps in release notes.
- plugins/specdeck/plugin.json is the only authored software release number.
  build:mcp generates matching manifests and embeds that number in MCP and the viewer.

## Saved data

Reports use format specdeck-report and schema_version 1.0.0. This contract covers
field structure and meaning, numerical representation, molecular identity and
evidence references. Incompatible changes increment the schema major number;
truly compatible additions increment its minor number; compatible corrections
increment its patch number. Code-only and documentation-only changes do not
change it. Never assume future versions are readable: this implementation accepts
exactly 1.0.0 until support for another version is implemented and tested.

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

## Initial offline conversion

Stop all SpecDeck MCP connections/viewers, including Codex and Claude processes
sharing the library. Old installed code cannot gain the new checks retroactively;
file locks alone cannot prevent an idle old process writing after migration.
Do not downgrade against a converted library.

Run the explicit development migration (not an agent-facing viewer CLI):

    node scripts/migrate-data-contract.mjs --library /absolute/library --backup /absolute/new-backup --offline

Rehearse on a temporary library first. The script validates every report, makes
metadata backups, records a journal, then atomically replaces individual JSON
files. Only the known specdeck-viewer-v1 header and unversioned organisation
shape are converted; unknown formats and invalid reports stop the preflight.
It preserves report IDs, dates, annotations, groups, molecular graphs and data
references. It does not rewrite original experiment files or shared evidence
bytes. Header changes generate new revisions. Normal reads never migrate.

The backup contains original changed files and migration.json. On an ordinary
write failure the script restores applied files. On process interruption, keep
all connections stopped: restore every original listed in that journal to its
library-relative path before restarting or rerunning the conversion. Do not
restore metadata over a library that has accepted new edits since migration.
Unchanged reports need no conversion. Folder/Trash metadata is preserved.

## Release checks

Before publication, test the candidate against a temporary library created by
the previous release: launch, reopen reports, use representative MCP reads and
writes, inspect the viewer, retain folders/Trash, and export/import data. If
saved formats change, rehearse migration plus interrupted/failed upgrades.
Test installation on supported hosts and document any restart or prerequisites.
Do not refresh a running user's installation into an incompatible data format
without coordinating conversion and restarting old connections.
