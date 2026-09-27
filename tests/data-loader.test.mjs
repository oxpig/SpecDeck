import test from "node:test";
import assert from "node:assert/strict";
import {
  createDatasetLoader,
  decodeArray,
} from "../plugins/specdeck-dev/web/data-loader.mjs";

const meta = { id: "trace", kind: "trace", lengths: { x: 2, y: 2 } };
const view = { series: [{ dataset_id: "trace" }] };
const session = (revision) => ({ revision, datasets: [meta] });
function bytes(values) {
  const buffer = new ArrayBuffer(values.length * 8),
    data = new DataView(buffer);
  values.forEach((value, i) => data.setFloat64(i * 8, value, true));
  return buffer;
}
const response = (values) => ({
  ok: true,
  arrayBuffer: async () => bytes(values),
});
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test("array transport preserves signed doubles and permits gaps only in trace y", () => {
  assert.deepEqual(decodeArray(bytes([-4, 1.25]), meta, "x"), [-4, 1.25]);
  assert.deepEqual(decodeArray(bytes([NaN, -2]), meta, "y"), [null, -2]);
  assert.throws(() => decodeArray(bytes([NaN, 1]), meta, "x"), /Non-finite/);
  assert.throws(
    () => decodeArray(bytes([Infinity, 1]), meta, "y"),
    /Non-finite/,
  );
  assert.throws(() => decodeArray(bytes([1]), meta, "x"), /Incomplete/);
  const grid = { ...meta, kind: "grid" };
  assert.deepEqual([...decodeArray(bytes([2, 4]), grid, "x")], [2, 4]);
  assert.throws(() => decodeArray(bytes([NaN, 1]), grid, "y"), /Non-finite/);
});

test("dataset cache is reusable within a revision and invalidated on publication", async () => {
  const calls = [];
  const loader = createDatasetLoader(async (url) => {
    calls.push(url);
    return response(url.includes("revision=second") ? [30, 40] : [1, 2]);
  });
  const [first] = await loader.load(view, session("first"));
  assert.equal((await loader.load(view, session("first")))[0], first);
  assert.equal(calls.length, 2);
  const [second] = await loader.load(view, session("second"));
  assert.deepEqual(second.data.x, [30, 40]);
  assert.equal(calls.length, 4);
});

test("late results from an older selection cannot contaminate the new revision", async () => {
  const old = deferred(),
    signals = [];
  const loader = createDatasetLoader(async (url, { signal }) => {
    if (url.includes("revision=old")) {
      signals.push(signal);
      return old.promise;
    }
    return response([3, 4]);
  });
  const previous = loader.load(view, session("old"));
  const [current] = await loader.load(view, session("new"));
  assert.ok(signals.every((signal) => signal.aborted));
  old.resolve(response([1, 2])); // Deliberately simulate a transport ignoring abort.
  assert.equal(await previous, null);
  assert.equal((await loader.load(view, session("new")))[0], current);
  assert.deepEqual(current.data.x, [3, 4]);
});

test("superseded failures are ignored; active failures are reported and retryable", async () => {
  const old = deferred();
  let fail = true;
  const loader = createDatasetLoader(async (url) => {
    if (url.includes("revision=old")) return old.promise;
    if (fail) throw new Error("offline");
    return response([5, 6]);
  });
  const previous = loader.load(view, session("old"));
  await assert.rejects(loader.load(view, session("new")), /offline/);
  old.reject(new Error("superseded offline error"));
  assert.equal(await previous, null);
  fail = false;
  assert.deepEqual((await loader.load(view, session("new")))[0].data.y, [5, 6]);
});

test("switching to a non-spectral view cancels pending downloads and ignores late results", async () => {
  const pending = deferred(),
    signals = [];
  const loader = createDatasetLoader(async (url, { signal }) => {
    signals.push(signal);
    return pending.promise;
  });
  const reading = loader.load(view, session("first"));
  loader.cancel();
  assert.ok(signals.every((signal) => signal.aborted));
  pending.resolve(response([1, 2]));
  assert.equal(await reading, null);
});
