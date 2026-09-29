// The presence stream remains connected when this page is hidden. Update
// polling and human interaction are deliberately independent of ownership.
export function createViewerSession({ request, snapshot, restore, status, error }, environment = globalThis) {
  const client = environment.crypto.randomUUID();
  const draftRoute = 'draft?client=' + client;
  let source, opened = false, stopped = false, sequence = 0, pending;
  let writes = Promise.resolve(), lastSerialized, failed = false, starting;
  let resolveReady, rejectReady;
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  void ready.catch(() => {});
  function save(value = snapshot()) {
    if (stopped) {
      const failure = new Error("Viewer is closed. Reopen this report to save your draft.");
      status("Draft not saved — viewer closed");
      error(failure);
      const rejected = Promise.reject(failure);
      void rejected.catch(() => {});
      return rejected;
    }
    const serialized = JSON.stringify(value);
    if (serialized === lastSerialized) return writes;
    lastSerialized = serialized;
    failed = false;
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
      if (pending === payload) { lastSerialized = undefined; failed = true; }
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
    source = new environment.EventSource('api/presence?client=' + client);
    source.addEventListener('connected', () => {
      opened = true;
      resolveReady();
      if (pending && failed) {
        lastSerialized = undefined;
        void save(pending.draft);
      } else status(pending ? 'Saving draft…' : lastSerialized && lastSerialized !== 'null' ? 'Draft saved' : '');
    });
    source.addEventListener('shutdown', () => {
      stopped = true;
      rejectReady(new Error('Viewer closed before connecting'));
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
    if (pending) environment.navigator.sendBeacon('api/' + draftRoute,
      new Blob([JSON.stringify(pending)], { type: 'application/json' }));
    source?.close();
    source = undefined;
  }
  return {
    start() {
      if (!starting) {
        connect();
        environment.window.addEventListener('pagehide', hide);
        environment.window.addEventListener('pageshow', connect);
        starting = ready.then(() => this.restore());
      }
      return starting;
    },
    async restore() {
      const requestedAt = sequence;
      await ready;
      await writes.catch(() => {});
      const value = await request(draftRoute);
      // A slow recovery response must not overwrite text typed in the meantime.
      if (sequence !== requestedAt || stopped) return false;
      if (value) {
        lastSerialized = JSON.stringify(value);
        await restore(value);
      }
      return Boolean(value);
    },
    get closed() { return stopped; },
    save,
    clear() { return save(null); },
  };
}
