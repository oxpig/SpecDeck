import { appendObservationDetails, observationText } from './observation-display.mjs';
import { initialWindow } from './view-ranges.mjs';
import { validateDestination } from './view-links.mjs';
import { spectralAnchors, comparisonRegion, visibleRegion, nearestTraceSelection } from './spectral-selection.mjs';
import { displayValue, sourceValue, hasDisplayTransform, seriesProjection } from './series-display.mjs';
import { traceStyle, contourStyle, heatmapScale } from "./plot-style.mjs";
import { createViewGroups } from "./view-groups.mjs";
import { annotationsForView, evidenceView, viewTitle } from "./view-group-model.mjs";
import { getTransport } from "./transport.mjs";
const transport = getTransport();
import { createChatSelection } from "./chat-selection.mjs";
const chatSelection = createChatSelection();
import { createPagedPanel } from "./paged-panel.mjs";
import {
  createMoleculeViewer,
  isMolecularView,
  matchesTargets,
} from "./molecules.mjs";
import { createDatasetLoader } from "./data-loader.mjs";
import {
  measureIntegrals,
  displayedIntegral,
  createIntegralHitTest,
} from "./integration.mjs";
import {
  clamp,
  navigationAxes,
  createTracePointIndex,
  createPlotProjection,
  contourLevels,
  axisFraction,
  axisValue,
  forward,
  inverse,
  nonzero,
  normalize,
  ticks,
  format,
  contours,
  gridBins,
  hitAnnotation,
  createAnnotationMarkerLayout,
  createAnnotationSampleCache,
  createTraceRenderCache,
  tooltipLayout,
  scaleSignalWindow,
  wheelSignalFactor,
  annotationAppearance,
  drawDiamondMarker,
  annotationSelectionShape,
  drawAnnotationSelection,
} from "./geometry.mjs";
const $ = (id) => document.getElementById(id),
  canvas = $("plotCanvas"),
  ctx = canvas.getContext("2d");
let viewerSession;
function draftSnapshot() {
  if (!state.comment || !$("commentBox").value) return null;
  return { text: $("commentBox").value, view_id: state.view.id, anchor: state.pending, editing: state.editing };
}
const state = {
  session: null,
  view: null,
  windows: new Map(),
  loaded: [],
  generation: 0,
  visible: true,
  comment: false,
  pending: null,
  editing: null,
  selected: null,
  drag: null,
  hover: null,
  thresholds: new Map(),
  contours: new Map(),
  integrals: new Map(),
  integralHits: [],
};
const molecules = createMoleculeViewer({
  compact: $("moleculePanel"),
  overview: $("molecularView"),
  onSelect: (targets) => {
    state.selected = null;
    if (state.comment && !state.editing) {
      state.pending = targets.length === 1 ? { kind: "molecule", ...targets[0] } : null;
      composer();
    }
    renderInspector();
    // The molecular selection already contains the complete atom set.
    shareContext({collect: false, molecularTargets: targets});
    draw();
  },
  commentActions,
  onEvidence: (annotation) => showEvidence(annotation).catch(fail),
});
async function showEvidence(annotation) {
  const view = evidenceView(state.session.views, state.view.id, annotation);
  if (!view) {
    fail(new Error("This annotation's dataset has no spectral view."));
    return;
  }
  if (view.id !== state.view.id) {
    const pending = select(view.id);
    const generation = state.generation;
    await pending;
    if (generation !== state.generation) return;
  }
  // Selection or publication can supersede an evidence click while data loads.
  if (state.view !== view || !state.loaded.some((d) => d.id === annotation.anchor.dataset_id)) return;
  state.visible = true;
  $("annotationVisibilityButton").setAttribute(
    "aria-label",
    "Hide annotations",
  );
  $("annotationVisibilityButton").setAttribute("aria-pressed", "true");
  state.selected = annotation.id;
  renderInspector();
  focusAnchor(annotation.anchor);
  shareContext();
  draw();
}
const inspector = createPagedPanel($("annotationList"));
const dataLoader = createDatasetLoader((...args) => transport.fetch(...args));
const C = {
  agent: "#0f766e",
  human: "#b45309",
};
function fail(e) {
  $("errorBanner").textContent = e.message || String(e);
  $("errorBanner").hidden = false;
  console.error(e);
}
$("errorBanner").onclick = () => ($("errorBanner").hidden = true);
const api = (route, options = {}) => transport.request(route, options);
const post = (route, b) =>
  api(route, { method: "POST", body: JSON.stringify(b) });
