// The presence stream remains connected when this page is hidden. Update
// polling and human interaction are deliberately independent of ownership.
export function createViewerSession({ request, snapshot, restore, status, error }) {
  const client = crypto.randomUUID();
  const draftRoute = 'draft?client=' + client;
  let source, opened = false, stopped = false, sequence = 0, pending;
  let writes = Promise.resolve(), lastSerialized;
  let resolveReady;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  function save(value = snapshot()) {
    const serialized = JSON.stringify(value);
    if (serialized === lastSerialized) return writes;
    lastSerialized = serialized;
    pending = { sequence: ++sequence, draft: value };
    const payload = pending;
    status('Saving draft…');
    writes = writes.catch(() => {}).then(async () => {
      await ready;
      await request(draftRoute, { method: 'POST', body: JSON.stringify(payload) });
      if (pending === payload) {
        pending = undefined;
        status(value ? 'Draft saved' : '');
      }
    }).catch(e => {
      lastSerialized = undefined;
      status('Draft not saved — keep this page open');
      error(e);
      throw e;
    });
    // Event handlers may intentionally not await autosave; keep failures visible.
    void writes.catch(() => {});
    return writes;
  }
  function connect() {
    if (stopped || source) return;
    source = new EventSource('api/presence?client=' + client);
    source.addEventListener('connected', () => {
      opened = true;
      resolveReady();
      if (pending) {
        lastSerialized = undefined;
        void save(pending.draft);
      }
    });
    source.addEventListener('shutdown', () => {
      stopped = true;
      source.close();
      source = undefined;
      status('Viewer closed. Reopen this report through SpecDeck.');
    });
    source.onerror = () => {
      if (opened) status('Reconnecting to viewer…');
    };
  }
  function hide() {
    // This is supplementary to acknowledged autosaves. Presence disconnection
    // and server grace, not delivery of this event, control server cleanup.
    if (pending) navigator.sendBeacon('api/' + draftRoute,
      new Blob([JSON.stringify(pending)], { type: 'application/json' }));
    source?.close();
    source = undefined;
  }
  return {
    async start() {
      connect();
      window.addEventListener('pagehide', hide);
      window.addEventListener('pageshow', connect);
      await ready;
      await this.restore();
    },
    async restore() {
      await ready;
      await writes.catch(() => {});
      const value = await request(draftRoute);
      if (value) await restore(value);
      return Boolean(value);
    },
    save,
    clear() { return save(null); },
  };
}
