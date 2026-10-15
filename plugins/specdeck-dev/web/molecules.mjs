import {createSchemeScene} from './scheme-view.mjs';
import {schemeMoleculeIDs} from './scheme-model.mjs';
import { format, annotationAppearance } from './geometry.mjs';
import { annotationsForView, evidenceView, viewTitle } from "./view-group-model.mjs";
import { createConformerDrawing } from "./conformer.mjs";
import {
  collectionLayout,
  createMoleculeStage,
} from "./molecule-stage.mjs";
const NS = "http://www.w3.org/2000/svg";
const element = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const svgElement = (tag, attrs) => {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, value);
  return node;
};
const COMPACT_BORDER = 8;
const ARTWORK_STROKE_MARGIN = 2;
const MAX_COMPACT_BOND_LENGTH = 27;
const DEFAULT_DRAWING_BOND_LENGTH = 45;

let moleculeChooserSequence = 0;
export function createMoleculeChooser(molecules, ids, current, onSelect, onPreview, button) {
  button.type = "button";
  button.setAttribute("aria-label", "Choose molecule");
  button.setAttribute("aria-expanded", "false");
  const menu = element("nav", "view-group-menu molecule-chooser-menu");
  menu.id = "molecule-chooser-" + ++moleculeChooserSequence;
  menu.setAttribute("popover", "auto");
  menu.setAttribute("aria-label", "Choose molecule");
  button.setAttribute("aria-controls", menu.id);
  button.setAttribute("popovertarget", menu.id);
  const rows = ids.map(id => {
    const row = element("button", "molecular-evidence-row molecule-choice");
    const arrow = element("span", "evidence-row-arrow", "↗");
    arrow.setAttribute("aria-hidden", "true");
    row.append(element("span", "evidence-row-title", molecules[id].label), arrow);
    row.type = "button";
    if (id === current) row.setAttribute("aria-current", "true");
    row.onpointerenter = event => {if (event.pointerType === "mouse") onPreview(id);};
    row.onpointerleave = event => {if (event.pointerType === "mouse") onPreview(current);};
    row.onfocus = () => onPreview(id);
    row.onclick = () => {menu.hidePopover(); onSelect(id);};
    menu.append(row);
    return row;
  });
  const panel = document.getElementById("annotationList");
  let previousInert;
  const withinNavigation = target => button.contains(target) || menu.contains(target);
  const close = () => {
    const restoreFocus = menu.contains(document.activeElement);
    menu.hidePopover();
    if (restoreFocus) button.focus({preventScroll: true});
  };
  const position = () => {
    const r = panel.getBoundingClientRect();
    Object.assign(menu.style, {left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px"});
  };
  const resize = new ResizeObserver(position);
  const focusCurrent = () => rows[ids.indexOf(current)]?.focus({preventScroll: true});
  const open = () => {
    if (menu.matches(":popover-open")) {close(); return;}
    previousInert = panel.inert;
    panel.inert = true;
    menu.showPopover();
    position();
    resize.observe(panel);
    focusCurrent();
    rows[ids.indexOf(current)]?.scrollIntoView({block: "nearest"});
  };
  button.onclick = event => {event.preventDefault(); open();};
  button.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const expanded = menu.matches(":popover-open");
    if (event.key !== "ArrowDown" && !(event.key === "Escape" && expanded)) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") close();
    else if (expanded) focusCurrent();
    else open();
  };
  menu.addEventListener("beforetoggle", event => {
    if (event.newState === "closed") {
      resize.disconnect();
      panel.inert = previousInert;
      onPreview(current);
    }
  });
  menu.addEventListener("toggle", () => button.setAttribute("aria-expanded", String(menu.matches(":popover-open"))));
  menu.addEventListener("click", event => event.stopPropagation());
  menu.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key === "Escape") {event.preventDefault(); close();}
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      const at = rows.indexOf(document.activeElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : (at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
      rows[next]?.focus();
    }
  });
  for (const surface of [button, menu]) surface.addEventListener("focusout", event => {
    if (event.relatedTarget && !withinNavigation(event.relatedTarget)) menu.hidePopover();
  });
  return menu;
}

export const isMolecularView = (view) =>
  ["molecules", "scheme"].includes(view?.kind);
// Whole-molecule evidence matches a molecule selection, not every atom in it.
export function matchesTargets(annotation, selected) {
  return (annotation.targets || []).some((t) =>
    selected.some(
      (s) =>
        s.molecule_id === t.molecule_id &&
        (!s.atom_ids ||
          s.atom_ids.some((id) => t.atom_ids?.includes(id))),
    ),
  );
}

