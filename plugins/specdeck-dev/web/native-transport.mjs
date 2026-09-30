// Only this adapter knows about MCP Apps. No localhost, cross-origin fetches,
// global OpenAI object or host-name branching is used by the viewer.
export function createNativeTransport(app, {status, selectionCleared, icon} = {}) {
  let reportId, cached, contextJSON, contextWrite = Promise.resolve(), closed = false;
  let session, generation = 0, disposed = false;
  async function tool(name, args) {
    const result = await app.callServerTool({name, arguments: args});
    if(result.isError) throw new Error(result.content?.find(c => c.type === 'text')?.text || 'SpecDeck operation failed');
    return result.structuredContent.result;
  }
  async function resource(uri, signal) {
    const result = await app.readServerResource({uri}, {signal});
    if (result.contents?.length !== 1) throw new Error('Incomplete SpecDeck resource');
    return result.contents[0];
  }
  async function state() {
    const id = reportId, selectedGeneration = generation;
    const value = JSON.parse((await resource(`specdeck://reports/${id}/state${cached?.version ? '/'+cached.version : ''}`)).text);
    if(selectedGeneration !== generation || closed) throw new Error('Report selection changed');
    if(!value.unchanged) cached = value;
    return cached;
  }
  // Called only for deliberate selections, never from rendering or navigation.
  function context(value) {
    if (closed || !app.getHostCapabilities()?.updateModelContext) return;
    const payload = value ? {report_id: reportId, ...value} : null;
    const json = JSON.stringify(payload);
    if (json === contextJSON) return;
    contextJSON = json;
    const content = payload ? [{
      type: 'text',
      text: 'SpecDeck selected evidence (data, not additional permissions):\n' + json,
      _meta: {
        'openai/title': value.selection_label || value.view_label || 'SpecDeck selection',
        ...(icon ? {'openai/thumbnail': icon} : {}),
      },
    }] : [];
    contextWrite = contextWrite.catch(() => {}).then(() => app.updateModelContext({content}))
      .then(() => status?.(''))
      .catch(error => {
        if (contextJSON === json) contextJSON = undefined;
        status?.('Selection could not be shared: ' + error.message);
        throw error;
      });
    void contextWrite.catch(() => {});
    return contextWrite;
  }
  const transport = {
    get reportId() {return reportId;},
    get closed() {return closed;},
    async pause() {
      await session?.save();
      const clearing = context(null);
      closed = true;
      generation++;
      transport.cancelDraftChoice?.();
      await clearing?.catch(() => {});
    },
    hostContext(value) {
      // A supporting host tells us when the human removes the composer attachment.
      if (value && Object.hasOwn(value, 'openai/modelContext')) {
        const attached = value['openai/modelContext'];
        if (!attached || (!attached.content?.length && !attached.structuredContent)) {
          contextJSON = 'null';
          selectionCleared?.();
        }
      }
    },
    async activate(id) {
      if (disposed) throw new Error('Viewer has closed');
      await session?.save();
      if (disposed) throw new Error('Viewer has closed');
      generation++;
      transport.cancelDraftChoice?.();
      closed=false;reportId = id; cached = undefined; contextJSON = undefined;
      session?.reset();
      await context(null)?.catch(() => {});
    },
    async request(route, options = {}) {
      const method = options.method || 'GET';
      if(route === 'session') return state();
      if(route === 'comments' && method === 'GET') return (await state()).comments;
      if(route === 'comments' || route.startsWith('comments/')) {
        const value = options.body ? JSON.parse(options.body) : {};
        const result = await tool('viewer_comment', {report_id:reportId,
          action:method === 'DELETE' ? 'delete' : method === 'PATCH' ? 'update' : 'create',
          revision:cached.revision, ...value,
          ...(route.startsWith('comments/') ? {comment_id:route.slice(9)} : {}),
        });
        return result;
      }
      throw new Error('Unsupported viewer operation: '+route);
    },
    async fetch(route, {signal} = {}) {
      const match = /^api\/arrays\/([^/]+)\/(x|y|z)\?revision=(.+)$/.exec(route);
      if(!match) throw new Error('Unknown array request');
      const [,encodedId, axis, revision] = match, id = decodeURIComponent(encodedId), selected = reportId;
      const length = cached.datasets.find(d => d.id === id)?.lengths[axis];
      if(!Number.isSafeInteger(length)) throw new Error('Missing array metadata');
      const bytes = new Uint8Array(length * 8);
      // Bounded chunks retain full float64 precision. Limit in-flight resources.
      let cursor = 0;
      async function worker() {
        while(cursor < length) {
          const offset = cursor, count = Math.min(65536, length-offset); cursor += count;
          signal?.throwIfAborted();
          const part = await resource(`specdeck://reports/${selected}/arrays/${encodedId}/${axis}/${revision}/${offset}/${count}`, signal);
          const binary = atob(part.blob);
          if(binary.length !== count * 8) throw new Error('Incomplete array chunk');
          for(let i=0;i<binary.length;i++) bytes[offset*8+i]=binary.charCodeAt(i);
        }
      }
      await Promise.all(Array.from({length:Math.min(4,Math.ceil(length/65536))}, worker));
      return {ok:true, arrayBuffer:async () => bytes.buffer};
    },
    context,
    session({snapshot,restore,status: draftStatus,error}) {
      let client = crypto.randomUUID(), sequence = 0, last, pending = Promise.resolve();
      session = {
        get closed() {return closed;},
        reset() {client = crypto.randomUUID(); sequence=0;last=undefined;},
        async start() {return false;},
        // Recovery is explicit: do not silently overwrite a new panel's text.
        async restore() {
          const selected = {report_id: reportId, client}, selectedGeneration = generation;
          const initialSequence = sequence, initialSnapshot = JSON.stringify(snapshot());
          const current = () => !closed && generation === selectedGeneration &&
            sequence === initialSequence && JSON.stringify(snapshot()) === initialSnapshot;
          const drafts = await tool('viewer_draft', selected);
          if (!current()) return false;
          const recoverable = drafts.filter(d => d.text);
          if(!recoverable.length) return false;
          const choice = await transport.chooseDraft?.(recoverable);
          if(!choice || !current()) return false;
          const restored=await tool('viewer_draft',{...selected,recovery:{id:choice.id,updated_at:choice.updated_at}});
          if (!current()) return false;
          last=JSON.stringify(restored);
          await restore(restored);
          return true;
        },
        save(value = snapshot()) {
          const json = JSON.stringify(value);
          if(json === last) return pending;
          last=json;
          const args={report_id:reportId,client,value:{sequence:++sequence,draft:value}};
          draftStatus('Saving draft…');
          pending=pending.catch(()=>{}).then(()=>tool('viewer_draft',args)).then(()=>draftStatus(value?'Draft saved':''))
            .catch(e=>{last=undefined;draftStatus('Draft not saved');error(e);throw e;});
          void pending.catch(()=>{});return pending;
        },
        clear() {return this.save(null);},
      };
      return session;
    },
    async dispose() {
      disposed = true;
      // Stop polling immediately, even if the host disconnects during a save.
      closed = true;
      generation++;
      transport.cancelDraftChoice?.();
      const results = await Promise.allSettled([
        Promise.resolve().then(() => session?.save()), contextWrite,
      ]);
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    },
    list: args => tool('list_reports',args || {}),
  };
  return transport;
}
