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

// Region bounds stay in the record; the display and hit target share one marker.
export function annotationMarker(anchor, dataset, project, rect, placement = "auto", sampleFor) {
  const c = anchor.coordinates;
  const center = values => values.reduce((sum, v) => sum + v, 0) / values.length;
  const x = project(center(c.x), "x");
  const positioned = (y, side) => {
    if (!Number.isFinite(y)) return { x, y: rect.top + 9 };
    if (side === "at") return { x, y };
    return { x, y: clamp(y + (side === "below" ? 19 : -19),
      rect.top + 9, rect.top + rect.height - 9) };
  };
  if (c.y) return positioned(project(center(c.y), "y"), placement === "auto" ? "at" : placement);
  const sample = sampleFor ? sampleFor(anchor, placement) : annotationSample(anchor, dataset, project, placement);
  const projected = sample === null ? NaN : project(sample, 'y');
  const zero = project(0, "y");
  const side = placement === "auto"
    ? (Number.isFinite(zero) && projected > zero ? "below" : "above") : placement;
  return positioned(projected, side);
}

function annotationSample(anchor, dataset, project, placement) {
  const c = anchor.coordinates;
  const data = dataset.data;
  let sample = null, projected = NaN;
  if (anchor.kind === "point") {
    let index = 0;
    for (let i = 1; i < data.x.length; i++)
      if (Math.abs(data.x[i] - c.x[0]) < Math.abs(data.x[index] - c.x[0])) index = i;
    sample = data.y[index];
    projected = sample === null ? NaN : project(sample, "y");
  } else {
    const lo = Math.min(...c.x), hi = Math.max(...c.x);
    for (let i = 0; i < data.x.length; i++) {
      if (data.x[i] < lo || data.x[i] > hi) continue;
      const value = data.y[i], y = value === null ? NaN : project(value, "y");
      if (!Number.isFinite(y)) continue;
      // Explicit sides clear the entire region; auto follows its strongest signal.
      const better = placement === "above" ? y < projected
        : placement === "below" ? y > projected : Math.abs(value) > Math.abs(sample);
      if (sample === null || better) { sample = value; projected = y; }
    }
  }
  return sample;
}
// Reuse source-space selections while only the viewport dimensions change.
// Replace this cache when data, anchors, axis semantics or the data window change.
export function createAnnotationSampleCache(datasets, project) {
  const byID = new Map(datasets.map(dataset => [dataset.id, dataset]));
  const cache = new WeakMap();
  return (anchor, placement) => {
    let values = cache.get(anchor);
    if (!values) { values = new Map(); cache.set(anchor, values); }
    if (!values.has(placement)) values.set(placement,
      annotationSample(anchor, byID.get(anchor.dataset_id), project, placement));
    return values.get(placement);
  };
}

// One layout per rendered frame: hovering reuses exactly the drawn positions.
export function createAnnotationMarkerLayout(datasets, project, rect, sampleFor) {
  const byID = new Map(datasets.map(dataset => [dataset.id, dataset]));
  const cache = new WeakMap();
  return (anchor, marker) => {
    let positions = cache.get(anchor);
    if (!positions) { positions = new Map(); cache.set(anchor, positions); }
    const placement = marker?.placement ?? "auto";
    if (!positions.has(placement)) positions.set(placement,
      annotationMarker(anchor, byID.get(anchor.dataset_id), project, rect, placement, sampleFor));
    return positions.get(placement);
  };
}