// Group for navigation only: retain the exact observations and entity paths.
export function molecularEvidenceGroups(session, targets, currentViewId) {
  const groups = new Map();
  for (const annotation of session.annotations || []) {
    if (!matchesTargets(annotation, targets)) continue;
    const matching = (annotation.targets || []).filter(t => matchesTargets({targets:[t]}, targets));
    const ids = new Set(matching.map(t => t.entity_id).filter(Boolean));
    const evidence = (annotation.evidence || []).filter(e => ids.has(e.entity_id));
    const labels = {exact:"Assigned", collective:"Group assignment", ambiguous:"Ambiguous assignment", "paired ambiguity":"Alternative assignment"};
    const status = [...new Set([
      ...evidence.map(e => labels[e.mode] || e.mode),
      ...(matching.some(t => !t.entity_id) ? ["Direct link"] : []),
    ])].join(" · ");
    const id = annotation.anchor.dataset_id;
    if (!groups.has(id)) groups.set(id, {
      dataset: session.datasets.find(d => d.id === id),
      view: evidenceView(session.views, currentViewId, annotation),
      rows: [],
    });
    groups.get(id).rows.push({annotation, evidence, status});
  }
  return [...groups.values()];
}

let evidenceIndexSequence = 0;
export function renderMolecularEvidenceIndex(parent, session, targets, currentViewId, onEvidence, spectrumView = false) {
  const groups = molecularEvidenceGroups(session, targets, currentViewId);
  const currentView = session.views.find(view => view.id === currentViewId);
  const showTabs = !spectrumView || currentView.series.length > 1;
  const sourceName = group => spectrumView && currentView.series.length > 1
    ? currentView.series.find(series => series.dataset_id === group.dataset.id)?.label || group.dataset.label || group.dataset.id
    : group.view?.series?.length === 1
    ? group.view.label : group.dataset?.label || group.dataset?.id;
  const pathText = row => [
    row.evidence.length ? "via " + row.evidence.map(e => e.label || e.entity_id).join("; ") : "",
    row.status,
  ].filter(Boolean).join(" · ");
  if (!groups.length) parent.append(element("p", "molecule-selection", spectrumView ? "No linked observations in this spectrum." : "No linked spectral annotations."));
  if (!groups.length) return;
  const id = "molecular-evidence-" + ++evidenceIndexSequence;
  const tabs = element("div", "molecular-evidence-tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Evidence sources");
  if (showTabs) parent.append(tabs);
  const controls = [];
  function select(index) {
    controls.forEach(({heading, section}, i) => {
      heading.setAttribute("aria-selected", String(i === index));
      heading.tabIndex = i === index ? 0 : -1;
      section.hidden = i !== index;
    });
  }
  for (const [index, group] of groups.entries()) {
    const section = element("section", "molecular-evidence-source-group");
    section.id = id + "-panel-" + index;
    section.setAttribute("role", showTabs ? "tabpanel" : "group");
    const shortName = sourceName(group);
    const name = groups.filter(g => sourceName(g) === shortName).length > 1
      ? [viewTitle(group.view), group.view?.series?.length > 1 ? shortName : ""].filter(Boolean).join(" · ")
      : shortName;
    const heading = element("button", "molecule-evidence-source", name);
    heading.type = "button";
    heading.id = id + "-tab-" + index;
    heading.setAttribute("role", "tab");
    heading.setAttribute("aria-controls", section.id);
    if (showTabs) section.setAttribute("aria-labelledby", heading.id);
    else section.setAttribute("aria-label", "Linked observations");
    section.tabIndex = 0;
    heading.onclick = () => select(index);
    heading.onkeydown = event => {
      const next = event.key === "ArrowRight" ? (index + 1) % groups.length
        : event.key === "ArrowLeft" ? (index + groups.length - 1) % groups.length
        : event.key === "Home" ? 0 : event.key === "End" ? groups.length - 1 : null;
      if (next === null) return;
      event.preventDefault();
      select(next);
      controls[next].heading.focus();
    };
    controls.push({heading, section});
    heading.title = viewTitle(group.view) || name;
    heading.setAttribute("aria-label", name + " · " + group.rows.length + (group.rows.length === 1 ? " observation" : " observations"));
    heading.append(element("span", "evidence-source-count", String(group.rows.length)));
    tabs.append(heading);
    for (const row of group.rows) {
      const {annotation} = row;
      const coords = Object.entries(annotation.anchor.coordinates).map(([axis, values]) => {
        const config = group.dataset?.axes[axis];
        const label = Object.keys(annotation.anchor.coordinates).length > 1 ? (config?.label || axis) + " " : "";
        return label + values.map(format).join("–") + (config?.unit ? " " + config.unit : "");
      }).join(" · ");
      const button = element("button", "molecular-evidence-row");
      button.style.color = annotationAppearance(annotation.classification).color;
      button.type = "button";
      button.title = ["Show in spectrum", pathText(row)].filter(Boolean).join(" · ");
      button.append(element("span", "evidence-row-coordinates", coords), element("span", "evidence-row-title", annotation.title));
      const uncertainty = [...new Set(row.evidence.map(e =>
        e.mode === "ambiguous" ? "Ambiguous assignment" : e.mode === "paired ambiguity" ? "Alternative assignment"
          : e.mode === "collective" && targets.some(t => t.atom_ids?.length === 1) ? "Group assignment" : ""
      ).filter(Boolean))].join(" · ");
      if (uncertainty) button.append(element("span", "evidence-row-status", uncertainty));
      const arrow = element("span", "evidence-row-arrow", "↗");
      arrow.setAttribute("aria-hidden", "true");
      button.append(arrow);
      button.onclick = () => onEvidence(annotation);
      section.append(button);
    }
    parent.append(section);
  }
  select(Math.max(0, groups.findIndex(group => group.view?.id === currentViewId)));
}

