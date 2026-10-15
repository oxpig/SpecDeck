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

export function renderMoleculeInformation(parent, session, targets, selection = null) {
  for (const target of targets) {
    const molecule = session.molecules[target.molecule_id];
    const whole = !target.atom_ids && !target.group_id;
    const section = element("section", "molecule-information");
    const header = element("div", "molecule-information-header");
    const site = selection && target.atom_ids?.length && !target.group_id
      ? molecularEvidenceTargets(session, [target])[0].atom_ids : null;
    const siteChoices = site ? molecularSiteChoices(session, target).filter(choice =>
      !selection.annotations || selection.annotations.some(annotation =>
        matchesTargets(annotation, [{molecule_id: target.molecule_id, atom_ids: choice.atomIds}]))
    ) : [];
    const showChoices = site && (!selection.annotations || siteChoices.length > 1);
    const name = molecule.label + (site ? (showChoices || !siteChoices.length ? "" : " · " + siteChoices[0].label) : target.atom_ids ? " · " + target.atom_ids.map(id => atomDisplayLabel(molecule.atoms.find(atom => atom.id === id))).join(", ") : target.group_id ? " · " + (molecule.groups?.[target.group_id]?.label || target.group_id) : "");
    const heading = element("h3", "spectrum-compact-heading", name);
    if (site) heading.title = name;
    header.append(heading);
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
    section.append(header);
    const entries = [["Details", molecule.details], ["Structure notes", molecule.stereo_notes?.join(" · ")]].filter(([,text]) => text?.trim());
    if (entries.length) {
      const button = element("button", "molecule-information-button", "ⓘ");
      button.type = "button";
      button.title = "Additional information";
      button.setAttribute("aria-label", "Additional information for " + molecule.label);
      const popup = element("div", "molecule-information-popover");
      popup.setAttribute("popover", "auto");
      popup.setAttribute("role", "region");
      popup.setAttribute("aria-label", "Additional information for " + molecule.label);
      popup.append(element("div", "spectrum-compact-heading", "About " + molecule.label));
      for (const [label,text] of entries) {
        popup.append(element("h4", "", label), element("p", "", text));
        if (label === "Structure notes") popup.append(element("p", "molecule-information-origin", "Derived from the supplied structure; not an experimental conclusion."));
      }
      button.popoverTargetElement = popup;
      popup.onbeforetoggle = event => {
        if (event.newState !== "open") return;
        const rect = button.getBoundingClientRect();
        const width = Math.min(360, window.innerWidth - 16);
        popup.style.width = width + "px";
        popup.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + "px";
        const above = rect.top > window.innerHeight - rect.bottom;
        popup.style.top = above ? "auto" : (rect.bottom + 6) + "px";
        popup.style.bottom = above ? (window.innerHeight - rect.top + 6) + "px" : "auto";
        popup.style.maxHeight = Math.max(40, (above ? rect.top : window.innerHeight - rect.bottom) - 14) + "px";
      };
      header.append(button, popup);
    }
    if (whole && molecule.explanation?.trim()) section.append(element("p", "", molecule.explanation));
    parent.append(section);
  }
}

// User selections contain atom IDs only; inferred assignment metadata stays on evidence.
export function selectMolecularAtom(targets, moleculeId, atomId, additive = false) {
  if (!additive || !atomId) return [{molecule_id: moleculeId, ...(atomId ? {atom_ids: [atomId]} : {})}];
  const atoms = new Map();
  for (const target of targets) {
    const ids = atoms.get(target.molecule_id) || new Set();
    for (const id of target.atom_ids || []) ids.add(id);
    atoms.set(target.molecule_id, ids);
  }
  const ids = atoms.get(moleculeId) || new Set();
  if (ids.has(atomId)) ids.delete(atomId); else ids.add(atomId);
  atoms.set(moleculeId, ids);
  return [...atoms].filter(([, ids]) => ids.size).map(([molecule_id, ids]) => ({molecule_id, atom_ids: [...ids]}));
}

