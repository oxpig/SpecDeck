export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const forward = (v, scale) => (scale === "log" ? Math.log10(v) : v);
export const inverse = (v, scale) => (scale === "log" ? 10 ** v : v);
// Fractions use screen coordinates: x increases rightwards, y downwards.
// Windows are always [low, high] in transformed (linear/log) coordinates.
export function axisFraction(value, bounds, axis, settings = {}) {
  let f =
    (forward(value, settings.scale) - bounds[0]) / (bounds[1] - bounds[0]);
  if (settings.direction === "descending") f = 1 - f;
  return axis === "y" ? 1 - f : f;
}
export function axisValue(fraction, bounds, axis, settings = {}) {
  let f = axis === "y" ? 1 - fraction : fraction;
  if (settings.direction === "descending") f = 1 - f;
  return inverse(bounds[0] + f * (bounds[1] - bounds[0]), settings.scale);
}
export function rangeExtent(values) {
  let lo = Infinity,
    hi = -Infinity;
  for (const v of values)
    if (v !== null) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  return [lo, hi];
}
export function nonzero([lo, hi]) {
  return lo === hi
    ? [
        lo - Math.max(Math.abs(lo) * 0.05, 1e-6),
        hi + Math.max(Math.abs(hi) * 0.05, 1e-6),
      ]
    : [lo, hi];
}
export function normalize(next, full) {
  let [lo, hi] = next;
  const [a, b] = full;
  const minSpan = (b - a) * 1e-7;
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }
  if (lo < a) {
    hi += a - lo;
    lo = a;
  }
  if (hi > b) {
    lo -= hi - b;
    hi = b;
  }
  return [Math.max(a, lo), Math.min(b, hi)];
}
export function ticks(lo, hi, count = 7) {
  const rough = (hi - lo) / count,
    power = 10 ** Math.floor(Math.log10(rough));
  const step =
    ([1, 2, 2.5, 5, 10].find((n) => rough <= n * power) || 10) * power;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) {
    out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
    if (out.length > 100) break;
  }
  return out;
}
export function format(v) {
  return Math.abs(v) > 1e5 || (Math.abs(v) < 0.001 && v !== 0)
    ? v.toExponential(2)
    : String(Number(v.toPrecision(6)));
}
// Retain extrema AND acquisition order; nulls break paths. Never sort by x.
export function reduceTrace(x, y, budget = 6000) {
  if (x.length <= budget) return x.map((v, i) => [v, y[i]]);
  const out = [],
    block = Math.max(1, Math.ceil(x.length / (budget / 4)));
  for (let start = 0; start < x.length; start += block) {
    const end = Math.min(x.length, start + block);
    let low = start,
      high = start;
    const keep = new Set([start, end - 1]);
    for (let i = start; i < end; i++) {
      if (y[i] === null) {
        keep.add(i);
        continue;
      }
      if (y[low] === null || y[i] < y[low]) low = i;
      if (y[high] === null || y[i] > y[high]) high = i;
    }
    keep.add(low);
    keep.add(high);
    for (const i of [...keep].sort((a, b) => a - b)) out.push([x[i], y[i]]);
  }
  return out;
}
export function visibleTrace(x, y, lo, hi) {
  const xx = [],
    yy = [];
  let last = -2;
  for (let i = 0; i < x.length; i++) {
    const inside = x[i] >= lo && x[i] <= hi;
    const crosses = (j) =>
      j >= 0 &&
      j < x.length &&
      Math.min(x[j], x[i]) <= hi &&
      Math.max(x[j], x[i]) >= lo;
    if (inside || crosses(i - 1) || crosses(i + 1)) {
      if (last !== i - 1 && xx.length) {
        xx.push(x[i]);
        yy.push(null);
      }
      xx.push(x[i]);
      yy.push(y[i]);
      last = i;
    }
  }
  return [xx, yy];
}
// Marching squares on original grid coordinates. z rows follow y, columns x.
export function contours(x, y, z, levels) {
  const nx = x.length,
    ny = y.length,
    result = [];
  for (const level of levels) {
    const segments = [];
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = z[j * nx + i],
          b = z[j * nx + i + 1],
          c = z[(j + 1) * nx + i + 1],
          d = z[(j + 1) * nx + i];
        const code =
          (a >= level ? 1 : 0) |
          (b >= level ? 2 : 0) |
          (c >= level ? 4 : 0) |
          (d >= level ? 8 : 0);
        if (code === 0 || code === 15) continue;
        const v = [a, b, c, d];
        const p = [
            [x[i], y[j]],
            [x[i + 1], y[j]],
            [x[i + 1], y[j + 1]],
            [x[i], y[j + 1]],
          ],
          cross = [];
        for (let k = 0; k < 4; k++) {
          const n = (k + 1) % 4;
          if (v[k] >= level !== v[n] >= level) {
            const t = (level - v[k]) / (v[n] - v[k]);
            cross.push([
              p[k][0] + t * (p[n][0] - p[k][0]),
              p[k][1] + t * (p[n][1] - p[k][1]),
            ]);
          }
        }
        if (cross.length === 2) segments.push([...cross[0], ...cross[1]]);
        else if (cross.length === 4) {
          // Asymptotic decider keeps saddle connectivity stable.
          const q =
            (v[0] - level) * (v[2] - level) - (v[1] - level) * (v[3] - level);
          const order = q >= 0 ? [0, 1, 2, 3] : [0, 3, 1, 2];
          segments.push(
            [...cross[order[0]], ...cross[order[1]]],
            [...cross[order[2]], ...cross[order[3]]],
          );
        }
      }
    result.push({ level, segments });
  }
  return result;
}

