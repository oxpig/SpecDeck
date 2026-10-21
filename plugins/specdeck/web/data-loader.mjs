// Decode the server's little-endian transport independently of host endianness.
// NaN is the wire representation of a trace y gap, never a coordinate.
export function decodeArray(bytes, meta, key) {
  if (bytes.byteLength !== meta.lengths[key] * 8)
    throw new Error("Incomplete array: " + meta.id + "." + key);
  const input = new DataView(bytes);
  const values =
    meta.kind === "trace"
      ? new Array(meta.lengths[key])
      : new Float64Array(meta.lengths[key]);
  for (let i = 0; i < values.length; i++) {
    const value = input.getFloat64(i * 8, true);
    if (Number.isNaN(value) && meta.kind === "trace" && key === "y")
      values[i] = null;
    else {
      if (!Number.isFinite(value))
        throw new Error("Non-finite array value: " + meta.id + "." + key);
      values[i] = value;
    }
  }
  return values;
}

// One active selection, with a cache scoped to an accepted report revision.
// Superseded requests return null even if their transport ignores cancellation.
export function createDatasetLoader(fetcher = fetch) {
  let revision,
    controller,
    sequence = 0;
  const cache = new Map();
  return {
    cancel() {
      ++sequence;
      controller?.abort();
    },
    async load(view, session) {
      controller?.abort();
      const active = new AbortController(),
        ticket = ++sequence;
      controller = active;
      if (revision !== session.revision) {
        cache.clear();
        revision = session.revision;
      }
      try {
        const loaded = await Promise.all(
          view.series.map(async ({ dataset_id }) => {
            if (cache.has(dataset_id)) return cache.get(dataset_id);
            const meta = session.datasets.find((d) => d.id === dataset_id);
            if (!meta) throw new Error("Unknown dataset: " + dataset_id);
            const entries = await Promise.all(
              Object.keys(meta.lengths).map(async (key) => {
                const url =
                  "api/arrays/" +
                  encodeURIComponent(meta.id) +
                  "/" +
                  key +
                  "?revision=" +
                  encodeURIComponent(session.revision);
                const response = await fetcher(url, { signal: active.signal });
                if (!response.ok)
                  throw new Error("Could not load " + meta.id + "." + key);
                return [
                  key,
                  decodeArray(await response.arrayBuffer(), meta, key),
                ];
              }),
            );
            const dataset = { ...meta, data: Object.fromEntries(entries) };
            if (ticket === sequence) cache.set(dataset_id, dataset);
            return dataset;
          }),
        );
        return ticket === sequence ? loaded : null;
      } catch (error) {
        if (ticket !== sequence) return null;
        active.abort();
        throw error;
      }
    },
  };
}