const isGrid = () => ["contour", "heatmap"].includes(state.view?.kind);
const navigatesY = () => navigationAxes(state.view).includes("y");
const cfg = (a) => state.view?.[a] || {};
function rect() {
  return {
    left: 18,
    top: 0,
    width: Math.max(1, canvas.clientWidth - (state.view?.kind === "heatmap" ? 100 : 36)),
    height: Math.max(1, canvas.clientHeight - 44),
  };
}
const win = () => state.windows.get(state.view?.id);
const axisLabel = (a) => {
  const d = state.loaded[0];
  if (!d) return "";
  if (a === "y" && state.view.series.some(s => hasDisplayTransform(s.display))) return "Display intensity (scaled/offset)";
  const x = d.axes[a];
  return (
    x.label +
    (x.unit === null ? " (units unspecified)" : x.unit ? ` (${x.unit})` : "")
  );
};
let projection;
let displays = new Map();
let seriesProjections = new Map();
function dataProjection(id) {
  if (!seriesProjections.has(id)) seriesProjections.set(id, seriesProjection({project, unproject}, displays.get(id)));
  return seriesProjections.get(id);
}
const projectFor = id => dataProjection(id).project;
function project(v, a) { return projection.project(v, a); }
function unproject(v, a) { return projection.unproject(v, a); }
function fullWindow() {
  const out = {};
  for (const a of ["x", "y"]) {
    let lo = Infinity,
      hi = -Infinity;
    for (const d of state.loaded) {
      lo = Math.min(lo, displayValue(d.bounds[a][0], a, displays.get(d.id)));
      hi = Math.max(hi, displayValue(d.bounds[a][1], a, displays.get(d.id)));
    }
    if (cfg(a).include_zero) {
      lo = Math.min(0, lo);
      hi = Math.max(0, hi);
    }
    out[a] = nonzero([forward(lo, cfg(a).scale), forward(hi, cfg(a).scale)]);
    if (a === "y" && !isGrid()) {
      const span = out.y[1] - out.y[0];
      out.y = [out.y[0] - span * 0.06, out.y[1] + span * 0.1];
    }
  }
  return out;
}
function reset() {
  if (isMolecularView(state.view)) {
    molecules.fit();
    return;
  }
  if (!state.loaded.length) return;
  state.windows.set(state.view.id, initialWindow(state.view, fullWindow()));
  draw();
}
function el(tag, klass, text) {
  const n = document.createElement(tag);
  if (klass) n.className = klass;
  if (text !== undefined) n.textContent = text;
  return n;
}
function appendTab(strip, label, selected, activate) {
  const item = el("div", "spectrum-item" + (selected ? " active" : ""));
  const button = el("button", "spectrum-button");
  button.append(el("span", "spectrum-label", label));
  button.title = label;
  button.setAttribute("role", "tab"); button.setAttribute("aria-selected", selected);
  button.onclick = activate;
  item.append(button); strip.append(item);
}
const viewGroups = createViewGroups({container:$("viewGroupBreadcrumbs"), menu:$("viewGroupMenu"), select, onError:fail});
function renderTabs() {
  const strip = $("spectraList");
  strip.replaceChildren();
  for (const view of viewGroups.update(state.session.views, state.view))
    appendTab(strip, view.label, view.id === state.view?.id,
      () => select(view.id).catch(fail));
}
async function select(id) {
  const generation = ++state.generation;
  if (draftSnapshot()) await viewerSession?.save();
  if (generation !== state.generation) return;
  const collecting = state.comment;
  setComment(false);
  dataLoader.cancel();
  state.view = state.session.views.find((v) => v.id === id);
  displays = new Map((state.view?.series || []).map(s => [s.dataset_id, s.display]));
  seriesProjections.clear();
  state.loaded = [];
  markerLayout = null;
  spectrumFrameKey = null;
  tracePointIndexes.clear();
  state.integrals.clear();
  state.integralHits = [];
  $("annotationTooltip").hidden = true;
  state.pending = null;
  clearSelection({ preserveMolecularSelection: true });
  state.drag = null;
  document.body.classList.toggle(
    "molecular-view-active",
    isMolecularView(state.view),
  );
  canvas.hidden = isMolecularView(state.view);
  $("plotStatus").textContent = "";
  controls();
  $("molecularView").hidden = !isMolecularView(state.view);
  renderTabs();
  setComment(collecting);
  renderInspector();
  draw();
  if (isMolecularView(state.view)) return;
  $("plotStatus").textContent = "Loading spectrum…";
  let loaded;
  try {
    loaded = await dataLoader.load(state.view, state.session);
  } catch (error) {
    if (generation !== state.generation) return;
    $("plotStatus").textContent = "Could not load spectrum";
    throw error;
  }
  if (!loaded || generation !== state.generation) return;
  state.loaded = loaded;
  const ids = new Set(loaded.map((d) => d.id));
  state.integrals = measureIntegrals(
    (state.session.annotations || []).filter((a) =>
      ids.has(a.anchor.dataset_id),
    ),
    new Map(loaded.map((d) => [d.id, d])),
  );
  if (!win()) reset();
  $("plotStatus").textContent = "";
  composer();
  renderInspector();
  draw();
}
function records() {
  if (!state.view?.series) return [];
  const ids = new Set(state.view.series.map((s) => s.dataset_id));
  return [
    ...(state.session.annotations || []).map((r) => ({
      ...r,
      author: "agent",
    })),
    ...state.session.comments.map((r) => ({ ...r, author: "human" })),
  ].filter((r) => spectralAnchors(r.anchor).some(a => ids.has(a.dataset_id)));
}
function coordinateRows(anchor) {
  if (anchor.kind === 'regions') return anchor.anchors.flatMap(a => coordinateRows(a).map(row => ({
    ...row, label: (state.view.series?.find(s=>s.dataset_id===a.dataset_id)?.label || a.dataset_id) + ' · ' + row.label,
  })));
  const d = state.session.datasets.find((d) => d.id === anchor.dataset_id);
  return Object.entries(anchor.coordinates).map(([key, values]) => ({
    label: d.axes[key].label + (anchor.kind === "region" ? " range" : ""),
    value:
      values.map(format).join(" – ") +
      (d.axes[key].unit ? " " + d.axes[key].unit : ""),
  }));
}
function anchorText(anchor) {
  if (anchor.kind === 'regions') {
    const a = visibleRegion(anchor, new Set(anchor.anchors.map(a=>a.dataset_id)));
    return coordinateRows(a).map(row=>row.label + ': ' + row.value).join(' · ') + ' · ' + anchor.anchors.length + ' spectra';
  }
  if (anchor.kind === "molecule")
    return (
      state.session.molecules[anchor.molecule_id].label +
      (anchor.atom_ids
        ? " · " + anchor.atom_ids.join(", ")
        : " · whole molecule")
    );
  const label = state.loaded.length > 1 ? (state.view.series?.find(s=>s.dataset_id===anchor.dataset_id)?.label || anchor.dataset_id) : "";
  return (label ? label + " · " : "") + coordinateRows(anchor)
    .map((row) => row.label + ": " + row.value)
    .join(" · ");
}
function commentActions(comment) {
  const actions = el("div", "human-comment-actions");
  const edit = el("button", "annotation-edit", "Edit");
  edit.onclick = () => {
    state.editing = comment.id;
    state.pending = comment.anchor;
    setComment(true);
    $("commentBox").value = comment.text;
    composer();
  };
  const remove = el("button", "annotation-delete", "Delete");
  remove.onclick = async () => {
    try {
      await api("comments/" + comment.id, { method: "DELETE", body: "{}" });
      state.session.comments = await api("comments");
      chatSelection.removeRecord(comment.id);
      transport.context?.(chatSelection.values());
      clearSelection();
      renderInspector();
      draw();
    } catch (error) {
      fail(error);
    }
  };
  actions.append(edit, remove);
  return actions;
}
function syncInteraction() {
  molecules.setInteraction({ visible: state.visible, comment: state.comment });
}
function clearSelection({ preserveMolecularSelection = false } = {}) {
  state.selected = null;
  if (!preserveMolecularSelection || !molecules.evidenceTargets.length)
    molecules.selectTargets([]);
  setHover(null);
  $("annotationTooltip").hidden = true;
}
// Keep complete possibilities visible: a group is assigned together, not one atom from it.
function appendAssignmentAlternatives(parent, entityId) {
  const group = (state.session.assignment_alternatives ?? []).find(g =>
    g.alternatives[0].some(pair => pair.entity_id === entityId));
  if (!group) return;
  const details = el("details", "entity-evidence");
  details.append(el("summary", "molecule-evidence-mode",
    (group.label ?? "Alternative assignments") + " · pairing unresolved"));
  const options = el("ol", "molecule-evidence-mode");
  for (const option of group.alternatives) {
    const item = el("li");
    for (const { entity_id, target } of option) {
      const entity = state.session.entities.find(e => e.id === entity_id);
      const molecule = state.session.molecules[target.molecule_id];
      const named = molecule.groups?.[target.group_id];
      const atoms = named?.atom_ids ?? target.atom_ids;
      const label = named?.label ?? target.group_id ?? atoms.join(", ");
      item.append(el("p", "molecule-evidence-mode",
        (entity.label ?? entity_id) + " → " + (molecule.label ?? target.molecule_id) +
        " · " + label + (atoms.length > 1 ? " (all " + atoms.length + " atoms together)" : "")));
    }
    options.append(item);
  }
  details.append(options);
  parent.append(details);
}
// Expand on demand so a shared identity with many observations stays inexpensive.
function appendEntityEvidence(parent, observation) {
  for (const id of new Set((observation.entities ?? []).map(link => link.entity_id))) {
    const entity = state.session.entities.find(e => e.id === id);
    const evidence = observation.evidence.filter(e => e.entity_id === id);
    const linked = annotationsForView(state.session, state.view).filter(a => a.id !== observation.id &&
      a.entities?.some(link => link.entity_id === id));
    const section = el("details", "entity-evidence");
    section.append(el("summary", "molecule-evidence-mode",
      (entity.label ?? id) + " · " + evidence[0].mode +
      (evidence.some(e => e.axis) ? " · " + evidence.map(e => e.axis).filter(Boolean).join(", ") : "") +
      " · " + linked.length + " linked observation" + (linked.length === 1 ? "" : "s")));
    let rendered = false;
    section.ontoggle = () => {
      if (!section.open || rendered) return;
      rendered = true;
      if (entity.kind) section.append(el("p", "molecule-evidence-mode", entity.kind));
      for (const [key, value] of Object.entries(entity.properties ?? {}))
        section.append(el("p", "molecule-evidence-mode", key + ": " +
          (typeof value === "string" ? value : JSON.stringify(value))));
      appendAssignmentAlternatives(section, id);
      let offset = 0;
      const more = el("button", "annotation-edit", "Show more");
      const appendPage = () => {
        more.remove();
        for (const a of linked.slice(offset, offset + 20)) {
          const label = state.session.views.find(v => v.series?.some(s => s.dataset_id === a.anchor.dataset_id))?.label ?? a.anchor.dataset_id;
          const dataset = state.session.datasets.find(d => d.id === a.anchor.dataset_id);
          const coordinates = Object.entries(a.anchor.coordinates).map(([axis, values]) =>
            values.map(format).join("–") + (dataset.axes[axis].unit ? " " + dataset.axes[axis].unit : "")).join(", ");
          const button = el("button", "molecule-evidence-link", label + " · " + coordinates);
          button.onclick = () => showEvidence(a).catch(fail);
          section.append(button);
        }
        offset += 20;
        if (offset < linked.length) section.append(more);
      };
      more.onclick = appendPage;
      appendPage();
    };
    parent.append(section);
  }
}
function renderInspector() {
  syncInteraction();
  molecules.update(state.session, state.view);
  const selectedAnnotation = records().find((r) => r.id === state.selected);
  if (selectedAnnotation)
    molecules.selectTargets(selectedAnnotation.targets || []);
  inspector.setScrollable(isMolecularView(state.view) || (!state.selected && molecules.targets.length > 0));
  const target = inspector.content;
  target.replaceChildren();
  if (isMolecularView(state.view)) {
    molecules.renderEvidence(target);
    return;
  }
  if (!state.loaded.length) return;
  const rows = records(),
    selected = rows.find((r) => r.id === state.selected);
  if (selected && state.visible) {
    const human = selected.author === "human";
    const detail = el(
        "section",
        "spectrum-detail-view spectrum-compact-inspector" + (human ? "" : " observation-card"),
      ),
      header = el("header", "spectrum-compact-header"),
      actions = el("div", "human-comment-actions");
    if (!human) detail.style.setProperty("--annotation-color", annotationAppearance(selected.classification).color);
    header.append(
      el(
        "span",
        "spectrum-compact-heading " +
          (human ? "human-comment-title" : "agent-observation-title"),
        human ? "Human comment" : selected.title,
      ),
      ...(human ? [el("span", "spectrum-detail-badge human-comment-chip",
        ["region", "regions"].includes(selected.anchor.kind) ? "Region" : "Point")] : []),
    );
    const back = el("button", "annotation-edit", "Back");
    back.onclick = () => {
      clearSelection();
      if (!state.comment) {chatSelection.replace([]);transport.context?.(null);}
      renderInspector();
      draw();
    };
    const focus = el("button", "annotation-edit", "Focus");
    focus.onclick = () => focusAnchor(selected.anchor);
    actions.append(back, focus);
    if (human) {
      actions.append(...commentActions(selected).children);
    }
    header.append(actions);
    const coordinates = el(
      "dl",
      "spectrum-detail-grid spectrum-compact-grid human-comment-coordinate-grid" +
        (Object.keys(selected.anchor.coordinates || {}).length === 1
          ? " single"
          : ""),
    );
    for (const row of coordinateRows(selected.anchor)) {
      const cell = el("div", "");
      cell.append(el("dt", "", row.label), el("dd", "", row.value));
      coordinates.append(cell);
    }
    detail.append(header);
    if (human) detail.append(coordinates);
    detail.append(human ? el("p", "human-comment-body", selected.text) :
      observationText(document, selected, "human-comment-body observation-body"));
    if (!human) detail.append(el("p", "observation-coordinates", anchorText(selected.anchor)));
    const technical = human ? null : appendObservationDetails(detail, selected, {force: !!selected.integral});
    if (selected.evidence?.length) appendEntityEvidence(detail, selected);
    if (selected.integral) {
      const result = state.integrals.get(selected.id);
      const measurements = el(
        "dl",
        "spectrum-detail-grid spectrum-compact-grid human-comment-coordinate-grid",
      );
      for (const [label, value] of [
        [
          result.origin === "provided" ? "Provided area" : "Measured area",
          format(result.area) + " " + (result.area_unit || "(signal × x)"),
        ],
        [
          result.normalized_value === undefined
            ? "Scale"
            : result.normalization_origin === "provided"
              ? "Provided normalization"
              : "Normalized integral",
          result.normalized_value === undefined
            ? "Unnormalized"
            : integralLabel(result),
        ],
        ["Method", result.method],
        [
          "Baseline",
          selected.integral.baseline?.kind || "See method description",
        ],
        ["Area units", result.area_unit || "Signal units unspecified"],
      ]) {
        const cell = el("div", "");
        cell.append(el("dt", "", label), el("dd", "", value));
        measurements.append(cell);
      }
      technical.append(measurements);
      if (selected.integral.normalization)
        technical.append(
          el(
            "p",
            "human-comment-body",
            selected.integral.normalization.description,
          ),
        );
    }
    target.append(detail);
  } else {
    const empty = el("section", "spectrum-inspector-empty");
    const agents = rows.filter((r) => r.author === "agent").length;
    const humans = rows.length - agents;
    const count = `${agents} observation${agents === 1 ? "" : "s"} · ${humans} comment${humans === 1 ? "" : "s"}`;
    empty.append(
      el(
        "div",
        "spectrum-inspector-empty-title",
        state.view.label + " annotations",
      ),
      el(
        "div",
        "spectrum-inspector-empty-note",
        !state.visible
          ? "Annotations are hidden."
          : rows.length
            ? "Select an annotation to inspect its details."
            : "Select the pencil to comment on a point or region.",
      ),
      el("div", "spectrum-inspector-empty-count", count),
    );
    target.append(empty);
    if (molecules.targets.length) {
      target.replaceChildren();
      molecules.renderEvidence(target);
    }
  }
}
function viewAnchor(anchor) {
  return visibleRegion(anchor, new Set(state.loaded.map(d=>d.id)));
}
function focusAnchor(anchor) {
  anchor = viewAnchor(anchor);
  if (!anchor) return;
  const full = fullWindow(),
    w = { ...win() };
  for (const a of Object.keys(anchor.coordinates)) {
    if (a === "y" && !navigatesY()) continue;
    const c = anchor.coordinates[a].map((v) => forward(displayValue(v, a, displays.get(anchor.dataset_id)), cfg(a).scale));
    let lo = Math.min(...c),
      hi = Math.max(...c);
    const pad = Math.max((hi - lo) * 0.25, (full[a][1] - full[a][0]) * 0.025);
    w[a] = normalize([lo - pad, hi + pad], full[a]);
  }
  state.windows.set(state.view.id, w);
  draw();
}
function axes() {
  const r = rect(),
    w = win();
  ctx.font =
    '11px ui-sans-serif, -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif';
  ctx.lineWidth = 1;
  ctx.textBaseline = "middle";
  for (const a of ["x", "y"]) {
    if (
      a === "y" &&
      !isGrid() &&
      !(cfg("y").show_ticks ?? state.loaded[0].axes.y.unit !== null)
    )
      continue;
    const values =
      cfg(a).scale === "log" ? ticks(w[a][0], w[a][1], 5) : ticks(...w[a], 7);
    for (const transformed of values) {
      const v = inverse(transformed, cfg(a).scale),
        p = project(v, a);
      ctx.strokeStyle = "#eeeae5";
      ctx.beginPath();
      if (a === "x") {
        ctx.moveTo(p, r.top);
        ctx.lineTo(p, r.top + r.height);
      } else {
        ctx.moveTo(r.left, p);
        ctx.lineTo(r.left + r.width, p);
      }
      ctx.stroke();
      const label = format(v);
      ctx.fillStyle = "#8d877f";
      if (a === "x") {
        ctx.textAlign = "center";
        ctx.fillText(
          label,
          clamp(
            p,
            r.left + ctx.measureText(label).width / 2,
            r.left + r.width - ctx.measureText(label).width / 2,
          ),
          r.height + 17,
        );
      } else {
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(255,255,255,.9)";
        ctx.fillRect(r.left + 3, p - 7, ctx.measureText(label).width + 6, 14);
        ctx.fillStyle = "#8d877f";
        ctx.fillText(label, r.left + 6, p);
      }
    }
  }
  ctx.textAlign = "center";
  ctx.fillStyle = "#8d877f";
  ctx.fillText(axisLabel("x"), r.left + r.width / 2, r.height + 34);
  ctx.textAlign = "right";
  ctx.fillText(axisLabel("y"), r.left + r.width - 6, 14);
  ctx.strokeStyle = "#c9c3ba";
  ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
}
const traceRender = createTraceRenderCache();
function line(d, index) {
  const r = rect(), project = projectFor(d.id);
  const points = traceRender(d.data,
    inverse(win().x[0], cfg('x').scale), inverse(win().x[1], cfg('x').scale),
    Math.max(6000, Math.ceil(r.width / 256) * 1536));
  const style = traceStyle(state.view, index);
  ctx.lineWidth = style.width;
  ctx.setLineDash(style.dash);
  ctx.strokeStyle = style.color;
  ctx.beginPath();
  let broken = true;
  for (const [vx, vy] of points) {
    if (vy === null) {
      broken = true;
      continue;
    }
    const px = project(vx, "x"),
      py = project(vy, "y");
    if (state.view.kind === "sticks") {
      ctx.moveTo(
        px,
        project(cfg("y").scale === "log" ? d.bounds.y[0] : 0, "y"),
      );
      ctx.lineTo(px, py);
    } else {
      if (broken) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
      broken = false;
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
}
function grid(d) {
  const { x, y, z } = d.data;
  if (state.view.kind === "heatmap") {
    heatmap(d);
    return;
  }
  const fraction = state.thresholds.get(state.view.id) || 0.12;
  const levels = contourLevels(
    d.bounds.z,
    state.view.contour_levels,
    fraction / 0.12,
  );
  const key = d.fingerprint + ":" + JSON.stringify(levels);
  let paths = state.contours.get(key);
  if (!paths) {
    paths = contours(x, y, z, levels);
    state.contours.set(key, paths);
    if (state.contours.size > 20)
      state.contours.delete(state.contours.keys().next().value);
  }
  for (const p of paths) {
    const style = contourStyle(state.view, p.level);
    ctx.lineWidth = style.width;
    ctx.setLineDash(style.dash);
    ctx.strokeStyle = style.color;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of p.segments) {
      ctx.moveTo(project(x1, "x"), project(y1, "y"));
      ctx.lineTo(project(x2, "x"), project(y2, "y"));
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}
function heatmap(d) {
  const r = rect(),
    w = Math.ceil(r.width),
    h = Math.ceil(r.height),
    off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const oc = off.getContext("2d"),
    im = oc.createImageData(w, h);
  im.data.fill(255);
  const xb = gridBins(d.data.x, w, r.left, (v) => unproject(v, "x")),
    yb = gridBins(d.data.y, h, r.top, (v) => unproject(v, "y")),
    gain = 0.12 / (state.thresholds.get(state.view.id) || 0.12),
    scale = heatmapScale(state.view, d.bounds.z, gain);
  // Preserve the strongest signed sample in each display cell, not every nth point.
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      if (!xb[i] || !yb[j]) continue;
      let v = 0;
      for (let row = yb[j][0]; row <= yb[j][1]; row++)
        for (let col = xb[i][0]; col <= xb[i][1]; col++) {
          const value = d.data.z[row * d.data.x.length + col];
          if (Math.abs(value) > Math.abs(v)) v = value;
        }
      const q = 4 * (j * w + i), rgb = scale.color(v);
      for (let c = 0; c < 3; c++) im.data[q + c] = rgb[c];
      im.data[q + 3] = 255;
    }
  oc.putImageData(im, 0, 0);
  ctx.drawImage(off, r.left, r.top);
}
function colorbar() {
  const d = state.loaded[0], r = rect(), x = r.left + r.width + 12;
  const top = 30, height = Math.max(1, r.height - 60);
  const gain = 0.12 / (state.thresholds.get(state.view.id) || 0.12);
  const scale = heatmapScale(state.view, d.bounds.z, gain);
  const [low, high] = scale.domain;
  ctx.save();
  for (let i = 0; i < height; i++) {
    const rgb = scale.color(high - (high - low) * i / Math.max(1, height - 1));
    ctx.fillStyle = 'rgb(' + rgb.join(',') + ')';
    ctx.fillRect(x, top + i, 9, 1);
  }
  ctx.font = '10px ui-sans-serif, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#6b6b6b';
  ctx.fillText(d.axes.z?.unit || 'z', x, top - 14, 55);
  const values = high === low ? [0] : low < 0 ? [high, 0, low] : [high, low];
  for (const value of values) {
    const y = high === low ? top : top + (high - value) / (high - low) * height;
    ctx.fillText(format(value), x + 13, y, 42);
  }
  ctx.restore();
}
function legend() {
  if (state.view.series.length < 2 && !state.view.series.some(s => hasDisplayTransform(s.display))) return;
  const r = rect();
  ctx.save();
  ctx.font = "11px ui-sans-serif, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const labels = state.view.series.map(series => series.label || series.dataset_id);
  const width = Math.min(Math.max(...labels.map(label => ctx.measureText(label).width)), Math.max(1, r.width - 42));
  const x = r.left + r.width - 6 - width;
  state.view.series.forEach((series, i) => {
    const y = 34 + i * 17;
    ctx.fillStyle = "rgba(255,255,255,.9)";
    ctx.fillRect(x - 35, y - 8, width + 40, 16);
    ctx.fillStyle = "#6b6b6b";
    ctx.fillText(labels[i], x, y, width);
    const style = traceStyle(state.view, i);
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width;
    ctx.setLineDash(style.dash);
    ctx.beginPath();
    ctx.moveTo(x - 30, y);
    ctx.lineTo(x - 6, y);
    ctx.stroke();
  });
  ctx.restore();
}

let markerLayout;
function markerFor(anchor, marker) {
  if (anchor.kind === 'regions') {
    const region = viewAnchor(anchor);
    return region ? {x:project((region.coordinates.x[0]+region.coordinates.x[1])/2, 'x'), y:rect().top+32} : {x:NaN,y:NaN};
  }
  return markerLayout?.(anchor, marker) ?? { x: NaN, y: NaN };
}
function overlay(anchor, color, selected = false, marker, classification) {
  drawDiamondMarker(ctx, markerFor(anchor, marker), classification, selected, color);
}
function integralLabel(result) {
  if (result.normalized_value !== undefined)
    return result.normalized_value.toFixed(2) + " " + result.normalized_unit;
  return (
    format(result.area) + (result.area_unit ? " " + result.area_unit : " area")
  );
}
function integralDetail(row) {
  const result = state.integrals.get(row.id);
  if (!result) return "";
  return (
    (result.origin === "provided" ? "Provided area: " : "Measured area: ") +
    format(result.area) +
    " " +
    (result.area_unit || "(signal × x; signal units unspecified)") +
    (result.normalized_value !== undefined
      ? " · Normalized: " + integralLabel(result)
      : "") +
    " · Method: " +
    result.method
  );
}
const integralScaleKey = (result) =>
  JSON.stringify([result.dataset_id, result.area_unit]);
function integralOverlays() {
  const r = rect(),
    rows = records().filter((row) => state.integrals.has(row.id));
  const maxima = new Map();
  for (const row of rows) {
    const value = state.integrals.get(row.id),
      curve = displayedIntegral(value, cfg("x").direction === "descending");
    for (const v of curve.cumulative)
      maxima.set(
        integralScaleKey(value),
        Math.max(maxima.get(integralScaleKey(value)) || 0, Math.abs(v)),
      );
  }
  return rows
    .map((row) => {
      const result = state.integrals.get(row.id),
        curve = displayedIntegral(result, cfg("x").direction === "descending");
      const dataset = state.loaded.find(d => d.id === result.dataset_id),
        stacked = hasDisplayTransform(displays.get(result.dataset_id)),
        base = stacked ? Math.max(r.top + 15, Math.min(r.top + r.height - 15, projectFor(result.dataset_id)(dataset.bounds.y[1], "y") - 15)) : r.top + r.height * 0.27,
        scale =
          Math.min(85, r.height * 0.17) /
          (maxima.get(integralScaleKey(result)) || 1);
      const points = curve.x.map((x, i) => ({
        x: project(x, "x"),
        y: base - curve.cumulative[i] * scale,
      }));
      const xs = row.anchor.coordinates.x.map((x) => project(x, "x"));
      const left = Math.min(...xs),
        right = Math.max(...xs);
      if (right < r.left || left > r.left + r.width) return null;
      const path = new Path2D();
      if (points.length) {
        path.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) path.lineTo(points[i].x, points[i].y);
      }
      let hit;
      return { row, path,
        hit: (point, distance) => (hit ??= createIntegralHitTest(points))(point, distance) };
    })
    .filter(Boolean);
}
function drawIntegrals() {
  if (!integralLayout) integralLayout = integralOverlays();
  state.integralHits = integralLayout;
  for (const item of state.integralHits) {
    const { row, path } = item;
    const emphasized = row.id === state.selected || matchesTargets(row, molecules.evidenceTargets);
    const color = annotationAppearance(row.classification, emphasized).color;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = emphasized ? 1.8 : 1.25;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = emphasized ? 0.92 : 0.72;
    ctx.stroke(path);
    ctx.globalAlpha = 1;
  }
}
function hitRecord(point, after = null) {
  const rows = records();
  const diamond = hitAnnotation(
    rows,
    point,
    markerFor,
    7,
    after,
  );
  if (diamond) return diamond;
  let closest = null,
    distance = 8;
  for (const item of state.integralHits) {
    const d = item.hit(point, distance);
    if (d < distance) {
      closest = item.row;
      distance = d;
    }
  }
  return closest;
}

let spectrumFrameKey = null, integralLayout = null, sampleFrameKey = null, sampleFor;
const spectrumFrame = document.createElement("canvas");
const tracePointIndexes = new Map();
let drawFrame = null;
function draw() {
  if (drawFrame !== null) return;
  drawFrame = requestAnimationFrame(drawNow);
}
function drawNow() {
  // ResizeObserver draws after layout and before paint, at the actual size.
  if (drawFrame !== null) cancelAnimationFrame(drawFrame);
  drawFrame = null;
  if (!state.session || !state.view) return;
  if (isMolecularView(state.view)) return;
  const dpr = devicePixelRatio || 1,
    w = canvas.parentElement.clientWidth,
    h = canvas.parentElement.clientHeight;
  if (w <= 0 || h <= 0) return;
  if (
    canvas.width !== Math.round(w * dpr) ||
    canvas.height !== Math.round(h * dpr)
  ) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  if (!state.loaded.length || !win()) return;
  const r = rect();
  const key = JSON.stringify([state.session.revision, state.session.comments, state.view, win(),
    state.thresholds.get(state.view.id), w, h, dpr]);
  if (key !== spectrumFrameKey) {
    projection = createPlotProjection(r, win(), { x: cfg("x"), y: cfg("y") });
    const sampleKey = JSON.stringify([state.generation, state.session.revision, state.view, win()]);
    if (sampleKey !== sampleFrameKey) {
      sampleFor = createAnnotationSampleCache(state.loaded, project, projectFor);
      sampleFrameKey = sampleKey;
    }
    markerLayout = createAnnotationMarkerLayout(state.loaded, project, r, sampleFor, projectFor);
    tracePointIndexes.clear();
    integralLayout = null;
    axes();
    ctx.save();
    ctx.beginPath(); ctx.rect(r.left, r.top, r.width, r.height); ctx.clip();
    if (isGrid()) grid(state.loaded[0]);
    else {
      if (cfg("y").scale !== "log" && win().y[0] < 0) {
        ctx.strokeStyle = "#e7e5e1"; ctx.beginPath();
        ctx.moveTo(r.left, project(0, "y")); ctx.lineTo(r.left + r.width, project(0, "y")); ctx.stroke();
      }
      state.loaded.forEach(line);
    }
    ctx.restore();
    if (state.view.kind === "heatmap") { axes(); colorbar(); }
    legend();
    spectrumFrame.width = canvas.width; spectrumFrame.height = canvas.height;
    spectrumFrame.getContext("2d").drawImage(canvas, 0, 0);
    spectrumFrameKey = key;
  } else ctx.drawImage(spectrumFrame, 0, 0, w, h);
  ctx.save();
  ctx.beginPath(); ctx.rect(r.left, r.top, r.width, r.height); ctx.clip();
  state.integralHits = [];
  if (state.visible) {
    const annotations = records();
    const emphasized = row => chatSelection.hasRecord(row.id) || row.id === state.selected || matchesTargets(row, molecules.evidenceTargets);
    // Integrals indicate selection through their curve, not a filled region.
    for (const row of annotations.filter(row => !row.integral && emphasized(row))) {
      const anchor = viewAnchor(row.anchor), dataset = state.loaded.find(d => d.id === anchor.dataset_id);
      drawAnnotationSelection(ctx,
        annotationSelectionShape(anchor, dataset?.kind === "grid", projectFor(anchor.dataset_id), r),
        row.author === "human" ? C.human : annotationAppearance(row.classification).color);
    }
    // Integrals are standalone curves; only observations and comments get diamonds.
    drawIntegrals();
    for (const row of annotations.filter(row => !row.integral))
      overlay(
        row.anchor,
        row.author === "human" ? C.human : undefined,
        emphasized(row),
        row.marker,
        row.classification,
      );
  }
  for (const item of contextRegions()) {
    const anchor = viewAnchor(item.selected_anchor);
    const dataset = state.loaded.find(d => d.id === anchor.dataset_id);
    drawAnnotationSelection(ctx, annotationSelectionShape(anchor, dataset?.kind === 'grid', projectFor(anchor.dataset_id), r), C.human);
    overlay(item.selected_anchor, C.human, true);
  }
  if (state.pending && !state.selected && !contextRegions().some(item => JSON.stringify(item.selected_anchor) === JSON.stringify(state.pending))) {
    if (state.pending.kind === 'regions') drawAnnotationSelection(ctx, annotationSelectionShape(viewAnchor(state.pending), false, project, r), C.human);
    overlay(state.pending, C.human, true);
  }
  if (state.drag && !state.drag.pan) {
    const b = state.drag;
    ctx.strokeStyle = C.agent;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(
      Math.min(b.start.x, b.end.x),
      navigatesY() && !(state.comment && multiTrace()) ? Math.min(b.start.y, b.end.y) : r.top,
      Math.abs(b.end.x - b.start.x),
      navigatesY() && !(state.comment && multiTrace()) ? Math.abs(b.end.y - b.start.y) : r.height,
    );
    ctx.setLineDash([]);
  }
  ctx.restore();
  renderCommentGuide();
}
function setComment(on) {
  if (!on && draftSnapshot()) void viewerSession?.save();
  state.comment = on;
  setHover(null);
  $("annotationTooltip").hidden = true;
  $("commentModeButton").setAttribute("aria-pressed", on);
  $("commentComposer").hidden = !on;
  document
    .querySelector(".annotation-panel")
    .classList.toggle("comment-mode", on);
  canvas.style.cursor = on ? "crosshair" : "";
  syncInteraction();
  if (!on) {
    state.pending = null;
    state.editing = null;
    $("commentBox").value = "";
  }
  composer();
  draw();
}
function composer() {
  if (!state.comment) return;
  document.querySelector('label[for="commentBox"]').textContent = state.editing
    ? "Edit comment on existing selection"
    : transport.context ? "Optional saved comment" : "Comment on selected data";
  if (transport.context) $("commentBox").placeholder = "Optional note to keep with the spectrum. Ask your question in chat.";
  $("commentTarget").textContent = state.pending
    ? (transport.context ? "Selected for chat · " : "") + anchorText(state.pending)
    : isMolecularView(state.view)
      ? "Select an atom, or select a molecule name to comment on the whole structure."
      : "Click a signal or diamond; drag a range across the displayed spectra.";
  if (draftSnapshot()) void viewerSession?.save();
}
$("commentBox").oninput = () => { void viewerSession?.save(); };
$("commentComposer").onsubmit = async (e) => {
  e.preventDefault();
  try {
    if (!state.pending)
      throw new Error(
        "Select a spectrum point/region or a molecular target first.",
      );
    const anchor = state.pending;
    const saved = state.editing
      ? await api("comments/" + state.editing, {method:"PATCH", body:JSON.stringify({text:$("commentBox").value})})
      : await post("comments", {revision:state.session.revision, anchor, text:$("commentBox").value});
    state.session.comments = await api("comments");
    await viewerSession?.clear();
    $("commentBox").value = "";
    // Replace the temporary region with the saved comment, not a second attachment.
    chatSelection.remove({selected_anchor:anchor});
    state.pending = null;
    state.editing = null;
    state.selected = saved.comment.id;
    shareContext({toggle:false});
    composer();
    renderInspector();
    draw();
  } catch (err) {
    fail(err);
  }
};
$("cancelComment").onclick = async () => {
  try {
    await viewerSession?.clear();
    $("commentBox").value = "";
    setComment(false);
    renderInspector();
  } catch (e) { fail(e); }
};
$("commentModeButton").onclick = async () => {
  try {
    if (state.comment) {setComment(false);renderInspector();}
    else if (!(await viewerSession?.restore())) setComment(true);
  } catch (e) { fail(e); }
};
$("resetViewButton").onclick = reset;
$("annotationVisibilityButton").onclick = () => {
  state.visible = !state.visible;
  $("annotationVisibilityButton").setAttribute("aria-pressed", state.visible);
  $("annotationTooltip").hidden = true;
  $("annotationVisibilityButton").setAttribute(
    "aria-label",
    state.visible ? "Hide annotations" : "Show annotations",
  );
  renderInspector();
  draw();
};
function signal(factor) {
  if (isMolecularView(state.view)) {
    molecules.zoom(factor);
    return;
  }
  if (!state.loaded.length) return;
  if (isGrid()) {
    state.thresholds.set(
      state.view.id,
      clamp(
        (state.thresholds.get(state.view.id) || 0.12) / factor,
        0.0001,
        0.8,
      ),
    );
  } else {
    const w = win();
    w.y = scaleSignalWindow(w.y, factor, cfg("y").scale);
  }
  draw();
}
$("increaseSignalButton").onclick = () => signal(1.3);
$("decreaseSignalButton").onclick = () => signal(1 / 1.3);
function controls() {
  const molecular = isMolecularView(state.view);
  for (const [id, label] of [
    ["resetViewButton", molecular ? "Fit molecules" : "Reset view"],
    [
      "increaseSignalButton",
      molecular ? "Enlarge molecules" : "Increase signal",
    ],
    [
      "decreaseSignalButton",
      molecular ? "Reduce molecules" : "Decrease signal",
    ],
  ]) {
    $(id).setAttribute("aria-label", label);
    $(id).title = label;
  }
  canvas.setAttribute('aria-label',
    'Spectrum: click a diamond to select, double-click to focus, Shift-click to add or remove; drag to zoom, Shift-drag to pan, Ctrl-wheel to zoom; ' +
    (wheelSignalFactor(state.view, {deltaY:-1,deltaX:0,deltaMode:0}, 1) !== null
      ? 'scroll vertically to scale signal, horizontally to pan' : 'scroll to pan'));
  $("commentModeButton").title = molecular
    ? "Collect atoms or molecules for chat; optionally save a comment"
    : "Collect diamonds, points or regions for chat; optionally save a comment";
}
controls();
window.addEventListener("keydown", (e) => {
  if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName))
    return;
  if (e.key === "Escape") {
    state.drag = null;
    setComment(false);
  }
  if ((e.metaKey || e.ctrlKey) && ["ArrowUp", "ArrowDown"].includes(e.key)) {
    e.preventDefault();
    signal(e.key === "ArrowUp" ? 1.3 : 1 / 1.3);
  }
});
const multiTrace = () => !isGrid() && state.loaded.length > 1;
function commentPoint(p) {
  if (multiTrace()) return nearestTraceSelection(p, state.loaded, tracePointIndex, projectFor);
  const dataset = state.loaded[0];
  return dataset ? {dataset, coordinates:pointCoordinates(p, dataset)} : null;
}
function tracePointIndex(d) {
  if (!tracePointIndexes.has(d.id)) tracePointIndexes.set(d.id, createTracePointIndex(d.data, projectFor(d.id)));
  return tracePointIndexes.get(d.id);
}
function pointCoordinates(p, d) {
  return d.kind === "trace"
    ? tracePointIndex(d)(p, navigationAxes(state.view))
    : {
        x: [clamp(unproject(p.x, "x"), ...d.bounds.x)],
        y: [clamp(unproject(p.y, "y"), ...d.bounds.y)],
      };
}
let hoverFrame = false;
function setHover(p) {
  state.hover = p;
  if (!p) $("commentGuide").hidden = true;
  if (hoverFrame) return;
  hoverFrame = true;
  requestAnimationFrame(() => {
    hoverFrame = false;
    renderCommentGuide();
  });
}
function renderCommentGuide() {
  const guide = $("commentGuide"),
    p = state.hover,
    target = p && !state.drag ? commentPoint(p) : null,
    d = target?.dataset || (state.drag ? state.loaded[0] : null);
  guide.hidden =
    !p ||
    !state.comment ||
    Boolean(state.editing) ||
    !d ||
    Boolean(state.drag?.pan);
  if (guide.hidden) return;
  const r = rect(),
    {project, unproject} = dataProjection(d.id),
    dragging = Boolean(state.drag);
  const coordinates = dragging
    ? {
        x: [multiTrace() ? unproject(p.x, "x") : clamp(unproject(p.x, "x"), ...d.bounds.x)],
        y: [clamp(unproject(p.y, "y"), ...d.bounds.y)],
      }
    : target?.coordinates;
  if (!coordinates) {
    guide.hidden = true;
    return;
  }
  const x = project(coordinates.x[0], "x"),
    y = project(coordinates.y[0], "y");
  const crosshair = (navigatesY() && !(multiTrace() && dragging)) || (isGrid() && !dragging);
  // A snapped sample may be outside a zoomed window; never invent an edge marker.
  if (
    x < r.left ||
    x > r.left + r.width ||
    (crosshair && (y < r.top || y > r.top + r.height))
  ) {
    guide.hidden = true;
    return;
  }
  $("commentGuideLines").setAttribute(
    "d",
    `M${x},${r.top}V${r.top + r.height}` +
      (crosshair ? `M${r.left},${y}H${r.left + r.width}` : ""),
  );
  const dot = $("commentGuidePoint");
  dot.style.display =
    dragging || y < r.top || y > r.top + r.height ? "none" : "";
  dot.setAttribute("cx", x);
  dot.setAttribute("cy", y);
  const label = $("commentGuideLabel");
  if (dragging && multiTrace()) {
    const region = comparisonRegion(state.loaded, [unproject(state.drag.start.x, 'x'), unproject(p.x, 'x')]);
    label.textContent = region ? anchorText(region) : 'No data in this range';
  } else {
    const prefix = multiTrace() ? (state.view.series.find(s => s.dataset_id === d.id)?.label || d.id) + ' · ' : '';
    label.textContent = prefix + (crosshair ? ['x', 'y'] : ['x']).map(a => {
      const axis = d.axes[a];
      const unit = axis.unit === null ? ' (units unspecified)' : axis.unit ? ' ' + axis.unit : '';
      return axis.label + ': ' + format(coordinates[a][0]) + unit;
    }).join('\n');
  }
  label.style.maxWidth = Math.max(1, r.width - 8) + "px";
  const w = label.offsetWidth,
    h = label.offsetHeight;
  label.style.left =
    clamp(
      p.x + 9 + w <= r.left + r.width - 4 ? p.x + 9 : p.x - w - 9,
      r.left + 4,
      r.left + r.width - w - 4,
    ) + "px";
  label.style.top =
    clamp(
      p.y - h - 8 >= r.top + 4 ? p.y - h - 8 : p.y + 14,
      r.top + 4,
      r.top + r.height - h - 4,
    ) + "px";
}
function pointer(e) {
  const b = canvas.getBoundingClientRect(),
    r = rect();
  return {
    x: clamp(e.clientX - b.left, r.left, r.left + r.width),
    y: clamp(e.clientY - b.top, r.top, r.top + r.height),
  };
}
canvas.onpointerdown = (e) => {
  if (!state.loaded.length || state.editing || e.button !== 0) return;
  canvas.focus();
  canvas.setPointerCapture(e.pointerId);
  const p = pointer(e);
  state.drag = {
    start: p,
    end: p,
    pan: e.shiftKey,
    moved: false,
    window: structuredClone(win()),
  };
};
canvas.onpointermove = (e) => {
  if (!state.loaded.length) return;
  const p = pointer(e);
  if (state.comment && !state.editing) {
    const bounds = canvas.getBoundingClientRect(),
      r = rect();
    const x = e.clientX - bounds.left,
      y = e.clientY - bounds.top;
    setHover(
      x >= r.left &&
        x <= r.left + r.width &&
        y >= r.top &&
        y <= r.top + r.height
        ? p
        : null,
    );
  }
  if (state.drag) {
    state.drag.end = p;
    state.drag.moved ||= Math.hypot(p.x - state.drag.start.x, p.y - state.drag.start.y) > 6;
    if (state.drag.pan && state.drag.moved) {
      const r = rect(),
        f = fullWindow();
      for (const a of navigationAxes(state.view)) {
        const span = state.drag.window[a][1] - state.drag.window[a][0],
          delta =
            ((p[a] - state.drag.start[a]) / (a === "x" ? r.width : r.height)) *
            span *
            (a === "x" ? -1 : 1) *
            (cfg(a).direction === "descending" ? -1 : 1);
        win()[a] = normalize(
          state.drag.window[a].map((v) => v + delta),
          f[a],
        );
      }
    }
    draw();
    return;
  }
  if (state.comment) {
    $("annotationTooltip").hidden = true;
    return;
  }
  const found = state.visible && hitRecord(p);
  const tip = $("annotationTooltip");
  tip.hidden = !found;
  if (found) {
    tip.replaceChildren(
      el(
        "div",
        "tooltip-title",
        found.author === "human" ? "Human comment" : found.title,
      ),
      found.author === "human" ? el("div", "tooltip-note", found.text) :
        observationText(document, found, "tooltip-note", "div"),
      el("div", "tooltip-coordinates", anchorText(found.anchor)),
      ...(found.integral
        ? [el("div", "tooltip-meta", integralDetail(found))]
        : []),
    );
    tip.style.setProperty("--annotation-color",
      found.author === "human" ? C.human : annotationAppearance(found.classification).color);
    tip.className =
      "annotation-tooltip " +
      (found.author === "human" ? "source-comment" : "source-observation");
    const bounds = rect();
    tip.style.maxWidth = Math.max(1, Math.min(270, bounds.width - 12)) + "px";
    tip.style.maxHeight = "none";
    const target = found.integral ? p : markerFor(found.anchor, found.marker);
    const layout = tooltipLayout(target, { width: tip.offsetWidth, height: tip.offsetHeight }, bounds);
    tip.style.maxHeight = layout.maxHeight + "px";
    tip.style.left = layout.left + "px";
    tip.style.top = layout.top + "px";
  }
};
canvas.onpointerleave = () => {
  $("annotationTooltip").hidden = true;
  setHover(null);
};
canvas.onpointercancel = () => {
  state.drag = null;
  setHover(null);
  draw();
};
canvas.onpointerup = (e) => {
  if (!state.drag) return;
  const drag = state.drag;
  state.drag = null;
  const p = pointer(e),
    distance = Math.hypot(p.x - drag.start.x, p.y - drag.start.y);
  if (drag.pan) {
    // Shift-click collects evidence; crossing the drag threshold stays a pan,
    // even if the pointer returns to its starting position before release.
    if (!drag.moved && distance <= 6) {
      const found = state.visible ? hitRecord(p) : null;
      if (found) {
        clearSelection();
        state.selected = found.id;
        state.pending = state.comment ? found.anchor : null;
        shareContext({collect: true});
        if (state.comment) composer();
        renderInspector();
      }
    }
    draw();
    return;
  }
  const region = (state.comment && multiTrace() ? Math.abs(p.x-drag.start.x) : distance) > 6;
  const coord = {
    x: region
      ? [unproject(drag.start.x, "x"), unproject(p.x, "x")].sort(
          (a, b) => a - b,
        )
      : [unproject(p.x, "x")],
  };
  if ((navigatesY() && !(state.comment && multiTrace())) || (state.comment && isGrid()))
    coord.y = region
      ? navigatesY()
        ? [unproject(drag.start.y, "y"), unproject(p.y, "y")].sort(
            (a, b) => a - b,
          )
        : win().y.map((v) => inverse(v, cfg("y").scale))
      : [unproject(p.y, "y")];
  if (state.comment && !region && state.visible) {
    const found = hitRecord(p);
    const temporary = !found && hitAnnotation(contextRegions().map(item => ({
      id: JSON.stringify(item.selected_anchor), anchor: item.selected_anchor, item,
    })), p, markerFor, 7);
    if (found || temporary) {
      clearSelection();
      if (found) {
        state.pending = found.anchor;
        state.selected = found.id;
        shareContext();
      } else {
        chatSelection.remove(temporary.item);
        state.pending = null;
        transport.context?.(chatSelection.values());
      }
      composer();renderInspector();draw();return;
    }
  }
  if (state.comment) {
    let anchor;
    if (region && multiTrace()) anchor = comparisonRegion(state.loaded, coord.x);
    else {
      const target = region ? {dataset:state.loaded[0]} : commentPoint(p);
      if (!target?.dataset || (!region && !target.coordinates)) { draw(); return; }
      const d = target.dataset;
      for (const a of Object.keys(coord)) coord[a] = coord[a].map(v => clamp(sourceValue(v,a,displays.get(d.id)),...d.bounds[a]));
      anchor = {dataset_id:d.id,kind:region?'region':'point',coordinates:region?coord:target.coordinates};
    }
    if (!anchor) { draw(); return; }
    clearSelection();
    state.pending = anchor;
    composer();
    shareContext();
    if (!transport.context) $("commentBox").focus();
  } else if (region) {
    const full = fullWindow();
    for (const a of Object.keys(coord))
      win()[a] = normalize(
        coord[a].map((v) => forward(v, cfg(a).scale)),
        full[a],
      );
  } else {
    const found = state.visible ? hitRecord(p, state.selected) : null;
    clearSelection();
    state.selected = found?.id ?? null;
    renderInspector();
    shareContext();
  }
  draw();
};
canvas.ondblclick = (e) => {
  if (!state.loaded.length || state.editing || !state.visible || e.shiftKey || e.button !== 0) return;
  const found = hitAnnotation(records(), pointer(e), markerFor, 7);
  if (!found) return;
  clearSelection();
  state.selected = found.id;
  state.pending = state.comment ? found.anchor : null;
  shareContext({toggle: false});
  if (state.comment) composer();
  $("annotationTooltip").hidden = true;
  renderInspector();
  focusAnchor(found.anchor);
};
canvas.addEventListener(
  "wheel",
  (e) => {
    if (!state.loaded.length) return;
    e.preventDefault();
    const p = pointer(e),
      r = rect(),
      w = win(),
      full = fullWindow(),
      unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1;
    const gain = wheelSignalFactor(state.view, e, r.height);
    if (gain !== null) {
      signal(gain);
      return;
    }
    for (const a of navigationAxes(state.view)) {
      let next;
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(clamp(e.deltaY * unit * 0.0125, -0.2, 0.2)),
          anchor = forward(unproject(p[a], a), cfg(a).scale);
        next = w[a].map((v) => anchor + (v - anchor) * factor);
      } else {
        const delta =
          (((a === "x" ? e.deltaX : e.deltaY) * unit) /
            (a === "x" ? r.width : r.height)) *
          (w[a][1] - w[a][0]) *
          (a === "x" ? 1 : -1) *
          (cfg(a).direction === "descending" ? -1 : 1);
        next = w[a].map((v) => v + delta);
      }
      w[a] = normalize(next, full[a]);
    }
    draw();
  },
  { passive: false },
);
new ResizeObserver(drawNow).observe(canvas.parentElement);
// A pointer event can arrive before the resize notification. Hit-test only after
// refreshing the projection for the actual element dimensions.
for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel'])
  canvas.addEventListener(type, () => {
    const dpr = devicePixelRatio || 1;
    if (canvas.width !== Math.round(canvas.clientWidth * dpr) ||
        canvas.height !== Math.round(canvas.clientHeight * dpr)) drawNow();
  }, {capture: true, passive: true});
