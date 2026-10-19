# Report lifecycle and edit safeguards

Use tool descriptions and schemas for call syntax. Consult these notes for reopening, preservation and replacement.

## Open and inspect

Reports persist outside the plugin cache, independently of viewer panels. Find existing reports by `report_id`; file imports reuse the same path, while inline imports reuse the document ID. A different file path can create another report. Reopening never publishes edits. Opening and updates already validate inputs.

Inspection may omit payloads or return selected fields. Partial records are not full-replacement inputs. Dataset counts describe recorded observations/integrals, not visible peaks or scientific completeness.

## Small updates

Prefer `update_records` for field edits. Full-record upserts must retain metadata and evidence links that should survive. Use the latest revision; on conflict, inspect and reconcile before retrying. Failed updates apply nothing.

Mutation receipts acknowledge submitted IDs, not scientific differences. Change lists may be truncated; inspect records when verification requires their contents. An unchanged update retains its revision.

## Replacement and removal

`replace_report` replaces the whole report. Preserve its document ID, valid references and saved molecule identity fields (`graph`, `hydrogen_reference`); do not author those fields. Use a new molecule ID for changed structure.

Viewer selections are temporary context: they neither save observations nor start an agent turn. Tools can operate while the panel is closed.