export function hitAnnotation(items, point, markerFor, tolerance = 7, after = null) {
  const hits = items.filter(item => !item.integral).map(item => {
    const marker = markerFor(item.anchor, item.marker);
    return { item, distance: Math.hypot(point.x - marker.x, point.y - marker.y) };
  }).filter(hit => hit.distance <= tolerance).sort((a, b) => a.distance - b.distance);
  // Repeated clicks can reach coincident point and region markers alike.
  const previous = after === null ? -1 : hits.findIndex(hit => hit.item.id === after);
  return hits.length ? hits[(previous + 1) % hits.length].item : undefined;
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

// Vertical wheel motion uses the same display gain as +/- for trace views.
// Explicit xy navigation, 2D grids and Ctrl/Meta-wheel retain their navigation.
export function wheelSignalFactor(view, event, height, simultaneous = false) {
  if (!['line', 'sticks'].includes(view?.kind) || navigationAxes(view).includes('y') ||
      event.ctrlKey || event.metaKey || !Number.isFinite(event.deltaY) ||
      event.deltaY === 0 ||
      (!simultaneous && Math.abs(event.deltaY) <= Math.abs(event.deltaX))) return null;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
  return Math.exp(clamp(event.deltaY * unit * 0.003, -0.2, 0.2));
}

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

// Keep the hovered marker clear even when a tooltip cannot fit beside it.
export function tooltipLayout(point, size, bounds) {
  const pad = 6, gap = 14;
  const left = bounds.left + pad, top = bounds.top + pad;
  const right = bounds.left + bounds.width - pad, bottom = bounds.top + bounds.height - pad;
  const maxWidth = Math.max(1, right - left), width = Math.min(size.width, maxWidth);
  const fitsRight = point.x + gap + width <= right;
  const fitsLeft = point.x - gap - width >= left;
  if (fitsRight || fitsLeft) {
    const maxHeight = Math.max(1, bottom - top), height = Math.min(size.height, maxHeight);
    return { left: fitsRight ? point.x + gap : point.x - gap - width,
      top: clamp(point.y + gap, top, bottom - height), maxWidth, maxHeight };
  }
  const above = Math.max(0, point.y - gap - top), below = Math.max(0, bottom - point.y - gap);
  const useBelow = size.height <= below || below >= above;
  const maxHeight = Math.max(1, useBelow ? below : above), height = Math.min(size.height, maxHeight);
  return { left: clamp(point.x + gap, left, right - width),
    top: useBelow ? point.y + gap : point.y - gap - height, maxWidth, maxHeight };
}

// Capture DOM-independent geometry once; all samples use the same viewport.
export function createPlotProjection(rect, windows, settings) {
  const r = { ...rect }, w = { x: [...windows.x], y: [...windows.y] };
  const cfg = { x: { ...settings.x }, y: { ...settings.y } };
  return {
    project(value, axis) {
      const f = axisFraction(value, w[axis], axis, cfg[axis]);
      return axis === "x" ? r.left + f * r.width : r.top + f * r.height;
    },
    unproject(value, axis) {
      const f = axis === "x" ? (value - r.left) / r.width : (value - r.top) / r.height;
      return axisValue(f, w[axis], axis, cfg[axis]);
    },
  };
}

// Sort only this search index, never the acquired samples or displayed path.
export function createTracePointIndex(data, project) {
  const points = [];
  for (let i = 0; i < data.x.length; i++) {
    if (data.y[i] === null) continue;
    const x = project(data.x[i], "x"), y = project(data.y[i], "y");
    if (Number.isFinite(x) && Number.isFinite(y)) points.push({ x, y, i });
  }
  points.sort((a, b) => a.x - b.x || a.i - b.i);
  return (pointer, axes = ["x", "y"]) => {
    let lo = 0, hi = points.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (points[mid].x < pointer.x) lo = mid + 1; else hi = mid; }
    let best, distance = Infinity, vertical = Infinity;
    const xy = axes.includes("y");
    const visit = p => {
      const dx = p.x - pointer.x, dy = p.y - pointer.y, next = dx * dx + (xy ? dy * dy : 0);
      if (next < distance || (next === distance && (dy * dy < vertical ||
          (dy * dy === vertical && p.i < best.i)))) {
        best = p; distance = next; vertical = dy * dy;
      }
    };
    // X distance is a lower bound on either metric; retain exact ties.
    for (let i = lo; i < points.length && (points[i].x - pointer.x) ** 2 <= distance; i++) visit(points[i]);
    for (let i = lo - 1; i >= 0 && (points[i].x - pointer.x) ** 2 <= distance; i--) visit(points[i]);
    return best ? { x: [data.x[best.i]], y: [data.y[best.i]] } : null;
  };
}