async function refresh() {
  const next = await api("session");
  if ($("plotStatus").textContent === "Viewer disconnected")
    $("plotStatus").textContent = state.loaded.length
      ? ""
      : "Could not load spectrum";
  if (!state.session) {
    state.session = next;
    document.title = next.title + " · SpecDeck";
    await select(next.views[0].id);
    return;
  }
  if (next.revision !== state.session.revision) {
    const id = state.view.id;
    state.session = next;
    document.title = next.title + " · SpecDeck";
    state.thresholds.clear();
    state.contours.clear();
    state.windows.clear();
    await select(next.views.some((v) => v.id === id) ? id : next.views[0].id);
  } else if (
    JSON.stringify(next.comments) !== JSON.stringify(state.session.comments)
  ) {
    state.session.comments = next.comments;
    renderInspector();
    draw();
  }
}
viewerSession = transport.session({
  request: api,
  snapshot: draftSnapshot,
  status: (message) => { $("draftStatus").textContent = message; },
  error: fail,
  restore: async (draft) => {
    if (!state.session) return;
    const view = state.session.views.find(v => v.id === draft.view_id);
    if (view && view.id !== state.view?.id) await select(view.id);
    state.pending = view ? draft.anchor : null;
    state.editing = view ? draft.editing : null;
    setComment(true);
    $("commentBox").value = draft.text;
    composer();
    draw();
  },
});
// Report opening awaits readiness; a failed load must leave this module usable
// so the next opening can retry through reloadReport().
export const initialLoad = refresh();
await initialLoad.catch(fail);
void viewerSession.start().catch(fail);
let refreshing = false;
setInterval(async () => {
  if (refreshing || document.hidden || viewerSession.closed) return;
  refreshing = true;
  try {
    await refresh();
  } catch (e) {
    $("plotStatus").textContent = "Viewer disconnected";
  } finally {
    refreshing = false;
  }
}, 2500);