// Prefer the closest point over containing regions; small regions win overlaps.
export function hitAnnotation(items, point, boxFor, tolerance = 7, after = null) {
  const hits = items
    .map((item) => ({ item, box: boxFor(item.anchor) }))
    .filter(
      ({ box: b }) =>
        point.x >= b.left - tolerance &&
        point.x <= b.left + b.width + tolerance &&
        point.y >= b.top - tolerance &&
        point.y <= b.top + b.height + tolerance,
    );
  hits.sort((a, b) => {
    const ap = a.item.anchor.kind === "point",
      bp = b.item.anchor.kind === "point";
    if (ap !== bp) return ap ? -1 : 1;
    const score = ({ box: b }) =>
      ap ? Math.hypot(point.x - b.left, point.y - b.top) : b.width * b.height;
    return score(a) - score(b);
  });
  // Repeated selection reaches coincident records without letting a containing
  // region steal a point click. Hover still returns the nearest record.
  const candidates = hits.filter(hit => hit.item.anchor.kind === hits[0]?.item.anchor.kind);
  const previous = after === null ? -1 : candidates.findIndex(hit => hit.item.id === after);
  return candidates.length ? candidates[(previous + 1) % candidates.length].item : undefined;
}
export function scaleSignalWindow(bounds, factor, scale = "linear") {
  return scale === "log"
    ? [bounds[0], bounds[0] + (bounds[1] - bounds[0]) / factor]
    : bounds.map((value) => value / factor);
}

// Interaction is a view choice, independent of whether samples form a trace or grid.
export const navigationAxes = (view) =>
  (view.navigation ?? (["contour", "heatmap"].includes(view.kind) ? "xy" : "x")) === "xy"
    ? ["x", "y"] : ["x"];

export function contourLevels(bounds, supplied, gain = 1) {
  if (supplied) return supplied.map(level => level * gain);
  const max = Math.max(Math.abs(bounds[0]), Math.abs(bounds[1]));
  const levels = [];
  for (let v = max * 0.12 * gain, k = 0; k < 12 && v < max; k++, v *= 1.45) {
    if (v <= bounds[1]) levels.push(v);
    if (-v >= bounds[0]) levels.push(-v);
  }
  return levels;
}

// Shared by pencil preview and click selection; do not snap to a hidden peak model.
export function nearestTracePoint(data, pointer, project, axes = ["x", "y"]) {
  let best = null, distance = Infinity, verticalDistance = Infinity;
  for (let i = 0; i < data.x.length; i++) {
    if (data.y[i] === null) continue;
    const dx = project(data.x[i], "x") - pointer.x;
    const dy = project(data.y[i], "y") - pointer.y;
    const next = dx * dx + (axes.includes("y") ? dy * dy : 0);
    if (next < distance || (next === distance && dy * dy < verticalDistance)) {
      distance = next;
      verticalDistance = dy * dy;
      best = { x: [data.x[i]], y: [data.y[i]] };
    }
  }
  return best;
}

function nearestIndex(a, v) {
  let lo = 0,
    hi = a.length - 1,
    ascending = a[hi] > a[0];
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (a[m] < v === ascending) lo = m;
    else hi = m;
  }
  return Math.abs(a[lo] - v) < Math.abs(a[hi] - v) ? lo : hi;
}
// Do not extrapolate edge values into an expanded display window.
export function gridBins(coordinates, count, offset, unproject) {
  const lo = Math.min(coordinates[0], coordinates.at(-1));
  const hi = Math.max(coordinates[0], coordinates.at(-1));
  return Array.from({ length: count }, (_, i) => {
    const first = unproject(offset + i), last = unproject(offset + i + 1);
    if (Math.max(first, last) < lo || Math.min(first, last) > hi) return null;
    const a = nearestIndex(coordinates, clamp(first, lo, hi));
    const b = nearestIndex(coordinates, clamp(last, lo, hi));
    return [Math.min(a, b), Math.max(a, b)];
  });
}
