import {readJSON} from './report-state.mjs';

// Only derived files are disposable. Authoritative report reads remain strict.
export async function readDerivedCache(filename, valid) {
  try {
    const value = await readJSON(filename, null);
    return valid(value) ? value : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function unavailableReport(report_id, error) {
  const reasons = {
    viewer_state_locked: 'Report busy', invalid_viewer_lock: 'Report lock unavailable',
    ENOENT: 'Report file missing', EACCES: 'Report unreadable', EPERM: 'Report unreadable',
    molecule_index_failed: 'Molecule index unavailable',
  };
  return {report_id, reason: reasons[error.code] ?? (error instanceof SyntaxError ? 'Invalid report data' : 'Report unavailable')};
}

export const withUnavailable = unavailable_reports => unavailable_reports.length ? {unavailable_reports} : {};
export function inFolder(organization, id, folder) {
  const record = organization.reports[id];
  return folder === 'trash' ? Boolean(record?.deleted_at) : !record?.deleted_at &&
    (folder === 'all' || (folder === 'unfiled' ? !record?.folder_id : record?.folder_id === folder));
}