function shareContext({toggle = true, collect = state.comment, molecularTargets = null} = {}) {
  if (!state.session || !state.view) return;
  const comment = state.session.comments.find(r => r.id === state.selected);
  // An explicit atom selection is independent of any unsent comment draft.
  const selected = molecularTargets ? undefined : records().find(r => r.id === state.selected) || (comment && {...comment, author:'human'});
  const anchor = molecularTargets
    ? (molecularTargets.length === 1 ? {kind: 'molecule', ...molecularTargets[0]} : undefined)
    : state.pending || selected?.anchor;
  const targets = molecularTargets ?? selected?.targets ?? molecules.targets;
  if (!anchor && !targets.length) {
    if (!collect) {chatSelection.replace([]);transport.context?.(null);}
    return;
  }
  const dataset = state.session.datasets.find(d => d.id === anchor?.dataset_id);
  const datasets = anchor?.kind === 'regions' ? anchor.anchors.map(a => state.session.datasets.find(d=>d.id===a.dataset_id)).map(d=>({id:d.id,axes:d.axes,source_ids:d.source_ids})) : undefined;
  const selectionLabel = anchor ? anchorText(anchor) : targets.map(target =>
    state.session.molecules[target.molecule_id]?.label +
    (target.atom_ids?.length ? ' · atoms ' + target.atom_ids.join(', ') : '')).join('; ');
  const value = {
    revision: state.session.revision, title: state.session.title,
    view_id: state.view.id, view_label: state.view.label, group_path: state.view.group_path,
    selection_label: viewTitle(state.view) + ' · ' + selectionLabel,
    dataset: dataset ? {id: dataset.id, axes: dataset.axes, source_ids: dataset.source_ids} : undefined,
    datasets,
    selected_annotation_id: selected?.id,
    selected_anchor: anchor,
    molecular_targets: targets,
    selected_comment: selected?.author === 'human' ? {id:selected.id,text:selected.text,anchor:selected.anchor} : undefined,
  };
  if (molecularTargets) {
    // One independently removable context per molecule, retaining exact atom IDs.
    chatSelection.replace(targets.map(target => ({
      ...value,
      selected_anchor: {kind: 'molecule', ...target},
      molecular_targets: [target],
      selection_label: viewTitle(state.view) + ' · ' + anchorText({kind: 'molecule', ...target}),
    })));
  } else {
    const included = chatSelection.select(value, {collect, toggle});
    if (!included) {clearSelection();state.pending=null;}
  }
  transport.context?.(chatSelection.values());
}
function contextRegions() {
  const ids = new Set(state.loaded.map(d => d.id));
  return chatSelection.values().filter(item => !item.selected_annotation_id && spectralAnchors(item.selected_anchor).some(a=>ids.has(a.dataset_id)));
}
export function setChatSelection(values) {
  chatSelection.replace(values);
  clearSelection();
  const targets = values.filter(value => !value.selected_annotation_id && value.selected_anchor?.kind === 'molecule')
    .flatMap(value => value.molecular_targets || []);
  if (targets.length) molecules.selectTargets(targets, {linked: false});
  // Keep any unsent saved-comment draft and its anchor private.
  if (!draftSnapshot()) state.pending = null;
  composer();
  renderInspector();
  draw();
}
export async function reloadReport() {
  viewGroups.reset();
  chatSelection.replace([]);
  dataLoader.cancel(); ++state.generation;
  state.session=null;state.view=null;state.loaded=[];state.pending=null;state.selected=null;
  state.windows.clear();state.thresholds.clear();state.contours.clear();state.integrals.clear();
  state.comment=false;state.editing=null;
  $('commentBox').value='';molecules.selectTargets([]);
  await refresh();
}

// Deep links navigate only. They do not collect evidence into the chat composer.
export async function focusDestination(destination, current = () => true) {
  if (!current()) return;
  validateDestination(destination, state.session);
  if (draftSnapshot()) await viewerSession?.save();
  if (!current()) return;
  setComment(false);
  if (state.view.id !== destination.view_id) await select(destination.view_id);
  if (!current()) return;
  const {annotation} = validateDestination(destination, state.session);
  if (state.view.id !== destination.view_id) return;
  clearSelection();
  if (annotation) {
    state.visible = true;
    $('annotationVisibilityButton').setAttribute('aria-label', 'Hide annotations');
    $('annotationVisibilityButton').setAttribute('aria-pressed', 'true');
    state.selected = annotation.id;
    focusAnchor(annotation.anchor);
  }
  if (destination.bounds) {
    const window = {...win()};
    for (const [axis, range] of Object.entries(destination.bounds)) window[axis] = range.map(v => forward(v, cfg(axis).scale));
    state.windows.set(state.view.id, window);
  }
  renderInspector();
  draw();
}
