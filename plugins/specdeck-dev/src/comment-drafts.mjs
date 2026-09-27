import { requireValue } from './package.mjs';

// Unsubmitted human text is kept separate from comments and model evidence.
// Claims are in-memory only; an abandoned page's draft can be recovered after
// refresh or restart, including when the server's port and token have changed.
export function createCommentDrafts({ records, persist, connected, identity, validEdit }) {
  const owners = new Map();
  const sequences = new Map();
  function key(client) {
    if (owners.has(client)) return owners.get(client);
    const claimed = new Set([...owners].filter(([id]) => connected(id)).map(([, id]) => id));
    const available = Object.values(records).filter(d => !claimed.has(d.id))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    const id = available?.id ?? client;
    owners.set(client, id);
    return id;
  }
  function recover(draft) {
    if (!draft) return null;
    let anchor = draft.anchor;
    try {
      if (anchor && JSON.stringify(identity(anchor)) !== JSON.stringify(draft.identity)) anchor = null;
    } catch { anchor = null; }
    return { text: draft.text, view_id: draft.view_id, anchor,
      editing: anchor && validEdit(draft.editing) ? draft.editing : null };
  }
  return {
    read(client) { return recover(records[key(client)]); },
    async write(client, { sequence, draft: value }) {
      requireValue(Number.isSafeInteger(sequence) && sequence > 0, 'Invalid draft sequence');
      if (sequence <= (sequences.get(client) ?? 0)) return { ok: true };
      const id = key(client), next = { ...records };
      requireValue(![...owners].some(([owner, key]) => owner !== client && key === id && connected(owner)), 'Draft has been recovered in another viewer');
      if (value === null) delete next[id];
      else {
        requireValue(typeof value.text === 'string' && value.text.length <= 20000, 'Draft text must be at most 20000 characters');
        requireValue(typeof value.view_id === 'string', 'Draft requires a view ID');
        let anchor = value.anchor ?? null, fingerprint;
        try { fingerprint = anchor ? identity(anchor) : undefined; }
        catch { anchor = null; }
        if (!value.text) delete next[id];
        else next[id] = { id, text: value.text, view_id: value.view_id,
          anchor, identity: fingerprint, editing: typeof value.editing === 'string' ? value.editing : null,
          updated_at: new Date().toISOString() };
      }
      await persist(next);
      records = next;
      sequences.set(client, sequence);
      return { ok: true };
    },
  };
}