// Atom/group selections share the header, with molecule prose kept in its labelled popover.
function atomDisplayLabel(atom) {
  return atom ? atom.element + atom.id.replace(/^a(?=\d+$)/, "") : "Atom";
}

export function molecularEvidenceTargets(session, targets, atomIds = null, moleculeId = null) {
  return targets.filter(target => !atomIds?.length || !moleculeId || target.molecule_id === moleculeId).map(target => {
    if (!target.atom_ids) return target;
    const attached = session.molecules[target.molecule_id].atoms.filter(atom =>
      atom.element === "H" && atom.bonded_to?.some(id => target.atom_ids.includes(id))
    ).map(atom => atom.id);
    const ids = [...new Set([...target.atom_ids, ...attached])];
    return {...target, atom_ids: atomIds?.length && atomIds.every(id => ids.includes(id)) ? [...atomIds] : ids};
  });
}

const atomIDOrder = (a, b) => a.localeCompare(b, "en", {numeric: true});
function hydrogenParent(molecule, atom) {
  const parents = molecule.atoms.filter(a => a.element !== "H" && atom.bonded_to?.includes(a.id));
  return parents.length === 1 ? parents[0] : null;
}
function hydrogenChoiceLabel(molecule, atomIds) {
  const atoms = atomIds.map(id => molecule.atoms.find(a => a.id === id));
  const parent = hydrogenParent(molecule, atoms[0]);
  const number = parent?.id.match(/^a(\d+)$/)?.[1];
  if (!number || atoms.some(a => hydrogenParent(molecule, a)?.id !== parent.id))
    return atoms.map(atomDisplayLabel).join("/");
  const siblings = molecule.atoms.filter(a => a.element === "H" && hydrogenParent(molecule, a)?.id === parent.id)
    .map(a => a.id).sort(atomIDOrder);
  if (atomIds.length === siblings.length) return "H" + number;
  // Suffixes follow stable atom IDs, not evidence order or stereochemistry.
  return atomIds.map(id => "H" + number + String.fromCharCode(97 + siblings.indexOf(id))).join("/");
}

// Group only identical observation/entity links, never infer chemical equivalence.
export function molecularSiteChoices(session, target) {
  const molecule = session.molecules[target.molecule_id];
  const ids = molecularEvidenceTargets(session, [target])[0].atom_ids;
  const choices = [], hydrogens = new Map();
  for (const id of [...ids].sort(atomIDOrder)) {
    const atom = molecule.atoms.find(atom => atom.id === id);
    const choice = {atomIds: [id], label: atomDisplayLabel(atom)};
    if (atom.element === "H") {
      const links = (session.annotations || []).flatMap(annotation =>
        (annotation.targets || []).filter(t => t.molecule_id === target.molecule_id && t.atom_ids?.includes(id))
          .map(t => JSON.stringify([annotation.id, t.entity_id || null]))
      );
      const parent = hydrogenParent(molecule, atom);
      const key = JSON.stringify([parent?.id || id, [...new Set(links)].sort()]);
      const shared = hydrogens.get(key);
      if (shared) {
        shared.atomIds.push(id);
        continue;
      }
      hydrogens.set(key, choice);
    }
    choices.push(choice);
  }
  for (const choice of choices) {
    if (molecule.atoms.find(a => a.id === choice.atomIds[0]).element === "H")
      choice.label = hydrogenChoiceLabel(molecule, choice.atomIds);
  }
  return choices;
}