// Drawings and coordinates come from the same RDKit operation. Atom IDs refer to
// the persisted graph, never SVG path order or a browser-generated molecule graph.
export function createMoleculeViewer({
  compact,
  overview,
  onSelect,
  onEvidence,
  commentActions,
}) {
  const representations = new Map();
  let conformers = [];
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
  function card(id, small = false, occurrence = null) {
    const molecule = session.molecules[id];
    const box = element("section", "molecule-card" + (small ? " compact" : ""));
    box.dataset.moleculeId = id;
    const title = element("button", "molecule-name", molecule.label);
    title.onclick = () => pick(id);
    const representation =
      representations.get(occurrence?.id ?? id) ?? occurrence?.representation ?? view.representation ?? "2d";
    if (molecule.geometry) {
      const toggle = element(
        "button",
        "molecule-dimension",
        representation === "3d" ? "2D" : "3D",
      );
      toggle.setAttribute(
        "aria-label",
        "Show " +
          molecule.label +
          " in " +
          (representation === "3d" ? "2D" : "3D"),
      );
      toggle.onclick = () => {
        representations.set(occurrence?.id ?? id, representation === "3d" ? "2d" : "3d");
        rendered = "";
        render();
      };
      const bar = element("div", "molecule-title-row");
      bar.append(title, toggle);
      box.append(bar);
    } else box.append(title);
    const notices = [
      ...(molecule.stereo_notes ?? []),
      ...(representation === "3d" && molecule.geometry?.method
        ? [molecule.geometry.method]
        : []),
    ];
    if (notices.length)
      box.append(element("div", "molecule-stereo-note", notices.join(" · ")));
    if (representation === "3d" && molecule.geometry) {
      const drawing = createConformerDrawing(molecule, {
        orientation: occurrence?.orientation,
        onPick: (atom, additive) => {
          if (atom) pick(id, atom, additive);
          else if (!additive) clear();
        },
        onRender: () => highlight(),
      });
      conformers.push(drawing);
      box.append(drawing.element);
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
    svg.setAttribute("aria-label", molecule.label + ": select an atom; Shift-click to add or remove");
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
      hint.textContent = hit.getAttribute("aria-label") + " · Shift-click to add or remove";
      hit.append(hint);
      hit.onclick = (event) => pick(id, atom.id, event.shiftKey);
      hit.onkeydown = (event) => {
        if (["Enter", " "].includes(event.key)) {
          event.preventDefault();
          pick(id, atom.id, event.shiftKey);
        }
      };
      layer.append(hit);
    }
    svg.append(layer);
    box.append(svg);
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
    });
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
    for (const c of conformers) c.destroy();
    conformers = [];
    compact.replaceChildren();
    stage?.destroy();
    stage = null;
    overview.replaceChildren();
    const molecular = isMolecularView(view);
    compact.hidden = molecular || !ids.length;
    compact.parentElement.classList.toggle("has-molecules", !compact.hidden);
    if (!compact.hidden) {
      const heading = element("div", "molecule-controls");
      if (ids.length > 1) {
        const selector = element("select", "molecule-selector");
        selector.setAttribute("aria-label", "Displayed molecule");
        for (const id of ids) {
          const option = element("option", "", session.molecules[id].label);
          option.value = id;
          selector.append(option);
        }
        selector.value = current;
        selector.onchange = () => {
          current = selector.value;
          render();
        };
        const change = (delta) => {
          current =
            ids[(ids.indexOf(current) + delta + ids.length) % ids.length];
          render();
        };
        for (const [text, label, delta] of [
          ["‹", "Previous molecule", -1],
          ["›", "Next molecule", 1],
        ]) {
          const button = element("button", "molecule-cycle", text);
          button.setAttribute("aria-label", label);
          button.onclick = () => change(delta);
          if (delta === -1) heading.append(button, selector);
          else heading.append(button);
        }
      }
      const structure = card(current, true);
      if (ids.length > 1)
        structure.querySelector(".molecule-name").hidden = true;
      compact.append(heading, structure);
    }
    if (molecular) {
      const scene = element("div", "");
      if (view.kind === "molecules") {
        scene.classList.add("molecule-collection");
        for (const id of view.molecule_ids) scene.append(card(id));
        stage = createMoleculeStage(overview, scene, (w, h) => {
          const size = collectionLayout(view.molecule_ids.length, w, h);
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
  // Stage drags suppress their click; 3D drawings handle clicks versus rotation.
  for (const root of [compact, overview]) root.addEventListener("click", event => {
    if (!event.shiftKey && !event.target.closest('button, select, input, textarea, a, [role="button"], .molecule-3d')) clear();
  });
  function pick(id, atom, additive = false) {
    current = id;
    targets = selectMolecularAtom(linkedSelection ? [] : selectedTargets(), id, atom, additive);
    linkedSelection = false;
    evidenceAtoms = null;
    // Updating highlights in place preserves keyboard focus on the selected atom.
    highlight();
    onSelect(targets);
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
    get evidenceTargets() {
      // Derived molecular highlights must not feed back into spectrum selection.
      return linkedSelection ? [] : evidenceTargets();
    },
    get targets() {
      return selectedTargets();
    },
  };
}
