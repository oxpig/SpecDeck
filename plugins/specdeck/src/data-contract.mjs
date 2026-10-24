// Persisted data versions are independent of the software release.
export const REPORT_FORMAT = 'specdeck-report';
export const REPORT_SCHEMA_VERSION = '1.0.0';
export const ORGANIZATION_FORMAT_VERSION = 1;
export function contractError(code, message) {
  return Object.assign(new Error(message), {code, diagnostic: message});
}
export function checkReportHeader(doc) {
  if (doc.format !== REPORT_FORMAT)
    throw contractError('unsupported_report_format', 'Unsupported report format. Existing specdeck-viewer-v1 reports require explicit migration; do not overwrite them.');
  if (doc.schema_version !== REPORT_SCHEMA_VERSION)
    throw contractError('unsupported_report_schema', 'Unsupported report schema ' + String(doc.schema_version) + '. This installation supports ' + REPORT_SCHEMA_VERSION + '; update SpecDeck or use an explicit migration.');
}