// Collapse identical navigation results, not chemical identities or assignments.
export function spectrumSiteChoices(session, target, annotations) {
  const groups = new Map();
  for (const choice of molecularSiteChoices(session, target)) {
    const ids = annotations.filter(annotation => matchesTargets(annotation,
      [{molecule_id: target.molecule_id, atom_ids: choice.atomIds}])).map(annotation => annotation.id);
    if (!ids.length) continue;
    const key = JSON.stringify([...new Set(ids)].sort());
    const previous = groups.get(key);
    if (previous) {
      previous.atomIds.push(...choice.atomIds);
      previous.label += " / " + choice.label;
    } else groups.set(key, {...choice, atomIds: [...choice.atomIds]});
  }
  return [...groups.values()];
}

export function renderMoleculeInformation(parent, session, targets, selection = null, spectrumView = false) {
  for (const target of targets) {
    const molecule = session.molecules[target.molecule_id];
    const whole = !target.atom_ids && !target.group_id;
    const section = element("section", "molecule-information");
    const header = element("div", "molecule-information-header");
    const site = selection && target.atom_ids?.length && !target.group_id
      ? molecularEvidenceTargets(session, [target])[0].atom_ids : null;
    const siteChoices = site ? spectrumView && selection.annotations
      ? spectrumSiteChoices(session, target, selection.annotations)
      : molecularSiteChoices(session, target).filter(choice =>
      !selection.annotations || selection.annotations.some(annotation =>
        matchesTargets(annotation, [{molecule_id: target.molecule_id, atom_ids: choice.atomIds}]))
    ) : [];
    const showChoices = site && (spectrumView ? siteChoices.length > 1 : !selection.annotations || siteChoices.length > 1);
    const name = molecule.label + (site ? (showChoices || !siteChoices.length ? "" : " · " + siteChoices[0].label) : target.atom_ids ? " · " + target.atom_ids.map(id => atomDisplayLabel(molecule.atoms.find(atom => atom.id === id))).join(", ") : target.group_id ? " · " + (molecule.groups?.[target.group_id]?.label || target.group_id) : "");
    const heading = element("h3", "spectrum-compact-heading", name);
    if (site) heading.title = name;
    if (!spectrumView) header.append(heading);
    if (showChoices) {
      const choices = element("div", "molecule-site-chips");
      choices.setAttribute("role", "group");
      choices.setAttribute("aria-label", "Evidence for selected atoms");
      for (const {atomIds, label} of siteChoices) {
        const key = atomIds.join(",");
        const active = (!selection.moleculeId || selection.moleculeId === target.molecule_id) && selection.atomIds?.join(",") === key;
        const button = element("button", "molecule-site-chip", label);
        button.type = "button";
        button.setAttribute("data-site-atom", key);
        button.setAttribute("data-site-molecule", target.molecule_id);
        button.setAttribute("aria-label", "Show evidence for " + label);
        button.title = "Atom IDs: " + atomIds.join(", ")
          + (atomIds.length > 1 ? " · shared evidence" : "")
          + (molecule.atoms.find(a => a.id === atomIds[0]).element === "H" ? ". Display labels do not specify stereochemistry." : ".")
          + " Click again to show all evidence.";
        button.setAttribute("aria-pressed", String(active));
        button.onclick = () => selection.onSelect(active ? null : atomIds, key, target.molecule_id);
        choices.append(button);
      }
      header.append(choices);
    }
    if (header.children.length) section.append(header);
    if (whole && molecule.explanation?.trim()) section.append(element("p", "", molecule.explanation));
    if (section.children.length) parent.append(section);
  }
}