// SpecDeck1 palette, CSS-pixel radii and opacity, shared by all spectral markers.
export function annotationAppearance(classification, selected = false) {
  return { color: classification === "non-analyte" ? "#dc2626" : classification === "analyte" ? "#0f766e" : "#72777b",
    radius: selected ? 7 : 5.5, opacity: 1 };
}

// Labels sit above the visible curve. Hide only when no non-overlapping slot fits.
export function integralLabelBox(points, left, right, width, rect, occupied = []) {
  const visible = points.filter(p => p.x >= rect.left && p.x <= rect.left + rect.width);
  if (!visible.length || width > rect.width - 8) return null;
  const top = visible.reduce((value, p) => Math.min(value, p.y), Infinity);
  const center = clamp((left + right) / 2, rect.left + width / 2 + 4, rect.left + rect.width - width / 2 - 4);
  for (let y = top - 24; y >= rect.top + 4; y -= 18) {
    const box = {left: center - width / 2, top:y, width, height:16};
    if (!occupied.some(b => b && box.left < b.left + b.width + 4 && box.left + box.width > b.left - 4 && box.top < b.top + b.height + 2 && box.top + box.height > b.top - 2)) return box;
  }
  return null;
}

// Match the installed SpecDeck1 marker, including its non-colour warning cue.
export function drawDiamondMarker(ctx, point, classification, selected = false, color) {
  const style = annotationAppearance(classification, selected), r = style.radius;
  ctx.save();
  ctx.globalAlpha = style.opacity;
  ctx.fillStyle = color ?? style.color;
  ctx.translate(point.x, point.y);
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
  ctx.closePath(); ctx.fill();
  if (!color && classification === "non-analyte") {
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-0.44 * r, -0.11 * r, 0.88 * r, 0.22 * r);
  }
  if (!color && (classification === undefined || classification === "unclassified")) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.31, 0, 2 * Math.PI);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  }
  ctx.restore();
}

// Selection is a display overlay only; source bounds and marker hit targets stay intact.
export function annotationSelectionShape(anchor, grid, project, rect) {
  const c = anchor.coordinates, x = c.x.map(v => project(v, "x"));
  if (!x.every(Number.isFinite)) return null;
  const width = Math.max(Math.abs(x.at(-1) - x[0]), 8 * 1.35);
  const left = (x[0] + x.at(-1)) / 2 - width / 2;
  if (!grid) return {kind: "rect", left, top: rect.top, width, height: rect.height};
  const y = c.y?.map(v => project(v, "y"));
  if (!y?.every(Number.isFinite)) return null;
  if (anchor.kind === "point") return {kind: "halo", x: x[0], y: y[0]};
  return {kind: "rect", left, top: Math.min(...y), width, height: Math.max(1, Math.abs(y.at(-1) - y[0]))};
}

export function drawAnnotationSelection(ctx, shape, color) {
  if (!shape) return;
  ctx.save();
  ctx.fillStyle = color;
  // Original region fill is painted twice at alpha .12 (effective alpha .2256).
  ctx.globalAlpha = shape.kind === "halo" ? .24 : .2256;
  if (shape.kind === "rect") ctx.fillRect(shape.left, shape.top, shape.width, shape.height);
  else {
    ctx.translate(shape.x, shape.y);
    ctx.beginPath();
    for (const r of [12.5, 7]) {
      ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0); ctx.closePath();
    }
    ctx.fill("evenodd");
  }
  ctx.restore();
}

// Cache source selection separately from pixel projection. Resizing does not
// change the visible samples; a zoom or new dataset still recomputes them.
export function createTraceRenderCache() {
  const cache = new WeakMap();
  return (data, lo, hi, budget) => {
    let entry = cache.get(data);
    if (!entry || entry.lo !== lo || entry.hi !== hi) {
      entry = {lo, hi, visible: visibleTrace(data.x, data.y, lo, hi)};
      cache.set(data, entry);
    }
    if (entry.budget !== budget) {
      entry.points = reduceTrace(...entry.visible, budget);
      entry.budget = budget;
    }
    return entry.points;
  };
}