// User selections retain exact atom IDs or an explicit whole-molecule target.
export function selectMolecularAtom(targets, moleculeId, atomId, additive = false) {
  const next = {molecule_id: moleculeId, ...(atomId ? {atom_ids: [atomId]} : {})};
  if (!additive) return [next];
  const result = targets.map(target => ({molecule_id: target.molecule_id,
    ...(target.atom_ids ? {atom_ids: [...target.atom_ids]} : {})}));
  const index = result.findIndex(target => target.molecule_id === moleculeId);
  if (index < 0) return [...result, next];
  const previous = result[index];
  if (!atomId) {
    if (!previous.atom_ids) result.splice(index, 1);
    else result[index] = next;
  } else {
    // Clicking a specific atom narrows a whole-molecule selection to that atom.
    const ids = new Set(previous.atom_ids || []);
    if (ids.has(atomId)) ids.delete(atomId); else ids.add(atomId);
    if (ids.size) result[index] = {molecule_id: moleculeId, atom_ids: [...ids]};
    else result.splice(index, 1);
  }
  return result;
}

// Fit artwork and atom hit circles directly, independent of the renderer's canvas.
export function compactMoleculeViewBox(bounds, width, height, bondLength = DEFAULT_DRAWING_BOND_LENGTH) {
  const availableWidth = width - 2 * COMPACT_BORDER;
  const availableHeight = height - 2 * COMPACT_BORDER;
  if (!(availableWidth > 0 && availableHeight > 0 && bounds.width > 0 && bounds.height > 0)) return null;
  // Include strokes around getBBox; cap bond size so small solvents stay proportionate.
  const scale = Math.min(
    availableWidth / (bounds.width + 2 * ARTWORK_STROKE_MARGIN),
    availableHeight / (bounds.height + 2 * ARTWORK_STROKE_MARGIN),
    MAX_COMPACT_BOND_LENGTH / bondLength,
  );
  const w = width / scale, h = height / scale;
  return {x: bounds.x + bounds.width / 2 - w / 2, y: bounds.y + bounds.height / 2 - h / 2, width: w, height: h};
}

function drawingBondLength(molecule) {
  const atoms = new Map(molecule.atoms.filter(a => a.visible !== false).map(a => [a.id, a]));
  const lengths = molecule.bonds.flatMap(b => {
    const [a, c] = b.atoms.map(id => atoms.get(id));
    return a && c ? [Math.hypot(a.x - c.x, a.y - c.y)] : [];
  }).filter(n => n > 0).sort((a, b) => a - b);
  return lengths.length ? lengths[Math.floor(lengths.length / 2)] : DEFAULT_DRAWING_BOND_LENGTH;
}

export function createMoleculeViewer({
  compact,
  overview,
  onSelect,
  contextTargets,
  onEvidence,
  commentActions,
}) {
  const representations = new Map();
  const conformers = new Set();
  const cardDrawings = new WeakMap();
  const compactArtwork = new WeakMap();
  let compactSVG;
  const fitCompact = () => {
    const drawing = compactArtwork.get(compactSVG);
    if (!drawing || !compactSVG.isConnected) return;
    const style = getComputedStyle(compactSVG);
    const width = compactSVG.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = compactSVG.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const vb = compactMoleculeViewBox(drawing.group.getBBox(), width, height, drawing.bondLength);
    if (vb) compactSVG.setAttribute("viewBox", [vb.x, vb.y, vb.width, vb.height].join(" "));
  };
  const compactResize = new ResizeObserver(fitCompact);
  const watchCompact = () => {
    compactResize.disconnect();
    compactSVG = compact.querySelector("svg.molecule-drawing");
    if (compactArtwork.has(compactSVG)) {
      compactResize.observe(compactSVG);
      fitCompact();
    }
  };
  let session,
    view,
    current,
    targets = [],
    evidenceAtoms = null,
    evidenceMoleculeId = null,
    rendered = "",
    stage,
    visible = true,
    commenting = false,
    linkedSelection = false;
  function card(id, small = false, occurrence = null, choices = []) {
    const molecule = session.molecules[id];
    const box = element("section", "molecule-card" + (small ? " compact" : ""));
    box.dataset.moleculeId = id;
    const title = element(small && choices.length < 2 ? "span" : "button", "molecule-name", molecule.label);
    if (!small) title.onclick = event => pick(id, undefined, event.shiftKey);
    const representation =
      representations.get(occurrence?.id ?? id) ?? occurrence?.representation ?? view.representation ?? "2d";
    const header = small ? element("div", "molecule-header") : box;
    header.append(title);
    if (small) box.append(header);
    const controls = element("div", "molecule-controls");
    if (small && choices.length > 1) {
      // Overlapping hidden captions reserve the tallest wrapped label at this width.
      // This keeps both previews and committed choices in the same drawing viewport.
      const captionSize = element("div", "molecule-caption-size");
      captionSize.setAttribute("aria-hidden", "true");
      for (const choice of choices) captionSize.append(element("span", "molecule-name", session.molecules[choice].label));
      header.append(captionSize);
      let shown = id, original, previewDrawing;
      const preview = next => {
        if (next === shown || !box.isConnected) return;
        // Retain the original drawing, including its 3D orientation, until a choice is made.
        original ??= {title: molecule.label, body: [...box.children].filter(child => child !== header)};
        if (previewDrawing) {
          previewDrawing.destroy();
          conformers.delete(previewDrawing);
          previewDrawing = null;
        }
        let content = original;
        if (next !== id) {
          const replacement = card(next, true);
          previewDrawing = cardDrawings.get(replacement);
          content = {title: session.molecules[next].label, body: [...replacement.children].filter(child => !child.classList.contains("molecule-header"))};
        }
        title.textContent = content.title;
        for (const child of [...box.children]) if (child !== header) child.remove();
        header.before(...content.body);
        box.dataset.moleculeId = next;
        shown = next;
        watchCompact();
        highlight();
      };
      const chooser = createMoleculeChooser(session.molecules, choices, id, next => {
        current = next;
        render();
        compact.querySelector("button.molecule-name")?.focus({preventScroll: true});
      }, preview, title);
      header.append(chooser);
    }
    if (molecule.geometry) {
      const modes = element("div", "molecule-dimensions");
      modes.setAttribute("role", "group");
      modes.setAttribute("aria-label", "Molecule representation");
      for (const mode of ["2d", "3d"]) {
        const toggle = element("button", "molecule-dimension", mode.toUpperCase());
        toggle.setAttribute("aria-label", "Show " + molecule.label + " in " + mode.toUpperCase());
        toggle.setAttribute("aria-pressed", String(representation === mode));
        toggle.onclick = () => {
          if (representation === mode) return;
          representations.set(occurrence?.id ?? id, mode);
          rendered = "";
          render();
        };
        modes.append(toggle);
      }
      controls.append(modes);
    }
    box.append(controls);
    if (representation === "3d" && molecule.geometry) {
      const drawing = createConformerDrawing(molecule, {
        orientation: occurrence?.orientation,
        onPick: (atom, additive) => {
          if (atom) pick(id, atom, additive);
          else if (!additive) clear();
        },
        onSelectMolecule: additive => pick(id, undefined, additive),
        onRender: () => highlight(),
      });
      conformers.add(drawing);
      cardDrawings.set(box, drawing);
      box.append(drawing.element);
      if (small) box.append(header);
      return box;
    }
    const graphic = new DOMParser().parseFromString(
      molecule.svg,
      "image/svg+xml",
    ).documentElement;
    const svg = document.importNode(graphic, true);
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.classList.add("molecule-drawing");
    svg.setAttribute("role", "group");
    svg.setAttribute("aria-label", molecule.label + ": select an atom; double-click for the whole molecule; Shift-click to add or remove");
    const layer = svgElement("g", { class: "atom-targets" });
    for (const atom of molecule.atoms.filter((a) => a.visible !== false)) {
      const hit = svgElement("circle", {
        cx: atom.x,
        cy: atom.y,
        r: 10,
        class: "atom-target",
        tabindex: 0,
        role: "button",
        "data-molecule-id": id,
        "data-atom-id": atom.id,
        "data-projected-atoms": JSON.stringify([
          atom.id,
          ...molecule.atoms
            .filter(
              (a) => a.visible === false && a.bonded_to?.includes(atom.id),
            )
            .map((a) => a.id),
        ]),
        "aria-label": `${molecule.label}: ${atom.element} ${atom.id}${atom.map_number ? ` (map ${atom.map_number})` : ""}`,
      });
      const hint = svgElement("title", {});
      hint.textContent = hit.getAttribute("aria-label") + " · Double-click for the whole molecule · Shift-click to add or remove";
      hit.append(hint);
      hit.onclick = (event) => pick(id, atom.id, event.shiftKey);
      hit.ondblclick = (event) => {
        event.preventDefault();
        pick(id, undefined, event.shiftKey);
      };
      hit.onkeydown = (event) => {
        if (["Enter", " "].includes(event.key)) {
          event.preventDefault();
          pick(id, atom.id, event.shiftKey);
        }
      };
      layer.append(hit);
    }
    svg.append(layer);
    if (small) {
      const group = svgElement("g", {class: "compact-molecule-artwork"});
      group.append(...svg.childNodes);
      svg.append(group);
      compactArtwork.set(svg, {group, bondLength: drawingBondLength(molecule)});
    }
    box.append(svg);
    if (small) box.append(header);
    return box;
  }
  function highlight() {
    for (const root of [compact, overview]) {
      for (const atom of root.querySelectorAll(".atom-target")) {
        const selected =
          (visible || commenting) &&
          selectedTargets().some(
            (t) =>
              t.molecule_id === atom.dataset.moleculeId &&
              (!t.atom_ids ||
                t.atom_ids.some((id) =>
                  JSON.parse(
                    atom.dataset.projectedAtoms ||
                      JSON.stringify([atom.dataset.atomId]),
                  ).includes(id),
                )),
          );
        const atomTarget = [
          {
            molecule_id: atom.dataset.moleculeId,
            atom_ids: [atom.dataset.atomId],
          },
        ];
        const commented =
          visible &&
          (session.comments || []).some(
            (c) =>
              c.anchor.kind === "molecule" &&
              matchesTargets({ targets: [c.anchor] }, atomTarget),
          );
        atom.classList.toggle("commented", commented);
        atom.classList.toggle("selected", selected);
        atom.setAttribute("aria-pressed", selected);
      }
    }
  }
  // Evidence filtering does not change the molecular site used by the heading.
  function evidenceTargets() {
    return molecularEvidenceTargets(session, targets, evidenceAtoms, evidenceMoleculeId);
  }
  function selectedTargets() {
    return evidenceAtoms ? evidenceTargets() : targets;
  }
  function renderEvidence(details) {
    if (visible && view?.kind === "scheme" && view.note?.trim()) {
      const description = element("section", "scheme-description observation-card");
      description.append(
        element("h3", "spectrum-compact-heading", view.note_title ?? "Scheme description"),
        element("p", "observation-body", view.note),
      );
      details.append(description);
    }
    if (!visible || !targets.length) details.append(element("div", "spectrum-compact-heading", "Molecular evidence"));
    if (!visible) {
      details.append(
        element("p", "molecule-selection", "Annotations are hidden."),
      );
      return;
    }
    if (!targets.length) {
      details.append(
        element(
          "p",
          "molecule-selection",
          "Select an atom to inspect its linked annotations.",
        ),
      );
      return;
    }
    const spectrumView = !isMolecularView(view);
    const annotations = annotationsForView(session, view);
    renderMoleculeInformation(details, session, targets, linkedSelection ? null : {
      annotations: spectrumView ? annotations : null,
      atomIds: evidenceAtoms,
      moleculeId: evidenceMoleculeId,
      onSelect(ids, key, moleculeId) {
        evidenceAtoms = ids;
        evidenceMoleculeId = moleculeId;
        highlight();
        onSelect(selectedTargets());
        // The inspector is rebuilt by onSelect; keep keyboard focus on this chip.
        [...details.querySelectorAll(".molecule-site-chip")]
          .find(button => button.getAttribute("data-site-atom") === key && button.getAttribute("data-site-molecule") === moleculeId)?.focus();
      },
    }, spectrumView);
    renderMolecularEvidenceIndex(details, {...session, annotations}, evidenceTargets(), view.id, onEvidence, spectrumView);
    for (const comment of session.comments || []) {
      if (
        comment.anchor.kind !== "molecule" ||
        !matchesTargets({ targets: [comment.anchor] }, selectedTargets())
      )
        continue;
      const entry = element("section", "molecule-evidence-entry");
      entry.append(
        element("div", "human-comment-title", "Human comment"),
        element("p", "human-comment-body", comment.text),
        commentActions(comment),
      );
      details.append(entry);
    }
  }

  function render() {
    const configured =
      view.molecule_ids ?? Object.keys(session.molecules || {});
    const ids = configured.length
      ? [...new Set([...configured, ...targets.map((t) => t.molecule_id)])]
      : [];
    if (!ids.includes(current)) current = ids[0];
    const signature = [
      session.revision,
      view.id,
      isMolecularView(view) ? "" : current,
      ids.join(","),
    ].join("/");
    if (signature === rendered) {
      highlight();
      return;
    }
    rendered = signature;
    compact.querySelector(".molecule-chooser-menu:popover-open")?.hidePopover();
    for (const c of conformers) c.destroy();
    conformers.clear();
    compactResize.disconnect();
    compactSVG = null;
    compact.replaceChildren();
    stage?.destroy();
    stage = null;
    overview.replaceChildren();
    const molecular = isMolecularView(view);
    compact.hidden = molecular || !ids.length;
    compact.parentElement.classList.toggle("has-molecules", !compact.hidden);
    if (!compact.hidden) compact.append(card(current, true, null, ids));
    watchCompact();
    if (molecular) {
      const scene = element("div", "");
      if (view.kind === "molecules") {
        scene.classList.add("molecule-collection");
        for (const id of view.molecule_ids) scene.append(card(id));
        stage = createMoleculeStage(overview, scene, (w, h) => {
          // Measure at natural text size; camera enlargement can only shrink labels.
          scene.style.setProperty("--molecule-label-scale", 1);
          // Caption height may grow, but every drawing retains the same fixed viewport.
          const rowHeight = Math.max(250, ...[...scene.querySelectorAll('.molecule-name')]
            .map(name => 220 + name.offsetHeight));
          const size = collectionLayout(view.molecule_ids.length, w, h, rowHeight);
          scene.style.gridAutoRows = rowHeight + 'px';
          scene.style.gridTemplateColumns = `repeat(${size.columns},360px)`;
          return size;
        });
      } else {
        const composed = createSchemeScene(view, session, card, pick);
        stage = createMoleculeStage(overview, composed.scene, composed.layout, {maxScale:1.4});
      }
    }
    highlight();
  }
  function clear() {
    targets = [];
    evidenceAtoms = null;
    evidenceMoleculeId = null;
    linkedSelection = false;
    highlight();
    onSelect(targets);
  }
  function clearEvidenceFilter() {
    if (!evidenceAtoms) return;
    evidenceAtoms = null;
    evidenceMoleculeId = null;
    highlight();
    onSelect(selectedTargets());
  }
  // Stage drags suppress their click; 3D drawings handle clicks versus rotation.
  for (const root of [compact, overview]) root.addEventListener("click", event => {
    if (!event.shiftKey && !event.target.closest('button, select, input, textarea, a, [role="button"], .molecule-3d')) clear();
  });
  function pick(id, atom, additive = false) {
    current = id;
    targets = selectMolecularAtom(additive ? (contextTargets?.() ?? (linkedSelection ? [] : selectedTargets())) : [], id, atom, additive);
    linkedSelection = false;
    evidenceAtoms = null;
    // Updating highlights in place preserves keyboard focus on the selected atom.
    highlight();
    onSelect(targets, additive);
  }
  return {
    update(next, nextView) {
      if (view?.id !== nextView.id) {
        evidenceAtoms = null;
        evidenceMoleculeId = null;
      }
      session = next;
      view = nextView;
      const visibleIDs =
        view.kind === "molecules"
          ? view.molecule_ids
          : view.kind === "scheme"
            ? schemeMoleculeIDs(view)
            : null;
      targets = targets.filter(
        (t) =>
          session.molecules?.[t.molecule_id] &&
          (!visibleIDs || visibleIDs.includes(t.molecule_id)),
      );
      render();
    },
    selectTargets(next, {linked = true} = {}) {
      linkedSelection = linked;
      evidenceAtoms = null;
      targets = next || [];
      if (targets.length) current = targets[0].molecule_id;
      if (session && view) render();
    },
    get navigationState() {
      return structuredClone({targets, current, evidenceAtoms, evidenceMoleculeId, linkedSelection});
    },
    restoreNavigation(snapshot) {
      ({targets, current, evidenceAtoms, evidenceMoleculeId, linkedSelection} = structuredClone(snapshot));
      if (session && view) render();
    },
    setInteraction(options) {
      visible = options.visible;
      commenting = options.comment;
      for (const root of [compact, overview])
        root.classList.toggle("molecule-comment-mode", commenting);
      if (session) highlight();
    },
    fit: () => {
      stage?.fit();
      for (const c of conformers) c.fit();
    },
    zoom: (factor) => stage?.zoom(factor),
    renderEvidence,
    clearEvidenceFilter,
    get evidenceTargets() {
      // Derived molecular highlights must not feed back into spectrum selection.
      return linkedSelection ? [] : evidenceTargets();
    },
    get targets() {
      return selectedTargets();
    },
  };
}
